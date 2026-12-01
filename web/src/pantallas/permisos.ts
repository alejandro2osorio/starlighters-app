import { api, type Conector } from "../api";

/**
 * Cambia el permiso de un agente sobre un conector con la misma ruta y el mismo cuerpo que la pantalla de la fase 1C:
 * se conservan el tope y «Pide aprobación» que ya tuviera, y un permiso nuevo nace pidiendo aprobación.
 */
export function ponerPermiso(c: Conector, agenteId: number, cambios: { permitido: boolean; exige_aprobacion?: boolean }) {
  const p = c.permisos.find((x) => x.agente_id === agenteId);
  return api(`/conectores/${c.clave}/permisos/${agenteId}`, {
    method: "PUT",
    body: { tope: p?.tope ?? null, exige_aprobacion: p ? !!p.exige_aprobacion : true, ...cambios },
  });
}

/** Estado de un conector en palabras sencillas. */
export function estadoConector(c: Conector): { texto: string; tono: "acento" | "neutro" | "peligro" | "apagado" } {
  if (c.futuro) return { texto: "Pronto", tono: "apagado" };
  if (!c.deteccion.instalado) return { texto: "Falta instalar", tono: "peligro" };
  if (c.activado) return { texto: "Listo para usar", tono: "acento" };
  return { texto: "Apagado", tono: "neutro" };
}

/** Nombre corto: «FFmpeg (montaje y render)» → «FFmpeg». */
export const nombreCorto = (c: Conector) => c.nombre.replace(/\s*\(.*\)\s*$/, "");
