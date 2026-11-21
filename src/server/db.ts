import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { carpetaDeDatos } from "./datos.js";
import { ESQUEMA } from "./esquema.js";

export function abrirBaseDeDatos(archivo = join(carpetaDeDatos(), "starlighters.db")) {
  const db = new DatabaseSync(archivo);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(ESQUEMA);
  return db;
}
