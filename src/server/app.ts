import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { TABLAS } from "./esquema.js";

export async function crearServidor(db: DatabaseSync) {
  const app = Fastify();

  app.get("/api/salud", async () => {
    const filas = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as { name: string }[];
    const existentes = new Set(filas.map((f) => f.name));
    return { ok: true, tablas: TABLAS.filter((t) => existentes.has(t)).length };
  });

  const web = resolve(import.meta.dirname, "../../web/dist");
  if (existsSync(web)) await app.register(fastifyStatic, { root: web });
  return app;
}
