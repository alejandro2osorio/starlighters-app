import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { crearServidor } from "../src/server/app.js";
import { guardarAjustes } from "../src/server/ajustes.js";
import { ColaPesada } from "../src/server/conectores/cola.js";
import { CATALOGO, Conectores } from "../src/server/conectores/registro.js";
import { dentroDe, duracionWav, ErrorCancelado, wavSilencio } from "../src/server/conectores/proceso.js";
import type { DefinicionConector } from "../src/server/conectores/tipos.js";
import { renumerarSrt } from "../src/server/conectores/whisper.js";
import { credencialesEnMemoria } from "../src/server/credenciales.js";
import { abrirBaseDeDatos } from "../src/server/db.js";

const espera = (ms: number, señal?: AbortSignal) => new Promise<void>((ok, mal) => {
  const t = setTimeout(ok, ms);
  señal?.addEventListener("abort", () => { clearTimeout(t); mal(señal.reason); }, { once: true });
});

/** Conector falso: «instalado», tarda `ms` en su prueba y deja constancia de cuántas corren a la vez. */
function falso(clave: string, ms = 30, estado = { enCurso: 0, maximo: 0 }, instalado = true): DefinicionConector {
  return {
    clave, nombre: `Falso ${clave}`, tipo: "montaje", ordenes: ["montar_video"], usoComercial: "si", notaLicencia: "",
    pesado: true, limiteMinutos: 1, limitePruebaMinutos: 1, camposConfig: [{ clave: "limite_minutos", etiqueta: "" }],
    instrucciones: ["instálalo"],
    async detectar() { return { instalado, detalle: instalado ? "ok" : "No se encontró." }; },
    async probar(ctx) {
      estado.enCurso++; estado.maximo = Math.max(estado.maximo, estado.enCurso);
      try { await espera(ms, ctx.señal); } finally { estado.enCurso--; }
      return { resumen: "listo", archivos: [] };
    },
    async ejecutar() { return { resumen: "hecho", archivos: [] }; },
  };
}

function montar(catalogo: DefinicionConector[]) {
  const db = abrirBaseDeDatos(":memory:");
  guardarAjustes(db, { carpeta_salidas: mkdtempSync(join(tmpdir(), "sl-salidas-")) });
  return { db, con: new Conectores(db, catalogo) };
}

describe("catálogo de la 1C", () => {
  it("incluye FFmpeg, Piper, Whisper, imágenes, voz en la nube y YouTube; todos nacen desactivados", async () => {
    const db = abrirBaseDeDatos(":memory:");
    new Conectores(db);
    const filas = db.prepare("SELECT clave, tipo, estado FROM conectores ORDER BY id").all() as { clave: string; tipo: string; estado: string }[];
    expect(filas.map((f) => f.clave)).toEqual(["ffmpeg", "piper", "whisper", "sd15_local", "banco_imagenes", "voz_nube", "youtube"]);
    expect(filas.every((f) => f.estado === "desactivado")).toBe(true);
    expect(CATALOGO.filter((d) => d.futuro).map((d) => d.clave)).toEqual(["sd15_local", "banco_imagenes", "voz_nube", "youtube"]);
  });

  it("los conectores vacíos no se pueden activar", async () => {
    const db = abrirBaseDeDatos(":memory:");
    const con = new Conectores(db);
    await expect(con.activar("youtube")).rejects.toThrow(/vacío/);
    await expect(con.activar("sd15_local")).rejects.toThrow(/vacío/);
  });
});

describe("activar, desactivar y permisos", () => {
  it("solo se activa si está instalado, y desactivado no se puede usar", async () => {
    const { con } = montar([falso("a"), falso("b", 30, undefined, false)]);
    await expect(con.activar("b")).rejects.toThrow(/No se encontró/);
    expect(() => con.usar({ clave: "a", orden: "probar", agenteId: null })).toThrow(/desactivado/);
    await con.activar("a");
    expect(con.usar({ clave: "a", orden: "probar", agenteId: null }).estado).toBe("en_espera");
    await con.cola.vaciar();
    con.desactivar("a");
    expect(() => con.usar({ clave: "a", orden: "probar", agenteId: null })).toThrow(/desactivado/);
  });

  it("un agente sin permiso no puede usar el conector; con permiso sí", async () => {
    const { db, con } = montar([falso("a")]);
    const id = Number(db.prepare("INSERT INTO agentes (nombre, cargo) VALUES ('Valentina', 'Edición')").run().lastInsertRowid);
    await con.activar("a");
    expect(() => con.usar({ clave: "a", orden: "montar_video", agenteId: id })).toThrow(/no tiene permiso/);
    // 1E: por defecto el permiso exige aprobación; aquí se marca sin ella.
    con.ponerPermiso("a", id, { permitido: true, tope: 0, exige_aprobacion: false });
    expect(con.usar({ clave: "a", orden: "montar_video", agenteId: id }).estado).toBe("en_espera");
    await con.cola.vaciar();
    con.ponerPermiso("a", id, { permitido: false });
    expect(() => con.usar({ clave: "a", orden: "montar_video", agenteId: id })).toThrow(/no tiene permiso/);
  });

  it("al desactivar, el agente que solo tenía ese conector queda «sin herramienta»", async () => {
    const { db, con } = montar([falso("a")]);
    const id = Number(db.prepare("INSERT INTO agentes (nombre, cargo) VALUES ('Tomás', 'Voz')").run().lastInsertRowid);
    con.ponerPermiso("a", id, { permitido: true });
    await con.activar("a");
    const estado = () => (db.prepare("SELECT estado FROM agentes WHERE id = ?").get(id) as { estado: string }).estado;
    expect(estado()).toBe("libre");
    con.desactivar("a");
    expect(estado()).toBe("sin_herramienta");
    await con.activar("a");
    expect(estado()).toBe("libre");
  });
});

describe("cola de tareas pesadas", () => {
  it("ejecuta una sola tarea a la vez", async () => {
    const estado = { enCurso: 0, maximo: 0 };
    const { con } = montar([falso("a", 20, estado), falso("b", 20, estado)]);
    await con.activar("a"); await con.activar("b");
    con.usar({ clave: "a", orden: "probar", agenteId: null });
    con.usar({ clave: "b", orden: "probar", agenteId: null });
    con.usar({ clave: "a", orden: "probar", agenteId: null });
    await con.cola.vaciar();
    expect(estado.maximo).toBe(1);
    expect(con.cola.listar().map((t) => t.estado)).toEqual(["hecha", "hecha", "hecha"]);
  });

  it("corta la tarea al superar el límite de tiempo", async () => {
    const cola = new ColaPesada();
    const t = cola.encolar({ titulo: "lenta", conector: "x", limiteMs: 30, trabajo: async (s) => { await espera(5000, s); return { resumen: "", archivos: [] }; } });
    await cola.vaciar();
    expect(t.estado).toBe("tiempo_agotado");
  });

  it("cancela una tarea en curso y otra en espera", async () => {
    const cola = new ColaPesada();
    const trabajo = async (s: AbortSignal) => { await espera(5000, s); return { resumen: "", archivos: [] }; };
    const a = cola.encolar({ titulo: "a", conector: "x", limiteMs: 60_000, trabajo });
    const b = cola.encolar({ titulo: "b", conector: "x", limiteMs: 60_000, trabajo });
    await espera(10);
    expect(a.estado).toBe("en_curso");
    expect(cola.cancelar(b.id)).toBe(true);
    expect(cola.cancelar(a.id)).toBe(true);
    await cola.vaciar();
    expect([a.estado, b.estado]).toEqual(["cancelada", "cancelada"]);
    expect(cola.cancelar(a.id)).toBe(false);
  });

  it("registra cada uso en Gastos con duración y resultado", async () => {
    const { db, con } = montar([falso("a", 25)]);
    await con.activar("a");
    con.usar({ clave: "a", orden: "probar", agenteId: null });
    await con.cola.vaciar();
    const g = db.prepare("SELECT * FROM gastos").get() as Record<string, unknown>;
    expect(g).toMatchObject({ resultado: "hecha", real: 0, detalle: "listo", concepto: "conector a: probar" });
    expect(Number(g.duracion_ms)).toBeGreaterThanOrEqual(20);
    expect(g.conector_id).not.toBeNull();
  });
});

describe("API de conectores", () => {
  it("lista, activa, prueba (202) y consulta la cola", async () => {
    const db = abrirBaseDeDatos(":memory:");
    guardarAjustes(db, { carpeta_salidas: mkdtempSync(join(tmpdir(), "sl-salidas-")) });
    const con = new Conectores(db, [falso("a")]);
    const app = await crearServidor(db, { credenciales: credencialesEnMemoria(), conectores: con });
    const lista = (await app.inject({ method: "GET", url: "/api/conectores" })).json();
    expect(lista[0]).toMatchObject({ clave: "a", activado: false, deteccion: { instalado: true } });
    expect((await app.inject({ method: "POST", url: "/api/conectores/a/probar" })).statusCode).toBe(409);
    await app.inject({ method: "POST", url: "/api/conectores/a/activar" });
    const r = await app.inject({ method: "POST", url: "/api/conectores/a/probar" });
    expect(r.statusCode).toBe(202);
    await con.cola.vaciar();
    expect((await app.inject({ method: "GET", url: "/api/cola" })).json()[0].estado).toBe("hecha");
    const g = (await app.inject({ method: "GET", url: "/api/gastos" })).json();
    expect(g.lista[0]).toMatchObject({ conector: "Falso a", resultado: "hecha" });
  });

  it("no acepta una carpeta de salidas dentro de starlighters_studios", async () => {
    const app = await crearServidor(abrirBaseDeDatos(":memory:"), { credenciales: credencialesEnMemoria(), conectores: new Conectores(abrirBaseDeDatos(":memory:"), []) });
    const r = await app.inject({ method: "PUT", url: "/api/ajustes", payload: { carpeta_salidas: "C:\\Users\\aleja\\Documents\\starlighters_studios\\x" } });
    expect(r.statusCode).toBe(400);
  });
});

describe("utilidades", () => {
  it("no deja escribir fuera de la carpeta de salidas", () => {
    expect(() => dentroDe("C:\\Salidas", "..\\otro\\a.wav")).toThrow(/fuera/);
    expect(() => dentroDe("C:\\Salidas", "C:\\Windows\\a.wav")).toThrow(/fuera/);
    expect(dentroDe("C:\\Salidas", "voz\\a.wav")).toBe("C:\\Salidas\\voz\\a.wav");
  });

  it("crea y mide un WAV de silencio", () => {
    expect(duracionWav(wavSilencio(3))).toBe(3);
    expect(duracionWav(Buffer.from("no es audio"))).toBeNull();
  });

  it("renumera los subtítulos SRT desde 1", () => {
    const deFfmpeg = "0\n00:00:00,000 --> 00:00:03,680\nHola.\n\n1\n00:00:04,440 --> 00:00:06,280\nEl dragón\nvuela.\n";
    expect(renumerarSrt(deFfmpeg)).toBe(
      "1\r\n00:00:00,000 --> 00:00:03,680\r\nHola.\r\n\r\n2\r\n00:00:04,440 --> 00:00:06,280\r\nEl dragón\r\nvuela.\r\n",
    );
    expect(renumerarSrt("")).toBe("");
  });

  it("ErrorCancelado distingue cancelación y tiempo agotado", () => {
    expect(new ErrorCancelado("tiempo_agotado").message).toMatch(/tiempo/);
  });
});

describe("migración de la 1C", () => {
  it("reconstruye la tabla conectores de la 1A/1B sin perder filas y las deja desactivadas", () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-mig1c-"));
    const archivo = join(dir, "vieja.db");
    const vieja = new DatabaseSync(archivo);
    vieja.exec(`CREATE TABLE conectores (
      id INTEGER PRIMARY KEY, nombre TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('video','voz','imagen','busqueda','publicacion')),
      estado TEXT NOT NULL DEFAULT 'desconectado',
      uso_comercial TEXT NOT NULL DEFAULT 'por_verificar' CHECK (uso_comercial IN ('si','no','por_verificar')),
      referencia_clave TEXT, costo_mes REAL NOT NULL DEFAULT 0, respaldo_id INTEGER REFERENCES conectores(id));
      INSERT INTO conectores (nombre, tipo, estado) VALUES ('Viejo', 'voz', 'conectado');`);
    vieja.close();
    const db = abrirBaseDeDatos(archivo);
    expect(db.prepare("SELECT nombre, estado, config FROM conectores").get()).toEqual({ nombre: "Viejo", estado: "desactivado", config: "{}" });
    db.prepare("INSERT INTO conectores (clave, nombre, tipo) VALUES ('w', 'W', 'subtitulos')").run();
    expect(existsSync(archivo)).toBe(true);
  });
});
