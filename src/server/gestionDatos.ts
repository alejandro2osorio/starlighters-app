import { rmSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { abiertas } from "./aprobaciones.js";
import type { Conectores } from "./conectores/registro.js";
import type { Mensajeria } from "./mensajeria.js";
import { archivosDe, esperaAprobacion } from "./salidas.js";

/**
 * Gestión de datos: archivar, restaurar y borrar videos, hilos, salidas y chats, y reiniciar los datos de prueba.
 *
 * Reglas:
 * - `gastos` y `aprobaciones` nunca se tocan. Si algo borrado sigue referenciado por ellas, su fila queda
 *   como «eliminada» (sin contenido y oculta en todas las listas) para que ese historial no se rompa.
 * - Nada en curso se archiva ni se borra: primero hay que cancelarlo.
 * - Archivar se deshace con Restaurar. Borrar no se deshace y exige confirmar = true.
 * - Cada borrado queda anotado en `borrados` (qué, cuándo, cuántos).
 * - Los archivos solo se borran si el dueño lo marca, y solo dentro de la carpeta de salidas.
 */

export const CLASES = ["videos", "hilos", "salidas", "chats"] as const;
export type Clase = (typeof CLASES)[number];
const ARCHIVABLES: Clase[] = ["videos", "hilos", "salidas"];
const NOMBRE_CLASE: Record<Clase, string> = { videos: "videos", hilos: "conversaciones", salidas: "salidas", chats: "chats con agentes" };

const TAREA_ACTIVA = ["pendiente", "en_curso", "devuelta", "esperando_aprobacion"];
const VIDEO_EN_CURSO: Record<string, string> = { en_curso: "trabajando", esperando_aprobacion: "esperando tu aprobación", pausado: "con una aprobación pausada" };
const MAX_IDS = 500;

export class ErrorDatos extends Error {
  constructor(message: string, readonly estado = 409, readonly bloqueados: Bloqueo[] = []) { super(message); }
}

export interface Bloqueo { id: number; nombre: string; motivo: string }
export interface Conteo { videos: number; hilos: number; tareas: number; mensajes: number; salidas: number; chats: number }

interface Alcance { videos: number[]; tareas: number[]; salidas: number[]; chats: number[]; todosLosMensajes?: boolean }

const marcas = (n: number) => Array(n).fill("?").join(",");
const corto = (t: string | null | undefined, n = 80) => { const s = (t ?? "").split(/\r?\n/)[0].trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

export class GestionDatos {
  constructor(
    private db: DatabaseSync,
    private mensajeria: Mensajeria,
    /** Agentes con una pregunta de chat esperando respuesta del motor. */
    private chatsEnCurso: Set<number>,
    private conectores?: Conectores,
  ) {}

  // ---------------------------------------------------------------- Validación

  static validar(b: unknown, archivar = false): { clase: Clase; ids: number[] } {
    const { clase, ids } = (b ?? {}) as { clase?: unknown; ids?: unknown };
    if (!CLASES.includes(clase as Clase)) throw new ErrorDatos("Tipo de dato no válido.", 400);
    if (archivar && !ARCHIVABLES.includes(clase as Clase)) throw new ErrorDatos("Los chats no se archivan: se borran.", 400);
    if (!Array.isArray(ids) || !ids.length) throw new ErrorDatos("Elige al menos un elemento.", 400);
    if (ids.length > MAX_IDS) throw new ErrorDatos(`Como máximo ${MAX_IDS} elementos a la vez.`, 400);
    const limpios = [...new Set(ids.map(Number))];
    if (limpios.some((n) => !Number.isInteger(n) || n <= 0)) throw new ErrorDatos("Identificadores no válidos.", 400);
    return { clase: clase as Clase, ids: limpios };
  }

  /** Nombre visible y motivo por el que no se puede tocar (null = se puede). Lanza 404 si no existe. */
  private revisar(clase: Clase, id: number, para: "archivar" | "borrar"): { nombre: string; motivo: string | null } {
    const db = this.db;
    if (clase === "videos") {
      const v = db.prepare("SELECT tema, estado FROM videos WHERE id = ? AND eliminado IS NULL").get(id) as { tema: string; estado: string } | undefined;
      if (!v) throw new ErrorDatos(`El video #${id} ya no existe.`, 404);
      const nombre = `«${v.tema}»`;
      if (VIDEO_EN_CURSO[v.estado]) return { nombre, motivo: `está ${VIDEO_EN_CURSO[v.estado]}: cancélalo primero en Producción.` };
      const hilos = (db.prepare("SELECT DISTINCT hilo_id FROM tareas WHERE video_id = ?").all(id) as { hilo_id: number }[]).map((h) => h.hilo_id);
      if (db.prepare(`SELECT 1 FROM tareas WHERE video_id = ? AND estado IN (${marcas(TAREA_ACTIVA.length)}) LIMIT 1`).get(id, ...TAREA_ACTIVA)
        || hilos.some((h) => this.mensajeria.hiloOcupado(h))) {
        return { nombre, motivo: "tiene una tarea en curso: cancélalo primero en Producción." };
      }
      if (abiertas(db, { videoId: id }).length) return { nombre, motivo: "espera tu aprobación: cancélalo primero en Producción." };
      return { nombre, motivo: null };
    }
    if (clase === "hilos") {
      const h = db.prepare("SELECT titulo, video_id FROM tareas WHERE id = ? AND hilo_id = id AND eliminado IS NULL").get(id) as
        | { titulo: string | null; video_id: number | null } | undefined;
      if (!h) throw new ErrorDatos(`El hilo #${id} ya no existe.`, 404);
      const nombre = `Hilo #${id} «${corto(h.titulo, 60)}»`;
      if (h.video_id !== null) return { nombre, motivo: "es una etapa de un video: archívalo o bórralo con su video en Producción." };
      const tareas = (db.prepare("SELECT id FROM tareas WHERE hilo_id = ?").all(id) as { id: number }[]).map((t) => t.id);
      if (this.mensajeria.hiloOcupado(id)
        || db.prepare(`SELECT 1 FROM tareas WHERE hilo_id = ? AND estado IN (${marcas(TAREA_ACTIVA.length)}) LIMIT 1`).get(id, ...TAREA_ACTIVA)) {
        return { nombre, motivo: "sigue en marcha: cancélalo primero." };
      }
      if (abiertas(db).some((s) => s.tarea_id !== null && tareas.includes(s.tarea_id))) return { nombre, motivo: "espera tu aprobación: cancélalo primero." };
      return { nombre, motivo: null };
    }
    if (clase === "salidas") {
      const s = db.prepare(`SELECT s.titulo, t.estado AS tarea_estado, v.estado AS video_estado FROM salidas s
        LEFT JOIN tareas t ON t.id = s.tarea_id LEFT JOIN videos v ON v.id = s.video_id WHERE s.id = ? AND s.eliminado IS NULL`).get(id) as
        | { titulo: string; tarea_estado: string | null; video_estado: string | null } | undefined;
      if (!s) throw new ErrorDatos(`La salida #${id} ya no existe.`, 404);
      const nombre = `«${corto(s.titulo, 60)}»`;
      if (esperaAprobacion(db, id)) return { nombre, motivo: "espera tu aprobación: apruébala, recházala o cancela su video primero." };
      if (s.tarea_estado && TAREA_ACTIVA.includes(s.tarea_estado)) return { nombre, motivo: "es de una tarea en curso: cancélala primero." };
      if (para === "borrar" && s.video_estado && VIDEO_EN_CURSO[s.video_estado]) return { nombre, motivo: "es de un video en curso: cancela el video primero." };
      return { nombre, motivo: null };
    }
    const a = db.prepare("SELECT nombre FROM agentes WHERE id = ?").get(id) as { nombre: string } | undefined;
    if (!a) throw new ErrorDatos(`El agente #${id} no existe.`, 404);
    const nombre = `Chat con ${a.nombre}`;
    if (this.chatsEnCurso.has(id)) return { nombre, motivo: "tiene una pregunta esperando respuesta: espera a que termine." };
    return { nombre, motivo: null };
  }

  private exigirLibres(clase: Clase, ids: number[], para: "archivar" | "borrar") {
    const revisados = ids.map((id) => ({ id, ...this.revisar(clase, id, para) }));
    const bloqueados = revisados.filter((r) => r.motivo).map((r) => ({ id: r.id, nombre: r.nombre, motivo: r.motivo! }));
    if (bloqueados.length) {
      const verbo = para === "archivar" ? "archivar" : "borrar";
      throw new ErrorDatos(bloqueados.length === 1
        ? `No se puede ${verbo} ${bloqueados[0].nombre}: ${bloqueados[0].motivo}`
        : `No se puede ${verbo}: ${bloqueados.length} elementos están en curso. No se cambió nada.`, 409, bloqueados);
    }
    return revisados;
  }

  // ---------------------------------------------------------------- Archivar y restaurar

  archivar(clase: Clase, ids: number[]) {
    if (!ARCHIVABLES.includes(clase)) throw new ErrorDatos("Los chats no se archivan.", 400);
    this.exigirLibres(clase, ids, "archivar");
    const tabla = clase === "hilos" ? "tareas" : clase;
    const r = this.db.prepare(`UPDATE ${tabla} SET archivado = datetime('now') WHERE id IN (${marcas(ids.length)}) AND eliminado IS NULL AND archivado IS NULL`).run(...ids);
    return { ok: true, archivados: Number(r.changes) };
  }

  restaurar(clase: Clase, ids: number[]) {
    if (!ARCHIVABLES.includes(clase)) throw new ErrorDatos("Los chats no se archivan.", 400);
    const tabla = clase === "hilos" ? "tareas" : clase;
    const r = this.db.prepare(`UPDATE ${tabla} SET archivado = NULL WHERE id IN (${marcas(ids.length)}) AND eliminado IS NULL AND archivado IS NOT NULL`).run(...ids);
    return { ok: true, restaurados: Number(r.changes) };
  }

  // ---------------------------------------------------------------- Borrar

  /** Qué se borraría (sin borrar nada): conteos y lo que está en curso. */
  previa(clase: Clase, ids: number[]) {
    const revisados = ids.map((id) => ({ id, ...this.revisar(clase, id, "borrar") }));
    const alcance = this.alcance(clase, ids);
    return {
      conteo: this.contar(alcance),
      archivos: this.archivosDelAlcance(alcance).length,
      nombres: revisados.map((r) => r.nombre),
      bloqueados: revisados.filter((r) => r.motivo).map((r) => ({ id: r.id, nombre: r.nombre, motivo: r.motivo! })),
    };
  }

  borrar(clase: Clase, ids: number[], o: { confirmar: boolean; borrarArchivos?: boolean }) {
    if (!o.confirmar) throw new ErrorDatos("Confirma que quieres borrar definitivamente.", 400);
    const revisados = this.exigirLibres(clase, ids, "borrar");
    const alcance = this.alcance(clase, ids);
    const conteo = this.contar(alcance);
    const archivos = o.borrarArchivos ? this.archivosDelAlcance(alcance) : [];
    this.enTransaccion(() => {
      this.purgar(alcance);
      this.anotar(clase, ids.length, { ...conteo, archivos: archivos.length, nombres: revisados.map((r) => r.nombre).slice(0, 30) });
    });
    if (clase !== "chats") this.mensajeria.olvidar([...new Set(alcance.tareas)]);
    return { ok: true, conteo, archivos: this.borrarDelDisco(archivos) };
  }

  // ---------------------------------------------------------------- Reiniciar datos de prueba

  /** Lo que borraría «Reiniciar datos de prueba», lo que conserva y lo que lo impide. */
  resumenReinicio() {
    const n = (sql: string) => (this.db.prepare(sql).get() as { n: number }).n;
    return {
      borra: {
        videos: n("SELECT COUNT(*) AS n FROM videos WHERE eliminado IS NULL"),
        hilos: n("SELECT COUNT(*) AS n FROM tareas WHERE id = hilo_id AND eliminado IS NULL"),
        tareas: n("SELECT COUNT(*) AS n FROM tareas WHERE eliminado IS NULL"),
        mensajes: n("SELECT COUNT(*) AS n FROM mensajes"),
        chats: n("SELECT COUNT(*) AS n FROM chats WHERE eliminado IS NULL"),
        salidas: n("SELECT COUNT(*) AS n FROM salidas WHERE eliminado IS NULL"),
      },
      conserva: {
        agentes: n("SELECT COUNT(*) AS n FROM agentes"),
        conectores: n("SELECT COUNT(*) AS n FROM conectores"),
        permisos: n("SELECT COUNT(*) AS n FROM permisos"),
        gastos: n("SELECT COUNT(*) AS n FROM gastos"),
        aprobaciones: n("SELECT COUNT(*) AS n FROM aprobaciones"),
        ajustes: n("SELECT COUNT(*) AS n FROM ajustes"),
      },
      motivos: this.motivosReinicio(),
    };
  }

  private motivosReinicio() {
    const db = this.db;
    const m: string[] = [];
    const videos = db.prepare(`SELECT COUNT(*) AS n FROM videos WHERE eliminado IS NULL AND estado IN (${marcas(Object.keys(VIDEO_EN_CURSO).length)})`)
      .get(...Object.keys(VIDEO_EN_CURSO)) as { n: number };
    if (videos.n) m.push(`${videos.n} video(s) en curso o esperando aprobación: cancélalos en Producción.`);
    const tareas = db.prepare(`SELECT COUNT(*) AS n FROM tareas WHERE eliminado IS NULL AND estado IN (${marcas(TAREA_ACTIVA.length)})`).get(...TAREA_ACTIVA) as { n: number };
    if (tareas.n || this.mensajeria.ocupada()) m.push("Hay tareas en marcha: cancélalas o pulsa «Parar todo».");
    const ab = abiertas(db).length;
    if (ab) m.push(`${ab} aprobación(es) esperan tu decisión: decide o cancela primero.`);
    if (this.chatsEnCurso.size) m.push("Hay una pregunta de chat esperando respuesta.");
    const pesadas = this.conectores?.cola.listar().filter((t) => t.estado === "en_curso" || t.estado === "en_espera").length ?? 0;
    if (pesadas) m.push(`${pesadas} tarea(s) de conectores en la cola: cancélalas en Conectores.`);
    return m;
  }

  /** Borra videos, hilos, mensajes, chats y salidas. Conserva agentes, ajustes, conectores, permisos, gastos y aprobaciones. */
  reiniciar(confirmacion: string) {
    if (confirmacion !== "BORRAR") throw new ErrorDatos("Escribe BORRAR (en mayúsculas) para confirmar.", 400);
    const motivos = this.motivosReinicio();
    if (motivos.length) throw new ErrorDatos(`No se puede reiniciar: ${motivos.join(" ")}`, 409);
    const ids = (sql: string) => (this.db.prepare(sql).all() as { id: number }[]).map((f) => f.id);
    const alcance: Alcance = {
      videos: ids("SELECT id FROM videos"), tareas: ids("SELECT id FROM tareas"), salidas: ids("SELECT id FROM salidas"),
      chats: ids("SELECT id FROM chats"), todosLosMensajes: true,
    };
    const conteo = this.resumenReinicio().borra;
    this.enTransaccion(() => {
      this.purgar(alcance);
      this.anotar("reinicio", conteo.videos + conteo.hilos + conteo.mensajes + conteo.chats + conteo.salidas, conteo);
    });
    this.mensajeria.olvidar("todos");
    return { ok: true, conteo };
  }

  registro() {
    return this.db.prepare("SELECT id, fecha, que, cantidad, detalle FROM borrados ORDER BY id DESC LIMIT 100").all();
  }

  /** Agentes con chat (para elegir varios y borrar sus conversaciones). */
  chatsPorAgente() {
    return this.db.prepare(`SELECT a.id, a.nombre, a.cargo, COUNT(c.id) AS mensajes, MAX(c.fecha) AS ultimo
      FROM agentes a JOIN chats c ON c.agente_id = a.id AND c.eliminado IS NULL GROUP BY a.id ORDER BY a.nombre`).all();
  }

  // ---------------------------------------------------------------- Interno

  /** Todo lo que cae con lo elegido: un video arrastra sus hilos, tareas, mensajes y salidas. */
  private alcance(clase: Clase, ids: number[]): Alcance {
    const db = this.db;
    const col = (sql: string, args: number[]) => args.length ? (db.prepare(sql.replace("(?)", `(${marcas(args.length)})`)).all(...args) as { id: number }[]).map((f) => f.id) : [];
    if (clase === "chats") return { videos: [], tareas: [], salidas: [], chats: col("SELECT id FROM chats WHERE agente_id IN (?)", ids) };
    if (clase === "salidas") return { videos: [], tareas: [], salidas: ids, chats: [] };
    const tareas = clase === "videos" ? col("SELECT id FROM tareas WHERE video_id IN (?)", ids) : col("SELECT id FROM tareas WHERE hilo_id IN (?)", ids);
    const salidas = [...new Set([
      ...(clase === "videos" ? col("SELECT id FROM salidas WHERE video_id IN (?)", ids) : []),
      ...col("SELECT id FROM salidas WHERE tarea_id IN (?)", tareas),
    ])];
    return { videos: clase === "videos" ? ids : [], tareas, salidas, chats: [] };
  }

  private contar(a: Alcance): Conteo {
    const db = this.db;
    const n = (tabla: string, ids: number[], extra = "") => ids.length
      ? (db.prepare(`SELECT COUNT(*) AS n FROM ${tabla} WHERE id IN (${marcas(ids.length)}) AND eliminado IS NULL ${extra}`).get(...ids) as { n: number }).n : 0;
    const mensajes = a.tareas.length
      ? (db.prepare(`SELECT COUNT(*) AS n FROM mensajes WHERE tarea_id IN (${marcas(a.tareas.length)})`).get(...a.tareas) as { n: number }).n : 0;
    return {
      videos: n("videos", a.videos), hilos: n("tareas", a.tareas, "AND id = hilo_id"), tareas: n("tareas", a.tareas),
      mensajes, salidas: n("salidas", a.salidas), chats: n("chats", a.chats),
    };
  }

  private archivosDelAlcance(a: Alcance) {
    if (!a.salidas.length) return [];
    const filas = this.db.prepare(`SELECT ruta_descarga, ruta_medio FROM salidas WHERE id IN (${marcas(a.salidas.length)})`).all(...a.salidas) as
      { ruta_descarga: string | null; ruta_medio: string | null }[];
    return [...new Set(filas.flatMap((f) => archivosDe(this.db, f)))];
  }

  private borrarDelDisco(archivos: string[]) {
    const borrados: string[] = [];
    for (const r of archivos) {
      try { rmSync(r, { force: true }); borrados.push(r); } catch { /* Si no se puede, se queda; el registro ya dice cuántos se pidieron. */ }
    }
    return borrados;
  }

  /**
   * Borra el alcance. Lo que gastos o aprobaciones aún referencian no se borra: se vacía y queda «eliminado».
   * Orden: mensajes → salidas → tareas → videos → chats (de hijos a padres, para no romper referencias).
   */
  private purgar(a: Alcance) {
    const db = this.db;
    const lista = (ids: number[]) => marcas(ids.length);
    const ids = (sql: string, args: number[]) => new Set((db.prepare(sql).all(...args) as { id: number | null }[]).map((f) => f.id).filter((x): x is number => x !== null));
    const dividir = (todos: number[], quedan: Set<number>) => ({ borrar: todos.filter((x) => !quedan.has(x)), vaciar: todos.filter((x) => quedan.has(x)) });

    // 1. Mensajes de las tareas borradas (y avisos sueltos de sus salidas).
    if (a.todosLosMensajes) db.exec("DELETE FROM mensajes");
    else {
      if (a.tareas.length) db.prepare(`DELETE FROM mensajes WHERE tarea_id IN (${lista(a.tareas)})`).run(...a.tareas);
      if (a.salidas.length) db.prepare(`DELETE FROM mensajes WHERE tarea_id IS NULL AND salida_id IN (${lista(a.salidas)})`).run(...a.salidas);
    }

    // 2. Salidas: quedan vacías si una aprobación o un mensaje de otro hilo las referencia.
    if (a.salidas.length) {
      const L = lista(a.salidas);
      const quedan = ids(`SELECT salida_id AS id FROM aprobaciones WHERE salida_id IN (${L}) UNION SELECT salida_id FROM mensajes WHERE salida_id IN (${L})`, [...a.salidas, ...a.salidas]);
      const { borrar, vaciar } = dividir(a.salidas, quedan);
      if (borrar.length) db.prepare(`DELETE FROM salidas WHERE id IN (${lista(borrar)})`).run(...borrar);
      if (vaciar.length) {
        db.prepare(`UPDATE salidas SET titulo = 'Salida eliminada', contenido = NULL, ruta_medio = NULL, ruta_descarga = NULL, archivado = NULL,
          eliminado = COALESCE(eliminado, datetime('now')) WHERE id IN (${lista(vaciar)})`).run(...vaciar);
      }
    }

    // 3. Tareas: quedan vacías si un gasto, una aprobación o una salida que quedó las referencia (y con ellas su raíz).
    if (a.tareas.length) {
      const L = lista(a.tareas);
      const quedan = ids(`SELECT tarea_id AS id FROM gastos WHERE tarea_id IN (${L})
        UNION SELECT tarea_id FROM aprobaciones WHERE tarea_id IN (${L})
        UNION SELECT tarea_id FROM salidas WHERE tarea_id IN (${L})
        UNION SELECT tarea_id FROM mensajes WHERE tarea_id IN (${L})`, [...a.tareas, ...a.tareas, ...a.tareas, ...a.tareas]);
      if (quedan.size) for (const r of ids(`SELECT hilo_id AS id FROM tareas WHERE id IN (${lista([...quedan])})`, [...quedan])) quedan.add(r);
      const { borrar, vaciar } = dividir(a.tareas, quedan);
      if (borrar.length) db.prepare(`DELETE FROM tareas WHERE id IN (${lista(borrar)})`).run(...borrar);
      if (vaciar.length) {
        db.prepare(`UPDATE tareas SET titulo = NULL, archivado = NULL, eliminado = COALESCE(eliminado, datetime('now'))
          WHERE id IN (${lista(vaciar)})`).run(...vaciar);
      }
    }

    // 4. Videos: quedan (con su tema, para el Historial: «video eliminado») si gastos, aprobaciones o restos los referencian.
    if (a.videos.length) {
      const L = lista(a.videos);
      const quedan = ids(`SELECT video_id AS id FROM gastos WHERE video_id IN (${L})
        UNION SELECT video_id FROM aprobaciones WHERE video_id IN (${L})
        UNION SELECT video_id FROM tareas WHERE video_id IN (${L})
        UNION SELECT video_id FROM salidas WHERE video_id IN (${L})`, [...a.videos, ...a.videos, ...a.videos, ...a.videos]);
      const { borrar, vaciar } = dividir(a.videos, quedan);
      if (borrar.length) db.prepare(`DELETE FROM videos WHERE id IN (${lista(borrar)})`).run(...borrar);
      if (vaciar.length) {
        db.prepare(`UPDATE videos SET archivado = NULL, eliminado = COALESCE(eliminado, datetime('now')) WHERE id IN (${lista(vaciar)})`).run(...vaciar);
      }
    }

    // 5. Chats: el mensaje que tiene un gasto queda vacío; el resto se borra.
    if (a.chats.length) {
      const L = lista(a.chats);
      const quedan = ids(`SELECT chat_id AS id FROM gastos WHERE chat_id IN (${L})`, a.chats);
      const { borrar, vaciar } = dividir(a.chats, quedan);
      if (borrar.length) db.prepare(`DELETE FROM chats WHERE id IN (${lista(borrar)})`).run(...borrar);
      if (vaciar.length) {
        db.prepare(`UPDATE chats SET contenido = '', eliminado = COALESCE(eliminado, datetime('now')) WHERE id IN (${lista(vaciar)})`).run(...vaciar);
      }
    }
  }

  private anotar(que: Clase | "reinicio", cantidad: number, detalle: unknown) {
    this.db.prepare("INSERT INTO borrados (que, cantidad, detalle) VALUES (?, ?, ?)").run(que, cantidad, JSON.stringify(detalle));
  }

  private enTransaccion(f: () => void) {
    this.db.exec("BEGIN");
    try { f(); this.db.exec("COMMIT"); } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
}

export const nombreClase = (c: Clase) => NOMBRE_CLASE[c];
