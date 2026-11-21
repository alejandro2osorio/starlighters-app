import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "../src/server/db.js";
import { crearServidor } from "../src/server/app.js";
import { carpetaDeDatos } from "../src/server/datos.js";
import { TABLAS } from "../src/server/esquema.js";

describe("base de datos", () => {
  it("crea las 13 tablas en la carpeta de datos, fuera del proyecto", () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-"));
    process.env.STARLIGHTERS_DATA_DIR = dir;
    expect(carpetaDeDatos()).toBe(dir);
    const db = abrirBaseDeDatos();
    const nombres = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((f) => f.name);
    expect(TABLAS).toHaveLength(13);
    for (const t of TABLAS) expect(nombres).toContain(t);
    expect(existsSync(join(dir, "starlighters.db"))).toBe(true);
    expect(dir.startsWith(process.cwd())).toBe(false);
  });

  it("respeta las restricciones", () => {
    const db = abrirBaseDeDatos(":memory:");
    db.exec(`INSERT INTO agentes (nombre, cargo) VALUES ('Andrés','Dirección')`);
    expect(() => db.exec(`INSERT INTO nichos (texto, origen, estado) VALUES ('x','dueño','raro')`)).toThrow();
  });
});

describe("servidor", () => {
  it("responde /api/salud con las 13 tablas", async () => {
    const app = await crearServidor(abrirBaseDeDatos(":memory:"));
    const r = await app.inject({ method: "GET", url: "/api/salud" });
    expect(r.json()).toEqual({ ok: true, tablas: 13 });
  });
});
