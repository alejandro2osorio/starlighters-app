import { useEffect, useRef, useState } from "react";
import { api, usd, type MensajeChat, type ResumenAgente } from "../api";

export function Chat({ agentes, agenteId, elegir, alGastar }: {
  agentes: ResumenAgente[]; agenteId: number | null; elegir: (id: number | null) => void; alGastar: () => void;
}) {
  const [mensajes, setMensajes] = useState<MensajeChat[]>([]);
  const [tipo, setTipo] = useState<"pregunta" | "orden">("pregunta");
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const fin = useRef<HTMLDivElement>(null);
  const activos = agentes.filter((a) => a.activo);

  useEffect(() => {
    setError("");
    if (agenteId === null) return setMensajes([]);
    api<MensajeChat[]>(`/agentes/${agenteId}/chat`).then(setMensajes).catch((e) => setError(e.message));
  }, [agenteId]);
  useEffect(() => { fin.current?.scrollIntoView({ block: "end" }); }, [mensajes, enviando]);

  const enviar = async () => {
    if (!agenteId || !texto.trim() || enviando) return;
    setError(""); setEnviando(true);
    try {
      const r = await api<{ pregunta: MensajeChat; respuesta: MensajeChat }>(`/agentes/${agenteId}/chat`, { body: { tipo, contenido: texto } });
      setMensajes((m) => [...m, r.pregunta, r.respuesta]);
      setTexto("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEnviando(false);
      alGastar();
    }
  };

  return (
    <aside className="chat" aria-label="Chat">
      <select aria-label="Agente" value={agenteId ?? ""} onChange={(e) => elegir(e.target.value ? Number(e.target.value) : null)}>
        <option value="">Elige un agente…</option>
        {activos.map((a) => <option key={a.id} value={a.id}>{a.nombre} · {a.cargo}</option>)}
      </select>
      <div className="mensajes">
        {agenteId === null && <p className="tenue">Elige un agente para hablar con él.</p>}
        {mensajes.map((m) => (
          <div key={m.id} className={`burbuja ${m.rol === "dueño" ? "mia" : ""}`}>
            <div className="meta">{m.rol === "dueño" ? `Tú · ${m.tipo === "orden" ? "Orden" : "Pregunta"}` : `Agente · ${usd(m.costo)}`}</div>
            {m.contenido}
          </div>
        ))}
        {enviando && <div className="burbuja tenue">Pensando…</div>}
        <div ref={fin} />
      </div>
      {error && <p className="error">{error}</p>}
      <div className="selector" role="radiogroup" aria-label="Tipo de mensaje">
        <button className={tipo === "pregunta" ? "activa" : ""} onClick={() => setTipo("pregunta")}>Pregunta</button>
        <button className={tipo === "orden" ? "activa" : ""} onClick={() => setTipo("orden")}>Orden</button>
      </div>
      <p className="tenue pequeño">
        {tipo === "pregunta" ? "Una pregunta solo se responde." : "En esta versión el agente responde con un plan; las órdenes como tareas llegan en la parte 1E."}
      </p>
      <textarea rows={4} value={texto} disabled={!agenteId} placeholder="Escribe y pulsa Ctrl+Enter"
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) enviar(); }} />
      <button className="primario" disabled={!agenteId || !texto.trim() || enviando} onClick={enviar}>Enviar</button>
    </aside>
  );
}
