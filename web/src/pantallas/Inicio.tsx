import { useCallback, useEffect, useState } from "react";
import { api, fecha, usd, type ElementoBandeja, type Solicitud, type Video } from "../api";
import { useApp } from "../estructura/base";
import { Boton, Cargando, Encabezado, ErrorVista, FilaLista, IconoCaja, Progreso, Seccion, Vacio, type Tono } from "../ui/componentes";
import type { NombreIcono } from "../ui/iconos";
import { PanelAprobacion, subSolicitud, tituloSolicitud } from "./aprobacion";
import { PanelMensaje } from "./Bandeja";
import { FilaVideo, PanelVideo, situacion } from "./Produccion";

interface Atencion { clave: string; icono: NombreIcono; tono: Tono; titulo: string; sub: string; accion: string; abrir: () => void }
type PanelInicio = { tipo: "aprobacion"; id: number } | { tipo: "video"; id: number } | { tipo: "pregunta"; id: number } | null;

/** Inicio: qué necesita tu atención y qué está pasando. */
export function Inicio() {
  const { version, estado, gasto, agentes, ir, nuevoVideo } = useApp();
  const [aprob, setAprob] = useState<Solicitud[] | null>(null);
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [preguntas, setPreguntas] = useState<ElementoBandeja[]>([]);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<PanelInicio>(null);

  const cargar = useCallback(() => {
    Promise.all([
      api<Solicitud[]>("/aprobaciones?cual=abiertas").then(setAprob),
      api<Video[]>("/videos").then(setVideos),
      api<ElementoBandeja[]>("/bandeja?filtro=preguntas").then((l) => setPreguntas(l.filter((m) => !m.aviso && !m.respondida))),
    ]).then(() => setError("")).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { cargar(); }, [cargar, version]);

  if (error && !aprob) return <div className="pantalla"><Encabezado titulo="Inicio" /><ErrorVista mensaje={error} reintentar={cargar} /></div>;

  const enMarcha = (videos ?? []).filter((v) => !situacion(v).cerrado);
  const detenidos = enMarcha.filter((v) => situacion(v).puedeRetomar);
  const proporcion = gasto && gasto.tope > 0 ? gasto.mes / gasto.tope : 0;
  const sinLeer = estado?.bandeja_sin_leer ?? 0;

  const atencion: Atencion[] = [
    ...(estado?.parado ? [{ clave: "parado", icono: "parar" as const, tono: "peligro" as const, titulo: "Todo está parado", sub: "Ningún agente trabaja ni gasta hasta que pulses «Reanudar» arriba.", accion: "", abrir: () => {} }] : []),
    ...(aprob ?? []).map((s) => ({
      clave: `a${s.id}`, icono: "check" as const, tono: "acento" as const, titulo: tituloSolicitud(s),
      sub: `${subSolicitud(s)} · ${fecha(s.fecha)}`, accion: s.estado === "pausada" ? "Pausada · revisar" : "Revisar",
      abrir: () => setPanel({ tipo: "aprobacion", id: s.id }),
    })),
    ...preguntas.map((m) => ({
      clave: `q${m.id}`, icono: "pregunta" as const, tono: "acento" as const, titulo: `${m.de} te pregunta`,
      sub: m.contenido.split("\n")[0], accion: "Responder", abrir: () => setPanel({ tipo: "pregunta", id: m.id }),
    })),
    ...detenidos.map((v) => ({
      clave: `d${v.id}`, icono: "alerta" as const, tono: "peligro" as const, titulo: `«${v.tema}» está detenido`,
      sub: situacion(v).texto, accion: "Ver", abrir: () => setPanel({ tipo: "video", id: v.id }),
    })),
    ...(proporcion >= 0.8 && gasto ? [{
      clave: "tope", icono: "gastos" as const, tono: "peligro" as const, titulo: proporcion >= 1 ? "Llegaste al tope del mes" : "Te acercas al tope del mes",
      sub: `${usd(gasto.mes)} de ${usd(gasto.tope)}. Al llegar al tope no se hacen más llamadas a Claude.`, accion: "Ver gastos", abrir: () => ir("gastos"),
    }] : []),
    ...(sinLeer ? [{
      clave: "leer", icono: "campana" as const, tono: "neutro" as const, titulo: sinLeer === 1 ? "1 mensaje sin leer" : `${sinLeer} mensajes sin leer`,
      sub: "Resultados y avisos del equipo en la Bandeja.", accion: "Abrir Bandeja", abrir: () => ir("bandeja/mensajes"),
    }] : []),
  ];

  const activos = agentes.filter((a) => a.activo).length;
  const sel = panel && "id" in panel ? panel : null;
  const solicitud = sel?.tipo === "aprobacion" ? aprob?.find((s) => s.id === sel.id) : undefined;
  const video = sel?.tipo === "video" ? videos?.find((v) => v.id === sel.id) : undefined;
  const pregunta = sel?.tipo === "pregunta" ? preguntas.find((m) => m.id === sel.id) : undefined;

  return (
    <div className="pantalla">
      <Encabezado titulo="Inicio" descripcion="Lo que necesita tu atención y lo que está pasando ahora.">
        <Boton variante="primario" icono="mas" onClick={nuevoVideo}>Nuevo video</Boton>
      </Encabezado>

      <Seccion titulo="Necesita tu atención" n={aprob ? atencion.length : undefined}>
        {!aprob ? <Cargando filas={2} /> : !atencion.length ? (
          <div className="todo-en-orden"><IconoCaja icono="check" tono="acento" /><div><strong>Todo en orden</strong><p className="tenue pequeño">Nada espera tu decisión. Da una orden desde el chat o empieza un video.</p></div></div>
        ) : (
          <ul className="lista">
            {atencion.map((a) => (
              <li key={a.clave}>
                {a.accion ? (
                  <FilaLista inicio={<IconoCaja icono={a.icono} tono={a.tono} />} titulo={a.titulo} sub={a.sub}
                    lado={<span className="accion-fila">{a.accion}</span>} onClick={a.abrir}
                    seleccionada={(sel?.tipo === "aprobacion" && a.clave === `a${sel.id}`) || (sel?.tipo === "pregunta" && a.clave === `q${sel.id}`) || (sel?.tipo === "video" && a.clave === `d${sel.id}`)} />
                ) : (
                  <div className="fila-lista estatica"><IconoCaja icono={a.icono} tono={a.tono} /><span className="cuerpo"><span className="titulo">{a.titulo}</span><span className="sub">{a.sub}</span></span></div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Seccion>

      <Seccion titulo="En producción" n={videos ? enMarcha.length : undefined}
        acciones={videos && videos.length > enMarcha.length ? <Boton variante="fantasma" pequeño onClick={() => ir("produccion")}>Ver todos</Boton> : undefined}>
        {!videos ? <Cargando filas={1} /> : !enMarcha.length ? (
          <Vacio icono="produccion" titulo="Ningún video en marcha" texto="Empieza uno y Andrés preparará el plan para que lo apruebes.">
            <Boton variante="primario" icono="mas" onClick={nuevoVideo}>Nuevo video</Boton>
          </Vacio>
        ) : (
          <ul className="lista">{enMarcha.map((v) => <li key={v.id}><FilaVideo v={v} seleccionada={sel?.tipo === "video" && sel.id === v.id} onClick={() => setPanel({ tipo: "video", id: v.id })} /></li>)}</ul>
        )}
      </Seccion>

      <section className="cifras" aria-label="Resumen">
        <div className="cifra">
          <div className="rotulo">Gasto del mes</div>
          <div className="valor">{gasto ? usd(gasto.mes).replace(" USD", "") : "…"} <small>de {gasto ? usd(gasto.tope) : "…"}</small></div>
          <Progreso valor={gasto?.mes ?? 0} max={gasto?.tope ?? 0} etiqueta="Gasto del mes frente al tope" />
        </div>
        <div className="cifra">
          <div className="rotulo">Equipo</div>
          <div className="valor">{activos} <small>activos · {estado?.trabajando ? `trabaja ${estado.trabajando.split(" ")[0]}` : "nadie trabajando"}</small></div>
        </div>
        <div className="cifra">
          <div className="rotulo">Videos</div>
          <div className="valor">{enMarcha.length} <small>en marcha · {(videos ?? []).length - enMarcha.length} terminados</small></div>
        </div>
      </section>

      {solicitud && <PanelAprobacion s={solicitud} onCerrar={() => setPanel(null)} alDecidir={() => { setPanel(null); cargar(); }} />}
      {video && <PanelVideo v={video} onCerrar={() => setPanel(null)} alCambiar={cargar} />}
      {pregunta && <PanelMensaje m={pregunta} onCerrar={() => setPanel(null)} alCambiar={cargar} />}
    </div>
  );
}
