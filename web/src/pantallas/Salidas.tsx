import { useCallback, useEffect, useState } from "react";
import { api, ESTADOS_SALIDA, fecha, type Salida } from "../api";

/** Vista previa según el tipo: texto o informe, imagen, reproductor de audio o de video. */
export function VistaPrevia({ id, tipo, contenido }: { id: number; tipo: string; contenido: string | null }) {
  const medio = `/api/salidas/${id}/medio`;
  if (tipo === "imagen") return <img src={medio} alt="Vista previa" style={{ maxWidth: "100%", maxHeight: 360 }} />;
  if (tipo === "audio") return <audio controls src={medio} />;
  if (tipo === "video") return <video controls src={medio} style={{ maxWidth: "100%", maxHeight: 360 }} />;
  return <div className="fuente">{contenido ?? ""}</div>;
}

/** Salidas de los agentes: vista previa, Descargar (solo aquí se crea un archivo) y Descartar. */
export function Salidas({ version }: { version: number }) {
  const [lista, setLista] = useState<Salida[] | null>(null);
  const [verDescartadas, setVerDescartadas] = useState(false);
  const [abierta, setAbierta] = useState<number | null>(null);
  const [mensaje, setMensaje] = useState<{ id: number; texto: string; archivos?: string[] } | null>(null);
  const [error, setError] = useState("");

  const cargar = useCallback(() => {
    api<Salida[]>(`/salidas${verDescartadas ? "?descartadas=1" : ""}`).then(setLista).catch((e) => setError(e.message));
  }, [verDescartadas]);
  useEffect(() => { cargar(); }, [cargar, version]);

  const accion = async (s: Salida, que: "descargar" | "descartar") => {
    setError(""); setMensaje(null);
    try {
      if (que === "descargar") {
        const r = await api<{ ruta: string }>(`/salidas/${s.id}/descargar`, { body: {} });
        setMensaje({ id: s.id, texto: `Guardado en ${r.ruta}` });
      } else {
        const r = await api<{ archivos: string[] }>(`/salidas/${s.id}/descartar`, { body: {} });
        setMensaje({ id: s.id, texto: r.archivos.length ? "Descartada. El archivo se conserva:" : "Descartada.", archivos: r.archivos });
      }
    } catch (e) { setError((e as Error).message); }
    cargar();
  };

  const borrarArchivo = async (id: number, archivos: string[]) => {
    if (!window.confirm(`¿Borrar definitivamente?\n${archivos.join("\n")}`)) return;
    try {
      await api(`/salidas/${id}/borrar-archivo`, { body: { confirmar: true } });
      setMensaje({ id, texto: "Archivo borrado." });
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <section>
      <div className="fila">
        <label className="casilla"><input type="checkbox" checked={verDescartadas} onChange={(e) => setVerDescartadas(e.target.checked)} /> Ver descartadas</label>
      </div>
      {error && <p className="error">{error}</p>}
      {!lista ? <p className="tenue">Cargando…</p> : !lista.length ? <p className="tenue">Todavía no hay salidas.</p> : (
        <ul className="lista-bandeja">
          {lista.map((s) => (
            <li key={s.id} className="elemento">
              <div className="fila cabecera" role="button" tabIndex={0} onClick={() => setAbierta(abierta === s.id ? null : s.id)}
                onKeyDown={(e) => e.key === "Enter" && setAbierta(abierta === s.id ? null : s.id)}>
                <span className={`etiqueta ${s.estado}`}>{ESTADOS_SALIDA[s.estado] ?? s.estado}</span>
                {s.espera_aprobacion && <span className="etiqueta esperando_aprobacion">Espera aprobación</span>}
                <strong className="resumen-linea">{s.titulo}</strong>
                <span className="tenue pequeño">v{s.version} · {s.tipo}{s.video_tema ? ` · «${s.video_tema}»` : ""}</span>
                <span className="espacio" />
                <span className="tenue pequeño">{fecha(s.creado)}</span>
              </div>
              {abierta === s.id && (
                <div className="detalle">
                  <VistaPrevia id={s.id} tipo={s.tipo} contenido={s.contenido} />
                  <div className="fila">
                    <button className="primario" disabled={s.estado === "descartada"} onClick={() => accion(s, "descargar")}>Descargar</button>
                    <button disabled={s.estado === "descartada" || s.espera_aprobacion} onClick={() => accion(s, "descartar")}
                      title={s.espera_aprobacion ? "Espera tu aprobación: apruébala o recházala." : undefined}>Descartar</button>
                    {s.ruta_descarga && <span className="tenue pequeño">Última descarga: {s.ruta_descarga}</span>}
                  </div>
                  {mensaje?.id === s.id && (
                    <div className="fila">
                      <span className="ok">{mensaje.texto}</span>
                      {mensaje.archivos?.map((a) => <code key={a} className="pequeño">{a}</code>)}
                      {!!mensaje.archivos?.length && <button onClick={() => borrarArchivo(s.id, mensaje.archivos!)}>Borrar también el archivo…</button>}
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
