import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { api, fecha, usd, type MensajeChat } from "../api";
import { useApp } from "../estructura/base";
import { Avatar, Boton, BotonIcono, Cargando, MensajeError, Vacio } from "../ui/componentes";
import { Icono } from "../ui/iconos";
import { normalizar } from "../ui/useLista";
import { useAccionesDatos } from "../ui/datos";

export const ANCHO_CHAT = { min: 300, max: 640, inicial: 380 };

/**
 * Chat con un agente. Pregunta: solo responde. Orden: va a Andrés, que la reparte (se crea un hilo de tareas).
 * La lógica de envío es la misma de la fase 1D; aquí solo cambia la forma.
 */
export function Chat({ agenteId, elegir, ancho, setAncho, cerrar }: {
  agenteId: number | null; elegir: (id: number | null) => void; ancho: number; setAncho: (n: number) => void; cerrar: () => void;
}) {
  const { agentes, estado, refrescar, ir } = useApp();
  const parado = !!estado?.parado;
  const [mensajes, setMensajes] = useState<MensajeChat[] | null>(null);
  const [tipo, setTipo] = useState<"pregunta" | "orden">("pregunta");
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [selector, setSelector] = useState(false);
  const fin = useRef<HTMLDivElement>(null);
  const entrada = useRef<HTMLTextAreaElement>(null);
  const activos = agentes.filter((a) => a.activo);
  const agente = agentes.find((a) => a.id === agenteId) ?? null;

  const recargar = useCallback(() => {
    if (agenteId === null) { setMensajes([]); return; }
    api<MensajeChat[]>(`/agentes/${agenteId}/chat`).then(setMensajes).catch((e) => { setMensajes([]); setError(e.message); });
  }, [agenteId]);
  useEffect(() => { setError(""); setMensajes(agenteId === null ? [] : null); recargar(); }, [recargar, agenteId]);
  const datos = useAccionesDatos("chats", recargar);
  useEffect(() => { fin.current?.scrollIntoView({ block: "end" }); }, [mensajes, enviando]);

  const enviar = async () => {
    if (!agenteId || !texto.trim() || enviando || parado) return;
    setError(""); setEnviando(true);
    try {
      if (tipo === "orden") {
        const r = await api<{ director: { id: number }; pregunta: MensajeChat; respuesta: MensajeChat }>("/ordenes", { body: { contenido: texto } });
        if (r.director.id !== agenteId) elegir(r.director.id);
        else setMensajes((m) => [...(m ?? []), r.pregunta, r.respuesta]);
      } else {
        const r = await api<{ pregunta: MensajeChat; respuesta: MensajeChat }>(`/agentes/${agenteId}/chat`, { body: { tipo, contenido: texto } });
        setMensajes((m) => [...(m ?? []), r.pregunta, r.respuesta]);
      }
      setTexto("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEnviando(false);
      refrescar();
      entrada.current?.focus();
    }
  };

  // Ancho ajustable arrastrando el borde izquierdo (o con las flechas cuando el borde tiene el foco).
  const arrastre = useRef<{ x: number; w: number } | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const limitar = (n: number) => Math.round(Math.max(ANCHO_CHAT.min, Math.min(ANCHO_CHAT.max, n)));
  const bajar = (e: PointerEvent<HTMLDivElement>) => { arrastre.current = { x: e.clientX, w: ancho }; e.currentTarget.setPointerCapture(e.pointerId); setArrastrando(true); };
  const mover = (e: PointerEvent<HTMLDivElement>) => { if (arrastre.current) setAncho(limitar(arrastre.current.w + arrastre.current.x - e.clientX)); };
  const soltar = () => { arrastre.current = null; setArrastrando(false); };
  const teclaBorde = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); setAncho(limitar(ancho + 24)); }
    if (e.key === "ArrowRight") { e.preventDefault(); setAncho(limitar(ancho - 24)); }
  };

  const esOrden = tipo === "orden";
  return (
    <aside className={`chat-lateral ${arrastrando ? "arrastrando" : ""}`} style={{ width: ancho }} aria-label="Chat">
      <div className={`asa ${arrastrando ? "activa" : ""}`} role="separator" aria-orientation="vertical" aria-label="Ancho del chat (flechas para cambiarlo)"
        aria-valuemin={ANCHO_CHAT.min} aria-valuemax={ANCHO_CHAT.max} aria-valuenow={ancho} tabIndex={0}
        onPointerDown={bajar} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar} onKeyDown={teclaBorde}
        onDoubleClick={() => setAncho(ANCHO_CHAT.inicial)} title="Arrastra para cambiar el ancho · doble clic para restablecer" />

      <div className="chat-cabeza">
        <button type="button" className="selector-agente" onClick={() => setSelector(!selector)} aria-haspopup="listbox" aria-expanded={selector}>
          {agente ? <Avatar nombre={agente.nombre} tamaño={32} /> : <span className="icono-caja"><Icono nombre="usuario" /></span>}
          <span className="cuerpo">
            <span className="nombre">{agente?.nombre ?? "Elige con quién hablar"}</span>
            <span className="sub">{agente?.cargo ?? `${activos.length} agentes activos`}</span>
          </span>
          <Icono nombre="abajo" tamaño={16} className="muy-tenue" />
        </button>
        {agente && !!mensajes?.length && (
          <BotonIcono icono="papelera" etiqueta={`Borrar la conversación con ${agente.nombre}`} disabled={enviando || datos.ocupado}
            onClick={() => datos.borrar([agente.id])} />
        )}
        <BotonIcono icono="cerrar" etiqueta="Ocultar chat" onClick={cerrar} />
        {selector && <SelectorAgente actual={agenteId} cerrar={() => setSelector(false)}
          elegir={(id) => { elegir(id); setSelector(false); setTimeout(() => entrada.current?.focus(), 0); }} />}
      </div>

      <div className="chat-mensajes" aria-live="polite">
        {agenteId === null ? (
          <Vacio icono="chat" titulo="Elige un agente" texto="Pulsa arriba para elegir con quién hablar. Para encargar trabajo al equipo, usa una Orden.">
            <Boton variante="primario" onClick={() => setSelector(true)}>Elegir agente</Boton>
          </Vacio>
        ) : mensajes === null ? <Cargando filas={3} /> : !mensajes.length ? (
          <p className="muy-tenue pequeño chat-vacio">Aún no habéis hablado. Escribe abajo tu primera pregunta.</p>
        ) : mensajes.map((m) => (
          <div key={m.id} className={`msg ${m.rol === "dueño" ? "mio" : ""} ${m.tipo === "orden" ? "orden" : ""}`}>
            <span className="meta">
              {m.rol === "dueño" ? `Tú · ${m.tipo === "orden" ? "Orden" : "Pregunta"}` : `${agente?.nombre.split(" ")[0] ?? "Agente"}${m.costo > 0 ? ` · ${usd(m.costo)}` : ""}`}
              {m.fecha ? ` · ${fecha(m.fecha)}` : ""}
            </span>
            <div className="cuerpo">{m.contenido}</div>
          </div>
        ))}
        {enviando && <div className="msg"><span className="meta">{agente?.nombre.split(" ")[0]}</span><div className="cuerpo escribiendo"><span /><span /><span /></div></div>}
        <div ref={fin} />
      </div>

      <div className="chat-pie">
        {parado && <MensajeError>Todo está parado. Pulsa «Reanudar» arriba para volver a hablar con los agentes.</MensajeError>}
        <MensajeError cerrar={() => setError("")}>{error}</MensajeError>
        <div className="modos" role="radiogroup" aria-label="Tipo de mensaje">
          <button type="button" role="radio" aria-checked={!esOrden} className={`modo ${!esOrden ? "activo" : ""}`} onClick={() => setTipo("pregunta")}>
            <span className="titulo-modo"><Icono nombre="pregunta" tamaño={15} />Pregunta</span>
            <span className="desc">Solo responde</span>
          </button>
          <button type="button" role="radio" aria-checked={esOrden} className={`modo ${esOrden ? "activo" : ""}`} onClick={() => setTipo("orden")}>
            <span className="titulo-modo"><Icono nombre="ordenar" tamaño={15} />Orden</span>
            <span className="desc">Crea tareas · puede gastar</span>
          </button>
        </div>
        {esOrden && (
          <p className="nota-orden">
            La orden va a <strong>Andrés</strong>, que la reparte al equipo. Verás el avance en{" "}
            <button type="button" className="enlace" onClick={() => ir("conversaciones")}>Conversaciones</button> y el resultado en la{" "}
            <button type="button" className="enlace" onClick={() => ir("bandeja")}>Bandeja</button>.
          </p>
        )}
        <div className={`redactor ${esOrden ? "orden" : ""}`}>
          <textarea ref={entrada} rows={3} value={texto} disabled={!agenteId || parado} aria-label="Mensaje"
            placeholder={!agenteId ? "Elige primero un agente" : esOrden ? "Describe qué debe hacer el equipo…" : `Pregunta a ${agente?.nombre.split(" ")[0] ?? "este agente"}…`}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enviar(); } }} />
          <div className="redactor-pie">
            <span className="muy-tenue pequeño"><kbd className="tecla">Ctrl</kbd> + <kbd className="tecla">Enter</kbd> para enviar</span>
            <Boton variante="primario" pequeño icono="enviar" cargando={enviando}
              disabled={!agenteId || !texto.trim() || parado} onClick={enviar}>
              {esOrden ? "Enviar orden" : "Preguntar"}
            </Boton>
          </div>
        </div>
      </div>
    </aside>
  );
}

function SelectorAgente({ actual, elegir, cerrar }: { actual: number | null; elegir: (id: number) => void; cerrar: () => void }) {
  const { agentes } = useApp();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const lista = useMemo(() => agentes.filter((a) => a.activo && normalizar(`${a.nombre} ${a.cargo}`).includes(normalizar(q.trim()))), [agentes, q]);
  const i = Math.min(sel, Math.max(lista.length - 1, 0));

  useEffect(() => {
    const fuera = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) cerrar(); };
    setTimeout(() => document.addEventListener("mousedown", fuera), 0);
    return () => document.removeEventListener("mousedown", fuera);
  }, [cerrar]);

  return (
    <div className="lista-emergente" ref={ref} onKeyDown={(e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); setSel(Math.min(i + 1, lista.length - 1)); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setSel(Math.max(i - 1, 0)); }
      else if (e.key === "Enter" && lista[i]) { e.preventDefault(); elegir(lista[i].id); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cerrar(); }
    }}>
      <div className="buscador ancho-completo">
        <Icono nombre="buscar" tamaño={16} />
        <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder="Buscar agente" aria-label="Buscar agente" />
      </div>
      <div role="listbox" aria-label="Agentes">
        {!lista.length && <p className="muy-tenue pequeño" style={{ padding: 10 }}>Ningún agente activo coincide.</p>}
        {lista.map((a, k) => (
          <div key={a.id} role="option" aria-selected={a.id === actual} className={`op-emergente ${k === i ? "activa" : ""} ${a.id === actual ? "actual" : ""}`}
            onMouseMove={() => setSel(k)} onClick={() => elegir(a.id)}>
            <Avatar nombre={a.nombre} tamaño={28} />
            <span className="cuerpo"><span className="nombre">{a.nombre}</span><span className="sub">{a.cargo}</span></span>
            {a.id === actual && <Icono nombre="check" tamaño={16} className="ok" />}
          </div>
        ))}
      </div>
    </div>
  );
}
