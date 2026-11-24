import { useEffect, useState } from "react";
import { api, ESTADOS_TAREA, fecha, TIPOS, usd, type TipoMensaje } from "../api";

interface Hilo { id: number; titulo: string; estado: string; creado: string; agente: string; mensajes: number; costo: number; agentes: string | null }
interface Tarea { id: number; titulo: string; estado: string; intentos: number; costo: number; agente: string; ordenante: string | null }
interface Mensaje {
  id: number; de: string; para: string; tipo: TipoMensaje; contenido: string; fecha: string; costo: number;
  aviso: string | null; tarea_id: number; salida_titulo: string | null; salida_contenido: string | null;
}
interface Detalle { hilo: Hilo; tareas: Tarea[]; mensajes: Mensaje[] }

/** Registro de los hilos entre agentes. Solo lectura. */
export function Conversaciones({ version, hiloInicial }: { version: number; hiloInicial: number | null }) {
  const [hilos, setHilos] = useState<Hilo[] | null>(null);
  const [elegido, setElegido] = useState<number | null>(hiloInicial);
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [agente, setAgente] = useState("");
  const [tipo, setTipo] = useState("");

  useEffect(() => { api<Hilo[]>("/hilos").then(setHilos).catch(() => setHilos([])); }, [version]);
  useEffect(() => { if (hiloInicial) setElegido(hiloInicial); }, [hiloInicial]);
  useEffect(() => {
    if (elegido === null) return setDetalle(null);
    api<Detalle>(`/hilos/${elegido}`).then(setDetalle).catch(() => setDetalle(null));
  }, [elegido, version]);

  const nombres = detalle ? [...new Set(detalle.mensajes.flatMap((m) => [m.de, m.para]))].sort() : [];
  const visibles = detalle?.mensajes.filter((m) => (!agente || m.de === agente || m.para === agente) && (!tipo || m.tipo === tipo)) ?? [];

  return (
    <section className="conversaciones">
      <p className="tenue">Registro de los mensajes entre agentes. Solo lectura: para dar una orden usa el chat en modo Orden.</p>
      <div className="dos-columnas">
        <div className="hilos">
          {!hilos ? <p className="tenue">Cargando…</p> : !hilos.length ? <p className="tenue">Aún no hay hilos. Da una orden a Andrés desde el chat.</p> : (
            <ul>
              {hilos.map((h) => (
                <li key={h.id}>
                  <button className={elegido === h.id ? "activa" : ""} onClick={() => setElegido(h.id)}>
                    <span className={`etiqueta ${h.estado}`}>{ESTADOS_TAREA[h.estado] ?? h.estado}</span> #{h.id} {h.titulo}
                    <div className="tenue pequeño">{h.mensajes} mensajes · {usd(h.costo)} · {h.agentes}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="hilo">
          {!detalle ? <p className="tenue">Elige un hilo.</p> : (
            <>
              <h3>#{detalle.hilo.id} {detalle.hilo.titulo}</h3>
              <table className="tabla">
                <thead><tr><th>Tarea</th><th>Agente</th><th>Ordenó</th><th>Estado</th><th>Devoluciones</th><th>Costo</th></tr></thead>
                <tbody>
                  {detalle.tareas.map((t) => (
                    <tr key={t.id}>
                      <td>#{t.id} {t.titulo}</td><td>{t.agente}</td><td>{t.ordenante ?? "Dueño"}</td>
                      <td><span className={`etiqueta ${t.estado}`}>{ESTADOS_TAREA[t.estado] ?? t.estado}</span></td>
                      <td>{t.intentos}</td><td>{usd(t.costo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="fila">
                <label>Agente
                  <select value={agente} onChange={(e) => setAgente(e.target.value)}>
                    <option value="">Todos</option>
                    {nombres.map((n) => <option key={n}>{n}</option>)}
                  </select>
                </label>
                <label>Tipo
                  <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
                    <option value="">Todos</option>
                    {Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
              </div>
              <ol className="registro">
                {visibles.map((m) => (
                  <li key={m.id} className={m.aviso ? "es-aviso" : ""}>
                    <div className="meta">
                      <span className="etiqueta">{TIPOS[m.tipo]}</span> <strong>{m.de}</strong> → {m.para}
                      <span className="tenue"> · tarea #{m.tarea_id} · {fecha(m.fecha)}{m.costo > 0 ? ` · ${usd(m.costo)}` : ""}</span>
                    </div>
                    <div className="texto">{m.contenido}</div>
                    {m.salida_contenido && (
                      <details><summary>{m.salida_titulo}</summary><div className="fuente">{m.salida_contenido}</div></details>
                    )}
                  </li>
                ))}
                {!visibles.length && <li className="tenue">Ningún mensaje con esos filtros.</li>}
              </ol>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
