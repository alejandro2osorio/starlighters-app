import { useCallback, useEffect, useState } from "react";
import { api, ESTADOS_SALIDA, fecha, type Salida } from "../api";
import { useApp } from "../estructura/base";
import { useAvisos } from "../ui/avisos";
import {
  Boton, Buscador, Cargando, Chips, Dato, DetallesTecnicos, ErrorVista, Estado, FilaLista, IconoCaja, Orden, Panel, tonoDeEstado, Vacio,
} from "../ui/componentes";
import type { NombreIcono } from "../ui/iconos";
import { useLista } from "../ui/useLista";
import { BarraSeleccionDatos, CasillaFila, ChipArchivados, MarcarTodas, useAccionesDatos, useSeleccion } from "../ui/datos";

/** Vista previa según el tipo: texto o informe, imagen, reproductor de audio o de video. */
export function VistaPrevia({ id, tipo, contenido }: { id: number; tipo: string; contenido: string | null }) {
  const medio = `/api/salidas/${id}/medio`;
  if (tipo === "imagen") return <img className="vista-medio" src={medio} alt="Vista previa" />;
  if (tipo === "audio") return <audio controls src={medio} style={{ width: "100%" }} />;
  if (tipo === "video") return <video className="vista-medio" controls src={medio} />;
  return <div className="texto-largo">{contenido ?? ""}</div>;
}

const ICONOS: Record<string, NombreIcono> = { texto: "archivo", informe: "informes", imagen: "imagen", audio: "voz", video: "video" };
const TIPOS_SALIDA: Record<string, string> = { texto: "Texto", informe: "Informe", imagen: "Imagen", audio: "Audio", video: "Video" };

/** Salidas de los agentes: vista previa, Descargar (solo aquí se crea un archivo), Descartar, Archivar y Borrar. */
export function SalidasSeccion({ id, abrir }: { id: number | null; abrir: (id: number | null) => void }) {
  const { version } = useApp();
  const [verDescartadas, setVerDescartadas] = useState(false);
  const [archivadas, setArchivadas] = useState(false);
  const [lista, setLista] = useState<Salida[] | null>(null);
  const [error, setError] = useState("");

  const cargar = useCallback(() => {
    api<Salida[]>(`/salidas${archivadas ? "?archivadas=1" : verDescartadas ? "?descartadas=1" : ""}`).then((l) => { setLista(l); setError(""); }).catch((e) => setError(e.message));
  }, [verDescartadas, archivadas]);
  const cambiarVista = (v: boolean) => { setLista(null); setArchivadas(v); abrir(null); };
  useEffect(() => { cargar(); }, [cargar, version]);

  const l = useLista<Salida, "todas" | "esperan" | "texto" | "medios", "recientes" | "titulo">(lista, {
    texto: (s) => `${s.titulo} ${s.agente ?? ""} ${s.video_tema ?? ""}`,
    filtros: {
      todas: () => true, esperan: (s) => s.espera_aprobacion,
      texto: (s) => s.tipo === "texto" || s.tipo === "informe", medios: (s) => ["imagen", "audio", "video"].includes(s.tipo),
    },
    ordenes: { recientes: (a, b) => b.id - a.id, titulo: (a, b) => a.titulo.localeCompare(b.titulo, "es") },
    filtro: "todas", orden: "recientes",
  });

  const elegida = lista?.find((s) => s.id === id);
  const sel = useSeleccion(l.visibles, archivadas);
  const datos = useAccionesDatos("salidas", cargar);
  const ids = sel.elegidos.map((s) => s.id);
  const tras = (ok: boolean) => { if (ok) { sel.limpiar(); if (id && ids.includes(id)) abrir(null); } };
  return (
    <>
      <div className="barra-lista">
        <Buscador valor={l.busqueda} onChange={l.setBusqueda} placeholder="Buscar por título, agente o video" />
        <Chips etiqueta="Tipo" valor={l.filtro} onChange={l.setFiltro} opciones={[
          { valor: "todas", texto: "Todas", n: l.conteos.todas }, { valor: "esperan", texto: "Esperan aprobación", n: l.conteos.esperan },
          { valor: "texto", texto: "Textos", n: l.conteos.texto }, { valor: "medios", texto: "Imagen, audio y video", n: l.conteos.medios },
        ]} />
        {!archivadas && <button type="button" className={`chip ${verDescartadas ? "activo" : ""}`} aria-pressed={verDescartadas} onClick={() => setVerDescartadas(!verDescartadas)}>Incluir descartadas</button>}
        <ChipArchivados activo={archivadas} onChange={cambiarVista} />
        <span className="espacio" />
        <Orden valor={l.orden} onChange={l.setOrden} opciones={[{ valor: "recientes", texto: "Más recientes" }, { valor: "titulo", texto: "Título (A-Z)" }]} />
      </div>
      {error && !lista ? <ErrorVista mensaje={error} reintentar={cargar} />
        : !lista ? <Cargando filas={3} />
        : !lista.length && archivadas ? <Vacio icono="archivar" titulo="No hay salidas archivadas" texto="Lo que archives queda aquí para restaurarlo."><Boton onClick={() => cambiarVista(false)}>Ver las activas</Boton></Vacio>
        : !lista.length ? <Vacio icono="archivo" titulo="Todavía no hay salidas" texto="Lo que entreguen los agentes (guiones, voces, videos) aparecerá aquí con su vista previa." />
        : !l.visibles.length ? <Vacio icono="buscar" titulo="Ninguna salida coincide"><Boton onClick={l.limpiar}>Quitar filtros</Boton></Vacio> : (
          <>
          <BarraSeleccionDatos clase="salidas" n={ids.length} archivados={archivadas} ocupado={datos.ocupado} onQuitar={sel.limpiar}
            onArchivar={async () => tras(await datos.archivar(ids))} onRestaurar={async () => tras(await datos.restaurar(ids))}
            onBorrar={async () => tras(await datos.borrar(ids))} />
          <MarcarTodas todas={sel.todas} n={l.visibles.length} onChange={sel.marcarTodas} />
          <ul className="lista">
            {l.visibles.map((s) => (
              <li key={s.id} className="fila-con-casilla">
                <CasillaFila marcada={sel.sel.has(s.id)} onChange={() => sel.marcar(s.id)} etiqueta={s.titulo} />
                <FilaLista inicio={<IconoCaja icono={ICONOS[s.tipo] ?? "archivo"} />} titulo={s.titulo} seleccionada={s.id === id}
                  sub={[TIPOS_SALIDA[s.tipo], s.version > 1 && `versión ${s.version}`, s.video_tema && `«${s.video_tema}»`, s.agente, fecha(s.creado)].filter(Boolean).join(" · ")}
                  lado={s.espera_aprobacion ? <Estado tono="acento">Espera aprobación</Estado> : <Estado tono={tonoDeEstado(s.estado)}>{ESTADOS_SALIDA[s.estado] ?? s.estado}</Estado>}
                  onClick={() => abrir(s.id)} />
              </li>
            ))}
          </ul>
          </>
        )}
      {elegida && <PanelSalida key={elegida.id} s={elegida} onCerrar={() => abrir(null)} alCambiar={cargar} />}
    </>
  );
}

function PanelSalida({ s, onCerrar, alCambiar }: { s: Salida; onCerrar: () => void; alCambiar: () => void }) {
  const { ir } = useApp();
  const { avisar, confirmar } = useAvisos();
  const datos = useAccionesDatos("salidas", alCambiar);
  const [ocupado, setOcupado] = useState(false);
  const [conservados, setConservados] = useState<string[]>([]);
  const descartada = s.estado === "descartada";

  const descargar = async () => {
    setOcupado(true);
    try { const r = await api<{ ruta: string }>(`/salidas/${s.id}/descargar`, { body: {} }); avisar(`Guardado en ${r.ruta}`); }
    catch (e) { avisar((e as Error).message, { tono: "error" }); }
    setOcupado(false); alCambiar();
  };
  const descartar = async () => {
    setOcupado(true);
    try {
      const r = await api<{ archivos: string[] }>(`/salidas/${s.id}/descartar`, { body: {} });
      setConservados(r.archivos);
      avisar(r.archivos.length ? "Descartada. El archivo se conserva en disco." : "Descartada. No se borró nada.");
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    setOcupado(false); alCambiar();
  };
  const borrarArchivo = async () => {
    if (!(await confirmar({ titulo: "¿Borrar el archivo definitivamente?", texto: "Se borra del disco y no se puede recuperar.", lista: conservados, boton: "Borrar archivo", peligro: true }))) return;
    try { await api(`/salidas/${s.id}/borrar-archivo`, { body: { confirmar: true } }); setConservados([]); avisar("Archivo borrado"); }
    catch (e) { avisar((e as Error).message, { tono: "error" }); }
  };

  return (
    <Panel tipo={`Salida · ${TIPOS_SALIDA[s.tipo] ?? s.tipo}`} onCerrar={onCerrar} pie={
      <>
        <Boton variante="primario" icono="descargar" cargando={ocupado} disabled={descartada} onClick={descargar}>Descargar</Boton>
        <Boton disabled={ocupado || descartada || s.espera_aprobacion} onClick={descartar}
          title={s.espera_aprobacion ? "Espera tu aprobación: apruébala o pide cambios." : undefined}>Descartar</Boton>
        {s.archivado
          ? <Boton icono="deshacer" cargando={datos.ocupado} onClick={async () => { if (await datos.restaurar([s.id])) onCerrar(); }}>Restaurar</Boton>
          : <Boton variante="fantasma" icono="archivar" disabled={s.espera_aprobacion} cargando={datos.ocupado} onClick={async () => { if (await datos.archivar([s.id])) onCerrar(); }}>Archivar</Boton>}
        <Boton variante="peligro" icono="papelera" disabled={datos.ocupado || s.espera_aprobacion} onClick={async () => { if (await datos.borrar([s.id])) onCerrar(); }}>Borrar…</Boton>
      </>
    }>
      <div><h2>{s.titulo}</h2><p className="subtitulo">{[s.agente, s.video_tema && `«${s.video_tema}»`, fecha(s.creado)].filter(Boolean).join(" · ")}</p></div>
      <div className="datos">
        <Dato rotulo="Estado">{s.espera_aprobacion ? <Estado tono="acento">Espera aprobación</Estado> : <Estado tono={tonoDeEstado(s.estado)}>{ESTADOS_SALIDA[s.estado] ?? s.estado}</Estado>}</Dato>
        <Dato rotulo="Versión">{s.version}</Dato>
      </div>
      <VistaPrevia id={s.id} tipo={s.tipo} contenido={s.contenido} />
      <p className="tenue pequeño">Descargar crea el archivo en la carpeta de descargas de las salidas. Descartar no borra nada del disco.</p>
      {!!conservados.length && (
        <div className="caja-situacion tono-neutro">
          <span className="espacio">El archivo sigue en disco.</span>
          <Boton variante="peligro" pequeño icono="papelera" onClick={borrarArchivo}>Borrar también el archivo…</Boton>
        </div>
      )}
      {s.hilo_id && <Boton variante="fantasma" icono="conversaciones" className="alinear-inicio" onClick={() => ir(`conversaciones/${s.hilo_id}`)}>Ver la conversación del equipo</Boton>}
      <DetallesTecnicos>
        {s.etapa && <span>Etapa: {s.etapa}</span>}
        <span>Última descarga: {s.ruta_descarga ?? "nunca"}</span>
        {s.ruta_medio && <span>Archivo de medio: {s.ruta_medio}</span>}
        <span>Identificador: {s.id}</span>
      </DetallesTecnicos>
    </Panel>
  );
}
