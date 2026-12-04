import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { guardarAjustes } from "../src/server/ajustes.js";
import { crearServidor } from "../src/server/app.js";
import { Conectores } from "../src/server/conectores/registro.js";
import { credencialesEnMemoria, CLAVE_ANTHROPIC } from "../src/server/credenciales.js";
import { abrirBaseDeDatos } from "../src/server/db.js";
import { gastoDelMes } from "../src/server/gastos.js";
import type { PeticionLLM, ProveedorLLM } from "../src/server/llm/proveedor.js";

/** Motor falso: Andrés entrega cada etapa al dueño; en el chat responde texto. Puede retener el chat para simular «en curso». */
function motorFalso(control: { retener?: Promise<void> }): ProveedorLLM {
  return {
    nombre: "falso",
    async probar() { return { ok: true, detalle: "ok" }; },
    async responder(p: PeticionLLM) {
      if (!p.esquemaJson) {
        if (control.retener) await control.retener;
        return { texto: "Respuesta del chat.", tokensEntrada: 50, tokensSalida: 10, costoUsd: 0.0005, costoEstimado: false, modelo: p.modelo };
      }
      const etapa = /Etapa (\d) de 5/.exec(p.mensajes[0].texto)?.[1];
      const mensajes = [{ para: "dueño", tipo: "resultado", contenido: etapa ? `Etapa ${etapa} lista.` : "Orden hecha.", texto_largo: `Entrega ${etapa ?? "orden"}.` }];
      return { texto: JSON.stringify({ mensajes }), tokensEntrada: 400, tokensSalida: 100, costoUsd: 0.001, costoEstimado: false, modelo: p.modelo };
    },
  };
}

async function montar(db = abrirBaseDeDatos(":memory:")) {
  const salidas = mkdtempSync(join(tmpdir(), "sl-datos-"));
  guardarAjustes(db, { carpeta_salidas: salidas, tope_mensual_usd: "7" });
  const ins = db.prepare("INSERT OR IGNORE INTO agentes (nombre, cargo, instrucciones) VALUES (?, ?, 'Respondes corto.')");
  for (const [n, c] of [["Andrés Montoya", "Director General"], ["Stanley Kubrick", "Guionista Principal"]]) ins.run(n, c);
  const cred = credencialesEnMemoria();
  cred.guardar(CLAVE_ANTHROPIC, "sk-ant-prueba");
  const control: { retener?: Promise<void> } = {};
  const motor = motorFalso(control);
  const app = await crearServidor(db, { credenciales: cred, crearMotor: () => motor, conectores: new Conectores(db, []) });
  const esperar = () => app.mensajeria.esperar();
  const post = async (url: string, payload: unknown = {}) => {
    const r = await app.inject({ method: "POST", url, payload: payload as object });
    await esperar();
    return r;
  };
  const get = async (url: string) => (await app.inject({ method: "GET", url })).json();
  const nuevoVideo = async (tema = "El hombre de Taured") =>
    (await post("/api/videos", { tema, canal: "Susurros de lo invisible" })).json() as { video: number; hilo: number };
  const andres = (db.prepare("SELECT id FROM agentes WHERE nombre = 'Andrés Montoya'").get() as { id: number }).id;
  return { db, app, salidas, control, post, get, nuevoVideo, andres };
}

/** Foto exacta de gastos y aprobaciones: deben quedar idénticas tras cualquier borrado. */
const foto = (db: DatabaseSync, tabla: string) => JSON.stringify(db.prepare(`SELECT * FROM ${tabla} ORDER BY ${tabla === "ajustes" ? "clave" : "id"}`).all());
const sinRotas = (db: DatabaseSync) => expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);

describe("gestión de datos: videos", () => {
  it("no deja borrar ni archivar un video en curso; tras cancelarlo se borra sin tocar gastos ni aprobaciones", async () => {
    const { db, post, get, nuevoVideo } = await montar();
    const { video } = await nuevoVideo();
    expect((await get("/api/videos"))[0].estado).toBe("esperando_aprobacion");

    const bloqueado = await post("/api/datos/borrar", { clase: "videos", ids: [video], confirmar: true });
    expect(bloqueado.statusCode).toBe(409);
    expect(bloqueado.json().error).toMatch(/cancélalo primero/);
    expect((await post("/api/datos/archivar", { clase: "videos", ids: [video] })).statusCode).toBe(409);
    expect((await post("/api/datos/previa", { clase: "videos", ids: [video] })).json().bloqueados).toHaveLength(1);
    expect(await get("/api/videos")).toHaveLength(1);

    await post(`/api/videos/${video}/cancelar`);
    const gastos = foto(db, "gastos");
    const aprobaciones = foto(db, "aprobaciones");
    const mes = gastoDelMes(db);
    expect(mes).toBeGreaterThan(0);

    const previa = (await post("/api/datos/previa", { clase: "videos", ids: [video] })).json();
    expect(previa.bloqueados).toEqual([]);
    expect(previa.conteo).toMatchObject({ videos: 1, hilos: 1, salidas: 1 });
    expect(previa.conteo.mensajes).toBeGreaterThan(0);

    // Sin confirmación explícita no se borra.
    expect((await post("/api/datos/borrar", { clase: "videos", ids: [video] })).statusCode).toBe(400);

    const r = await post("/api/datos/borrar", { clase: "videos", ids: [video], confirmar: true });
    expect(r.statusCode).toBe(200);
    expect(r.json().conteo).toMatchObject({ videos: 1, hilos: 1, salidas: 1 });

    expect(foto(db, "gastos")).toBe(gastos);
    expect(foto(db, "aprobaciones")).toBe(aprobaciones);
    expect(gastoDelMes(db)).toBe(mes);
    expect(await get("/api/videos")).toEqual([]);
    expect(await get("/api/videos?archivados=1")).toEqual([]);
    expect(await get("/api/hilos")).toEqual([]);
    expect(await get("/api/salidas?descartadas=1")).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM mensajes").get()).toEqual({ n: 0 });
    // El Historial conserva la aprobación, marcada como de un video eliminado.
    const historial = await get("/api/aprobaciones?cual=historial");
    expect(historial).toHaveLength(1);
    expect(historial[0]).toMatchObject({ video_eliminado: 1, video_tema: "El hombre de Taured" });
    // Los registros intocables no se dejan borrar ni editar.
    expect(() => db.exec("DELETE FROM aprobaciones")).toThrow(/no se borra/);
    sinRotas(db);

    const registro = await get("/api/datos/registro");
    expect(registro[0]).toMatchObject({ que: "videos", cantidad: 1 });
    expect(JSON.parse(registro[0].detalle)).toMatchObject({ videos: 1, salidas: 1 });
  });

  it("archivar y restaurar un video", async () => {
    const { post, get, nuevoVideo } = await montar();
    const { video } = await nuevoVideo();
    await post(`/api/videos/${video}/cancelar`);
    expect((await post("/api/datos/archivar", { clase: "videos", ids: [video] })).json()).toMatchObject({ archivados: 1 });
    expect(await get("/api/videos")).toEqual([]);
    expect((await get("/api/videos?archivados=1")).map((v: { id: number }) => v.id)).toEqual([video]);
    expect((await post("/api/datos/restaurar", { clase: "videos", ids: [video] })).json()).toMatchObject({ restaurados: 1 });
    expect((await get("/api/videos")).map((v: { id: number }) => v.id)).toEqual([video]);
    expect(await get("/api/videos?archivados=1")).toEqual([]);
  });

  it("en una selección múltiple, si uno está en curso no se borra ninguno", async () => {
    const { post, get, nuevoVideo } = await montar();
    const a = await nuevoVideo("Uno");
    const b = await nuevoVideo("Dos");
    await post(`/api/videos/${a.video}/cancelar`);
    const r = await post("/api/datos/borrar", { clase: "videos", ids: [a.video, b.video], confirmar: true });
    expect(r.statusCode).toBe(409);
    expect(r.json().bloqueados.map((x: { id: number }) => x.id)).toEqual([b.video]);
    expect(await get("/api/videos")).toHaveLength(2);
  });
});

describe("gestión de datos: conversaciones", () => {
  it("un hilo en marcha no se borra; tras cancelarlo se archiva, se restaura y se borra", async () => {
    const { db, post, get, andres } = await montar();
    const id = Number(db.prepare("INSERT INTO tareas (agente_id, etapa, estado, titulo) VALUES (?, 'orden', 'en_curso', 'Investiga Taured')").run(andres).lastInsertRowid);
    db.prepare("UPDATE tareas SET hilo_id = id WHERE id = ?").run(id);
    db.prepare("INSERT INTO mensajes (de, para, tipo, tarea_id, contenido) VALUES ('dueño', 'Andrés Montoya', 'orden', ?, 'Investiga')").run(id);
    db.prepare("INSERT INTO gastos (agente_id, estimado, real, tarea_id, concepto) VALUES (?, 0.01, 0.002, ?, 'turno')").run(andres, id);

    expect((await post("/api/datos/borrar", { clase: "hilos", ids: [id], confirmar: true })).json().error).toMatch(/sigue en marcha/);
    expect((await post(`/api/hilos/${id}/cancelar`)).statusCode).toBe(200);

    await post("/api/datos/archivar", { clase: "hilos", ids: [id] });
    expect(await get("/api/hilos")).toEqual([]);
    expect((await get("/api/hilos?archivados=1"))[0].id).toBe(id);
    await post("/api/datos/restaurar", { clase: "hilos", ids: [id] });
    expect((await get("/api/hilos"))[0].id).toBe(id);

    const gastos = foto(db, "gastos");
    const r = await post("/api/datos/borrar", { clase: "hilos", ids: [id], confirmar: true });
    expect(r.json().conteo).toMatchObject({ hilos: 1, mensajes: 1 });
    expect(await get("/api/hilos")).toEqual([]);
    expect((await app404(get, `/api/hilos/${id}`))).toBe(true);
    expect(foto(db, "gastos")).toBe(gastos);
    sinRotas(db);
  });

  it("los hilos de un video se gestionan con su video", async () => {
    const { post, nuevoVideo } = await montar();
    const { video, hilo } = await nuevoVideo();
    await post(`/api/videos/${video}/cancelar`);
    const r = await post("/api/datos/borrar", { clase: "hilos", ids: [hilo], confirmar: true });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toMatch(/Producción/);
  });
});

async function app404(get: (u: string) => Promise<{ error?: string }>, url: string) {
  return /no encontrado/i.test((await get(url)).error ?? "");
}

describe("gestión de datos: chats", () => {
  it("borra la conversación de un agente sin tocar su gasto, y no mientras espera respuesta", async () => {
    const { db, app, post, get, control, andres } = await montar();
    await post(`/api/agentes/${andres}/chat`, { tipo: "pregunta", contenido: "¿Qué tal?" });
    expect(await get(`/api/agentes/${andres}/chat`)).toHaveLength(2);

    let soltar!: () => void;
    control.retener = new Promise((r) => { soltar = r; });
    const enCurso = app.inject({ method: "POST", url: `/api/agentes/${andres}/chat`, payload: { tipo: "pregunta", contenido: "Otra" } });
    await new Promise((r) => setTimeout(r, 10));
    const bloqueado = await post("/api/datos/borrar", { clase: "chats", ids: [andres], confirmar: true });
    expect(bloqueado.statusCode).toBe(409);
    expect(bloqueado.json().error).toMatch(/esperando respuesta/);
    soltar(); control.retener = undefined;
    await enCurso;

    const gastos = foto(db, "gastos");
    expect((await get("/api/datos/chats"))[0]).toMatchObject({ id: andres, mensajes: 4 });
    const r = await post("/api/datos/borrar", { clase: "chats", ids: [andres], confirmar: true });
    expect(r.json().conteo.chats).toBe(4);
    expect(await get(`/api/agentes/${andres}/chat`)).toEqual([]);
    expect(await get("/api/datos/chats")).toEqual([]);
    expect(foto(db, "gastos")).toBe(gastos);
    // El historial que se manda al motor tampoco incluye lo borrado.
    await post(`/api/agentes/${andres}/chat`, { tipo: "pregunta", contenido: "Nueva" });
    expect(await get(`/api/agentes/${andres}/chat`)).toHaveLength(2);
    sinRotas(db);
  });
});

describe("gestión de datos: salidas", () => {
  it("archiva, restaura y borra; el archivo descargado solo se borra si se marca y dentro de la carpeta de salidas", async () => {
    const { db, post, get, salidas } = await montar();
    const ins = db.prepare("INSERT INTO salidas (tipo, titulo, contenido) VALUES ('texto', ?, 'texto')");
    const a = Number(ins.run("Guion A").lastInsertRowid);
    const b = Number(ins.run("Guion B").lastInsertRowid);
    const c = Number(ins.run("Guion C").lastInsertRowid);
    const rutaA = (await post(`/api/salidas/${a}/descargar`)).json().ruta as string;
    const rutaB = (await post(`/api/salidas/${b}/descargar`)).json().ruta as string;
    expect(rutaA.startsWith(salidas)).toBe(true);
    // Una ruta fuera de la carpeta de salidas nunca se borra.
    const fuera = join(mkdtempSync(join(tmpdir(), "sl-fuera-")), "ajeno.txt");
    writeFileSync(fuera, "no tocar");
    db.prepare("UPDATE salidas SET ruta_descarga = ? WHERE id = ?").run(fuera, c);

    await post("/api/datos/archivar", { clase: "salidas", ids: [a] });
    expect((await get("/api/salidas")).map((s: { id: number }) => s.id).sort()).toEqual([b, c]);
    expect((await get("/api/salidas?archivadas=1")).map((s: { id: number }) => s.id)).toEqual([a]);
    await post("/api/datos/restaurar", { clase: "salidas", ids: [a] });
    expect(await get("/api/salidas")).toHaveLength(3);

    // Sin marcar: el archivo se queda.
    expect((await post("/api/datos/previa", { clase: "salidas", ids: [a] })).json().archivos).toBe(1);
    await post("/api/datos/borrar", { clase: "salidas", ids: [a], confirmar: true });
    expect(existsSync(rutaA)).toBe(true);
    // Marcado: se borra el de dentro, nunca el de fuera.
    const r = await post("/api/datos/borrar", { clase: "salidas", ids: [b, c], confirmar: true, borrar_archivos: true });
    expect(r.json().archivos).toEqual([rutaB]);
    expect(existsSync(rutaB)).toBe(false);
    expect(existsSync(fuera)).toBe(true);
    expect(await get("/api/salidas?descartadas=1")).toEqual([]);
  });

  it("una salida que espera aprobación no se borra; la de un video borrado queda en el Historial sin contenido", async () => {
    const { db, post, nuevoVideo } = await montar();
    const { video } = await nuevoVideo();
    const salida = (db.prepare("SELECT id FROM salidas WHERE video_id = ?").get(video) as { id: number }).id;
    expect((await post("/api/datos/borrar", { clase: "salidas", ids: [salida], confirmar: true })).json().error).toMatch(/espera tu aprobación/);
    await post(`/api/videos/${video}/cancelar`);
    const aprobaciones = foto(db, "aprobaciones");
    expect((await post("/api/datos/borrar", { clase: "salidas", ids: [salida], confirmar: true })).statusCode).toBe(200);
    expect(foto(db, "aprobaciones")).toBe(aprobaciones);
    expect(db.prepare("SELECT contenido, eliminado IS NOT NULL AS e FROM salidas WHERE id = ?").get(salida)).toEqual({ contenido: null, e: 1 });
    sinRotas(db);
  });
});

describe("reiniciar datos de prueba", () => {
  it("borra videos, hilos, mensajes, chats y salidas y conserva agentes, ajustes, conectores, permisos y gastos", async () => {
    const { db, post, get, nuevoVideo, andres } = await montar();
    db.prepare("INSERT INTO conectores (clave, nombre, tipo) VALUES ('piper', 'Piper', 'voz')").run();
    db.prepare("INSERT INTO permisos (agente_id, conector_id, tope) VALUES (?, (SELECT id FROM conectores WHERE clave = 'piper'), 1)").run(andres);
    const { video } = await nuevoVideo();
    await post("/api/ordenes", { contenido: "Resume la leyenda." });
    await post(`/api/agentes/${andres}/chat`, { tipo: "pregunta", contenido: "Hola" });

    // Con un video esperando aprobación no se reinicia.
    const resumen = await get("/api/datos/resumen");
    expect(resumen.motivos.length).toBeGreaterThan(0);
    expect((await post("/api/datos/reiniciar", { confirmacion: "BORRAR" })).statusCode).toBe(409);
    await post(`/api/videos/${video}/cancelar`);

    const antes = Object.fromEntries(["agentes", "ajustes", "conectores", "permisos", "gastos", "aprobaciones"].map((t) => [t, foto(db, t)]));
    const mes = gastoDelMes(db);
    const r2 = await get("/api/datos/resumen");
    expect(r2.motivos).toEqual([]);
    expect(r2.borra).toMatchObject({ videos: 1, hilos: 2, salidas: 2 });
    expect(r2.borra.chats).toBeGreaterThanOrEqual(4);
    expect(r2.conserva).toMatchObject({ agentes: 2, conectores: 1, permisos: 1 });

    expect((await post("/api/datos/reiniciar", { confirmacion: "borrar" })).statusCode).toBe(400);
    const r = await post("/api/datos/reiniciar", { confirmacion: "BORRAR" });
    expect(r.statusCode).toBe(200);

    for (const [t, f] of Object.entries(antes)) expect(foto(db, t), t).toBe(f);
    expect(gastoDelMes(db)).toBe(mes);
    expect(await get("/api/videos")).toEqual([]);
    expect(await get("/api/hilos")).toEqual([]);
    expect(await get("/api/salidas?descartadas=1")).toEqual([]);
    expect(await get(`/api/agentes/${andres}/chat`)).toEqual([]);
    expect(await get("/api/bandeja")).toEqual([]);
    expect((await get("/api/datos/resumen")).borra).toEqual({ videos: 0, hilos: 0, tareas: 0, mensajes: 0, chats: 0, salidas: 0 });
    expect((await get("/api/datos/registro"))[0]).toMatchObject({ que: "reinicio" });
    sinRotas(db);

    // La app sigue funcionando: un video nuevo arranca normal.
    expect((await nuevoVideo("Otro")).hilo).toBeGreaterThan(0);
    expect(await get("/api/videos")).toHaveLength(1);
  });
});

describe("migración de gestión de datos", () => {
  it("una base anterior conserva todos sus datos y gana las columnas y el registro nuevos", async () => {
    const archivo = join(mkdtempSync(join(tmpdir(), "sl-migdatos-")), "vieja.db");
    const { db: db0, post, nuevoVideo, andres } = await montar(abrirBaseDeDatos(archivo));
    const { video } = await nuevoVideo();
    await post(`/api/videos/${video}/cancelar`);
    await post(`/api/agentes/${andres}/chat`, { tipo: "pregunta", contenido: "Hola" });
    // Deja la base como estaba antes de esta parte.
    for (const [t, c] of [["videos", "archivado"], ["videos", "eliminado"], ["tareas", "archivado"], ["tareas", "eliminado"],
      ["salidas", "archivado"], ["salidas", "eliminado"], ["chats", "eliminado"]]) db0.exec(`ALTER TABLE ${t} DROP COLUMN ${c}`);
    db0.exec("DROP TABLE borrados");
    const tablas = ["agentes", "ajustes", "videos", "tareas", "mensajes", "chats", "salidas", "aprobaciones", "gastos", "canales"];
    const antes = Object.fromEntries(tablas.map((t) => [t, foto(db0, t)]));
    db0.close();

    const db = abrirBaseDeDatos(archivo);
    for (const t of tablas) {
      const cols = (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name).filter((c) => c !== "archivado" && c !== "eliminado");
      const orden = t === "ajustes" ? "clave" : "id";
      expect(JSON.stringify(db.prepare(`SELECT ${cols.join(", ")} FROM ${t} ORDER BY ${orden}`).all()), t).toBe(antes[t]);
    }
    const cols = (db.prepare("PRAGMA table_info(videos)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(["archivado", "eliminado"]));
    expect(db.prepare("SELECT COUNT(*) AS n FROM borrados").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM videos WHERE archivado IS NULL AND eliminado IS NULL").get()).toEqual({ n: 1 });
    sinRotas(db);
    db.close();
  });
});
