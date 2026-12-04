/** Las 13 tablas de la sección 4 de la especificación. */
export const TABLAS = [
  "canales", "nichos", "agentes", "conectores", "permisos", "videos", "tareas",
  "mensajes", "chats", "salidas", "aprobaciones", "gastos", "ajustes",
] as const;

const ahora = "TEXT NOT NULL DEFAULT (datetime('now'))";

/** Tipos de conector. 1C añade «montaje» (FFmpeg) y «subtitulos» (Whisper). */
export const TIPOS_CONECTOR = ["video", "voz", "imagen", "busqueda", "publicacion", "montaje", "subtitulos"] as const;

/** Definición de `conectores`; la usa también la migración de la 1C. Todo conector nace desactivado. */
export function definicionConectores(nombre: string) {
  return `CREATE TABLE IF NOT EXISTS ${nombre} (
  id INTEGER PRIMARY KEY, clave TEXT UNIQUE, nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN (${TIPOS_CONECTOR.map((t) => `'${t}'`).join(",")})),
  estado TEXT NOT NULL DEFAULT 'desactivado' CHECK (estado IN ('desactivado','activado')),
  uso_comercial TEXT NOT NULL DEFAULT 'por_verificar'
    CHECK (uso_comercial IN ('si','no','por_verificar')),
  referencia_clave TEXT, costo_mes REAL NOT NULL DEFAULT 0,
  respaldo_id INTEGER REFERENCES conectores(id),
  config TEXT NOT NULL DEFAULT '{}'
);`;
}

/**
 * Estados de una tarea. 1D usa pendiente, en_curso, entregada, devuelta y bloqueada;
 * esperando_aprobacion y hecha quedan para la 1E (aprobaciones).
 */
export const ESTADOS_TAREA = ["pendiente", "en_curso", "entregada", "devuelta", "bloqueada", "esperando_aprobacion", "hecha"] as const;

/**
 * Definición de `tareas`; la usa también la migración de la 1D.
 * Un hilo es una orden del dueño: la tarea raíz tiene hilo_id = su propio id y las
 * tareas que Andrés reparte apuntan a ella. ordenante_id NULL = la ordenó el dueño.
 */
export function definicionTareas(nombre: string) {
  return `CREATE TABLE IF NOT EXISTS ${nombre} (
  id INTEGER PRIMARY KEY, video_id INTEGER REFERENCES videos(id),
  agente_id INTEGER REFERENCES agentes(id), etapa TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN (${ESTADOS_TAREA.map((t) => `'${t}'`).join(",")})),
  intentos INTEGER NOT NULL DEFAULT 0, costo REAL NOT NULL DEFAULT 0,
  hilo_id INTEGER REFERENCES tareas(id), ordenante_id INTEGER REFERENCES agentes(id),
  titulo TEXT, creado TEXT NOT NULL DEFAULT (datetime('now')), actualizado TEXT
);`;
}

/**
 * 1E: decisiones en `aprobaciones`. Es un registro que solo crece (sin edición):
 * - Una fila «pendiente» es una solicitud: qué se aprueba (punto del flujo o uso de un conector),
 *   quién lo pide, el costo hasta ese momento y la salida que se previsualiza.
 * - Cada decisión del dueño es una fila nueva que apunta a su solicitud (solicitud_id).
 *   «devuelta» = rechazada con comentario. «cancelada» = Parar todo o video cancelado.
 */
export const DECISIONES = ["pendiente", "aprobada", "devuelta", "pausada", "reanudada", "cancelada"] as const;

export function definicionAprobaciones(nombre: string) {
  return `CREATE TABLE IF NOT EXISTS ${nombre} (
  id INTEGER PRIMARY KEY, punto TEXT, salida_id INTEGER REFERENCES salidas(id),
  decision TEXT NOT NULL CHECK (decision IN (${DECISIONES.map((d) => `'${d}'`).join(",")})),
  nota TEXT, fecha TEXT NOT NULL DEFAULT (datetime('now')),
  solicitud_id INTEGER REFERENCES ${nombre}(id),
  tipo TEXT NOT NULL DEFAULT 'punto' CHECK (tipo IN ('punto','conector')),
  video_id INTEGER REFERENCES videos(id), tarea_id INTEGER REFERENCES tareas(id),
  agente_id INTEGER REFERENCES agentes(id), conector_id INTEGER REFERENCES conectores(id),
  costo REAL NOT NULL DEFAULT 0, detalle TEXT
);`;
}

/** Sin edición: las filas de `aprobaciones` no se cambian ni se borran. */
export const AUDITORIA_APROBACIONES = `
CREATE TRIGGER IF NOT EXISTS aprobaciones_sin_cambios BEFORE UPDATE ON aprobaciones
BEGIN SELECT RAISE(ABORT, 'El registro de aprobaciones no se edita.'); END;
CREATE TRIGGER IF NOT EXISTS aprobaciones_sin_borrar BEFORE DELETE ON aprobaciones
BEGIN SELECT RAISE(ABORT, 'El registro de aprobaciones no se borra.'); END;`;

export const ESQUEMA = `
CREATE TABLE IF NOT EXISTS canales (
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, handle TEXT, nicho TEXT,
  idioma TEXT NOT NULL DEFAULT 'es', tono TEXT, voz_fija TEXT, estilo_visual TEXT,
  reglas_legales TEXT, estado_youtube TEXT NOT NULL DEFAULT 'desconectado',
  creado ${ahora}
);
CREATE TABLE IF NOT EXISTS nichos (
  id INTEGER PRIMARY KEY, texto TEXT NOT NULL,
  origen TEXT NOT NULL CHECK (origen IN ('dueño','andres')),
  ficha_evaluacion TEXT,
  estado TEXT NOT NULL DEFAULT 'propuesto'
    CHECK (estado IN ('propuesto','evaluado','abierto','guardado','descartado')),
  creado ${ahora}
);
CREATE TABLE IF NOT EXISTS agentes (
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL UNIQUE, cargo TEXT NOT NULL,
  instrucciones TEXT, modelo TEXT, tope_gasto REAL,
  estado TEXT NOT NULL DEFAULT 'libre'
    CHECK (estado IN ('libre','trabajando','esperando','sin_herramienta')),
  activo INTEGER NOT NULL DEFAULT 1,
  recibe TEXT, entrega TEXT, habla_con TEXT, herramientas TEXT,
  pide_aprobacion TEXT, si_falla TEXT,
  limite_salida INTEGER NOT NULL DEFAULT 1500,
  ficha_completa TEXT, origen TEXT
);
${definicionConectores("conectores")}
CREATE TABLE IF NOT EXISTS permisos (
  id INTEGER PRIMARY KEY,
  agente_id INTEGER NOT NULL REFERENCES agentes(id) ON DELETE CASCADE,
  conector_id INTEGER NOT NULL REFERENCES conectores(id) ON DELETE CASCADE,
  tope REAL, exige_aprobacion INTEGER NOT NULL DEFAULT 1,
  UNIQUE (agente_id, conector_id)
);
CREATE TABLE IF NOT EXISTS videos (
  id INTEGER PRIMARY KEY, canal_id INTEGER NOT NULL REFERENCES canales(id),
  tema TEXT NOT NULL, etapa_actual TEXT NOT NULL DEFAULT 'plan',
  costo_acumulado REAL NOT NULL DEFAULT 0, estado TEXT NOT NULL DEFAULT 'en_curso',
  creado ${ahora}
);
${definicionTareas("tareas")}
CREATE TABLE IF NOT EXISTS mensajes (
  id INTEGER PRIMARY KEY, de TEXT NOT NULL, para TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('orden','resultado','pregunta','observacion')),
  tarea_id INTEGER REFERENCES tareas(id), contenido TEXT NOT NULL, fecha ${ahora},
  de_id INTEGER REFERENCES agentes(id), para_id INTEGER REFERENCES agentes(id),
  salida_id INTEGER REFERENCES salidas(id), costo REAL NOT NULL DEFAULT 0,
  leido INTEGER NOT NULL DEFAULT 0, aviso TEXT
);
CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY, agente_id INTEGER NOT NULL REFERENCES agentes(id),
  rol TEXT NOT NULL CHECK (rol IN ('dueño','agente')),
  tipo TEXT NOT NULL CHECK (tipo IN ('pregunta','orden')),
  contenido TEXT NOT NULL, costo REAL NOT NULL DEFAULT 0, fecha ${ahora}
);
CREATE TABLE IF NOT EXISTS salidas (
  id INTEGER PRIMARY KEY, video_id INTEGER REFERENCES videos(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('texto','imagen','audio','video','informe')),
  titulo TEXT NOT NULL, contenido TEXT, ruta_medio TEXT, version INTEGER NOT NULL DEFAULT 1,
  estado TEXT NOT NULL DEFAULT 'borrador'
    CHECK (estado IN ('borrador','aprobada','descartada','descargada')),
  creado ${ahora},
  tarea_id INTEGER REFERENCES tareas(id), agente_id INTEGER REFERENCES agentes(id),
  ruta_descarga TEXT
);
${definicionAprobaciones("aprobaciones")}
CREATE TABLE IF NOT EXISTS gastos (
  id INTEGER PRIMARY KEY, conector_id INTEGER REFERENCES conectores(id),
  agente_id INTEGER REFERENCES agentes(id), video_id INTEGER REFERENCES videos(id),
  estimado REAL NOT NULL DEFAULT 0, real REAL, fecha ${ahora},
  chat_id INTEGER REFERENCES chats(id), concepto TEXT,
  duracion_ms INTEGER, resultado TEXT, detalle TEXT,
  tarea_id INTEGER REFERENCES tareas(id)
);
CREATE TABLE IF NOT EXISTS ajustes (
  clave TEXT PRIMARY KEY, valor TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tareas_video ON tareas(video_id);
CREATE INDEX IF NOT EXISTS idx_mensajes_tarea ON mensajes(tarea_id);
CREATE INDEX IF NOT EXISTS idx_chats_agente ON chats(agente_id);
CREATE INDEX IF NOT EXISTS idx_gastos_video ON gastos(video_id);
CREATE INDEX IF NOT EXISTS idx_salidas_video ON salidas(video_id);
`;

/** Columnas añadidas en la fase 1B, para bases de datos creadas en la 1A. */
export const COLUMNAS_1B: [tabla: string, columna: string, definicion: string][] = [
  ["agentes", "recibe", "TEXT"],
  ["agentes", "entrega", "TEXT"],
  ["agentes", "habla_con", "TEXT"],
  ["agentes", "herramientas", "TEXT"],
  ["agentes", "pide_aprobacion", "TEXT"],
  ["agentes", "si_falla", "TEXT"],
  ["agentes", "limite_salida", "INTEGER NOT NULL DEFAULT 1500"],
  ["agentes", "ficha_completa", "TEXT"],
  ["agentes", "origen", "TEXT"],
  ["gastos", "chat_id", "INTEGER REFERENCES chats(id)"],
  ["gastos", "concepto", "TEXT"],
  // 1C: registro de cada uso de un conector.
  ["gastos", "duracion_ms", "INTEGER"],
  ["gastos", "resultado", "TEXT"],
  ["gastos", "detalle", "TEXT"],
  // 1D: mensajería entre agentes y Bandeja. Los mensajes «para» = 'dueño' forman la Bandeja.
  ["mensajes", "de_id", "INTEGER REFERENCES agentes(id)"],
  ["mensajes", "para_id", "INTEGER REFERENCES agentes(id)"],
  ["mensajes", "salida_id", "INTEGER REFERENCES salidas(id)"],
  ["mensajes", "costo", "REAL NOT NULL DEFAULT 0"],
  ["mensajes", "leido", "INTEGER NOT NULL DEFAULT 0"],
  ["mensajes", "aviso", "TEXT"],
  ["salidas", "tarea_id", "INTEGER REFERENCES tareas(id)"],
  ["salidas", "agente_id", "INTEGER REFERENCES agentes(id)"],
  ["gastos", "tarea_id", "INTEGER REFERENCES tareas(id)"],
  // 1E: archivo creado al pulsar Descargar (dentro de la carpeta de salidas).
  ["salidas", "ruta_descarga", "TEXT"],
  // Gestión de datos: «archivado» oculta (se deshace); «eliminado» marca lo borrado que aún
  // referencian gastos o aprobaciones (su contenido se vacía, pero la fila queda para no romper ese historial).
  ["videos", "archivado", "TEXT"],
  ["videos", "eliminado", "TEXT"],
  ["tareas", "archivado", "TEXT"],
  ["tareas", "eliminado", "TEXT"],
  ["salidas", "archivado", "TEXT"],
  ["salidas", "eliminado", "TEXT"],
  ["chats", "eliminado", "TEXT"],
];

/**
 * Gestión de datos: registro simple de lo que se borra (qué, cuándo, cuántos).
 * No es una de las 13 tablas de la especificación: es un anexo que solo crece.
 */
export const REGISTRO_BORRADOS = `
CREATE TABLE IF NOT EXISTS borrados (
  id INTEGER PRIMARY KEY, fecha TEXT NOT NULL DEFAULT (datetime('now')),
  que TEXT NOT NULL, cantidad INTEGER NOT NULL DEFAULT 0, detalle TEXT
);`;
