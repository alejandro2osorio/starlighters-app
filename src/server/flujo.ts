import type { DatabaseSync } from "node:sqlite";
import { leerAjustes } from "./ajustes.js";
import { leerAgente } from "./agentes.js";
import {
  abiertas, crearSolicitud, devolucionesDeEtapa, ErrorAprobacion, estadoSolicitud, etapaAprobada, etapaDe, ETAPAS,
  leerSolicitud, MAX_DEVOLUCIONES_ETAPA, registrarDecision, type Solicitud,
} from "./aprobaciones.js";
import type { Conectores } from "./conectores/registro.js";
import { gastoDelMes, gastoDelVideo, usd } from "./gastos.js";
import { ErrorDetenido } from "./llm/proveedor.js";
import { avisoBandeja, directorDe, MAX_DEVOLUCIONES, type FilaTarea, type Mensajeria } from "./mensajeria.js";

/**
 * Flujo de un video (1E): cinco etapas, cada una con su punto de aprobación del dueño.
 * - Una etapa es un hilo de Andrés ligado al video. Al entregarla, queda «esperando aprobación».
 * - Una etapa no arranca si la anterior no está aprobada. Solo el dueño decide; la app nunca aprueba sola.
 * - Aprobar arranca la etapa siguiente. Aprobar la publicación no publica nada: YouTube sigue desactivado.
 */

/** Quién decide. Las rutas del dueño pasan DUEÑO_DECIDE; nada del lado de los agentes llega aquí. */
export type Decisor = { tipo: "dueño" } | { tipo: "agente"; id: number };
export const DUEÑO_DECIDE: Decisor = { tipo: "dueño" };
export type Accion = "aprobar" | "rechazar" | "pausar" | "reanudar";

interface FilaVideo { id: number; canal_id: number; tema: string; etapa_actual: string; estado: string; costo_acumulado: number }

const ESTADOS_FINALES = ["cancelado", "publicacion_aprobada"];

function ordenDeEtapa(db: DatabaseSync, v: FilaVideo, canal: string, etapa: string) {
  const aj = leerAjustes(db);
  const n = ETAPAS.findIndex((e) => e.clave === etapa) + 1;
  const cierre = `Cuando lo tengas, entrégamelo como «resultado» para "dueño", con el texto completo en «texto_largo» y un
resumen de 5 líneas en «contenido». Ese resultado es lo que yo apruebo o rechazo: tú no apruebas nada ni sigues a la etapa siguiente.
Si algo te impide terminar, no me entregues un «resultado»: hazme una «pregunta» con el bloqueo y las opciones.
Nadie del equipo puede activar ni autorizar herramientas: eso solo lo hago yo en Conectores.`;
  const cuerpo: Record<string, string> = {
    plan: `Arma tú mismo el plan de las 5 etapas (plan, investigación y guion, voz y diseño, edición y revisión legal,
publicación) con el costo estimado de cada una. En esta etapa no repartas órdenes. Datos: tope mensual ${usd(Number(aj.tope_mensual_usd))},
gastado este mes ${usd(gastoDelMes(db))}. FFmpeg, Piper y Whisper son locales y cuestan 0; el motor Claude cobra por tokens.`,
    guion: `El plan aprobado va adjunto. Encarga la ficha de datos a la investigación (cada dato marcado como verificado,
no verificado o leyenda) y después el guion al guionista, a partir de esa ficha. Si hay revisión legal (Saul) activa, que revise el guion.
La búsqueda web todavía no está conectada: la ficha se hace con lo que el equipo ya sabe, marcando como no verificado o leyenda
lo que no tenga fuente, y eso basta para esta etapa (no la devuelvas por falta de fuentes). El guion cuenta la historia como leyenda.
Lo que yo apruebo es el guion completo.`,
    voz: `El guion aprobado va adjunto. Encarga a Voz la muestra de 20 a 30 s con la voz fija del canal. Los conectores de voz
todavía no están disponibles para los agentes: por ahora entrega el fragmento elegido para la muestra y la voz propuesta.`,
    video: `El material aprobado va adjunto. Encarga a Edición el borrador del video y a Saul la revisión legal del material final.
Los conectores de video todavía no están disponibles para los agentes: por ahora entrega el plan de montaje y la revisión legal.`,
    publicacion: `El video final aprobado va adjunto. Encarga a SEO y publicación 2 o 3 títulos, la descripción, las etiquetas, los
capítulos y el aviso de contenido sintético. No publiques nada: la subida (como privado) solo ocurre si yo la apruebo.`,
  };
  return `Video «${v.tema}» del canal «${canal}». Etapa ${n} de 5: ${etapaDe(etapa)!.nombre}.
${cuerpo[etapa].replace(/\n/g, " ")}
${cierre.replace(/\n/g, " ")}`;
}

export class Flujo {
  constructor(private db: DatabaseSync, private mensajeria: Mensajeria, private conectores: Conectores) {
    mensajeria.alEntregarEtapa = (e) => this.entregaDeEtapa(e);
  }

  // ---------- Videos ----------

  /** Nuevo video: se crea y arranca la etapa 1 (plan). */
  nuevoVideo(tema: string, canal: string) {
    this.exigirEnMarcha();
    if (!directorDe(this.db)) throw new ErrorAprobacion("No hay un Andrés (Director General) activo. Actívalo en Agentes.");
    let c = this.db.prepare("SELECT id FROM canales WHERE nombre = ?").get(canal) as { id: number } | undefined;
    c ??= { id: Number(this.db.prepare("INSERT INTO canales (nombre) VALUES (?)").run(canal).lastInsertRowid) };
    const id = Number(this.db.prepare("INSERT INTO videos (canal_id, tema, etapa_actual, estado) VALUES (?, ?, 'plan', 'en_curso')")
      .run(c.id, tema).lastInsertRowid);
    const hilo = this.arrancarEtapa(id, "plan");
    return { video: id, hilo };
  }

  /**
   * Arranca una etapa. Es la única forma de que una etapa empiece, y exige que la anterior
   * esté aprobada por el dueño: no se puede saltar un punto de aprobación.
   */
  arrancarEtapa(videoId: number, etapa: string) {
    this.exigirEnMarcha();
    const v = this.video(videoId);
    const i = ETAPAS.findIndex((e) => e.clave === etapa);
    if (i < 0) throw new ErrorAprobacion("Etapa desconocida.", 400);
    if (ESTADOS_FINALES.includes(v.estado)) throw new ErrorAprobacion("Este video ya está cerrado.");
    if (i > 0 && !etapaAprobada(this.db, videoId, ETAPAS[i - 1].clave)) {
      throw new ErrorAprobacion(`No se puede arrancar «${ETAPAS[i].nombre}» sin que apruebes antes «${ETAPAS[i - 1].punto}».`);
    }
    if (etapaAprobada(this.db, videoId, etapa)) throw new ErrorAprobacion(`«${ETAPAS[i].nombre}» ya está aprobada.`);
    if (this.hiloAbierto(videoId, etapa)) throw new ErrorAprobacion(`«${ETAPAS[i].nombre}» ya está en marcha o esperando tu decisión.`);
    const canal = (this.db.prepare("SELECT nombre FROM canales WHERE id = ?").get(v.canal_id) as { nombre: string }).nombre;
    const hilo = this.mensajeria.ordenarEtapa({
      videoId, etapa, titulo: `${ETAPAS[i].nombre} · ${v.tema}`,
      contenido: ordenDeEtapa(this.db, v, canal, etapa),
      salidaId: i > 0 ? this.salidaAprobada(videoId, ETAPAS[i - 1].clave) : null,
    });
    this.db.prepare("UPDATE videos SET etapa_actual = ?, estado = 'en_curso' WHERE id = ?").run(etapa, videoId);
    return hilo;
  }

  /** Tras Parar todo o un freno: vuelve a pedir la aprobación cancelada (sin costo) o rearranca la etapa actual. */
  retomar(videoId: number) {
    this.exigirEnMarcha();
    const v = this.video(videoId);
    if (ESTADOS_FINALES.includes(v.estado)) throw new ErrorAprobacion("Este video ya está cerrado.");
    if (abiertas(this.db, { videoId }).length) throw new ErrorAprobacion("Este video ya espera tu decisión en Aprobaciones.");
    if (this.hiloAbierto(videoId, v.etapa_actual)) throw new ErrorAprobacion("Este video ya está trabajando.");
    const ultima = this.db.prepare(`SELECT * FROM aprobaciones WHERE solicitud_id IS NULL AND tipo = 'punto' AND video_id = ? AND punto = ?
      ORDER BY id DESC LIMIT 1`).get(videoId, v.etapa_actual) as Solicitud | undefined;
    const salida = ultima?.salida_id
      ? this.db.prepare("SELECT estado FROM salidas WHERE id = ?").get(ultima.salida_id) as { estado: string } | undefined : undefined;
    if (ultima && estadoSolicitud(this.db, ultima.id) === "cancelada" && salida && salida.estado !== "descartada") {
      const e = etapaDe(v.etapa_actual)!;
      const id = crearSolicitud(this.db, {
        tipo: "punto", punto: e.clave, salidaId: ultima.salida_id, videoId, tareaId: ultima.tarea_id, agenteId: ultima.agente_id,
        aviso: `Vuelve a esperar tu aprobación: ${e.punto} del video «${v.tema}» (se retomó tras detenerse).`,
      });
      return { aprobacion: id };
    }
    return { hilo: this.arrancarEtapa(videoId, v.etapa_actual) };
  }

  cancelarVideo(videoId: number) {
    const v = this.video(videoId);
    if (v.estado === "cancelado") throw new ErrorAprobacion("Ya está cancelado.");
    for (const s of abiertas(this.db, { videoId })) {
      registrarDecision(this.db, s, "cancelada", "Video cancelado por el dueño", `Cancelada la aprobación «${this.nombrePunto(s)}»: cancelaste el video «${v.tema}».`);
    }
    const hilos = this.db.prepare("SELECT id FROM tareas WHERE video_id = ? AND id = hilo_id AND estado IN ('en_curso','esperando_aprobacion','pendiente','devuelta')")
      .all(videoId) as { id: number }[];
    for (const h of hilos) {
      this.mensajeria.cerrarHilo(h.id);
      this.db.prepare("UPDATE tareas SET estado = 'bloqueada', actualizado = datetime('now') WHERE id = ?").run(h.id);
    }
    this.db.prepare("UPDATE tareas SET estado = 'bloqueada', actualizado = datetime('now') WHERE video_id = ? AND estado = 'esperando_aprobacion'").run(videoId);
    this.db.prepare("UPDATE videos SET estado = 'cancelado' WHERE id = ?").run(videoId);
    return { ok: true };
  }

  /**
   * Gestión de datos: cancela un hilo suelto (una orden, no una etapa de video). Sus turnos se quitan,
   * sus tareas abiertas quedan bloqueadas y sus aprobaciones pendientes se cancelan. Lo generado se conserva.
   */
  cancelarHilo(hilo: number) {
    const raiz = this.db.prepare("SELECT id, video_id, estado FROM tareas WHERE id = ? AND hilo_id = id AND eliminado IS NULL").get(hilo) as
      | { id: number; video_id: number | null; estado: string } | undefined;
    if (!raiz) throw new ErrorAprobacion("Hilo no encontrado.", 404);
    if (raiz.video_id !== null) throw new ErrorAprobacion("Este hilo es una etapa de un video: cancela el video en Producción.");
    const tareas = (this.db.prepare("SELECT id FROM tareas WHERE hilo_id = ?").all(hilo) as { id: number }[]).map((t) => t.id);
    for (const s of abiertas(this.db).filter((x) => x.tarea_id !== null && tareas.includes(x.tarea_id))) {
      registrarDecision(this.db, s, "cancelada", "Hilo cancelado por el dueño", `Cancelada la aprobación «${this.nombrePunto(s)}»: cancelaste el hilo #${hilo}.`);
    }
    this.mensajeria.cerrarHilo(hilo);
    this.db.prepare(`UPDATE tareas SET estado = 'bloqueada', actualizado = datetime('now')
      WHERE hilo_id = ? AND estado IN ('pendiente','en_curso','devuelta','esperando_aprobacion')`).run(hilo);
    return { ok: true };
  }

  /** Parar todo: detiene la mensajería y cancela también lo que esperaba aprobación, con aviso en la Bandeja. */
  parar() {
    const r = this.mensajeria.parar();
    const pendientes = abiertas(this.db);
    for (const s of pendientes) {
      registrarDecision(this.db, s, "cancelada", "Parar todo",
        `Parar todo canceló la aprobación pendiente «${this.nombrePunto(s)}». Lo generado se conserva; usa Retomar en Producción.`);
      if (s.tarea_id !== null) {
        this.db.prepare("UPDATE tareas SET estado = 'bloqueada', actualizado = datetime('now') WHERE id = ? AND estado = 'esperando_aprobacion'").run(s.tarea_id);
      }
    }
    this.db.exec("UPDATE tareas SET estado = 'bloqueada', actualizado = datetime('now') WHERE estado = 'esperando_aprobacion'");
    this.db.exec("UPDATE videos SET estado = 'detenido' WHERE estado IN ('en_curso','esperando_aprobacion','pausado')");
    return { ...r, aprobaciones: pendientes.length };
  }

  // ---------- Decisiones del dueño ----------

  /** Aprobar, rechazar con comentario, pausar o reanudar. Solo el dueño; ningún agente puede decidir. */
  decidir(id: number, accion: Accion, nota: string | null, por: Decisor) {
    if (por.tipo !== "dueño") {
      throw new ErrorAprobacion("Solo el dueño aprueba, rechaza o pausa. Ningún agente puede aprobarse a sí mismo ni a otro.", 403);
    }
    const s = leerSolicitud(this.db, id);
    const estado = estadoSolicitud(this.db, id);
    const abierta = estado === "pendiente" || estado === "reanudada";
    if (accion === "reanudar" ? estado !== "pausada" : !(abierta || estado === "pausada")) {
      throw new ErrorAprobacion(`Esta aprobación ya está ${estado}.`);
    }
    if (accion === "pausar" && !abierta) throw new ErrorAprobacion("Ya está pausada.");
    const nombre = this.nombrePunto(s);
    const tema = s.video_id !== null ? this.video(s.video_id).tema : null;
    const deVideo = tema ? ` del video «${tema}»` : "";

    if (accion === "pausar") {
      registrarDecision(this.db, s, "pausada", nota, `Pausaste «${nombre}»${deVideo}. Sigue esperando tu decisión.`);
      if (s.video_id !== null) this.db.prepare("UPDATE videos SET estado = 'pausado' WHERE id = ?").run(s.video_id);
      return { ok: true, estado: "pausada" };
    }
    if (accion === "reanudar") {
      registrarDecision(this.db, s, "reanudada", nota, `Reanudaste «${nombre}»${deVideo}: vuelve a esperar tu decisión.`);
      if (s.video_id !== null) this.db.prepare("UPDATE videos SET estado = 'esperando_aprobacion' WHERE id = ?").run(s.video_id);
      return { ok: true, estado: "reanudada" };
    }
    this.exigirEnMarcha();
    return accion === "aprobar" ? this.aprobar(s, nota, nombre, deVideo) : this.rechazar(s, nota, nombre, deVideo);
  }

  private aprobar(s: Solicitud, nota: string | null, nombre: string, deVideo: string) {
    registrarDecision(this.db, s, "aprobada", nota, `Aprobaste «${nombre}»${deVideo}.`);
    if (s.salida_id !== null) this.db.prepare("UPDATE salidas SET estado = 'aprobada' WHERE id = ? AND estado = 'borrador'").run(s.salida_id);

    if (s.tipo === "conector") {
      if (s.tarea_id !== null) this.db.prepare("UPDATE tareas SET estado = 'en_curso', actualizado = datetime('now') WHERE id = ?").run(s.tarea_id);
      try {
        const t = this.conectores.ejecutarAprobado(s);
        return { ok: true, estado: "aprobada", cola: t.id };
      } catch (e) {
        if (s.tarea_id !== null) this.db.prepare("UPDATE tareas SET estado = 'bloqueada' WHERE id = ?").run(s.tarea_id);
        avisoBandeja(this.db, { tareaId: s.tarea_id, clave: "error", texto: `Aprobado, pero no se pudo usar el conector: ${(e as Error).message}` });
        return { ok: true, estado: "aprobada", error: (e as Error).message };
      }
    }

    // Punto del flujo: la etapa queda hecha y arranca la siguiente.
    const videoId = s.video_id!;
    if (s.tarea_id !== null) this.db.prepare("UPDATE tareas SET estado = 'hecha', actualizado = datetime('now') WHERE id = ?").run(s.tarea_id);
    this.db.prepare("UPDATE videos SET costo_acumulado = ? WHERE id = ?").run(gastoDelVideo(this.db, videoId), videoId);
    const i = ETAPAS.findIndex((e) => e.clave === s.punto);
    const siguiente = ETAPAS[i + 1];
    if (!siguiente) {
      // Publicación: NUNCA automática. Esta fase solo deja el punto listo; el conector de YouTube sigue desactivado.
      this.db.prepare("UPDATE videos SET estado = 'publicacion_aprobada' WHERE id = ?").run(videoId);
      avisoBandeja(this.db, {
        tareaId: s.tarea_id, clave: "publicacion",
        texto: "Publicación aprobada, pero no se subió nada: el conector de YouTube está desactivado. La subida como privado llega en la fase 2 y también pedirá tu aprobación.",
      });
      return { ok: true, estado: "aprobada", publicado: false };
    }
    try {
      const hilo = this.arrancarEtapa(videoId, siguiente.clave);
      return { ok: true, estado: "aprobada", siguiente: siguiente.clave, hilo };
    } catch (e) {
      this.db.prepare("UPDATE videos SET etapa_actual = ?, estado = 'detenido' WHERE id = ?").run(siguiente.clave, videoId);
      avisoBandeja(this.db, { tareaId: s.tarea_id, clave: "error", texto: `Aprobado, pero «${siguiente.nombre}» no pudo arrancar: ${(e as Error).message} Usa Retomar en Producción.` });
      return { ok: true, estado: "aprobada", error: (e as Error).message };
    }
  }

  /** Rechazar con comentario: vuelve al agente que hizo la salida como devolución, con tope por etapa. */
  private rechazar(s: Solicitud, nota: string | null, nombre: string, deVideo: string) {
    const comentario = (nota ?? "").trim();
    if (!comentario) throw new ErrorAprobacion("Escribe el comentario: qué hay que cambiar.", 400);
    const tarea = s.tarea_id !== null ? this.mensajeria.tarea(s.tarea_id) : null;

    // ¿A quién vuelve? Al autor de la salida, dentro del mismo hilo; si no, a quien pidió la aprobación.
    let destino: { tareaId: number; agenteId: number } | null = null;
    if (tarea) {
      const salida = s.salida_id !== null
        ? this.db.prepare("SELECT tarea_id, agente_id FROM salidas WHERE id = ?").get(s.salida_id) as { tarea_id: number | null; agente_id: number | null } | undefined
        : undefined;
      const tSalida = salida?.tarea_id != null ? this.mensajeria.tarea(salida.tarea_id) : null;
      destino = tSalida && tSalida.hilo_id === tarea.hilo_id && salida?.agente_id != null
        ? { tareaId: tSalida.id, agenteId: salida.agente_id }
        : s.agente_id !== null ? { tareaId: tarea.id, agenteId: s.agente_id } : null;
    }

    if (s.tipo === "punto") {
      const hechas = devolucionesDeEtapa(this.db, s.video_id!, s.punto!);
      if (hechas >= MAX_DEVOLUCIONES_ETAPA) {
        throw new ErrorAprobacion(`Ya devolviste «${nombre}» ${MAX_DEVOLUCIONES_ETAPA} veces (el máximo por etapa). Apruébala, páusala o cancela el video.`);
      }
    } else if (tarea && tarea.intentos >= MAX_DEVOLUCIONES) {
      throw new ErrorAprobacion(`Esta tarea ya se devolvió ${MAX_DEVOLUCIONES} veces (el máximo). Apruébala, páusala o cancélala.`);
    }
    if (destino) {
      const a = leerAgente(this.db, destino.agenteId);
      if (!a?.activo) throw new ErrorAprobacion(`${a?.nombre ?? "El agente"} está desactivado; actívalo antes de devolverle el trabajo.`);
    }

    const quien = destino ? leerAgente(this.db, destino.agenteId)!.nombre : null;
    registrarDecision(this.db, s, "devuelta", comentario,
      `Rechazaste «${nombre}»${deVideo}${quien ? `; vuelve a ${quien} con tu comentario` : ""}: ${comentario}`);
    if (s.video_id !== null) this.db.prepare("UPDATE videos SET estado = 'en_curso' WHERE id = ?").run(s.video_id);
    if (destino && tarea) {
      this.mensajeria.devolver({ hilo: tarea.hilo_id, tareaId: destino.tareaId, agenteId: destino.agenteId, comentario });
    } else if (tarea) {
      this.db.prepare("UPDATE tareas SET estado = 'devuelta', actualizado = datetime('now') WHERE id = ?").run(tarea.id);
    }
    return { ok: true, estado: "devuelta", a: quien };
  }

  // ---------- La mensajería entrega una etapa ----------

  private entregaDeEtapa(e: { hilo: FilaTarea; salidaId: number; agenteId: number }) {
    const v = this.video(e.hilo.video_id!);
    const etapa = etapaDe(e.hilo.etapa);
    if (!etapa) return;
    const pide = leerAgente(this.db, e.agenteId)?.nombre ?? "Andrés";
    crearSolicitud(this.db, {
      tipo: "punto", punto: etapa.clave, salidaId: e.salidaId, videoId: v.id, tareaId: e.hilo.id, agenteId: e.agenteId,
      aviso: `${pide} pide tu aprobación: «${etapa.punto}» del video «${v.tema}». El video espera hasta que decidas.`,
    });
  }

  // ---------- Consultas ----------

  /** Videos visibles: los activos o, con archivados = true, los archivados. Los eliminados nunca. */
  listarVideos(archivados = false) {
    const videos = this.db.prepare(`SELECT v.*, c.nombre AS canal FROM videos v JOIN canales c ON c.id = v.canal_id
      WHERE v.eliminado IS NULL AND v.archivado IS ${archivados ? "NOT NULL" : "NULL"} ORDER BY v.id DESC LIMIT ${archivados ? 300 : 100}`)
      .all() as unknown as (FilaVideo & { canal: string })[];
    return videos.map((v) => ({
      ...v,
      costo: gastoDelVideo(this.db, v.id),
      etapas: ETAPAS.map((e) => {
        if (etapaAprobada(this.db, v.id, e.clave)) return { clave: e.clave, nombre: e.nombre, estado: "aprobada" };
        const h = this.db.prepare("SELECT id, estado FROM tareas WHERE video_id = ? AND etapa = ? AND id = hilo_id ORDER BY id DESC LIMIT 1")
          .get(v.id, e.clave) as { id: number; estado: string } | undefined;
        return { clave: e.clave, nombre: e.nombre, estado: h?.estado ?? "pendiente", hilo: h?.id ?? null };
      }),
    }));
  }

  // ---------- Ayudas ----------

  private exigirEnMarcha() {
    if (leerAjustes(this.db).parado === "1") throw new ErrorDetenido("Todo está parado. Pulsa Reanudar en la barra superior.");
  }

  private video(id: number): FilaVideo {
    const v = this.db.prepare("SELECT * FROM videos WHERE id = ?").get(id) as FilaVideo | undefined;
    if (!v) throw new ErrorAprobacion("Video no encontrado.", 404);
    return v;
  }

  private hiloAbierto(videoId: number, etapa: string) {
    return !!this.db.prepare(`SELECT 1 FROM tareas WHERE video_id = ? AND etapa = ? AND id = hilo_id
      AND estado IN ('en_curso','esperando_aprobacion') LIMIT 1`).get(videoId, etapa);
  }

  private salidaAprobada(videoId: number, etapa: string) {
    const f = this.db.prepare(`SELECT s.salida_id FROM aprobaciones s JOIN aprobaciones d ON d.solicitud_id = s.id
      WHERE s.solicitud_id IS NULL AND s.tipo = 'punto' AND s.video_id = ? AND s.punto = ? AND d.decision = 'aprobada'
      ORDER BY d.id DESC LIMIT 1`).get(videoId, etapa) as { salida_id: number | null } | undefined;
    return f?.salida_id ?? null;
  }

  private nombrePunto(s: Solicitud) {
    return s.tipo === "punto" ? etapaDe(s.punto ?? "")?.punto ?? String(s.punto) : String(s.punto);
  }
}
