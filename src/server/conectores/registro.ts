import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { carpetaDeSalidas, leerAjustes } from "../ajustes.js";
import { crearSolicitud, estadoSolicitud, type Solicitud } from "../aprobaciones.js";
import { ErrorDetenido } from "../llm/proveedor.js";
import { ColaPesada, type TareaPesada } from "./cola.js";
import { ffmpeg } from "./ffmpeg.js";
import { bancoImagenes, sdLocal, vozNube, youtube } from "./futuros.js";
import { piper } from "./piper.js";
import type { Contexto, DefinicionConector, Deteccion, OrdenGenerica } from "./tipos.js";
import { whisper } from "./whisper.js";

export const CATALOGO: DefinicionConector[] = [ffmpeg, piper, whisper, sdLocal, bancoImagenes, vozNube, youtube];
export const definicion = (clave: string) => CATALOGO.find((d) => d.clave === clave);

export interface FilaConector {
  id: number; clave: string; nombre: string; tipo: string; estado: "desactivado" | "activado";
  uso_comercial: string; costo_mes: number; respaldo_id: number | null; config: string;
}

export interface UsoConector {
  clave: string; orden: OrdenGenerica | "probar"; entrada?: Record<string, unknown>; agenteId: number | null;
}

export class ErrorConector extends Error {
  constructor(message: string, readonly estado = 409) { super(message); }
}

/** Crea en la tabla los conectores del catálogo que falten. Todo conector nace desactivado. */
export function sincronizarCatalogo(db: DatabaseSync, catalogo: DefinicionConector[] = CATALOGO) {
  const insertar = db.prepare(`INSERT INTO conectores (clave, nombre, tipo, uso_comercial, estado)
    VALUES (?, ?, ?, ?, 'desactivado') ON CONFLICT(clave) DO UPDATE SET nombre = excluded.nombre, tipo = excluded.tipo`);
  for (const d of catalogo) insertar.run(d.clave, d.nombre, d.tipo, d.usoComercial);
  // Un conector vacío nunca queda activado.
  for (const d of catalogo.filter((x) => x.futuro)) {
    db.prepare("UPDATE conectores SET estado = 'desactivado' WHERE clave = ?").run(d.clave);
  }
}

export function filaDe(db: DatabaseSync, clave: string) {
  return db.prepare("SELECT * FROM conectores WHERE clave = ?").get(clave) as FilaConector | undefined;
}

export function configDe(db: DatabaseSync, clave: string): Record<string, string> {
  const f = filaDe(db, clave);
  try { return f ? JSON.parse(f.config) : {}; } catch { return {}; }
}

/**
 * Agentes cuyos conectores permitidos están todos desactivados quedan «sin herramienta»;
 * si vuelven a tener uno activo, quedan libres.
 */
export function recalcularSinHerramienta(db: DatabaseSync) {
  db.exec(`
    UPDATE agentes SET estado = 'sin_herramienta'
    WHERE estado = 'libre'
      AND EXISTS (SELECT 1 FROM permisos p WHERE p.agente_id = agentes.id)
      AND NOT EXISTS (SELECT 1 FROM permisos p JOIN conectores c ON c.id = p.conector_id
                      WHERE p.agente_id = agentes.id AND c.estado = 'activado');
    UPDATE agentes SET estado = 'libre'
    WHERE estado = 'sin_herramienta'
      AND (NOT EXISTS (SELECT 1 FROM permisos p WHERE p.agente_id = agentes.id)
        OR EXISTS (SELECT 1 FROM permisos p JOIN conectores c ON c.id = p.conector_id
                   WHERE p.agente_id = agentes.id AND c.estado = 'activado'));`);
}

/** Servicio de conectores: detección (con caché), activación, permisos y uso a través de la cola. */
export class Conectores {
  readonly cola = new ColaPesada();
  /** Usos aprobados por el dueño en este instante (ejecutarAprobado → usar). */
  private autorizados = new Set<UsoConector>();
  private ejecutadas = new Set<number>();
  private cache = new Map<string, { config: string; det: Deteccion }>();

  constructor(private db: DatabaseSync, private catalogo: DefinicionConector[] = CATALOGO) {
    sincronizarCatalogo(db, catalogo);
  }

  private def(clave: string) {
    const d = this.catalogo.find((x) => x.clave === clave);
    if (!d) throw new ErrorConector(`Conector desconocido: ${clave}`, 404);
    return d;
  }

  async detectar(clave: string, forzar = false): Promise<Deteccion> {
    const d = this.def(clave);
    const config = configDe(this.db, clave);
    const firma = JSON.stringify(config);
    const c = this.cache.get(clave);
    if (!forzar && c && c.config === firma) return c.det;
    let det: Deteccion;
    try {
      det = await d.detectar(config, (otra) => this.detectar(otra, forzar));
    } catch (e) {
      det = { instalado: false, detalle: `No se pudo comprobar: ${e instanceof Error ? e.message : e}` };
    }
    this.cache.set(clave, { config: firma, det });
    return det;
  }

  async listar(forzar = false) {
    const resultado = [];
    for (const d of this.catalogo) {
      const f = filaDe(this.db, d.clave)!;
      const det = await this.detectar(d.clave, forzar);
      const permisos = this.db.prepare(`SELECT p.agente_id, a.nombre, p.tope, p.exige_aprobacion
        FROM permisos p JOIN agentes a ON a.id = p.agente_id WHERE p.conector_id = ? ORDER BY a.nombre`).all(f.id);
      const usos = this.db.prepare(`SELECT COUNT(*) AS n, MAX(fecha) AS ultimo FROM gastos WHERE conector_id = ?`).get(f.id);
      resultado.push({
        id: f.id, clave: d.clave, nombre: d.nombre, tipo: d.tipo, ordenes: d.ordenes,
        activado: f.estado === "activado", futuro: !!d.futuro, pesado: d.pesado,
        uso_comercial: f.uso_comercial, nota_licencia: d.notaLicencia, costo_mes: f.costo_mes,
        deteccion: det, instrucciones: d.instrucciones, campos_config: d.camposConfig,
        config: configDe(this.db, d.clave), permisos, usos,
      });
    }
    return resultado;
  }

  async activar(clave: string) {
    const d = this.def(clave);
    if (d.futuro) throw new ErrorConector(`${d.nombre} todavía es un conector vacío y no se puede activar.`);
    const det = await this.detectar(clave, true);
    if (!det.instalado) throw new ErrorConector(`No se puede activar: ${det.detalle}`);
    this.db.prepare("UPDATE conectores SET estado = 'activado' WHERE clave = ?").run(clave);
    recalcularSinHerramienta(this.db);
  }

  desactivar(clave: string) {
    this.def(clave);
    this.db.prepare("UPDATE conectores SET estado = 'desactivado' WHERE clave = ?").run(clave);
    recalcularSinHerramienta(this.db);
  }

  guardarConfig(clave: string, config: Record<string, unknown>) {
    const d = this.def(clave);
    const permitidas = new Set(d.camposConfig.map((c) => c.clave));
    const limpia: Record<string, string> = {};
    for (const [k, v] of Object.entries(config)) {
      if (!permitidas.has(k)) continue;
      const s = String(v ?? "").trim();
      if (s) limpia[k] = s;
    }
    if (limpia.limite_minutos !== undefined) {
      const n = Number(limpia.limite_minutos);
      if (!Number.isFinite(n) || n <= 0 || n > 240) throw new ErrorConector("El límite de tiempo debe estar entre 1 y 240 minutos.", 400);
    }
    this.db.prepare("UPDATE conectores SET config = ? WHERE clave = ?").run(JSON.stringify(limpia), clave);
    this.cache.delete(clave);
  }

  /** Concede o retira a un agente el permiso de usar un conector. */
  ponerPermiso(clave: string, agenteId: number, p: { permitido: boolean; tope?: number | null; exige_aprobacion?: boolean }) {
    const f = filaDe(this.db, clave);
    if (!f) throw new ErrorConector("Conector desconocido", 404);
    if (!this.db.prepare("SELECT 1 FROM agentes WHERE id = ?").get(agenteId)) throw new ErrorConector("Agente no encontrado", 404);
    if (!p.permitido) {
      this.db.prepare("DELETE FROM permisos WHERE agente_id = ? AND conector_id = ?").run(agenteId, f.id);
    } else {
      if (p.tope != null && (!Number.isFinite(Number(p.tope)) || Number(p.tope) < 0)) throw new ErrorConector("El tope debe ser un número mayor o igual a 0.", 400);
      this.db.prepare(`INSERT INTO permisos (agente_id, conector_id, tope, exige_aprobacion) VALUES (?, ?, ?, ?)
        ON CONFLICT(agente_id, conector_id) DO UPDATE SET tope = excluded.tope, exige_aprobacion = excluded.exige_aprobacion`)
        .run(agenteId, f.id, p.tope ?? null, p.exige_aprobacion === false ? 0 : 1);
    }
    recalcularSinHerramienta(this.db);
  }

  /** ¿Puede este agente usar este conector? El dueño (agenteId null) solo necesita que esté activado. */
  comprobarUso(clave: string, agenteId: number | null) {
    const d = this.def(clave);
    const f = filaDe(this.db, clave)!;
    if (f.estado !== "activado") throw new ErrorConector(`${d.nombre} está desactivado. Actívalo en Conectores.`);
    if (agenteId !== null) {
      const a = this.db.prepare("SELECT nombre, activo FROM agentes WHERE id = ?").get(agenteId) as { nombre: string; activo: number } | undefined;
      if (!a) throw new ErrorConector("Agente no encontrado", 404);
      if (!a.activo) throw new ErrorConector(`${a.nombre} está desactivado.`);
      const p = this.db.prepare("SELECT 1 FROM permisos WHERE agente_id = ? AND conector_id = ?").get(agenteId, f.id);
      if (!p) throw new ErrorConector(`${a.nombre} no tiene permiso para usar ${d.nombre}.`, 403);
    }
    return { d, f };
  }

  /**
   * Usa un conector: comprueba permisos, pasa por la cola (una tarea pesada a la vez)
   * y registra en `gastos` la duración y el resultado. Los conectores locales cuestan 0.
   */
  usar(op: UsoConector): TareaPesada {
    const { d, f } = this.comprobarUso(op.clave, op.agenteId);
    // 1E: «Exige aprobación» se aplica aquí, en la única puerta: un agente no puede saltársela.
    if (op.agenteId !== null && this.exigeAprobacion(f.id, op.agenteId) && !this.autorizados.delete(op)) {
      throw new ErrorConector(`El uso de ${d.nombre} por este agente exige tu aprobación. Pídelo con solicitarUso.`, 403);
    }
    return this.encolar(op, d, f);
  }

  private exigeAprobacion(conectorId: number, agenteId: number) {
    const p = this.db.prepare("SELECT exige_aprobacion FROM permisos WHERE agente_id = ? AND conector_id = ?").get(agenteId, conectorId) as
      | { exige_aprobacion: number } | undefined;
    return p?.exige_aprobacion !== 0;
  }

  /**
   * Un agente pide usar un conector. Si su permiso exige aprobación, no se ejecuta: la tarea queda
   * «esperando aprobación» y la solicitud llega a la Bandeja. Si no la exige, entra en la cola.
   */
  solicitarUso(op: UsoConector & { agenteId: number; tareaId?: number | null }):
    | { estado: "en_cola"; tarea: TareaPesada } | { estado: "esperando_aprobacion"; aprobacion: number } {
    if (leerAjustes(this.db).parado === "1") throw new ErrorDetenido("Todo está parado. Pulsa Reanudar en la barra superior.");
    const { d, f } = this.comprobarUso(op.clave, op.agenteId);
    if (op.orden !== "probar" && (!d.ejecutar || !d.ordenes.includes(op.orden))) {
      throw new ErrorConector(`${d.nombre} no admite la orden «${op.orden}».`, 400);
    }
    if (!this.exigeAprobacion(f.id, op.agenteId)) return { estado: "en_cola", tarea: this.usar(op) };
    const agente = (this.db.prepare("SELECT nombre FROM agentes WHERE id = ?").get(op.agenteId) as { nombre: string }).nombre;
    const tarea = op.tareaId != null
      ? this.db.prepare("SELECT video_id FROM tareas WHERE id = ?").get(op.tareaId) as { video_id: number | null } | undefined
      : undefined;
    const aprobacion = crearSolicitud(this.db, {
      tipo: "conector", punto: `${d.nombre}: ${op.orden}`, tareaId: op.tareaId ?? null, videoId: tarea?.video_id ?? null,
      agenteId: op.agenteId, conectorId: f.id, detalle: { clave: op.clave, orden: op.orden, entrada: op.entrada ?? {} },
      aviso: `${agente} pide usar ${d.nombre} (${op.orden}). Su permiso exige tu aprobación; la tarea espera hasta que decidas.`,
    });
    return { estado: "esperando_aprobacion", aprobacion };
  }

  /** Ejecuta el uso de una solicitud que el dueño aprobó (lo llama el flujo, una sola vez por solicitud). */
  ejecutarAprobado(s: Solicitud): TareaPesada {
    if (s.tipo !== "conector" || estadoSolicitud(this.db, s.id) !== "aprobada") {
      throw new ErrorConector("Ese uso del conector no está aprobado por el dueño.", 403);
    }
    if (this.ejecutadas.has(s.id)) throw new ErrorConector("Ese uso aprobado ya se ejecutó.");
    this.ejecutadas.add(s.id);
    const det = JSON.parse(s.detalle ?? "{}") as { clave: string; orden: OrdenGenerica; entrada: Record<string, unknown> };
    const op: UsoConector = { clave: det.clave, orden: det.orden, entrada: det.entrada, agenteId: s.agente_id };
    this.autorizados.add(op);
    try {
      return this.usar(op);
    } finally {
      this.autorizados.delete(op);
    }
  }

  private encolar(op: UsoConector, d: DefinicionConector, f: FilaConector): TareaPesada {
    if (op.orden !== "probar" && (!d.ejecutar || !d.ordenes.includes(op.orden))) {
      throw new ErrorConector(`${d.nombre} no admite la orden «${op.orden}».`, 400);
    }
    const config = configDe(this.db, op.clave);
    const minutos = Number(config.limite_minutos) || (op.orden === "probar" ? d.limitePruebaMinutos : d.limiteMinutos);
    const carpeta = join(carpetaDeSalidas(this.db), op.orden === "probar" ? "pruebas" : "conectores", op.clave);
    const titulo = op.orden === "probar" ? `Prueba de ${d.nombre}` : `${d.nombre}: ${op.orden}`;
    const trabajo = async (señal: AbortSignal) => {
      mkdirSync(carpeta, { recursive: true });
      const ctx: Contexto = {
        carpeta, señal, config,
        detectarOtro: (c) => this.detectar(c),
        configDe: (c) => configDe(this.db, c),
        estaActivo: (c) => filaDe(this.db, c)?.estado === "activado",
      };
      return op.orden === "probar" ? d.probar(ctx) : d.ejecutar!(op.orden, op.entrada ?? {}, ctx);
    };
    const registrar = (t: TareaPesada) => {
      this.db.prepare(`INSERT INTO gastos (conector_id, agente_id, estimado, real, concepto, duracion_ms, resultado, detalle)
        VALUES (?, ?, 0, 0, ?, ?, ?, ?)`).run(
        f.id, op.agenteId, `conector ${op.clave}: ${op.orden}`, t.duracionMs ?? 0, t.estado,
        (t.resumen ?? t.error ?? "").slice(0, 1000),
      );
    };
    return this.cola.encolar({ titulo, conector: op.clave, limiteMs: minutos * 60_000, trabajo, alTerminar: registrar });
  }
}
