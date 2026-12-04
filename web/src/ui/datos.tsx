import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fraseConteo, type BloqueoDatos, type ClaseDatos, type PreviaBorrado } from "../api";
import { useAvisos } from "./avisos";
import { Boton } from "./componentes";

/**
 * Gestión de datos en las listas: selección múltiple, Archivar (con Deshacer), Restaurar y Borrar definitivamente
 * (con confirmación que dice cuántos elementos se verán afectados). El servidor decide qué está en curso.
 */

const NOMBRES: Record<ClaseDatos, [string, string]> = {
  videos: ["video", "videos"], hilos: ["conversación", "conversaciones"], salidas: ["salida", "salidas"], chats: ["chat", "chats"],
};
export const cuantos = (clase: ClaseDatos, n: number) => `${n} ${NOMBRES[clase][n === 1 ? 0 : 1]}`;

/** Selección de una lista; se limpia sola cuando un elemento deja de estar visible. */
export function useSeleccion<T extends { id: number }>(visibles: T[], reinicio?: unknown) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  useEffect(() => { setSel(new Set()); }, [reinicio]);
  useEffect(() => { setSel((s) => { const n = new Set([...s].filter((id) => visibles.some((v) => v.id === id))); return n.size === s.size ? s : n; }); }, [visibles]);
  const elegidos = useMemo(() => visibles.filter((v) => sel.has(v.id)), [visibles, sel]);
  const todas = visibles.length > 0 && visibles.every((v) => sel.has(v.id));
  return {
    sel, elegidos, todas,
    marcar: (id: number) => setSel((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; }),
    marcarTodas: () => setSel(todas ? new Set() : new Set(visibles.map((v) => v.id))),
    poner: (ids: number[]) => setSel(new Set(ids)),
    limpiar: () => setSel(new Set()),
  };
}

const textoBloqueos = (b: BloqueoDatos[]) =>
  b.length === 1 ? `${b[0].nombre} ${b[0].motivo}` : `${b.length} están en curso (${b.map((x) => x.nombre).join(", ")}). Cancélalos primero.`;

/** Archivar, restaurar y borrar elementos de una clase. Devuelve true si la acción se hizo. */
export function useAccionesDatos(clase: ClaseDatos, alCambiar: () => void) {
  const { avisar, confirmarDetalle } = useAvisos();
  const [ocupado, setOcupado] = useState(false);

  const ejecutar = useCallback(async (f: () => Promise<void>) => {
    setOcupado(true);
    try { await f(); return true; } catch (e) { avisar((e as Error).message, { tono: "error" }); return false; } finally { setOcupado(false); alCambiar(); }
  }, [avisar, alCambiar]);

  const restaurarIds = useCallback((ids: number[]) => api("/datos/restaurar", { body: { clase, ids } }), [clase]);
  const archivarIds = useCallback((ids: number[]) => api("/datos/archivar", { body: { clase, ids } }), [clase]);

  const archivar = useCallback((ids: number[]) => ejecutar(async () => {
    await archivarIds(ids);
    avisar(`${cuantos(clase, ids.length)} archivad${clase === "videos" ? "o" : "a"}${ids.length > 1 ? "s" : ""}. Están en «Archivados».`,
      { deshacer: async () => { await restaurarIds(ids); alCambiar(); } });
  }), [ejecutar, archivarIds, restaurarIds, avisar, clase, alCambiar]);

  const restaurar = useCallback((ids: number[]) => ejecutar(async () => {
    await restaurarIds(ids);
    avisar(`${cuantos(clase, ids.length)} restaurad${clase === "videos" ? "o" : "a"}${ids.length > 1 ? "s" : ""}`,
      { deshacer: async () => { await archivarIds(ids); alCambiar(); } });
  }), [ejecutar, archivarIds, restaurarIds, avisar, clase, alCambiar]);

  /** Pide la vista previa al servidor, muestra cuántos elementos caen y borra solo si el dueño confirma. */
  const borrar = useCallback(async (ids: number[]) => {
    let p: PreviaBorrado;
    try { p = await api<PreviaBorrado>("/datos/previa", { body: { clase, ids } }); }
    catch (e) { avisar((e as Error).message, { tono: "error" }); return false; }
    if (p.bloqueados.length) { avisar(`No se puede borrar: ${textoBloqueos(p.bloqueados)}`, { tono: "error" }); return false; }
    const r = await confirmarDetalle({
      titulo: `¿Borrar definitivamente ${cuantos(clase, ids.length)}?`,
      texto: `Se borrarán ${fraseConteo(p.conteo)}. No se puede deshacer.\nEl historial de gastos y las aprobaciones se conservan.`,
      lista: p.nombres,
      casilla: p.archivos ? `Borrar también ${p.archivos === 1 ? "su archivo" : `sus ${p.archivos} archivos`} de la carpeta de salidas` : undefined,
      boton: `Borrar ${cuantos(clase, ids.length)}`, peligro: true,
    });
    if (!r.ok) return false;
    return ejecutar(async () => {
      const x = await api<{ archivos: string[] }>("/datos/borrar", { body: { clase, ids, confirmar: true, borrar_archivos: r.casilla } });
      avisar(`Borrado: ${fraseConteo(p.conteo)}${x.archivos.length ? ` y ${x.archivos.length} archivo(s)` : ""}`);
    });
  }, [clase, avisar, confirmarDetalle, ejecutar]);

  return { archivar, restaurar, borrar, ocupado };
}

/** Barra flotante con las acciones sobre lo seleccionado. */
export function BarraSeleccionDatos({ clase, n, archivados, ocupado, onArchivar, onRestaurar, onBorrar, onQuitar }: {
  clase: ClaseDatos; n: number; archivados?: boolean; ocupado?: boolean;
  onArchivar?: () => void; onRestaurar?: () => void; onBorrar: () => void; onQuitar: () => void;
}) {
  if (!n) return null;
  const [uno, varios] = NOMBRES[clase];
  return (
    <div className="barra-seleccion" role="region" aria-label="Acciones sobre lo seleccionado">
      <strong>{n} {n === 1 ? uno : varios} seleccionad{clase === "videos" || clase === "chats" ? "o" : "a"}{n > 1 ? "s" : ""}</strong>
      <span className="espacio" />
      {archivados
        ? onRestaurar && <Boton variante="primario" pequeño icono="deshacer" cargando={ocupado} onClick={onRestaurar}>Restaurar</Boton>
        : onArchivar && <Boton pequeño icono="archivar" cargando={ocupado} onClick={onArchivar}>Archivar</Boton>}
      <Boton variante="peligro" pequeño icono="papelera" disabled={ocupado} onClick={onBorrar}>Borrar…</Boton>
      <Boton variante="fantasma" pequeño disabled={ocupado} onClick={onQuitar}>Quitar selección</Boton>
    </div>
  );
}

/** Interruptor de vista «Archivados» para cualquier lista. */
export function ChipArchivados({ activo, onChange }: { activo: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className={`chip ${activo ? "activo" : ""}`} aria-pressed={activo} onClick={() => onChange(!activo)}>
      Archivados
    </button>
  );
}

/** Casilla de «Seleccionar todos» sobre una lista. */
export function MarcarTodas({ todas, n, onChange }: { todas: boolean; n: number; onChange: () => void }) {
  if (!n) return null;
  return <label className="casilla marcar-todas"><input type="checkbox" checked={todas} onChange={onChange} /> Seleccionar todos ({n})</label>;
}

/** Casilla al inicio de una fila. */
export function CasillaFila({ marcada, onChange, etiqueta, deshabilitada, motivo }: {
  marcada: boolean; onChange: () => void; etiqueta: string; deshabilitada?: boolean; motivo?: string;
}) {
  return (
    <label className="casilla-fila" title={deshabilitada ? motivo : "Seleccionar"}>
      <input type="checkbox" checked={marcada} disabled={deshabilitada} onChange={onChange} aria-label={`Seleccionar: ${etiqueta}`} />
    </label>
  );
}
