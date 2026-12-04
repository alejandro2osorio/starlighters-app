import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { carpetaDeSalidas } from "./ajustes.js";
import { ABIERTA } from "./aprobaciones.js";

/**
 * Salidas (1E). Estados de la especificación: borrador, aprobada, descartada, descargada.
 * - borrador → aprobada (solo al aprobar su punto), descargada o descartada.
 * - aprobada → descargada o descartada. descargada → descargada (otra copia) o descartada.
 * - descartada es final. Una salida que espera aprobación no se descarta: se aprueba o se rechaza.
 * Solo Descargar crea un archivo, y siempre dentro de la carpeta de salidas.
 * Descartar no borra ningún archivo; borrarlo es otra acción que el dueño confirma.
 */

export class ErrorSalida extends Error {
  constructor(message: string, readonly estado = 409) { super(message); }
}

export interface FilaSalida {
  id: number; video_id: number | null; tipo: string; titulo: string; contenido: string | null; ruta_medio: string | null;
  version: number; estado: string; creado: string; tarea_id: number | null; agente_id: number | null; ruta_descarga: string | null;
}

const EXT: Record<string, string> = { texto: ".txt", informe: ".txt", imagen: ".png", audio: ".wav", video: ".mp4" };

export function leerSalida(db: DatabaseSync, id: number): FilaSalida {
  const s = db.prepare("SELECT * FROM salidas WHERE id = ? AND eliminado IS NULL").get(id) as FilaSalida | undefined;
  if (!s) throw new ErrorSalida("Salida no encontrada.", 404);
  return s;
}

/** Ruta dentro de la carpeta de salidas o null. Nada se lee ni se borra fuera de ella. */
export function dentroDeSalidas(db: DatabaseSync, ruta: string | null) {
  if (!ruta) return null;
  const base = carpetaDeSalidas(db);
  const abs = resolve(base, ruta);
  const rel = relative(base, abs);
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? abs : null;
}

export function esperaAprobacion(db: DatabaseSync, salidaId: number) {
  const filas = db.prepare(`SELECT COALESCE((SELECT d.decision FROM aprobaciones d WHERE d.solicitud_id = s.id ORDER BY d.id DESC LIMIT 1), 'pendiente') AS e
    FROM aprobaciones s WHERE s.solicitud_id IS NULL AND s.salida_id = ?`).all(salidaId) as { e: string }[];
  return filas.some((f) => ABIERTA.includes(f.e));
}

export function listarSalidas(db: DatabaseSync, incluirDescartadas: boolean, archivadas = false) {
  return (db.prepare(`
    SELECT s.id, s.tipo, s.titulo, s.contenido, s.ruta_medio, s.version, s.estado, s.creado, s.ruta_descarga, s.video_id, s.archivado,
      s.tarea_id, a.nombre AS agente, v.tema AS video_tema, t.hilo_id, t.etapa
    FROM salidas s LEFT JOIN agentes a ON a.id = s.agente_id LEFT JOIN videos v ON v.id = s.video_id
    LEFT JOIN tareas t ON t.id = s.tarea_id
    WHERE s.eliminado IS NULL AND s.archivado IS ${archivadas ? "NOT NULL" : "NULL"} ${incluirDescartadas || archivadas ? "" : "AND s.estado <> 'descartada'"}
    ORDER BY s.id DESC LIMIT 300`).all() as (Record<string, unknown> & { id: number })[])
    .map((s) => ({ ...s, espera_aprobacion: esperaAprobacion(db, s.id) }));
}

const nombreArchivo = (s: FilaSalida, ext: string) =>
  `${s.id}-v${s.version}-${s.titulo.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "salida"}${ext}`;

/** Descargar: único momento en que se crea un archivo, en <carpeta de salidas>\descargas. */
export function descargar(db: DatabaseSync, id: number) {
  const s = leerSalida(db, id);
  if (s.estado === "descartada") throw new ErrorSalida("Esta salida está descartada.");
  const carpeta = join(carpetaDeSalidas(db), "descargas");
  mkdirSync(carpeta, { recursive: true });
  let destino: string;
  if (s.ruta_medio) {
    const origen = dentroDeSalidas(db, s.ruta_medio);
    if (!origen || !existsSync(origen)) throw new ErrorSalida("El archivo del medio no está en la carpeta de salidas.", 404);
    destino = join(carpeta, nombreArchivo(s, extname(origen) || EXT[s.tipo] || ""));
    copyFileSync(origen, destino);
  } else {
    destino = join(carpeta, nombreArchivo(s, EXT[s.tipo] ?? ".txt"));
    writeFileSync(destino, s.contenido ?? "", "utf8");
  }
  db.prepare("UPDATE salidas SET estado = 'descargada', ruta_descarga = ? WHERE id = ?").run(destino, id);
  return { ok: true, ruta: destino };
}

/**
 * Descartar: la salida queda «descartada» y no se borra nada. Si tiene archivos,
 * se devuelven para que el dueño decida si los borra (con confirmación).
 */
export function descartar(db: DatabaseSync, id: number) {
  const s = leerSalida(db, id);
  if (s.estado === "descartada") throw new ErrorSalida("Ya está descartada.");
  if (esperaAprobacion(db, id)) throw new ErrorSalida("Esta salida espera tu aprobación: apruébala o recházala con un comentario.");
  db.prepare("UPDATE salidas SET estado = 'descartada' WHERE id = ?").run(id);
  return { ok: true, archivos: archivosDe(db, s) };
}

/** Archivos de una salida que existen dentro de la carpeta de salidas (descarga y medio). */
export function archivosDe(db: DatabaseSync, s: Pick<FilaSalida, "ruta_descarga" | "ruta_medio">) {
  return [s.ruta_descarga, s.ruta_medio].map((r) => dentroDeSalidas(db, r)).filter((r): r is string => !!r && existsSync(r));
}

/** Borra los archivos de una salida descartada. Solo con confirmar = true y dentro de la carpeta de salidas. */
export function borrarArchivos(db: DatabaseSync, id: number, confirmar: boolean) {
  const s = leerSalida(db, id);
  if (s.estado !== "descartada") throw new ErrorSalida("Primero descarta la salida.");
  if (!confirmar) throw new ErrorSalida("Confirma que quieres borrar el archivo.", 400);
  const borrados = archivosDe(db, s);
  for (const r of borrados) rmSync(r, { force: true });
  return { ok: true, borrados };
}
