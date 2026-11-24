import Fastify, { type FastifyReply } from "fastify";
import fastifyStatic from "@fastify/static";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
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
import { prepararImportacion, type Borrador } from "./importar.js";
import { ProveedorAnthropicApi } from "./llm/anthropicApi.js";
import { MODELOS } from "./llm/precios.js";
import { ErrorMotor, type ProveedorLLM } from "./llm/proveedor.js";
import { ProveedorSesionClaude } from "./llm/sesionClaude.js";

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
  const preparaciones = new Map<string, { creado: number; borradores: Borrador[] }>();

  app.setErrorHandler((err: Error & { estado?: number; statusCode?: number }, _req, reply) => {
    const estado = err.estado ?? err.statusCode ?? 500;
    if (estado >= 500 && !(err instanceof ErrorMotor)) console.error(err);
    reply.status(estado).send({ error: err.message });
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
    const c = (req.body ?? {}) as Partial<Ajustes>;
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
    db.prepare("SELECT id, rol, tipo, contenido, costo, fecha FROM chats WHERE agente_id = ? ORDER BY id").all(idDe(req.params)));

  app.post("/api/agentes/:id/chat", async (req, reply) => {
    const b = (req.body ?? {}) as { tipo?: string; contenido?: string };
    const contenido = String(b.contenido ?? "").trim();
    if (b.tipo !== "pregunta" && b.tipo !== "orden") return fallo(reply, 400, "Elige Pregunta u Orden.");
    if (!contenido) return fallo(reply, 400, "Escribe un mensaje.");
    if (contenido.length > 8000) return fallo(reply, 400, "El mensaje es demasiado largo (máximo 8000 caracteres).");
    return chatear(db, motor(), idDe(req.params), b.tipo, contenido);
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

  app.post("/api/conectores/:clave/probar", async (req, reply) =>
    reply.status(202).send(conectores.usar({ clave: claveDe(req.params), orden: "probar", agenteId: null })));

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
    for (const t of conectores.cola.listar()) if (t.estado === "en_curso" || t.estado === "en_espera") conectores.cola.cancelar(t.id);
  });

  const web = resolve(import.meta.dirname, "../../web/dist");
  if (existsSync(web)) await app.register(fastifyStatic, { root: web });
  return app;
}
