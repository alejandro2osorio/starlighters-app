import { useState } from "react";
import { api, ESTADOS_SOLICITUD, fecha, usd, type Solicitud } from "../api";
import { useApp } from "../estructura/base";
import { useAvisos } from "../ui/avisos";
import { Boton, Dato, DetallesTecnicos, Estado, Panel, tonoDeEstado } from "../ui/componentes";
import { VistaPrevia } from "./Salidas";

/** Mismas 5 etapas que el servidor (solo para mostrar nombres). */
export const ETAPAS = [
  { clave: "plan", nombre: "Plan", punto: "Plan con costo estimado" },
  { clave: "guion", nombre: "Investigación y guion", punto: "Guion" },
  { clave: "voz", nombre: "Voz y diseño", punto: "Muestra de voz" },
  { clave: "video", nombre: "Edición y revisión legal", punto: "Video final" },
  { clave: "publicacion", nombre: "Publicación", punto: "Publicación" },
] as const;

export type Accion = "aprobar" | "rechazar" | "pausar" | "reanudar";
export const abierta = (s: Solicitud) => s.estado === "pendiente" || s.estado === "reanudada" || s.estado === "pausada";
export const tituloSolicitud = (s: Solicitud) => s.tipo === "punto" ? `Aprobar ${s.punto_nombre}` : `Uso de ${s.conector ?? s.punto}`;
export const subSolicitud = (s: Solicitud) =>
  [s.video_tema && `«${s.video_tema}»${s.video_eliminado ? " (video eliminado)" : ""}`, s.pide && `lo pide ${s.pide}`, `${usd(s.costo_actual)} hasta ahora`].filter(Boolean).join(" · ");

/** Qué pasa si se aprueba: el texto de la confirmación. */
export function consecuenciaAprobar(s: Solicitud) {
  if (s.tipo === "conector") return `${s.pide ?? "El agente"} podrá ejecutar este uso de ${s.conector ?? s.punto}.`;
  if (s.punto === "publicacion") return "Aprobar no sube nada todavía: el conector de YouTube está desactivado.";
  const i = ETAPAS.findIndex((e) => e.clave === s.punto);
  const sig = ETAPAS[i + 1];
  return sig ? `Empieza «${sig.nombre}». Los agentes trabajarán y gastarán dentro del tope mensual.` : "Se registra tu aprobación.";
}

/** Llama a la ruta de decisión del dueño (la misma de la fase 1E). */
export const decidir = (s: Solicitud, accion: Accion, nota = "") => api(`/aprobaciones/${s.id}/${accion}`, { body: { nota } });

/** Panel de una aprobación: vista previa, quién la pide, el costo, y Aprobar / Pedir cambios / Pausar. */
export function PanelAprobacion({ s, onCerrar, alDecidir }: { s: Solicitud; onCerrar: () => void; alDecidir: () => void }) {
  const { ir, refrescar } = useApp();
  const { avisar, confirmar } = useAvisos();
  const [nota, setNota] = useState("");
  const [pidiendoCambios, setPidiendoCambios] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const esAbierta = abierta(s);
  const sinDevoluciones = s.devoluciones !== null && s.devoluciones >= s.max_devoluciones;

  const hacer = async (accion: Accion, textoOk: string, deshacer?: Accion) => {
    setOcupado(true);
    try {
      await decidir(s, accion, nota);
      avisar(textoOk, deshacer ? { deshacer: async () => { await decidir(s, deshacer); alDecidir(); refrescar(); } } : undefined);
      setNota(""); setPidiendoCambios(false);
      alDecidir(); refrescar();
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    setOcupado(false);
  };

  const aprobar = async () => {
    const ok = await confirmar({
      titulo: `¿${tituloSolicitud(s)}?`,
      texto: `${consecuenciaAprobar(s)}\nTu decisión queda registrada y no se puede deshacer.`,
      boton: s.punto === "publicacion" ? "Aprobar publicación" : "Aprobar",
    });
    if (ok) hacer("aprobar", "Aprobado");
  };
  const enviarCambios = async () => {
    if (!nota.trim()) { avisar("Escribe qué hay que cambiar: el agente lo recibe tal cual.", { tono: "error" }); return; }
    const ok = await confirmar({
      titulo: "¿Pedir cambios?",
      texto: `Vuelve a ${s.pide ?? "el agente"} con tu comentario y lo rehace (gasta dentro del tope).` +
        (s.devoluciones !== null ? `\nDevoluciones usadas: ${s.devoluciones} de ${s.max_devoluciones}.` : ""),
      boton: "Pedir cambios",
    });
    if (ok) hacer("rechazar", "Cambios enviados al agente");
  };

  return (
    <Panel tipo={s.tipo === "punto" ? "Aprobación" : "Uso de conector"} onCerrar={onCerrar}
      pie={!esAbierta ? <Boton onClick={onCerrar}>Cerrar</Boton> : pidiendoCambios ? (
        <>
          <Boton variante="primario" icono="enviar" cargando={ocupado} onClick={enviarCambios}>Enviar cambios</Boton>
          <Boton variante="fantasma" onClick={() => setPidiendoCambios(false)}>Cancelar</Boton>
        </>
      ) : (
        <>
          <Boton variante="primario" icono="check" cargando={ocupado} onClick={aprobar}>{s.punto === "publicacion" ? "Aprobar publicación" : "Aprobar"}</Boton>
          <Boton disabled={ocupado || sinDevoluciones} title={sinDevoluciones ? "Ya se usaron todas las devoluciones de esta etapa" : undefined}
            onClick={() => setPidiendoCambios(true)}>Pedir cambios</Boton>
          {s.estado === "pausada"
            ? <Boton variante="fantasma" icono="play" disabled={ocupado} onClick={() => hacer("reanudar", "Reanudada", "pausar")}>Reanudar</Boton>
            : <Boton variante="fantasma" icono="pausa" disabled={ocupado} onClick={() => hacer("pausar", "Pausada: queda esperando sin avanzar", "reanudar")}>Pausar</Boton>}
        </>
      )}>
      <div>
        <h2>{tituloSolicitud(s)}</h2>
        <p className="subtitulo">{s.video_tema ? `Video «${s.video_tema}»${s.video_eliminado ? " (video eliminado)" : ""} · ` : ""}{fecha(s.fecha)}</p>
      </div>
      <div className="datos">
        <Dato rotulo="Estado"><Estado tono={tonoDeEstado(s.estado)}>{ESTADOS_SOLICITUD[s.estado] ?? s.estado}</Estado></Dato>
        <Dato rotulo="Lo pide">{s.pide ?? "—"}{s.autor && s.autor !== s.pide ? <span className="tenue"> (hecho por {s.autor})</span> : null}</Dato>
        <Dato rotulo="Costo hasta ahora"><span className="numero">{usd(s.costo_actual)}</span></Dato>
        {s.devoluciones !== null && <Dato rotulo="Cambios pedidos">{s.devoluciones} de {s.max_devoluciones}</Dato>}
      </div>
      {s.punto === "publicacion" && esAbierta && <p className="nota-suave">Aprobar no sube nada todavía: el conector de YouTube está desactivado.</p>}
      {s.salida_id && !!s.salida_eliminada && <p className="tenue pequeño">La salida se eliminó; el registro de esta aprobación se conserva.</p>}
      {s.salida_id && !s.salida_eliminada && (
        <div className="apilado">
          <div className="rotulo-seccion">Vista previa{s.salida_version && s.salida_version > 1 ? ` · versión ${s.salida_version}` : ""}</div>
          {s.salida_titulo && <p className="tenue pequeño">{s.salida_titulo}</p>}
          <VistaPrevia id={s.salida_id} tipo={s.salida_tipo ?? "texto"} contenido={s.salida_contenido} />
        </div>
      )}
      {pidiendoCambios && (
        <label className="campo">
          <span className="rotulo">Qué hay que cambiar</span>
          <textarea autoFocus rows={4} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Sé concreto: el agente lo recibe tal cual." />
          <span className="ayuda">Vuelve al agente como devolución.</span>
        </label>
      )}
      {!esAbierta && s.nota && <div className="apilado"><div className="rotulo-seccion">Tu nota</div><p>{s.nota}</p></div>}
      {!esAbierta && <p className="tenue pequeño">Decidida el {fecha(s.fecha_decision)}.</p>}
      {s.hilo_id && <Boton variante="fantasma" icono="conversaciones" className="alinear-inicio" onClick={() => ir(`conversaciones/${s.hilo_id}`)}>Ver la conversación del equipo</Boton>}
      {s.tipo === "conector" && s.detalle && (
        <DetallesTecnicos titulo="Qué se ejecutará"><pre className="fuente">{formatear(s.detalle)}</pre></DetallesTecnicos>
      )}
    </Panel>
  );
}

const formatear = (t: string) => { try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return t; } };
