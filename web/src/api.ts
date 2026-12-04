export async function api<T = unknown>(ruta: string, opciones: { method?: string; body?: unknown } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api${ruta}`, {
      method: opciones.method ?? (opciones.body === undefined ? "GET" : "POST"),
      headers: opciones.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: opciones.body === undefined ? undefined : JSON.stringify(opciones.body),
    });
  } catch {
    throw new Error("No hay conexión con la app. Revisa que siga abierta en esta PC");
  }
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((datos as { error?: string }).error ?? `Error ${r.status}`);
  return datos as T;
}

export const usd = (n: number | null | undefined) => {
  const v = Number(n ?? 0);
  return `${v > 0 && v < 0.01 ? v.toFixed(4) : v.toFixed(2)} USD`;
};

export interface ResumenAgente {
  id: number; nombre: string; cargo: string; estado: string; activo: number;
  modelo: string | null; tope_gasto: number | null; origen: string | null; gasto_mes: number;
}

export interface Agente extends Omit<ResumenAgente, "gasto_mes"> {
  instrucciones: string | null; recibe: string | null; entrega: string | null; habla_con: string | null;
  herramientas: string | null; pide_aprobacion: string | null; si_falla: string | null;
  limite_salida: number; ficha_completa: string | null; lineas?: number;
}

export interface Modelo { id: string; nombre: string; precio: { entrada: number; salida: number } }

export interface Ajustes {
  modo_motor: "api" | "sesion"; modelo_por_defecto: string; tope_mensual_usd: string;
  ruta_agentes: string; ruta_fichas: string; carpeta_salidas: string; clave_guardada: boolean; modelos: Modelo[];
  max_mensajes_tarea: string; max_pasos: string; parado: string;
}

export interface EstadoApp {
  parado: boolean; turnos_en_cola: number; trabajando: string | null; bandeja_sin_leer: number; aprobaciones_pendientes: number;
}

/** 1E: solicitud de aprobación tal como la lista el servidor. */
export interface Solicitud {
  id: number; tipo: "punto" | "conector"; punto: string; punto_nombre: string; fecha: string; estado: string;
  nota: string | null; fecha_decision: string | null; pide: string | null; autor: string | null; conector: string | null;
  video_id: number | null; video_tema: string | null; hilo_id: number | null; costo: number; costo_actual: number; detalle: string | null;
  salida_id: number | null; salida_titulo: string | null; salida_tipo: string | null; salida_contenido: string | null;
  salida_version: number | null; devoluciones: number | null; max_devoluciones: number;
  video_eliminado?: number; salida_eliminada?: number;
}

export interface Salida {
  id: number; tipo: "texto" | "imagen" | "audio" | "video" | "informe"; titulo: string; contenido: string | null;
  ruta_medio: string | null; version: number; estado: string; creado: string; ruta_descarga: string | null;
  agente: string | null; video_tema: string | null; hilo_id: number | null; etapa: string | null; espera_aprobacion: boolean;
  archivado: string | null;
}

export interface Video {
  id: number; tema: string; canal: string; etapa_actual: string; estado: string; costo: number; creado: string; archivado: string | null;
  etapas: { clave: string; nombre: string; estado: string; hilo?: number | null }[];
}

export const ESTADOS_SALIDA: Record<string, string> = { borrador: "Borrador", aprobada: "Aprobada", descartada: "Descartada", descargada: "Descargada" };
export const ESTADOS_SOLICITUD: Record<string, string> = {
  pendiente: "Pendiente", reanudada: "Pendiente", pausada: "Pausada", aprobada: "Aprobada", devuelta: "Rechazada", cancelada: "Cancelada",
};
export const ESTADOS_VIDEO: Record<string, string> = {
  en_curso: "En curso", esperando_aprobacion: "Esperando aprobación", pausado: "Pausado", detenido: "Detenido",
  cancelado: "Cancelado", publicacion_aprobada: "Publicación aprobada (sin subir)",
};

export interface ElementoBandeja {
  id: number; de: string; tipo: TipoMensaje; contenido: string; fecha: string; leido: number; aviso: string | null; costo: number;
  tarea_id: number | null; hilo_id: number | null; hilo_titulo: string | null; hilo_estado: string | null;
  salida_id: number | null; salida_titulo: string | null; salida_contenido: string | null; salida_tipo: string | null; respondida: number;
}

export type TipoMensaje = "orden" | "pregunta" | "resultado" | "observacion";
export const TIPOS: Record<TipoMensaje, string> = { orden: "Orden", pregunta: "Pregunta", resultado: "Resultado", observacion: "Observación" };

export const ESTADOS_TAREA: Record<string, string> = {
  pendiente: "Pendiente", en_curso: "En curso", entregada: "Entregada", devuelta: "Devuelta", bloqueada: "Bloqueada",
  esperando_aprobacion: "Esperando aprobación", hecha: "Hecha",
};

export const fecha = (f: string | null | undefined) => (f ? new Date(f.replace(" ", "T") + "Z").toLocaleString() : "—");

export interface MensajeChat { id: number; rol: "dueño" | "agente"; tipo: "pregunta" | "orden"; contenido: string; costo: number; fecha?: string }

export const lineas = (t: string | null | undefined) => (t ?? "").split(/\r?\n/).filter((l) => l.trim()).length;

export const ESTADOS: Record<string, string> = {
  libre: "Libre", trabajando: "Trabajando", esperando: "Esperando", sin_herramienta: "Sin herramienta",
};

/** Conector del catálogo tal como lo lista el servidor (1C). */
export interface PermisoConector { agente_id: number; nombre: string; tope: number | null; exige_aprobacion: number }
export interface Conector {
  id: number; clave: string; nombre: string; tipo: string; ordenes: string[];
  activado: boolean; futuro: boolean; pesado: boolean; uso_comercial: "si" | "no" | "por_verificar"; nota_licencia: string; costo_mes?: number;
  deteccion: { instalado: boolean; detalle: string; version?: string; extra?: Record<string, unknown> };
  instrucciones: string[]; campos_config: { clave: string; etiqueta: string; ayuda?: string }[];
  config: Record<string, string>; permisos: PermisoConector[]; usos: { n: number; ultimo: string | null };
}
export interface TareaCola {
  id: number; titulo: string; conector: string; estado: string; limiteMs: number;
  creada: string; inicio?: string; duracionMs?: number; resumen?: string; error?: string; archivos?: string[];
}
export const TIPOS_CONECTOR: Record<string, string> = {
  montaje: "Montaje y render de video", voz: "Voz", subtitulos: "Subtítulos", imagen: "Imágenes",
  video: "Video", busqueda: "Búsqueda", publicacion: "Publicación",
};
export const LICENCIAS: Record<string, string> = { si: "Uso comercial: sí", no: "Uso comercial: no", por_verificar: "Uso comercial: por verificar" };
export const ESTADOS_COLA: Record<string, string> = {
  en_espera: "En espera", en_curso: "En curso", hecha: "Hecha", error: "Error", cancelada: "Cancelada", tiempo_agotado: "Tiempo agotado",
};

/* ---- Gestión de datos ---- */
export type ClaseDatos = "videos" | "hilos" | "salidas" | "chats";
export interface ConteoDatos { videos: number; hilos: number; tareas: number; mensajes: number; salidas: number; chats: number }
export interface BloqueoDatos { id: number; nombre: string; motivo: string }
export interface PreviaBorrado { conteo: ConteoDatos; archivos: number; nombres: string[]; bloqueados: BloqueoDatos[] }
export interface ResumenReinicio {
  borra: ConteoDatos;
  conserva: { agentes: number; conectores: number; permisos: number; gastos: number; aprobaciones: number; ajustes: number };
  motivos: string[];
}
export interface EntradaBorrado { id: number; fecha: string; que: string; cantidad: number; detalle: string | null }
export interface ChatAgente { id: number; nombre: string; cargo: string; mensajes: number; ultimo: string | null }

/** «3 videos, 1 conversación y 12 mensajes»: lo que se verá afectado, en una frase. */
export function fraseConteo(c: Partial<ConteoDatos> & { archivos?: number }) {
  const nombres: [keyof ConteoDatos, string, string][] = [
    ["videos", "video", "videos"], ["hilos", "conversación", "conversaciones"], ["tareas", "tarea", "tareas"],
    ["mensajes", "mensaje", "mensajes"], ["salidas", "salida", "salidas"], ["chats", "mensaje de chat", "mensajes de chat"],
  ];
  const partes = nombres.filter(([k]) => (c[k] ?? 0) > 0).map(([k, uno, varios]) => `${c[k]} ${c[k] === 1 ? uno : varios}`);
  if (!partes.length) return "nada";
  return partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}`;
}
