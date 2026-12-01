import { createContext, useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icono } from "./iconos";

/**
 * Avisos flotantes (confirmación visual de cada acción, con Deshacer cuando el servidor ya tiene la acción inversa)
 * y diálogo de confirmación antes de borrar, gastar o cambiar permisos.
 */
type TonoAviso = "ok" | "error" | "info";
interface Aviso { id: number; texto: string; tono: TonoAviso; deshacer?: () => unknown }
export interface PedidoConfirmacion {
  titulo: string;
  texto?: string;
  /** Lista completa de lo que se va a tocar (por ejemplo, en acciones sobre varios elementos). */
  lista?: string[];
  boton: string;
  peligro?: boolean;
}

interface Contexto {
  avisar: (texto: string, opciones?: { tono?: TonoAviso; deshacer?: () => unknown }) => void;
  confirmar: (p: PedidoConfirmacion) => Promise<boolean>;
}
const Ctx = createContext<Contexto>({ avisar: () => {}, confirmar: async () => false });
export const useAvisos = () => useContext(Ctx);

export function ProveedorAvisos({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [pedido, setPedido] = useState<(PedidoConfirmacion & { resolver: (v: boolean) => void }) | null>(null);
  const sig = useRef(1);

  const quitar = useCallback((id: number) => setAvisos((a) => a.filter((x) => x.id !== id)), []);
  const avisar = useCallback<Contexto["avisar"]>((texto, o = {}) => {
    const id = sig.current++;
    setAvisos((a) => [...a.slice(-2), { id, texto, tono: o.tono ?? "ok", deshacer: o.deshacer }]);
    setTimeout(() => quitar(id), o.deshacer ? 8000 : o.tono === "error" ? 8000 : 4000);
  }, [quitar]);
  const confirmar = useCallback<Contexto["confirmar"]>((p) => new Promise((resolver) => setPedido({ ...p, resolver })), []);

  const responder = (v: boolean) => { pedido?.resolver(v); setPedido(null); };

  return (
    <Ctx.Provider value={{ avisar, confirmar }}>
      {children}
      {pedido && <Dialogo pedido={pedido} responder={responder} />}
      <div className="avisos" aria-live="polite">
        {avisos.map((a) => (
          <div key={a.id} className={`aviso-flotante tono-${a.tono}`} role={a.tono === "error" ? "alert" : "status"}>
            <Icono nombre={a.tono === "error" ? "alerta" : a.tono === "info" ? "info" : "check"} tamaño={16} grosor={2.2} />
            <span className="texto-aviso">{a.texto}</span>
            {a.deshacer && (
              <button type="button" onClick={async () => {
                quitar(a.id);
                try { await a.deshacer!(); avisar("Deshecho"); } catch (e) { avisar(`No se pudo deshacer: ${(e as Error).message}`, { tono: "error" }); }
              }}>Deshacer</button>
            )}
            <button type="button" className="cerrar" aria-label="Cerrar aviso" onClick={() => quitar(a.id)}><Icono nombre="cerrar" tamaño={14} /></button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

function Dialogo({ pedido, responder }: { pedido: PedidoConfirmacion; responder: (v: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("[data-cancelar]")?.focus();
    return () => anterior?.focus();
  }, []);
  // Mantiene el foco dentro del diálogo.
  const teclas = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); responder(false); }
    if (e.key === "Tab") {
      const f = [...(ref.current?.querySelectorAll<HTMLElement>("button") ?? [])];
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1]?.focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0]?.focus(); }
    }
  };
  return (
    <div className="velo" onMouseDown={(e) => { if (e.target === e.currentTarget) responder(false); }}>
      <div ref={ref} className="dialogo" role="alertdialog" aria-modal="true" aria-labelledby="dialogo-titulo" onKeyDown={teclas}>
        <h2 id="dialogo-titulo">{pedido.titulo}</h2>
        {pedido.texto && <p className="texto-dialogo">{pedido.texto}</p>}
        {!!pedido.lista?.length && <ul className="lista-dialogo">{pedido.lista.map((l, i) => <li key={i}>{l}</li>)}</ul>}
        <div className="acciones">
          <button type="button" className="boton fantasma" data-cancelar="" onClick={() => responder(false)}>Cancelar</button>
          <button type="button" className={`boton ${pedido.peligro ? "peligro-lleno" : "primario"}`} onClick={() => responder(true)}>{pedido.boton}</button>
        </div>
      </div>
    </div>
  );
}
