export async function api<T = unknown>(ruta: string, opciones: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(`/api${ruta}`, {
    method: opciones.method ?? (opciones.body === undefined ? "GET" : "POST"),
    headers: opciones.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: opciones.body === undefined ? undefined : JSON.stringify(opciones.body),
  });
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
}

export interface MensajeChat { id: number; rol: "dueño" | "agente"; tipo: "pregunta" | "orden"; contenido: string; costo: number; fecha?: string }

export const lineas = (t: string | null | undefined) => (t ?? "").split(/\r?\n/).filter((l) => l.trim()).length;

export const ESTADOS: Record<string, string> = {
  libre: "Libre", trabajando: "Trabajando", esperando: "Esperando", sin_herramienta: "Sin herramienta",
};
