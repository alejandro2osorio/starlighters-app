import { useCallback, useEffect, useState } from "react";
import { api, ESTADOS_TAREA, ESTADOS_VIDEO, fecha, usd, type Video } from "../api";

/** Producción (1E): cada video con su línea de 5 etapas. Cada etapa espera tu aprobación para pasar a la siguiente. */
export function Produccion({ version, alCambiar, abrirHilo, verAprobaciones }: {
  version: number; alCambiar: () => void; abrirHilo: (id: number) => void; verAprobaciones: () => void;
}) {
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [tema, setTema] = useState("");
  const [canal, setCanal] = useState("Susurros de lo invisible");
  const [error, setError] = useState("");

  const cargar = useCallback(() => { api<Video[]>("/videos").then(setVideos).catch((e) => setError(e.message)); }, []);
  useEffect(() => { cargar(); }, [cargar, version]);

  const hacer = async (ruta: string, body: unknown = {}) => {
    setError("");
    try { await api(ruta, { body }); } catch (e) { setError((e as Error).message); }
    cargar(); alCambiar();
  };

  return (
    <section>
      <div className="fila">
        <input placeholder="Tema del nuevo video" value={tema} onChange={(e) => setTema(e.target.value)} style={{ minWidth: 280 }} />
        <input placeholder="Canal" value={canal} onChange={(e) => setCanal(e.target.value)} />
        <button className="primario" disabled={!tema.trim() || !canal.trim()}
          onClick={() => { hacer("/videos", { tema, canal }); setTema(""); }}>Nuevo video</button>
        <span className="tenue pequeño">Andrés arma el plan y se detiene hasta que lo apruebes.</span>
      </div>
      {error && <p className="error">{error}</p>}
      {!videos ? <p className="tenue">Cargando…</p> : !videos.length ? <p className="tenue">Aún no hay videos.</p> : (
        <ul className="lista-bandeja">
          {videos.map((v) => (
            <li key={v.id} className="elemento">
              <div className="fila">
                <strong>{v.tema}</strong>
                <span className="tenue">· {v.canal}</span>
                <span className={`etiqueta ${v.estado}`}>{ESTADOS_VIDEO[v.estado] ?? v.estado}</span>
                <span className="espacio" />
                <span className="pequeño">Costo: {usd(v.costo)}</span>
                <span className="tenue pequeño">{fecha(v.creado)}</span>
              </div>
              <ol className="etapas">
                {v.etapas.map((e) => (
                  <li key={e.clave} className={e.estado}>
                    <span>{e.nombre}</span>
                    <span className={`etiqueta ${e.estado}`}>{e.estado === "aprobada" ? "Aprobada" : ESTADOS_TAREA[e.estado] ?? "Pendiente"}</span>
                    {e.hilo && <button className="pequeño" onClick={() => abrirHilo(e.hilo!)}>Hilo #{e.hilo}</button>}
                  </li>
                ))}
              </ol>
              <div className="fila">
                {v.estado === "esperando_aprobacion" || v.estado === "pausado"
                  ? <button onClick={verAprobaciones}>Ver aprobación</button> : null}
                {(v.estado === "detenido" || v.etapas.find((e) => e.clave === v.etapa_actual)?.estado === "bloqueada") && v.estado !== "cancelado" && <button onClick={() => hacer(`/videos/${v.id}/retomar`)}>Retomar</button>}
                {v.estado !== "cancelado" && v.estado !== "publicacion_aprobada" && (
                  <button onClick={() => window.confirm(`¿Cancelar el video «${v.tema}»? Lo generado se conserva.`) && hacer(`/videos/${v.id}/cancelar`)}>Cancelar video</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
