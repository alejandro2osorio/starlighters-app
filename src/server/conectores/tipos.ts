import type { TIPOS_CONECTOR } from "../esquema.js";

export type TipoConector = (typeof TIPOS_CONECTOR)[number];
export type UsoComercial = "si" | "no" | "por_verificar";

/** Órdenes genéricas: los agentes piden esto, nunca una plataforma concreta. */
export type OrdenGenerica =
  | "montar_video" | "generar_voz" | "generar_subtitulos" | "generar_imagen" | "buscar_imagen"
  | "generar_clip" | "publicar";

export interface Deteccion {
  instalado: boolean;
  /** Frase corta para la pantalla. */
  detalle: string;
  version?: string;
  /** Rutas y capacidades encontradas (p. ej. NVENC). */
  extra?: Record<string, string | boolean | null>;
}

export interface Contexto {
  /** Carpeta donde el conector puede escribir (dentro de la carpeta de salidas). */
  carpeta: string;
  señal: AbortSignal;
  config: Record<string, string>;
  /** Detección de otros conectores, para usar FFmpeg desde Whisper, por ejemplo. */
  detectarOtro: (clave: string) => Promise<Deteccion>;
  configDe: (clave: string) => Record<string, string>;
  /** Si otro conector está activado (un conector desactivado no se usa ni de forma indirecta). */
  estaActivo: (clave: string) => boolean;
}

export interface ResultadoUso {
  /** Resumen de una o dos frases. */
  resumen: string;
  /** Archivos creados, siempre dentro de la carpeta de salidas. */
  archivos: string[];
  datos?: Record<string, unknown>;
}

export interface CampoConfig { clave: string; etiqueta: string; ayuda?: string }

export interface DefinicionConector {
  clave: string;
  nombre: string;
  tipo: TipoConector;
  ordenes: OrdenGenerica[];
  usoComercial: UsoComercial;
  notaLicencia: string;
  /** Las tareas pesadas pasan por la cola, una a la vez. */
  pesado: boolean;
  /** Límite de tiempo por defecto de una orden y de la prueba, en minutos. */
  limiteMinutos: number;
  limitePruebaMinutos: number;
  camposConfig: CampoConfig[];
  /** Pasos para instalarlo si falta. */
  instrucciones: string[];
  /** Conector vacío: aún no hace nada (fases posteriores). */
  futuro?: boolean;
  detectar(config: Record<string, string>, otro: (clave: string) => Promise<Deteccion>): Promise<Deteccion>;
  /** Tarea mínima de prueba (p. ej. un clip de 3 s). */
  probar(ctx: Contexto): Promise<ResultadoUso>;
  ejecutar?(orden: OrdenGenerica, entrada: Record<string, unknown>, ctx: Contexto): Promise<ResultadoUso>;
}
