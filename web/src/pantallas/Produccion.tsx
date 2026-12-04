import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api, ESTADOS_TAREA, ESTADOS_VIDEO, fecha, usd, type Solicitud, type Video } from "../api";
import { useApp } from "../estructura/base";
import { useAvisos } from "../ui/avisos";
import {
  Boton, Buscador, Cargando, Chips, Dato, Encabezado, ErrorVista, Estado, MensajeError, Orden, Panel, tonoDeEstado, Vacio, type Tono,
} from "../ui/componentes";
import { Icono, type NombreIcono } from "../ui/iconos";
import { useLista } from "../ui/useLista";
import { BarraSeleccionDatos, CasillaFila, ChipArchivados, MarcarTodas, useAccionesDatos, useSeleccion } from "../ui/datos";
import { ETAPAS, PanelAprobacion } from "./aprobacion";

/* ------------------------------------------------------------------ */
/* Qué está pasando con un video, en una frase                         */
/* ------------------------------------------------------------------ */
export interface Situacion { texto: string; tono: Tono; icono: NombreIcono; puedeRetomar: boolean; esperaDecision: boolean; cerrado: boolean }

export function situacion(v: Video): Situacion {
  const actual = v.etapas.find((e) => e.clave === v.etapa_actual);
  const nombre = actual?.nombre ?? v.etapa_actual;
  const bloqueada = actual?.estado === "bloqueada";
  const cerrado = v.estado === "cancelado" || v.estado === "publicacion_aprobada";
  const puedeRetomar = !cerrado && (v.estado === "detenido" || bloqueada);
  const base = { puedeRetomar, cerrado, esperaDecision: false };
  if (v.estado === "cancelado") return { ...base, texto: "Cancelado. Lo generado se conserva.", tono: "apagado", icono: "cerrar" };
  if (v.estado === "publicacion_aprobada") return { ...base, texto: "Publicación aprobada. Aún no se sube: YouTube está desactivado.", tono: "neutro", icono: "check" };
  if (v.estado === "esperando_aprobacion") return { ...base, esperaDecision: true, texto: `Espera tu aprobación: ${ETAPAS.find((e) => e.clave === v.etapa_actual)?.punto ?? nombre}.`, tono: "acento", icono: "check" };
  if (v.estado === "pausado") return { ...base, esperaDecision: true, texto: `Pausaste la aprobación de «${nombre}». Reanúdala o decide.`, tono: "acento", icono: "pausa" };
  if (puedeRetomar) return { ...base, texto: `Detenido en «${nombre}» (Parar todo o un límite). Retómalo cuando quieras.`, tono: "peligro", icono: "alerta" };
  return { ...base, texto: `El equipo trabaja en «${nombre}».`, tono: "acento", icono: "reloj" };
}

/** Línea de las 5 etapas. */
export function LineaEtapas({ v }: { v: Video }) {
  return (
    <ol className="linea-etapas" aria-label="Etapas">
      {v.etapas.map((e) => {
        const clase = e.estado === "aprobada" ? "hecha" : e.estado === "bloqueada" ? "problema" : e.clave === v.etapa_actual && v.estado !== "cancelado" ? "actual" : "";
        return (
          <li key={e.clave} className={`etapa ${clase}`} title={`${e.nombre}: ${estadoEtapa(e.estado)}`}>
            <span className="barra" /><span className="nombre">{e.nombre}</span>
          </li>
        );
      })}
    </ol>
  );
}
const estadoEtapa = (e: string) => (e === "aprobada" ? "Aprobada" : ESTADOS_TAREA[e] ?? "Pendiente");

/** Un video en una lista (Inicio y Producción). */
export function FilaVideo({ v, seleccionada, onClick }: { v: Video; seleccionada?: boolean; onClick: () => void }) {
  const s = situacion(v);
  return (
    <button type="button" className={`fila-video ${seleccionada ? "seleccionada" : ""}`} onClick={onClick} aria-current={seleccionada || undefined}>
      <span className="cabeza-video">
        <span className="cuerpo">
          <span className="titulo">{v.tema}</span>
          <span className="sub">{v.canal} · {usd(v.costo)} · {fecha(v.creado)}</span>
        </span>
        <Estado tono={s.tono} activo={v.estado === "en_curso"}>{ESTADOS_VIDEO[v.estado] ?? v.estado}</Estado>
      </span>
      <LineaEtapas v={v} />
      {!s.cerrado && <span className={`situacion tono-${s.tono}`}><Icono nombre={s.icono} tamaño={14} />{s.texto}</span>}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Pantalla                                                            */
/* ------------------------------------------------------------------ */
type Filtro = "todos" | "decision" | "curso" | "detenidos" | "cerrados";

export function Produccion() {
  const { version, ruta, reemplazar, nuevoVideo } = useApp();
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [error, setError] = useState("");
  const [archivados, setArchivados] = useState(false);
  const cargar = useCallback(() => {
    api<Video[]>(`/videos${archivados ? "?archivados=1" : ""}`).then((v) => { setVideos(v); setError(""); }).catch((e) => setError(e.message));
  }, [archivados]);
  useEffect(() => { cargar(); }, [cargar, version]);
  const cambiarVista = (v: boolean) => { setVideos(null); setArchivados(v); reemplazar("produccion"); };

  const l = useLista<Video, Filtro, "recientes" | "costo" | "tema">(videos, {
    texto: (v) => `${v.tema} ${v.canal}`,
    filtros: {
      todos: () => true,
      decision: (v) => situacion(v).esperaDecision,
      curso: (v) => v.estado === "en_curso" && !situacion(v).puedeRetomar,
      detenidos: (v) => situacion(v).puedeRetomar,
      cerrados: (v) => situacion(v).cerrado,
    },
    ordenes: { recientes: (a, b) => b.id - a.id, costo: (a, b) => b.costo - a.costo, tema: (a, b) => a.tema.localeCompare(b.tema, "es") },
    filtro: "todos", orden: "recientes",
  });

  const seleccion = ruta.partes[0] ? Number(ruta.partes[0]) : null;
  const elegido = videos?.find((v) => v.id === seleccion) ?? null;
  const sel = useSeleccion(l.visibles, archivados);
  const datos = useAccionesDatos("videos", cargar);
  const ids = sel.elegidos.map((v) => v.id);
  const tras = (ok: boolean) => { if (ok) { sel.limpiar(); if (seleccion && ids.includes(seleccion)) reemplazar("produccion"); } };

  return (
    <div className="pantalla">
      <Encabezado titulo="Producción" descripcion="Cada video pasa por 5 etapas. Ninguna avanza sin tu aprobación.">
        <Boton variante="primario" icono="mas" onClick={nuevoVideo}>Nuevo video</Boton>
      </Encabezado>
      <div className="barra-lista">
        <Buscador valor={l.busqueda} onChange={l.setBusqueda} placeholder="Buscar por tema o canal" />
        <Chips etiqueta="Filtrar videos" valor={l.filtro} onChange={l.setFiltro} opciones={[
          { valor: "todos", texto: "Todos", n: l.conteos.todos }, { valor: "decision", texto: "Esperan tu decisión", n: l.conteos.decision },
          { valor: "curso", texto: "Trabajando", n: l.conteos.curso }, { valor: "detenidos", texto: "Detenidos", n: l.conteos.detenidos },
          { valor: "cerrados", texto: "Terminados", n: l.conteos.cerrados },
        ]} />
        <ChipArchivados activo={archivados} onChange={cambiarVista} />
        <span className="espacio" />
        <Orden valor={l.orden} onChange={l.setOrden} opciones={[{ valor: "recientes", texto: "Más recientes" }, { valor: "costo", texto: "Mayor costo" }, { valor: "tema", texto: "Tema (A-Z)" }]} />
      </div>
      {error && !videos ? <ErrorVista mensaje={error} reintentar={cargar} />
        : !videos ? <Cargando filas={3} />
        : !videos.length && archivados ? (
          <Vacio icono="archivar" titulo="No hay videos archivados" texto="Lo que archives sale de la lista principal y queda aquí para restaurarlo.">
            <Boton onClick={() => cambiarVista(false)}>Ver los videos activos</Boton>
          </Vacio>
        ) : !videos.length ? (
          <Vacio icono="produccion" titulo="Aún no hay videos" texto="Empieza uno: Andrés arma el plan con su costo estimado y se detiene hasta que lo apruebes.">
            <Boton variante="primario" icono="mas" onClick={nuevoVideo}>Nuevo video</Boton>
          </Vacio>
        ) : !l.visibles.length ? (
          <Vacio icono="buscar" titulo="Ningún video coincide" texto="Prueba con otra búsqueda o quita el filtro."><Boton onClick={l.limpiar}>Quitar filtros</Boton></Vacio>
        ) : (
          <>
            <BarraSeleccionDatos clase="videos" n={ids.length} archivados={archivados} ocupado={datos.ocupado} onQuitar={sel.limpiar}
              onArchivar={async () => tras(await datos.archivar(ids))} onRestaurar={async () => tras(await datos.restaurar(ids))}
              onBorrar={async () => tras(await datos.borrar(ids))} />
            <MarcarTodas todas={sel.todas} n={l.visibles.length} onChange={sel.marcarTodas} />
            <ul className="lista">
              {l.visibles.map((v) => (
                <li key={v.id} className="fila-con-casilla">
                  <CasillaFila marcada={sel.sel.has(v.id)} onChange={() => sel.marcar(v.id)} etiqueta={v.tema} />
                  <FilaVideo v={v} seleccionada={v.id === seleccion} onClick={() => reemplazar(`produccion/${v.id}`)} />
                </li>
              ))}
            </ul>
          </>
        )}
      {elegido && <PanelVideo v={elegido} onCerrar={() => reemplazar("produccion")} alCambiar={cargar} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Detalle de un video                                                 */
/* ------------------------------------------------------------------ */
export function PanelVideo({ v, onCerrar, alCambiar }: { v: Video; onCerrar: () => void; alCambiar: () => void }) {
  const { ir, refrescar, version } = useApp();
  const { avisar, confirmar } = useAvisos();
  const datos = useAccionesDatos("videos", alCambiar);
  const enCurso = ["en_curso", "esperando_aprobacion", "pausado"].includes(v.estado);
  const [aprob, setAprob] = useState<Solicitud | null>(null);
  const [viendoAprob, setViendoAprob] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const s = situacion(v);

  useEffect(() => {
    if (!s.esperaDecision) { setAprob(null); return; }
    api<Solicitud[]>("/aprobaciones?cual=abiertas").then((l) => setAprob(l.find((x) => x.video_id === v.id) ?? null)).catch(() => {});
  }, [v.id, s.esperaDecision, version]);

  const accion = async (ruta: string, ok: string) => {
    setOcupado(true);
    try { await api(ruta, { body: {} }); avisar(ok); } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    setOcupado(false); alCambiar(); refrescar();
  };
  const retomar = async () => {
    if (await confirmar({
      titulo: `¿Retomar «${v.tema}»?`,
      texto: "Si lo último quedó listo, vuelve a pedirte la aprobación sin gastar. Si no, la etapa vuelve a empezar y gasta dentro del tope.",
      boton: "Retomar",
    })) accion(`/videos/${v.id}/retomar`, "Retomado");
  };
  const cancelar = async () => {
    if (await confirmar({ titulo: `¿Cancelar «${v.tema}»?`, texto: "Se detiene todo su trabajo y se cancelan sus aprobaciones pendientes. Lo generado se conserva. No se puede deshacer.", boton: "Cancelar video", peligro: true }))
      accion(`/videos/${v.id}/cancelar`, "Video cancelado");
  };

  if (viendoAprob && aprob) return <PanelAprobacion s={aprob} onCerrar={() => setViendoAprob(false)} alDecidir={() => { setViendoAprob(false); alCambiar(); }} />;

  return (
    <Panel tipo="Video" onCerrar={onCerrar} pie={
      <>
        {s.esperaDecision && aprob ? <Boton variante="primario" icono="check" onClick={() => setViendoAprob(true)}>Revisar y decidir</Boton>
          : s.esperaDecision ? <Boton variante="primario" onClick={() => ir("bandeja/aprobaciones")}>Ir a Aprobaciones</Boton>
          : s.puedeRetomar ? <Boton variante="primario" icono="play" cargando={ocupado} onClick={retomar}>Retomar</Boton> : null}
        {!s.cerrado && !v.archivado && <Boton variante="peligro" disabled={ocupado} onClick={cancelar}>Cancelar video</Boton>}
        {v.archivado ? <Boton variante="primario" icono="deshacer" cargando={datos.ocupado} onClick={async () => { if (await datos.restaurar([v.id])) onCerrar(); }}>Restaurar</Boton>
          : !enCurso && <Boton icono="archivar" cargando={datos.ocupado} onClick={async () => { if (await datos.archivar([v.id])) onCerrar(); }}>Archivar</Boton>}
        {!enCurso && <Boton variante="peligro" icono="papelera" disabled={datos.ocupado} onClick={async () => { if (await datos.borrar([v.id])) onCerrar(); }}>Borrar…</Boton>}
      </>
    }>
      <div><h2>{v.tema}</h2><p className="subtitulo">{v.canal} · creado el {fecha(v.creado)}</p></div>
      <div className={`caja-situacion tono-${s.tono}`}><Icono nombre={s.icono} tamaño={16} /><span>{s.texto}</span></div>
      {v.archivado && <p className="tenue pequeño">Archivado el {fecha(v.archivado)}. Restáuralo para que vuelva a la lista principal.</p>}
      {enCurso && <p className="tenue pequeño">Para archivarlo o borrarlo, cancélalo primero.</p>}
      <div className="datos">
        <Dato rotulo="Estado"><Estado tono={tonoDeEstado(v.estado)} activo={v.estado === "en_curso"}>{ESTADOS_VIDEO[v.estado] ?? v.estado}</Estado></Dato>
        <Dato rotulo="Costo hasta ahora"><span className="numero">{usd(v.costo)}</span></Dato>
      </div>
      <div className="apilado">
        <div className="rotulo-seccion">Etapas</div>
        <ol className="etapas-vertical">
          {v.etapas.map((e, i) => {
            const hecha = e.estado === "aprobada";
            const actual = e.clave === v.etapa_actual && !hecha && v.estado !== "cancelado";
            return (
              <li key={e.clave} className={`${hecha ? "hecha" : ""} ${actual ? "actual" : ""} ${e.estado === "bloqueada" ? "problema" : ""}`}>
                <span className="marca-etapa">{hecha ? <Icono nombre="check" tamaño={12} grosor={3} /> : i + 1}</span>
                <span className="espacio">
                  <span className="nombre-etapa">{e.nombre}</span>
                  <span className="estado-etapa">{estadoEtapa(e.estado)}</span>
                </span>
                {e.hilo && <Boton variante="fantasma" pequeño onClick={() => ir(`conversaciones/${e.hilo}`)}>Conversación</Boton>}
              </li>
            );
          })}
        </ol>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Nuevo video (diálogo; se abre desde cualquier pantalla)             */
/* ------------------------------------------------------------------ */
export function NuevoVideo({ cerrar }: { cerrar: () => void }) {
  const { refrescar, ir, gasto, estado } = useApp();
  const { avisar } = useAvisos();
  const [tema, setTema] = useState("");
  const [canal, setCanal] = useState("");
  const [canales, setCanales] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLFormElement>(null);

  // Los canales que ya existen salen de los videos creados (no hay aún lista de canales en el servidor).
  useEffect(() => {
    api<Video[]>("/videos").then((v) => {
      const c = [...new Set(v.map((x) => x.canal))];
      setCanales(c);
      setCanal((actual) => actual || c[0] || "");
    }).catch(() => {});
  }, []);
  const lista = useMemo(() => canales.map((c) => <option key={c} value={c} />), [canales]);

  const crear = async (e: FormEvent) => {
    e.preventDefault();
    if (!tema.trim() || !canal.trim()) return;
    setEnviando(true); setError("");
    try {
      await api("/videos", { body: { tema, canal } });
      avisar(`«${tema.trim()}» en marcha: Andrés prepara el plan`);
      refrescar(); cerrar(); ir("produccion");
    } catch (er) { setError((er as Error).message); }
    setEnviando(false);
  };

  return (
    <div className="velo" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
      <form ref={ref} className="dialogo" role="dialog" aria-modal="true" aria-labelledby="nv-titulo" onSubmit={crear}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cerrar(); } }}>
        <h2 id="nv-titulo">Nuevo video</h2>
        <p className="texto-dialogo">Andrés prepara el plan con su costo estimado y se detiene hasta que lo apruebes. Preparar el plan gasta unos centavos dentro del tope{gasto ? ` (llevas ${usd(gasto.mes)} de ${usd(gasto.tope)})` : ""}.</p>
        <label className="campo"><span className="rotulo">Tema</span>
          <input autoFocus value={tema} onChange={(e) => setTema(e.target.value)} maxLength={500} placeholder="Por ejemplo: El hombre de Taured" />
        </label>
        <label className="campo"><span className="rotulo">Canal</span>
          <input value={canal} onChange={(e) => setCanal(e.target.value)} maxLength={120} list="nv-canales" placeholder="Nombre del canal" />
          <datalist id="nv-canales">{lista}</datalist>
          <span className="ayuda">Elige uno que ya usaste o escribe otro.</span>
        </label>
        <MensajeError>{estado?.parado ? "Todo está parado: pulsa «Reanudar» antes de empezar un video." : error}</MensajeError>
        <div className="acciones">
          <button type="button" className="boton fantasma" onClick={cerrar}>Cancelar</button>
          <Boton variante="primario" type="submit" icono="play" cargando={enviando} disabled={!tema.trim() || !canal.trim() || !!estado?.parado}>Empezar video</Boton>
        </div>
      </form>
    </div>
  );
}
