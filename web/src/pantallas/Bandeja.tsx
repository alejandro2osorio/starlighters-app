import { useCallback, useEffect, useState } from "react";
import { api, fecha, TIPOS, usd, type ElementoBandeja } from "../api";
import { Aprobaciones } from "./Aprobaciones";
import { Salidas } from "./Salidas";

export type SeccionBandeja = "mensajes" | "aprobaciones" | "salidas";

const FILTROS = [
  ["todos", "Todo"], ["resultados", "Resultados"], ["preguntas", "Preguntas"], ["avisos", "Avisos"], ["aprobaciones", "Sobre aprobaciones"],
] as const;

const AVISOS: Record<string, string> = {
  tope: "Tope de gasto", tope_80: "Tope de gasto (80 %)", limite_mensajes: "Límite de mensajes", limite_pasos: "Límite de pasos",
  bucle: "Bucle", devoluciones: "Devoluciones", sin_avance: "Sin avance", parado: "Parar todo", error: "Error",
  reinicio: "Reinicio", agente_inactivo: "Agente desactivado",
  aprobacion: "Aprobación pendiente", decision: "Decisión", aprobacion_cancelada: "Aprobación cancelada", publicacion: "Publicación",
};

/** Bandeja: mensajes (resultados, preguntas, avisos), aprobaciones pendientes y salidas. */
export function Bandeja(p: {
  alCambiar: () => void; version: number; abrirHilo: (id: number) => void;
  seccion: SeccionBandeja; setSeccion: (s: SeccionBandeja) => void; pendientes: number;
}) {
  return (
    <>
      <div className="fila">
        <div className="selector" role="tablist" aria-label="Sección de la Bandeja">
          <button className={p.seccion === "mensajes" ? "activa" : ""} onClick={() => p.setSeccion("mensajes")}>Mensajes</button>
          <button className={p.seccion === "aprobaciones" ? "activa" : ""} onClick={() => p.setSeccion("aprobaciones")}>Aprobaciones ({p.pendientes})</button>
          <button className={p.seccion === "salidas" ? "activa" : ""} onClick={() => p.setSeccion("salidas")}>Salidas</button>
        </div>
      </div>
      {p.seccion === "aprobaciones" ? <Aprobaciones version={p.version} alCambiar={p.alCambiar} abrirHilo={p.abrirHilo} />
        : p.seccion === "salidas" ? <Salidas version={p.version} />
        : <Mensajes alCambiar={p.alCambiar} version={p.version} abrirHilo={p.abrirHilo} verAprobaciones={() => p.setSeccion("aprobaciones")} />}
    </>
  );
}

function Mensajes({ alCambiar, version, abrirHilo, verAprobaciones }: {
  alCambiar: () => void; version: number; abrirHilo: (id: number) => void; verAprobaciones: () => void;
}) {
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number][0]>("todos");
  const [soloNoLeidos, setSoloNoLeidos] = useState(false);
  const [lista, setLista] = useState<ElementoBandeja[] | null>(null);
  const [abierto, setAbierto] = useState<number | null>(null);
  const [respuesta, setRespuesta] = useState<Record<number, string>>({});
  const [error, setError] = useState("");

  const cargar = useCallback(() => {
    api<ElementoBandeja[]>(`/bandeja?filtro=${filtro}${soloNoLeidos ? "&no_leidos=1" : ""}`).then(setLista).catch((e) => setError(e.message));
  }, [filtro, soloNoLeidos]);
  useEffect(() => { cargar(); }, [cargar, version]);

  const marcar = async (m: ElementoBandeja, leido: boolean) => {
    await api(`/bandeja/${m.id}/leido`, { body: { leido } });
    cargar(); alCambiar();
  };

  const abrir = (m: ElementoBandeja) => {
    setAbierto(abierto === m.id ? null : m.id);
    if (!m.leido && m.tipo !== "pregunta") marcar(m, true);
  };

  const leerTodo = async () => { await api("/bandeja/leer-todo", { body: {} }); cargar(); alCambiar(); };

  const responder = async (m: ElementoBandeja) => {
    setError("");
    try {
      await api(`/bandeja/${m.id}/responder`, { body: { contenido: respuesta[m.id] ?? "" } });
      setRespuesta((r) => ({ ...r, [m.id]: "" }));
      cargar(); alCambiar();
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <section className="bandeja">
      <div className="fila">
        <div className="selector" role="radiogroup" aria-label="Filtro">
          {FILTROS.map(([k, t]) => <button key={k} className={filtro === k ? "activa" : ""} onClick={() => setFiltro(k)}>{t}</button>)}
        </div>
        <label className="casilla"><input type="checkbox" checked={soloNoLeidos} onChange={(e) => setSoloNoLeidos(e.target.checked)} /> Solo sin leer</label>
        <span className="espacio" />
        <button onClick={leerTodo}>Marcar todo como leído</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!lista ? <p className="tenue">Cargando…</p> : !lista.length ? <p className="tenue">No hay nada aquí.</p> : (
        <ul className="lista-bandeja">
          {lista.map((m) => (
            <li key={m.id} className={`elemento ${m.leido ? "" : "sin-leer"} ${m.aviso ? "es-aviso" : ""}`}>
              <div className="fila cabecera" onClick={() => abrir(m)} role="button" tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && abrir(m)}>
                {!m.leido && <span className="punto" aria-label="Sin leer" />}
                <span className="etiqueta">{m.aviso ? AVISOS[m.aviso] ?? "Aviso" : TIPOS[m.tipo]}</span>
                <strong>{m.aviso ? "Aviso" : m.de}</strong>
                <span className="resumen-linea">{m.contenido.split("\n")[0]}</span>
                <span className="espacio" />
                <span className="tenue pequeño">{fecha(m.fecha)}</span>
              </div>
              {abierto === m.id && (
                <div className="detalle">
                  <p className="texto">{m.contenido}</p>
                  {m.salida_contenido && (
                    <details open>
                      <summary>{m.salida_titulo} <span className="tenue">(texto completo, borrador)</span></summary>
                      <div className="fuente">{m.salida_contenido}</div>
                    </details>
                  )}
                  {m.tipo === "pregunta" && !m.aviso && (m.respondida ? <p className="ok">Ya respondida.</p> : (
                    <div className="fila">
                      <textarea rows={2} placeholder="Tu respuesta…" value={respuesta[m.id] ?? ""}
                        onChange={(e) => setRespuesta((r) => ({ ...r, [m.id]: e.target.value }))} />
                      <button className="primario" disabled={!(respuesta[m.id] ?? "").trim()} onClick={() => responder(m)}>Responder</button>
                    </div>
                  ))}
                  <div className="fila">
                    {m.aviso === "aprobacion" && <button className="primario" onClick={verAprobaciones}>Ir a Aprobaciones</button>}
                    {m.hilo_id && <button onClick={() => abrirHilo(m.hilo_id!)}>Ver hilo #{m.hilo_id}</button>}
                    <button onClick={() => marcar(m, !m.leido)}>{m.leido ? "Marcar como no leído" : "Marcar como leído"}</button>
                    {m.costo > 0 && <span className="tenue pequeño">Costo de esta respuesta: {usd(m.costo)}</span>}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
