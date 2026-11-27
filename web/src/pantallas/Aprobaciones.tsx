import { useCallback, useEffect, useState } from "react";
import { api, ESTADOS_SOLICITUD, fecha, usd, type Solicitud } from "../api";
import { VistaPrevia } from "./Salidas";

/**
 * Aprobaciones del dueño (1E): qué se aprueba, quién lo pide, el costo hasta ahora y la vista previa.
 * Aprobar, Rechazar con comentario (vuelve al agente) o Pausar. Solo el dueño decide aquí.
 */
export function Aprobaciones({ version, alCambiar, abrirHilo }: { version: number; alCambiar: () => void; abrirHilo: (id: number) => void }) {
  const [cual, setCual] = useState<"abiertas" | "historial">("abiertas");
  const [lista, setLista] = useState<Solicitud[] | null>(null);
  const [nota, setNota] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState<number | null>(null);

  const cargar = useCallback(() => {
    api<Solicitud[]>(`/aprobaciones?cual=${cual}`).then(setLista).catch((e) => setError(e.message));
  }, [cual]);
  useEffect(() => { cargar(); }, [cargar, version]);

  const decidir = async (s: Solicitud, accion: "aprobar" | "rechazar" | "pausar" | "reanudar") => {
    setError("");
    if (accion === "rechazar" && !(nota[s.id] ?? "").trim()) { setError("Para rechazar, escribe el comentario: qué hay que cambiar."); return; }
    setOcupado(s.id);
    try {
      await api(`/aprobaciones/${s.id}/${accion}`, { body: { nota: nota[s.id] ?? "" } });
      setNota((n) => ({ ...n, [s.id]: "" }));
    } catch (e) { setError((e as Error).message); }
    setOcupado(null);
    cargar(); alCambiar();
  };

  return (
    <section>
      <div className="fila">
        <div className="selector" role="radiogroup" aria-label="Aprobaciones">
          <button className={cual === "abiertas" ? "activa" : ""} onClick={() => setCual("abiertas")}>Esperando tu decisión</button>
          <button className={cual === "historial" ? "activa" : ""} onClick={() => setCual("historial")}>Historial</button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {!lista ? <p className="tenue">Cargando…</p> : !lista.length
        ? <p className="tenue">{cual === "abiertas" ? "No hay nada esperando tu aprobación." : "Aún no hay decisiones."}</p> : (
        <ul className="lista-bandeja">
          {lista.map((s) => (
            <li key={s.id} className={`elemento aprobacion ${s.estado}`}>
              <div className="fila">
                <span className={`etiqueta ${s.estado}`}>{ESTADOS_SOLICITUD[s.estado] ?? s.estado}</span>
                <strong>{s.tipo === "punto" ? `Aprobación: ${s.punto_nombre}` : `Uso de conector: ${s.punto}`}</strong>
                {s.video_tema && <span className="tenue">· video «{s.video_tema}»</span>}
                <span className="espacio" />
                <span className="tenue pequeño">{fecha(s.fecha)}</span>
              </div>
              <p className="pequeño">
                Lo pide: <strong>{s.pide ?? "—"}</strong>{s.autor && s.autor !== s.pide ? ` (hecho por ${s.autor})` : ""}
                {" · "}Costo hasta ahora: <strong>{usd(s.costo_actual)}</strong>
                {s.devoluciones !== null && ` · Devoluciones: ${s.devoluciones}/${s.max_devoluciones}`}
                {s.salida_version && s.salida_version > 1 ? ` · Versión ${s.salida_version}` : ""}
              </p>
              {s.salida_id && (
                <details open={cual === "abiertas"}>
                  <summary>{s.salida_titulo ?? "Vista previa"}</summary>
                  <VistaPrevia id={s.salida_id} tipo={s.salida_tipo ?? "texto"} contenido={s.salida_contenido} />
                </details>
              )}
              {s.tipo === "conector" && s.detalle && (
                <details><summary>Qué se ejecutará</summary><div className="fuente">{JSON.stringify(JSON.parse(s.detalle), null, 2)}</div></details>
              )}
              {cual === "historial" ? (
                <p className="pequeño tenue">Decidida: {fecha(s.fecha_decision)}{s.nota ? ` · Nota: ${s.nota}` : ""}</p>
              ) : (
                <>
                  <textarea rows={2} placeholder="Comentario (obligatorio para rechazar: vuelve al agente como devolución)"
                    value={nota[s.id] ?? ""} onChange={(e) => setNota((n) => ({ ...n, [s.id]: e.target.value }))} />
                  <div className="fila">
                    <button className="primario" disabled={ocupado === s.id} onClick={() => decidir(s, "aprobar")}>
                      {s.punto === "publicacion" ? "Aprobar publicación" : "Aprobar"}
                    </button>
                    <button disabled={ocupado === s.id} onClick={() => decidir(s, "rechazar")}>Rechazar con comentario</button>
                    {s.estado === "pausada"
                      ? <button disabled={ocupado === s.id} onClick={() => decidir(s, "reanudar")}>Reanudar</button>
                      : <button disabled={ocupado === s.id} onClick={() => decidir(s, "pausar")}>Pausar</button>}
                    {s.hilo_id && <button onClick={() => abrirHilo(s.hilo_id!)}>Ver hilo #{s.hilo_id}</button>}
                  </div>
                  {s.punto === "publicacion" && <p className="pequeño aviso">Aprobar no sube nada todavía: el conector de YouTube está desactivado.</p>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
