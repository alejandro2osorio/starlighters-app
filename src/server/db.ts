import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { carpetaDeDatos } from "./datos.js";
import { COLUMNAS_1B, ESQUEMA } from "./esquema.js";

export function abrirBaseDeDatos(archivo = join(carpetaDeDatos(), "starlighters.db")) {
  const db = new DatabaseSync(archivo);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(ESQUEMA);
  migrar(db);
  return db;
}

/** Añade las columnas nuevas a una base creada con una versión anterior. */
function migrar(db: DatabaseSync) {
  for (const [tabla, columna, definicion] of COLUMNAS_1B) {
    const cols = db.prepare(`PRAGMA table_info(${tabla})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === columna)) {
      db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${definicion}`);
    }
  }
}
