import { mkdirSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { carpetaDeDatos } from "./datos.js";

export const AJUSTES_POR_DEFECTO = {
  /** "api" (clave de API, modo principal) o "sesion" (sesión de Claude del dueño, opcional). */
  modo_motor: "api",
  modelo_por_defecto: "claude-haiku-5-5",
  tope_mensual_usd: "5",
  ruta_agentes: "C:\\Users\\aleja\\Documents\\starlighters_studios\\.claude\\agents",
  ruta_fichas: "C:\\Users\\aleja\\Documents\\starlighters_studios\\empresa\\fichas-agentes.md",
  /** Vacío = <carpeta de datos>\salidas. Único lugar donde los conectores escriben. */
  carpeta_salidas: "",
  /** 1D: frenos de la mensajería entre agentes. */
  max_mensajes_tarea: "20",
  max_pasos: "8",
  /** "1" tras pulsar Parar todo: nada nuevo arranca hasta Reanudar. */
  parado: "0",
} as const;

export type ClaveAjuste = keyof typeof AJUSTES_POR_DEFECTO;
export type Ajustes = Record<ClaveAjuste, string>;

export function leerAjustes(db: DatabaseSync): Ajustes {
  const filas = db.prepare("SELECT clave, valor FROM ajustes").all() as { clave: string; valor: string }[];
  const a: Ajustes = { ...AJUSTES_POR_DEFECTO };
  for (const f of filas) if (f.clave in a) a[f.clave as ClaveAjuste] = f.valor;
  return a;
}

export function guardarAjustes(db: DatabaseSync, cambios: Partial<Ajustes>) {
  const st = db.prepare(
    "INSERT INTO ajustes (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor",
  );
  for (const [k, v] of Object.entries(cambios)) {
    if (!(k in AJUSTES_POR_DEFECTO) || v === undefined) continue;
    st.run(k, String(v));
  }
}

export function validarAjustes(c: Partial<Ajustes>): string | null {
  if (c.modo_motor !== undefined && !["api", "sesion"].includes(c.modo_motor)) return "Modo de motor no válido";
  if (c.tope_mensual_usd !== undefined) {
    const n = Number(c.tope_mensual_usd);
    if (!Number.isFinite(n) || n < 0) return "El tope mensual debe ser un número mayor o igual a 0";
  }
  for (const [k, min, max] of [["max_mensajes_tarea", 2, 200], ["max_pasos", 1, 50]] as const) {
    if (c[k] === undefined) continue;
    const n = Number(c[k]);
    if (!Number.isInteger(n) || n < min || n > max) return `${k === "max_pasos" ? "El máximo de pasos" : "El máximo de mensajes"} debe estar entre ${min} y ${max}.`;
  }
  if (c.parado !== undefined && !["0", "1"].includes(String(c.parado))) return "Valor de parado no válido";
  if (c.carpeta_salidas) {
    if (!isAbsolute(c.carpeta_salidas)) return "La carpeta de salidas debe ser una ruta completa (p. ej. D:\\Salidas).";
    if (/starlighters_studios/i.test(c.carpeta_salidas)) return "La carpeta de salidas no puede estar dentro de starlighters_studios.";
  }
  return null;
}

/** Carpeta de salidas: el único sitio donde los conectores pueden escribir. */
export function carpetaDeSalidas(db: DatabaseSync): string {
  const dir = resolve(leerAjustes(db).carpeta_salidas || join(carpetaDeDatos(), "salidas"));
  mkdirSync(dir, { recursive: true });
  return dir;
}
