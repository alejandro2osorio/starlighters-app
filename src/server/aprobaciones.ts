import type { DatabaseSync } from "node:sqlite";
import { gastoDelVideo, usd } from "./gastos.js";
import { avisoBandeja } from "./mensajeria.js";

/**
 * Registro de aprobaciones (1E). Solo crece: una solicitud es una fila «pendiente» y cada
 * decisión del dueño es una fila nueva que la referencia. El estado de una solicitud es su
 * última decisión. Las funciones que deciden solo las llaman las rutas del dueño.
 */

/** Las cinco etapas del flujo y su punto de aprobación (sección 7 de la especificación). */
export const ETAPAS = [
  { clave: "plan", nombre: "Plan", punto: "Plan con costo estimado" },
  { clave: "guion", nombre: "Investigación y guion", punto: "Guion" },
  { clave: "voz", nombre: "Voz y diseño", punto: "Muestra de voz (20 a 30 s)" },
  { clave: "video", nombre: "Edición y revisión legal", punto: "Video final" },
  { clave: "publicacion", nombre: "Publicación", punto: "Publicación (como privado)" },
] as const;
export type ClaveEtapa = (typeof ETAPAS)[number]["clave"];
export const etapaDe = (clave: string) => ETAPAS.find((e) => e.clave === clave);

/** Máximo de devoluciones del dueño por etapa de un video. */
export const MAX_DEVOLUCIONES_ETAPA = 2;

export type Decision = "aprobada" | "devuelta" | "pausada" | "reanudada" | "cancelada";
/** Una solicitud está abierta (espera al dueño) si su última decisión es pendiente, pausada o reanudada. */
export const ABIERTA = ["pendiente", "pausada", "reanudada"];

export class ErrorAprobacion extends Error {
  constructor(message: string, readonly estado = 409) { super(message); }
}

export interface Solicitud {
  id: number; tipo: "punto" | "conector"; punto: string | null; salida_id: number | null;
  video_id: number | null; tarea_id: number | null; agente_id: number | null; conector_id: number | null;
  costo: number; detalle: string | null; fecha: string; nota: string | null;
}

export function leerSolicitud(db: DatabaseSync, id: number): Solicitud {
  const s = db.prepare("SELECT * FROM aprobaciones WHERE id = ? AND solicitud_id IS NULL").get(id) as Solicitud | undefined;
  if (!s) throw new ErrorAprobacion("Esa aprobación no existe.", 404);
  return s;
}

/** Última decisión de una solicitud («pendiente» si el dueño aún no decidió nada). */
export function estadoSolicitud(db: DatabaseSync, id: number): string {
  const d = db.prepare("SELECT decision FROM aprobaciones WHERE solicitud_id = ? ORDER BY id DESC LIMIT 1").get(id) as
    | { decision: string } | undefined;
  return d?.decision ?? "pendiente";
}

const SQL_ESTADO = `COALESCE((SELECT d.decision FROM aprobaciones d WHERE d.solicitud_id = s.id ORDER BY d.id DESC LIMIT 1), 'pendiente')`;

/** Costo hasta ahora: el del video o, si no hay video, el del hilo de la tarea. */
export function costoHastaAhora(db: DatabaseSync, videoId: number | null, tareaId: number | null) {
  if (videoId !== null) return gastoDelVideo(db, videoId);
  if (tareaId === null) return 0;
  return Number((db.prepare(`SELECT COALESCE(SUM(COALESCE(g.real, g.estimado)), 0) AS t FROM gastos g JOIN tareas t ON t.id = g.tarea_id
    WHERE t.hilo_id = (SELECT hilo_id FROM tareas WHERE id = ?)`).get(tareaId) as { t: number }).t);
}

/** Crea una solicitud pendiente, pone su tarea «esperando aprobación» y avisa en la Bandeja. */
export function crearSolicitud(db: DatabaseSync, s: {
  tipo: "punto" | "conector"; punto: string; salidaId?: number | null; videoId?: number | null; tareaId: number | null;
  agenteId: number | null; conectorId?: number | null; detalle?: unknown; aviso: string;
}) {
  const costo = costoHastaAhora(db, s.videoId ?? null, s.tareaId);
  const id = Number(db.prepare(`INSERT INTO aprobaciones (tipo, punto, salida_id, video_id, tarea_id, agente_id, conector_id, costo, detalle, decision)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente')`).run(
    s.tipo, s.punto, s.salidaId ?? null, s.videoId ?? null, s.tareaId, s.agenteId, s.conectorId ?? null, costo,
    s.detalle === undefined ? null : JSON.stringify(s.detalle),
  ).lastInsertRowid);
  if (s.tareaId !== null) db.prepare("UPDATE tareas SET estado = 'esperando_aprobacion', actualizado = datetime('now') WHERE id = ?").run(s.tareaId);
  if (s.videoId != null) db.prepare("UPDATE videos SET estado = 'esperando_aprobacion', costo_acumulado = ? WHERE id = ?").run(costo, s.videoId);
  avisoBandeja(db, { tareaId: s.tareaId, clave: "aprobacion", salidaId: s.salidaId ?? null, texto: `${s.aviso} Costo hasta ahora: ${usd(costo)}.` });
  return id;
}

/** Deja la decisión en el registro y en la Bandeja. Solo se decide sobre una solicitud abierta. */
export function registrarDecision(db: DatabaseSync, s: Solicitud, decision: Decision, nota: string | null, aviso: string) {
  db.prepare("INSERT INTO aprobaciones (solicitud_id, tipo, punto, salida_id, video_id, tarea_id, decision, nota) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(s.id, s.tipo, s.punto, s.salida_id, s.video_id, s.tarea_id, decision, nota);
  avisoBandeja(db, { tareaId: s.tarea_id, clave: decision === "cancelada" ? "aprobacion_cancelada" : "decision", salidaId: s.salida_id, texto: aviso });
}

/** Devoluciones que el dueño ya hizo en una etapa de un video. */
export function devolucionesDeEtapa(db: DatabaseSync, videoId: number, punto: string) {
  return (db.prepare(`SELECT COUNT(*) AS n FROM aprobaciones WHERE solicitud_id IS NOT NULL AND decision = 'devuelta'
    AND video_id = ? AND punto = ? AND tipo = 'punto'`).get(videoId, punto) as { n: number }).n;
}

/** ¿Está aprobada la etapa de un video? (alguna solicitud de ese punto cuya última decisión es «aprobada»). */
export function etapaAprobada(db: DatabaseSync, videoId: number, etapa: string) {
  return !!db.prepare(`SELECT 1 FROM aprobaciones s WHERE s.solicitud_id IS NULL AND s.tipo = 'punto' AND s.video_id = ? AND s.punto = ?
    AND ${SQL_ESTADO} = 'aprobada' LIMIT 1`).get(videoId, etapa);
}

export function contarPendientes(db: DatabaseSync) {
  return (db.prepare(`SELECT COUNT(*) AS n FROM aprobaciones s WHERE s.solicitud_id IS NULL AND ${SQL_ESTADO} IN ('pendiente','reanudada')`)
    .get() as { n: number }).n;
}

/** Solicitudes abiertas de una tarea, de un video o de todo (para Parar todo). */
export function abiertas(db: DatabaseSync, filtro: { videoId?: number } = {}) {
  return db.prepare(`SELECT s.* FROM aprobaciones s WHERE s.solicitud_id IS NULL AND ${SQL_ESTADO} IN (${ABIERTA.map(() => "?").join(",")})
    ${filtro.videoId !== undefined ? "AND s.video_id = ?" : ""} ORDER BY s.id`)
    .all(...ABIERTA, ...(filtro.videoId !== undefined ? [filtro.videoId] : [])) as unknown as Solicitud[];
}

/** Lista para la pantalla: qué se aprueba, quién lo pide, costo hasta ahora y vista previa. */
export function listarSolicitudes(db: DatabaseSync, cual: "abiertas" | "historial") {
  const filas = db.prepare(`
    SELECT s.id, s.tipo, s.punto, s.fecha, s.costo, s.detalle, s.video_id, s.tarea_id, s.salida_id,
      ${SQL_ESTADO} AS estado,
      (SELECT d.nota FROM aprobaciones d WHERE d.solicitud_id = s.id ORDER BY d.id DESC LIMIT 1) AS nota,
      (SELECT d.fecha FROM aprobaciones d WHERE d.solicitud_id = s.id ORDER BY d.id DESC LIMIT 1) AS fecha_decision,
      a.nombre AS pide, (SELECT z.nombre FROM agentes z WHERE z.id = x.agente_id) AS autor, c.nombre AS conector, v.tema AS video_tema, v.estado AS video_estado,
      v.eliminado IS NOT NULL AS video_eliminado, x.eliminado IS NOT NULL AS salida_eliminada,
      x.titulo AS salida_titulo, x.tipo AS salida_tipo, x.contenido AS salida_contenido, x.version AS salida_version,
      x.estado AS salida_estado, CASE WHEN t.eliminado IS NULL THEN t.hilo_id END AS hilo_id
    FROM aprobaciones s
    LEFT JOIN agentes a ON a.id = s.agente_id LEFT JOIN conectores c ON c.id = s.conector_id
    LEFT JOIN videos v ON v.id = s.video_id LEFT JOIN salidas x ON x.id = s.salida_id
    LEFT JOIN tareas t ON t.id = s.tarea_id
    WHERE s.solicitud_id IS NULL ORDER BY s.id DESC LIMIT 300`).all() as (Record<string, unknown> & { estado: string; video_id: number | null; tarea_id: number | null; punto: string; tipo: string })[];
  return filas
    .filter((f) => (cual === "abiertas") === ABIERTA.includes(f.estado))
    .map((f) => ({
      ...f,
      punto_nombre: f.tipo === "punto" ? etapaDe(f.punto)?.punto ?? f.punto : f.punto,
      costo_actual: costoHastaAhora(db, f.video_id, f.tarea_id),
      devoluciones: f.tipo === "punto" && f.video_id !== null ? devolucionesDeEtapa(db, f.video_id, f.punto) : null,
      max_devoluciones: MAX_DEVOLUCIONES_ETAPA,
    }));
}
