import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { api, type Solicitud, type Video } from "../api";
import { Icono, type NombreIcono } from "../ui/iconos";
import { normalizar } from "../ui/useLista";
import { PANTALLAS, useApp } from "./base";

interface Opcion { id: string; nombre: string; grupo: string; icono: NombreIcono; detalle?: string; hacer: () => void }

/** Buscador rápido (Ctrl+K): ir a una pantalla, abrir algo concreto o lanzar una acción, todo con teclado. */
export function Paleta({ cerrar, acciones }: {
  cerrar: () => void;
  acciones: { pararOReanudar: () => void; alternarChat: () => void; alternarMenu: () => void; chatAbierto: boolean };
}) {
  const app = useApp();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [aprob, setAprob] = useState<Solicitud[]>([]);
  const [videos, setVideos] = useState<Video[]>([]);
  const lista = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<Solicitud[]>("/aprobaciones?cual=abiertas").then(setAprob).catch(() => {});
    api<Video[]>("/videos").then(setVideos).catch(() => {});
  }, []);

  const todas = useMemo<Opcion[]>(() => {
    const y = (f: () => void) => () => { cerrar(); f(); };
    return [
      ...aprob.map((s) => ({
        id: `a${s.id}`, grupo: "Esperan tu decisión", icono: "check" as const,
        nombre: s.tipo === "punto" ? `Aprobar ${s.punto_nombre}` : `Uso de ${s.conector ?? s.punto}`,
        detalle: s.video_tema ? `«${s.video_tema}»` : undefined, hacer: y(() => app.ir(`bandeja/aprobaciones/${s.id}`)),
      })),
      { id: "nuevo", nombre: "Nuevo video", grupo: "Acciones", icono: "mas", hacer: y(app.nuevoVideo) },
      { id: "parar", nombre: app.estado?.parado ? "Reanudar" : "Parar todo", grupo: "Acciones", icono: app.estado?.parado ? "play" : "parar", hacer: y(acciones.pararOReanudar) },
      { id: "chat", nombre: acciones.chatAbierto ? "Ocultar chat" : "Mostrar chat", grupo: "Acciones", icono: "panelChat", hacer: y(acciones.alternarChat) },
      { id: "menu", nombre: "Plegar o expandir el menú", grupo: "Acciones", icono: "plegar", hacer: y(acciones.alternarMenu) },
      ...PANTALLAS.map((p) => ({
        id: `p${p.clave}`, nombre: `Ir a ${p.nombre}`, grupo: "Pantallas", icono: p.icono, detalle: p.pronto ? "Pronto" : undefined, hacer: y(() => app.ir(p.clave)),
      })),
      ...app.agentes.filter((a) => a.activo).map((a) => ({
        id: `c${a.id}`, nombre: `Hablar con ${a.nombre}`, grupo: "Agentes", icono: "chat" as const, detalle: a.cargo, hacer: y(() => app.abrirChat(a.id)),
      })),
      ...videos.map((v) => ({
        id: `v${v.id}`, nombre: v.tema, grupo: "Videos", icono: "produccion" as const, detalle: v.canal, hacer: y(() => app.ir(`produccion/${v.id}`)),
      })),
    ];
  }, [aprob, videos, app, acciones, cerrar]);

  const visibles = useMemo(() => {
    const n = normalizar(q.trim());
    const r = n ? todas.filter((o) => normalizar(`${o.nombre} ${o.detalle ?? ""} ${o.grupo}`).includes(n)) : todas;
    return r.slice(0, 40);
  }, [q, todas]);
  const i = Math.min(sel, Math.max(visibles.length - 1, 0));

  useEffect(() => { lista.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" }); }, [i]);

  const teclas = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel(Math.min(i + 1, visibles.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel(Math.max(i - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); visibles[i]?.hacer(); }
    else if (e.key === "Escape") { e.preventDefault(); cerrar(); }
  };

  let grupoAnterior = "";
  return (
    <div className="velo arriba" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
      <div className="paleta" role="dialog" aria-modal="true" aria-label="Buscador rápido" onKeyDown={teclas}>
        <div className="entrada">
          <Icono nombre="buscar" />
          <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} role="combobox" aria-expanded="true"
            aria-controls="paleta-lista" aria-activedescendant={visibles[i] ? `paleta-${visibles[i].id}` : undefined}
            placeholder="Escribe una pantalla, un agente, un video o una acción…" aria-label="Buscar" />
        </div>
        <div className="resultados" id="paleta-lista" role="listbox" ref={lista}>
          {!visibles.length && <p className="sin-resultados">Nada coincide con «{q}».</p>}
          {visibles.map((o, k) => {
            const cabecera = o.grupo !== grupoAnterior ? o.grupo : null;
            grupoAnterior = o.grupo;
            return (
              <div key={o.id}>
                {cabecera && <div className="grupo-paleta">{cabecera}</div>}
                <div id={`paleta-${o.id}`} role="option" aria-selected={k === i} data-i={k}
                  className={`op-paleta ${k === i ? "activa" : ""}`} onMouseMove={() => setSel(k)} onClick={o.hacer}>
                  <Icono nombre={o.icono} tamaño={16} />
                  <span className="espacio">{o.nombre}</span>
                  {o.detalle && <span className="muy-tenue pequeño">{o.detalle}</span>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="pie-paleta"><span><kbd className="tecla">↑</kbd> <kbd className="tecla">↓</kbd> moverse</span><span><kbd className="tecla">Enter</kbd> abrir</span><span><kbd className="tecla">Esc</kbd> cerrar</span><span className="espacio" /><span><kbd className="tecla">/</kbd> buscar en la lista</span></div>
      </div>
    </div>
  );
}
