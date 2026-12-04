import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { carpetaDeDatos } from "./datos.js";
import {
  AUDITORIA_APROBACIONES, COLUMNAS_1B, definicionAprobaciones, definicionConectores, definicionTareas, ESQUEMA, REGISTRO_BORRADOS,
} from "./esquema.js";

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

/**
 * 1D: `tareas` gana los estados entregada y devuelta y las columnas del hilo.
 * Mismo método que en la 1C: se reconstruye la tabla conservando sus filas.
 */
function migrarTareas1D(db: DatabaseSync) {
  const fila = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='tareas'").get() as { sql: string } | undefined;
  if (!fila || fila.sql.includes("'entregada'")) return;
  db.exec("PRAGMA foreign_keys = OFF");
  db.exec("BEGIN");
  try {
    db.exec(definicionTareas("tareas_1d"));
    db.exec(`INSERT INTO tareas_1d (id, video_id, agente_id, etapa, estado, intentos, costo)
      SELECT id, video_id, agente_id, etapa, estado, intentos, costo FROM tareas`);
    db.exec("DROP TABLE tareas");
    db.exec("ALTER TABLE tareas_1d RENAME TO tareas");
    db.exec("CREATE INDEX IF NOT EXISTS idx_tareas_video ON tareas(video_id)");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

/**
 * 1E: `aprobaciones` gana las decisiones pendiente/pausada/reanudada/cancelada y las columnas
 * de la solicitud. Se reconstruye conservando sus filas; después quedan los disparadores sin edición.
 */
function migrarAprobaciones1E(db: DatabaseSync) {
  const fila = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='aprobaciones'").get() as { sql: string } | undefined;
  if (!fila || fila.sql.includes("'pendiente'")) return;
  db.exec("PRAGMA foreign_keys = OFF");
  db.exec("BEGIN");
  try {
    db.exec(definicionAprobaciones("aprobaciones_1e"));
    db.exec(`INSERT INTO aprobaciones_1e (id, punto, salida_id, decision, nota, fecha)
      SELECT id, punto, salida_id, decision, nota, fecha FROM aprobaciones`);
    db.exec("DROP TABLE aprobaciones");
    db.exec("ALTER TABLE aprobaciones_1e RENAME TO aprobaciones");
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
  migrarTareas1D(db);
  migrarAprobaciones1E(db);
  db.exec(AUDITORIA_APROBACIONES);
  db.exec("CREATE INDEX IF NOT EXISTS idx_aprobaciones_solicitud ON aprobaciones(solicitud_id)");
  for (const [tabla, columna, definicion] of COLUMNAS_1B) {
    const cols = db.prepare(`PRAGMA table_info(${tabla})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === columna)) {
      db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${definicion}`);
    }
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tareas_hilo ON tareas(hilo_id);
    CREATE INDEX IF NOT EXISTS idx_mensajes_para ON mensajes(para, leido);
    CREATE INDEX IF NOT EXISTS idx_gastos_tarea ON gastos(tarea_id);
    CREATE INDEX IF NOT EXISTS idx_gastos_chat ON gastos(chat_id);
    CREATE INDEX IF NOT EXISTS idx_aprobaciones_video ON aprobaciones(video_id);`);
  // Gestión de datos: solo se añaden columnas y una tabla; ninguna fila existente cambia.
  db.exec(REGISTRO_BORRADOS);
}
