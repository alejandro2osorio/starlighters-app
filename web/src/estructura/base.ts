import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { EstadoApp, ResumenAgente } from "../api";
import type { NombreIcono } from "../ui/iconos";

/* ------------------------------------------------------------------ */
/* Pantallas y menú                                                    */
/* ------------------------------------------------------------------ */
export type ClavePantalla =
  | "inicio" | "produccion" | "bandeja" | "agentes" | "conectores" | "conversaciones"
  | "canales" | "nichos" | "informes" | "gastos" | "ajustes";

export interface InfoPantalla { clave: ClavePantalla; nombre: string; icono: NombreIcono; pronto?: boolean }

export const GRUPOS: { nombre: string; pantallas: InfoPantalla[] }[] = [
  { nombre: "Trabajo", pantallas: [
    { clave: "inicio", nombre: "Inicio", icono: "inicio" },
    { clave: "produccion", nombre: "Producción", icono: "produccion" },
    { clave: "bandeja", nombre: "Bandeja", icono: "bandeja" },
  ] },
  { nombre: "Equipo", pantallas: [
    { clave: "agentes", nombre: "Agentes", icono: "agentes" },
    { clave: "conectores", nombre: "Conectores", icono: "conectores" },
    { clave: "conversaciones", nombre: "Conversaciones", icono: "conversaciones" },
  ] },
  { nombre: "Canales", pantallas: [
    { clave: "canales", nombre: "Canales", icono: "canales", pronto: true },
    { clave: "nichos", nombre: "Nichos", icono: "nichos", pronto: true },
    { clave: "informes", nombre: "Informes", icono: "informes", pronto: true },
  ] },
  { nombre: "Control", pantallas: [
    { clave: "gastos", nombre: "Gastos", icono: "gastos" },
    { clave: "ajustes", nombre: "Ajustes", icono: "ajustes" },
  ] },
];
export const PANTALLAS = GRUPOS.flatMap((g) => g.pantallas);
export const infoPantalla = (c: string) => PANTALLAS.find((p) => p.clave === c) ?? PANTALLAS[0];

/* ------------------------------------------------------------------ */
/* Ruta en la dirección (#/bandeja/aprobaciones/9): sobrevive a recargar */
/* ------------------------------------------------------------------ */
const leerRuta = () => {
  const partes = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const pantalla = infoPantalla(partes[0] ?? "inicio").clave;
  return { pantalla, partes: partes.slice(1) };
};

export function useRuta() {
  const [ruta, setRuta] = useState(leerRuta);
  useEffect(() => {
    const f = () => setRuta(leerRuta());
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  const ir = useCallback((destino: string) => {
    const h = `#/${destino.replace(/^#?\/?/, "")}`;
    if (location.hash !== h) location.hash = h; else setRuta(leerRuta());
  }, []);
  /** Cambia la ruta sin añadir un paso al historial (abrir o cerrar un panel). */
  const reemplazar = useCallback((destino: string) => {
    history.replaceState(null, "", `#/${destino.replace(/^#?\/?/, "")}`);
    setRuta(leerRuta());
  }, []);
  return { ...ruta, ir, reemplazar };
}

/* ------------------------------------------------------------------ */
/* Preferencias visuales: única excepción guardada en localStorage      */
/* ------------------------------------------------------------------ */
export function usePreferencia<T>(clave: string, inicial: T) {
  const k = `starlighters.${clave}`;
  const [valor, setValor] = useState<T>(() => {
    try { const v = localStorage.getItem(k); return v === null ? inicial : (JSON.parse(v) as T); } catch { return inicial; }
  });
  useEffect(() => { try { localStorage.setItem(k, JSON.stringify(valor)); } catch { /* sin almacenamiento: no pasa nada */ } }, [k, valor]);
  return [valor, setValor] as const;
}

/* ------------------------------------------------------------------ */
/* Contexto común a todas las pantallas                                */
/* ------------------------------------------------------------------ */
export interface Gasto { mes: number; tope: number }
export interface ContextoApp {
  estado: EstadoApp | null;
  gasto: Gasto | null;
  agentes: ResumenAgente[];
  /** Sube cada vez que cambia algo en segundo plano: las pantallas se recargan. */
  version: number;
  refrescar: () => void;
  ruta: { pantalla: ClavePantalla; partes: string[] };
  ir: (destino: string) => void;
  reemplazar: (destino: string) => void;
  abrirChat: (agenteId?: number) => void;
  nuevoVideo: () => void;
}
export const CtxApp = createContext<ContextoApp | null>(null);
export const useApp = () => {
  const c = useContext(CtxApp);
  if (!c) throw new Error("Falta el contexto de la app");
  return c;
};
