import Fastify, { type FastifyReply } from "fastify";
import fastifyStatic from "@fastify/static";
import { randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import { contarPendientes, leerSolicitud, listarSolicitudes } from "./aprobaciones.js";
import { DUEÑO_DECIDE, Flujo, type Accion } from "./flujo.js";
import { borrarArchivos, dentroDeSalidas, descargar, descartar, leerSalida, listarSalidas } from "./salidas.js";
import type { DatabaseSync } from "node:sqlite";
import {
  actualizarAgente, CAMPOS_EDITABLES, chatear, crearAgente, leerAgente, lineasDe, listarAgentes, validarAgente,
  type DatosAgente,
} from "./agentes.js";
import { guardarAjustes, leerAjustes, validarAjustes, type Ajustes } from "./ajustes.js";
import { CLAVE_ANTHROPIC, credencialesDelSistema, type Credenciales } from "./credenciales.js";
import { TABLAS } from "./esquema.js";
import { Conectores } from "./conectores/registro.js";
import { gastoDelMes } from "./gastos.js";
import { GestionDatos } from "./gestionDatos.js";
import { prepararImportacion, type Borrador } from "./importar.js";
import { ProveedorAnthropicApi } from "./llm/anthropicApi.js";
import { MODELOS } from "./llm/precios.js";
import { ErrorDetenido, ErrorMotor, type ProveedorLLM } from "./llm/proveedor.js";
import { ProveedorSesionClaude } from "./llm/sesionClaude.js";
import { DUEÑO, Mensajeria, SISTEMA, TIPOS_MENSAJE } from "./mensajeria.js";

export interface Dependencias {
  credenciales?: Credenciales;
  /** Permite a las pruebas sustituir el motor real. */
  crearMotor?: (modo: string, clave: string | null) => ProveedorLLM;
  /** Permite a las pruebas usar un catálogo de conectores falso. */
  conectores?: Conectores;
}

function motorReal(modo: string, clave: string | null): ProveedorLLM {
  if (modo === "sesion") return new ProveedorSesionClaude();
  if (!clave) throw new ErrorMotor("Falta la clave de API de Anthropic. Pégala en Ajustes.", 412);
  return new ProveedorAnthropicApi(clave);
}

export async function crearServidor(db: DatabaseSync, deps: Dependencias = {}) {
  const app = Fastify();
  const cred = deps.credenciales ?? credencialesDelSistema;
  const crearMotor = deps.crearMotor ?? motorReal;
  const motor = () => crearMotor(leerAjustes(db).modo_motor, cred.leer(CLAVE_ANTHROPIC));
  const conectores = deps.conectores ?? new Conectores(db);
  const mensajeria = new Mensajeria(db, motor);
  app.decorate("mensajeria", mensajeria);
  const flujo = new Flujo(db, mensajeria, conectores);
  app.decorate("flujo", flujo);
  app.decorate("conectores", conectores);
  const preparaciones = new Map<string, { creado: number; borradores: Borrador[] }>();
  /** Agentes con una pregunta de chat esperando al motor: su chat no se borra mientras tanto. */
  const chatsEnCurso = new Set<number>();
  const datos = new GestionDatos(db, mensajeria, chatsEnCurso, conectores);

  app.setErrorHandler((err: Error & { estado?: number; statusCode?: number; bloqueados?: unknown[] }, _req, reply) => {
    const estado = err.estado ?? err.statusCode ?? 500;
    if (estado >= 500 && !(err instanceof ErrorMotor)) console.error(err);
    reply.status(estado).send(err.bloqueados?.length ? { error: err.message, bloqueados: err.bloqueados } : { error: err.message });
  });
  const fallo = (reply: FastifyReply, estado: number, error: string) => reply.status(estado).send({ error });
  const idDe = (p: unknown) => Number((p as { id: string }).id);

  app.get("/api/salud", async () => {
    const filas = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
    const existentes = new Set(filas.map((f) => f.name));
    return { ok: true, tablas: TABLAS.filter((t) => existentes.has(t)).length };
  });

  // ---- Ajustes y motor ----
  app.get("/api/ajustes", async () => ({
    ...leerAjustes(db),
    clave_guardada: cred.leer(CLAVE_ANTHROPIC) !== null,
    modelos: Object.entries(MODELOS).map(([id, m]) => ({ id, ...m })),
  }));

  app.put("/api/ajustes", async (req, reply) => {
    const c = { ...((req.body ?? {}) as Partial<Ajustes>) };
    delete c.parado; // Solo con Parar todo y Reanudar.
    const error = validarAjustes(c);
    if (error) return fallo(reply, 400, error);
    guardarAjustes(db, c);
    return leerAjustes(db);
  });

  app.put("/api/ajustes/clave", async (req, reply) => {
    const clave = String((req.body as { clave?: unknown } | null)?.clave ?? "").trim();
    if (!clave || /\s/.test(clave)) return fallo(reply, 400, "Pega la clave completa, sin espacios.");
    cred.guardar(CLAVE_ANTHROPIC, clave);
    return { clave_guardada: true };
  });

  app.delete("/api/ajustes/clave", async () => {
    cred.borrar(CLAVE_ANTHROPIC);
    return { clave_guardada: false };
  });

  app.post("/api/motor/probar", async () => {
    try {
      const m = motor();
      return { motor: m.nombre, ...(await m.probar()) };
    } catch (e) {
      return { ok: false, detalle: (e as Error).message };
    }
  });

  // ---- Agentes ----
  app.get("/api/agentes", async () => listarAgentes(db));

  app.get("/api/agentes/:id", async (req, reply) => {
    const a = leerAgente(db, idDe(req.params));
    return a ? { ...a, lineas: lineasDe(a.instrucciones) } : fallo(reply, 404, "Agente no encontrado");
  });

  const soloEditables = (b: unknown): DatosAgente =>
    Object.fromEntries(Object.entries((b ?? {}) as object).filter(([k]) => (CAMPOS_EDITABLES as readonly string[]).includes(k)));

  app.post("/api/agentes", async (req, reply) => {
    const d = soloEditables(req.body);
    const error = validarAgente(d, true);
    if (error) return fallo(reply, 400, error);
    try {
      const id = crearAgente(db, { ...d, origen: "panel" });
      return reply.status(201).send(leerAgente(db, id));
    } catch (e) {
      if (String(e).includes("UNIQUE")) return fallo(reply, 409, "Ya hay un agente con ese nombre.");
      throw e;
    }
  });

  app.put("/api/agentes/:id", async (req, reply) => {
    const id = idDe(req.params);
    if (!leerAgente(db, id)) return fallo(reply, 404, "Agente no encontrado");
    const d = soloEditables(req.body);
    const error = validarAgente(d, false);
    if (error) return fallo(reply, 400, error);
    try {
      actualizarAgente(db, id, d);
    } catch (e) {
      if (String(e).includes("UNIQUE")) return fallo(reply, 409, "Ya hay un agente con ese nombre.");
      throw e;
    }
    return leerAgente(db, id);
  });

  // ---- Chat por agente ----
  app.get("/api/agentes/:id/chat", async (req) =>
    db.prepare("SELECT id, rol, tipo, contenido, costo, fecha FROM chats WHERE agente_id = ? AND eliminado IS NULL ORDER BY id").all(idDe(req.params)));

  app.post("/api/agentes/:id/chat", async (req, reply) => {
    const b = (req.body ?? {}) as { tipo?: string; contenido?: string };
    const contenido = String(b.contenido ?? "").trim();
    if (b.tipo !== "pregunta" && b.tipo !== "orden") return fallo(reply, 400, "Elige Pregunta u Orden.");
    if (!contenido) return fallo(reply, 400, "Escribe un mensaje.");
    if (contenido.length > 8000) return fallo(reply, 400, "El mensaje es demasiado largo (máximo 8000 caracteres).");
    const id = idDe(req.params);
    const m = motor();
    chatsEnCurso.add(id);
    try {
      return await chatear(db, m, id, b.tipo, contenido);
    } finally {
      chatsEnCurso.delete(id);
    }
  });

  // ---- Importar agentes (vista previa y luego guardar) ----
  app.post("/api/importar/preparar", async (req, reply) => {
    const { usarClaude = true } = (req.body ?? {}) as { usarClaude?: boolean };
    let m: ProveedorLLM | null = null;
    let aviso: string | undefined;
    if (usarClaude) {
      try { m = motor(); } catch (e) { aviso = `${(e as Error).message} Se usó la plantilla sin costo.`; }
    }
    let borradores: Borrador[];
    try {
      borradores = await prepararImportacion(db, m, aviso);
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (err.code === "ENOENT") return fallo(reply, 400, `No encuentro ${err.path}. Revisa las rutas en Ajustes.`);
      throw e;
    }
    for (const [k, v] of preparaciones) if (Date.now() - v.creado > 3_600_000) preparaciones.delete(k);
    const id = randomUUID();
    preparaciones.set(id, { creado: Date.now(), borradores });
    return { id, borradores };
  });

  app.post("/api/importar/guardar", async (req, reply) => {
    const b = (req.body ?? {}) as { id?: string; elegidos?: (DatosAgente & { archivo: string })[] };
    const prep = b.id ? preparaciones.get(b.id) : undefined;
    if (!prep) return fallo(reply, 410, "La vista previa caducó. Vuelve a pulsar Importar agentes.");
    const elegidos = b.elegidos ?? [];
    for (const e of elegidos) {
      const error = validarAgente(soloEditables(e), false);
      if (error) return fallo(reply, 400, `${e.nombre ?? e.archivo}: ${error}`);
    }
    const guardados: string[] = [];
    db.exec("BEGIN");
    try {
      for (const e of elegidos) {
        const original = prep.borradores.find((x) => x.archivo === e.archivo);
        if (!original) continue;
        const d = { ...soloEditables(e), ficha_completa: original.ficha_completa, origen: `importado:${original.archivo}` };
        const nombre = String(d.nombre ?? original.nombre);
        const previo = db.prepare("SELECT id FROM agentes WHERE nombre = ?").get(nombre) as { id: number } | undefined;
        if (previo) actualizarAgente(db, previo.id, d);
        else crearAgente(db, { cargo: original.cargo, ...d, nombre });
        guardados.push(nombre);
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    preparaciones.delete(b.id!);
    return { guardados };
  });

  // ---- Conectores y cola de tareas pesadas ----
  const claveDe = (p: unknown) => String((p as { clave: string }).clave);

  app.get("/api/conectores", async (req) =>
    conectores.listar((req.query as { detectar?: string }).detectar === "1"));

  app.post("/api/conectores/:clave/activar", async (req) => {
    await conectores.activar(claveDe(req.params));
    return { ok: true };
  });

  app.post("/api/conectores/:clave/desactivar", async (req) => {
    conectores.desactivar(claveDe(req.params));
    return { ok: true };
  });

  app.put("/api/conectores/:clave/config", async (req) => {
    conectores.guardarConfig(claveDe(req.params), (req.body ?? {}) as Record<string, unknown>);
    return conectores.detectar(claveDe(req.params), true);
  });

  app.post("/api/conectores/:clave/probar", async (req, reply) => {
    if (leerAjustes(db).parado === "1") throw new ErrorDetenido("Todo está parado. Pulsa Reanudar en la barra superior.");
    return reply.status(202).send(conectores.usar({ clave: claveDe(req.params), orden: "probar", agenteId: null }));
  });

  app.put("/api/conectores/:clave/permisos/:agente", async (req) => {
    const b = (req.body ?? {}) as { permitido?: boolean; tope?: number | null; exige_aprobacion?: boolean };
    conectores.ponerPermiso(claveDe(req.params), Number((req.params as { agente: string }).agente), {
      permitido: !!b.permitido, tope: b.tope ?? null, exige_aprobacion: b.exige_aprobacion,
    });
    return { ok: true };
  });

  app.get("/api/cola", async () => conectores.cola.listar());

  app.post("/api/cola/:id/cancelar", async (req, reply) =>
    conectores.cola.cancelar(idDe(req.params)) ? { ok: true } : fallo(reply, 409, "Esa tarea ya terminó."));

  // ---- Mensajería entre agentes (1D) ----
  app.post("/api/ordenes", async (req, reply) => {
    const contenido = String((req.body as { contenido?: unknown } | null)?.contenido ?? "").trim();
    if (!contenido) return fallo(reply, 400, "Escribe la orden.");
    if (contenido.length > 8000) return fallo(reply, 400, "La orden es demasiado larga (máximo 8000 caracteres).");
    motor(); // Falla aquí, antes de crear el hilo, si falta la clave.
    const r = mensajeria.ordenar(contenido);
    // Queda también en el chat de Andrés, para que el dueño la vea donde la dio.
    const ins = db.prepare("INSERT INTO chats (agente_id, rol, tipo, contenido, costo) VALUES (?, ?, 'orden', ?, 0)");
    const idDueño = Number(ins.run(r.director.id, "dueño", contenido).lastInsertRowid);
    const aviso = `Orden recibida: hilo #${r.hilo}. La reparto al equipo; el resultado te llegará a la Bandeja.`;
    const idAgente = Number(ins.run(r.director.id, "agente", aviso).lastInsertRowid);
    return reply.status(202).send({
      ...r,
      pregunta: { id: idDueño, rol: "dueño", tipo: "orden", contenido, costo: 0 },
      respuesta: { id: idAgente, rol: "agente", tipo: "orden", contenido: aviso, costo: 0 },
    });
  });

  app.post("/api/parar", async () => {
    // 1E: también cancela lo que esperaba aprobación y lo avisa en la Bandeja.
    const r = flujo.parar();
    let pesadas = 0;
    for (const t of conectores.cola.listar()) {
      if ((t.estado === "en_curso" || t.estado === "en_espera") && conectores.cola.cancelar(t.id)) pesadas++;
    }
    return { ...r, pesadas };
  });

  app.post("/api/reanudar", async () => mensajeria.reanudar());

  app.get("/api/estado", async () => ({
    ...mensajeria.estadoActual(),
    bandeja_sin_leer: (db.prepare("SELECT COUNT(*) AS n FROM mensajes WHERE para = ? AND leido = 0").get(DUEÑO) as { n: number }).n,
    aprobaciones_pendientes: contarPendientes(db),
  }));

  // ---- Flujo y aprobaciones (1E) ----
  app.get("/api/videos", async (req) => flujo.listarVideos((req.query as { archivados?: string }).archivados === "1"));

  app.post("/api/videos", async (req, reply) => {
    const b = (req.body ?? {}) as { tema?: unknown; canal?: unknown };
    const tema = String(b.tema ?? "").trim();
    const canal = String(b.canal ?? "").trim();
    if (!tema) return fallo(reply, 400, "Escribe el tema del video.");
    if (!canal) return fallo(reply, 400, "Escribe el canal.");
    if (tema.length > 500 || canal.length > 120) return fallo(reply, 400, "El tema o el canal son demasiado largos.");
    motor(); // Falla aquí, antes de crear el video, si falta la clave.
    return reply.status(202).send(flujo.nuevoVideo(tema, canal));
  });

  app.post("/api/videos/:id/retomar", async (req, reply) => {
    motor();
    return reply.status(202).send(flujo.retomar(idDe(req.params)));
  });

  app.post("/api/videos/:id/cancelar", async (req) => flujo.cancelarVideo(idDe(req.params)));

  app.get("/api/aprobaciones", async (req) =>
    listarSolicitudes(db, (req.query as { cual?: string }).cual === "historial" ? "historial" : "abiertas"));

  const ACCIONES: Accion[] = ["aprobar", "rechazar", "pausar", "reanudar"];
  app.post("/api/aprobaciones/:id/:accion", async (req, reply) => {
    const accion = (req.params as { accion: string }).accion as Accion;
    if (!ACCIONES.includes(accion)) return fallo(reply, 404, "Acción no válida.");
    const nota = String((req.body as { nota?: unknown } | null)?.nota ?? "").trim() || null;
    if (nota && nota.length > 4000) return fallo(reply, 400, "El comentario es demasiado largo (máximo 4000 caracteres).");
    const s = leerSolicitud(db, idDe(req.params));
    // Si la decisión pone a trabajar a los agentes, el motor debe estar listo antes de decidir.
    if (s.tipo === "punto" && (accion === "rechazar" || (accion === "aprobar" && s.punto !== "publicacion"))) motor();
    // Esta ruta es la del dueño: nada del lado de los agentes llama aquí.
    return flujo.decidir(s.id, accion, nota, DUEÑO_DECIDE);
  });

  // ---- Salidas: vista previa, Descargar y Descartar (1E) ----
  app.get("/api/salidas", async (req) => {
    const q = req.query as { descartadas?: string; archivadas?: string };
    return listarSalidas(db, q.descartadas === "1", q.archivadas === "1");
  });

  app.get("/api/salidas/:id/medio", async (req, reply) => {
    const s = leerSalida(db, idDe(req.params));
    const ruta = dentroDeSalidas(db, s.ruta_medio);
    if (!ruta || !existsSync(ruta)) return fallo(reply, 404, "Esta salida no tiene un archivo de medio.");
    const tipos: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".mp4": "video/mp4" };
    return reply.type(tipos[extname(ruta).toLowerCase()] ?? "application/octet-stream").send(createReadStream(ruta));
  });

  app.post("/api/salidas/:id/descargar", async (req) => descargar(db, idDe(req.params)));
  app.post("/api/salidas/:id/descartar", async (req) => descartar(db, idDe(req.params)));
  app.post("/api/salidas/:id/borrar-archivo", async (req) =>
    borrarArchivos(db, idDe(req.params), (req.body as { confirmar?: unknown } | null)?.confirmar === true));

  // Bandeja: lo que necesita la atención del dueño.
  const FILTROS: Record<string, string> = {
    todos: "1",
    resultados: "m.tipo = 'resultado' AND m.aviso IS NULL",
    preguntas: "m.tipo = 'pregunta'",
    avisos: "m.aviso IS NOT NULL",
    aprobaciones: "m.aviso IN ('aprobacion','decision','aprobacion_cancelada','publicacion')",
  };

  app.get("/api/bandeja", async (req, reply) => {
    const q = req.query as { filtro?: string; no_leidos?: string };
    const filtro = FILTROS[q.filtro ?? "todos"];
    if (!filtro) return fallo(reply, 400, "Filtro no válido.");
    return db.prepare(`
      SELECT m.id, m.de, m.tipo, m.contenido, m.fecha, m.leido, m.aviso, m.costo, m.tarea_id,
        t.hilo_id, h.titulo AS hilo_titulo, h.estado AS hilo_estado,
        m.salida_id, s.titulo AS salida_titulo, s.contenido AS salida_contenido, s.tipo AS salida_tipo,
        (m.tipo = 'pregunta' AND EXISTS (SELECT 1 FROM mensajes r WHERE r.de = ? AND r.para_id = m.de_id
          AND r.tarea_id = m.tarea_id AND r.id > m.id)) AS respondida
      FROM mensajes m
      LEFT JOIN tareas t ON t.id = m.tarea_id LEFT JOIN tareas h ON h.id = t.hilo_id
      LEFT JOIN salidas s ON s.id = m.salida_id
      WHERE m.para = ? AND ${filtro} ${q.no_leidos === "1" ? "AND m.leido = 0" : ""}
      ORDER BY m.id DESC LIMIT 300`).all(DUEÑO, DUEÑO);
  });

  app.post("/api/bandeja/leer-todo", async () => {
    const r = db.prepare("UPDATE mensajes SET leido = 1 WHERE para = ? AND leido = 0").run(DUEÑO);
    return { marcados: Number(r.changes) };
  });

  app.post("/api/bandeja/:id/leido", async (req, reply) => {
    const leido = (req.body as { leido?: boolean } | null)?.leido !== false;
    const r = db.prepare("UPDATE mensajes SET leido = ? WHERE id = ? AND para = ?").run(leido ? 1 : 0, idDe(req.params), DUEÑO);
    return r.changes ? { ok: true } : fallo(reply, 404, "Mensaje no encontrado.");
  });

  app.post("/api/bandeja/:id/responder", async (req, reply) => {
    const contenido = String((req.body as { contenido?: unknown } | null)?.contenido ?? "").trim();
    if (!contenido) return fallo(reply, 400, "Escribe la respuesta.");
    if (contenido.length > 4000) return fallo(reply, 400, "La respuesta es demasiado larga (máximo 4000 caracteres).");
    motor();
    return mensajeria.responder(idDe(req.params), contenido);
  });

  // Conversaciones: hilos entre agentes (lectura; archivar y borrar van por /api/datos).
  app.get("/api/hilos", async (req) => db.prepare(`
    SELECT h.id, h.titulo, h.estado, h.creado, h.actualizado, a.nombre AS agente, h.video_id, v.tema AS video_tema, h.archivado,
      (SELECT COUNT(*) FROM mensajes m JOIN tareas t ON t.id = m.tarea_id WHERE t.hilo_id = h.id AND m.de <> ?) AS mensajes,
      (SELECT COALESCE(SUM(COALESCE(g.real, g.estimado)), 0) FROM gastos g JOIN tareas t ON t.id = g.tarea_id WHERE t.hilo_id = h.id) AS costo,
      (SELECT GROUP_CONCAT(DISTINCT x.nombre) FROM tareas t JOIN agentes x ON x.id = t.agente_id WHERE t.hilo_id = h.id) AS agentes
    FROM tareas h LEFT JOIN agentes a ON a.id = h.agente_id LEFT JOIN videos v ON v.id = h.video_id
    WHERE h.id = h.hilo_id AND h.eliminado IS NULL AND h.archivado IS ${(req.query as { archivados?: string }).archivados === "1" ? "NOT NULL" : "NULL"}
    ORDER BY h.id DESC LIMIT 200`).all(SISTEMA));

  app.get("/api/hilos/:id", async (req, reply) => {
    const id = idDe(req.params);
    const hilo = db.prepare("SELECT id, titulo, estado, creado, video_id, archivado FROM tareas WHERE id = ? AND hilo_id = id AND eliminado IS NULL").get(id);
    if (!hilo) return fallo(reply, 404, "Hilo no encontrado.");
    const tareas = db.prepare(`
      SELECT t.id, t.titulo, t.estado, t.intentos, t.costo, t.creado, t.actualizado,
        a.nombre AS agente, o.nombre AS ordenante
      FROM tareas t LEFT JOIN agentes a ON a.id = t.agente_id LEFT JOIN agentes o ON o.id = t.ordenante_id
      WHERE t.hilo_id = ? ORDER BY t.id`).all(id);
    const mensajes = db.prepare(`
      SELECT m.id, m.de, m.para, m.tipo, m.contenido, m.fecha, m.costo, m.aviso, m.tarea_id,
        m.salida_id, s.titulo AS salida_titulo, s.contenido AS salida_contenido
      FROM mensajes m JOIN tareas t ON t.id = m.tarea_id LEFT JOIN salidas s ON s.id = m.salida_id
      WHERE t.hilo_id = ? ORDER BY m.id`).all(id);
    return { hilo, tareas, mensajes, tipos: TIPOS_MENSAJE };
  });

  app.post("/api/hilos/:id/cancelar", async (req) => flujo.cancelarHilo(idDe(req.params)));

  // ---- Gestión de datos: archivar, restaurar, borrar y reiniciar los datos de prueba ----
  // Nunca toca gastos ni aprobaciones; nada en curso se archiva ni se borra.
  app.post("/api/datos/archivar", async (req) => {
    const { clase, ids } = GestionDatos.validar(req.body, true);
    return datos.archivar(clase, ids);
  });

  app.post("/api/datos/restaurar", async (req) => {
    const { clase, ids } = GestionDatos.validar(req.body, true);
    return datos.restaurar(clase, ids);
  });

  app.post("/api/datos/previa", async (req) => {
    const { clase, ids } = GestionDatos.validar(req.body);
    return datos.previa(clase, ids);
  });

  app.post("/api/datos/borrar", async (req) => {
    const { clase, ids } = GestionDatos.validar(req.body);
    const b = req.body as { confirmar?: unknown; borrar_archivos?: unknown };
    return datos.borrar(clase, ids, { confirmar: b.confirmar === true, borrarArchivos: b.borrar_archivos === true });
  });

  app.get("/api/datos/resumen", async () => datos.resumenReinicio());

  app.post("/api/datos/reiniciar", async (req) =>
    datos.reiniciar(String((req.body as { confirmacion?: unknown } | null)?.confirmacion ?? "")));

  app.get("/api/datos/registro", async () => datos.registro());

  app.get("/api/datos/chats", async () => datos.chatsPorAgente());

  // ---- Gastos ----
  app.get("/api/gastos", async () => ({
    mes: gastoDelMes(db),
    tope: Number(leerAjustes(db).tope_mensual_usd),
    lista: db.prepare(`
      SELECT g.id, g.fecha, g.concepto, g.estimado, g.real, g.chat_id, g.duracion_ms, g.resultado, g.detalle,
        a.nombre AS agente, c.nombre AS conector
      FROM gastos g LEFT JOIN agentes a ON a.id = g.agente_id LEFT JOIN conectores c ON c.id = g.conector_id
      ORDER BY g.id DESC LIMIT 200`).all(),
  }));

  app.addHook("onClose", async () => {
    mensajeria.cerrar();
    for (const t of conectores.cola.listar()) if (t.estado === "en_curso" || t.estado === "en_espera") conectores.cola.cancelar(t.id);
  });

  const web = resolve(import.meta.dirname, "../../web/dist");
  if (existsSync(web)) await app.register(fastifyStatic, { root: web });
  return app;
}

declare module "fastify" {
  interface FastifyInstance {
    /** Cola de turnos entre agentes; las pruebas esperan a que se vacíe. */
    mensajeria: Mensajeria;
    /** Flujo de videos y aprobaciones (1E). */
    flujo: Flujo;
    /** Catálogo de conectores (las pruebas usan su puerta de aprobación). */
    conectores: Conectores;
  }
}
