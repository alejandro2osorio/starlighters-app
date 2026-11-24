import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { carpetaDeDatos } from "./datos.js";
import { COLUMNAS_1B, definicionConectores, ESQUEMA } from "./esquema.js";

/**
 * 1C: `conectores` gana `clave`, `config`, los tipos «montaje» y «subtitulos» y el
 * estado desactivado/activado. SQLite no cambia CHECK con ALTER, así que se reconstruye.
 * Cualquier conector previo queda desactivado.
 */
function migrarConectores1C(db: DatabaseSync) {
  const fila = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='conectores'").get() as { sql: string } | undefined;
  if (!fila || fila.sql.includes("'subtitulos'")) return;
  db.exec("PRAGMA foreign_keys = OFF");
  db.exec("BEGIN");
  try {
    db.exec(definicionConectores("conectores_1c"));
    db.exec(`INSERT INTO conectores_1c (id, nombre, tipo, estado, uso_comercial, referencia_clave, costo_mes, respaldo_id)
      SELECT id, nombre, tipo, 'desactivado', uso_comercial, referencia_clave, costo_mes, respaldo_id FROM conectores`);
    db.exec("DROP TABLE conectores");
    db.exec("ALTER TABLE conectores_1c RENAME TO conectores");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

export function abrirBaseDeDatos(archivo = join(carpetaDeDatos(), "starlighters.db")) {
  const db = new DatabaseSync(archivo);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(ESQUEMA);
  migrar(db);
  return db;
}

/** Pone al día una base creada con una versión anterior. */
function migrar(db: DatabaseSync) {
  migrarConectores1C(db);
  for (const [tabla, columna, definicion] of COLUMNAS_1B) {
    const cols = db.prepare(`PRAGMA table_info(${tabla})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === columna)) {
      db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${definicion}`);
    }
  }
}
