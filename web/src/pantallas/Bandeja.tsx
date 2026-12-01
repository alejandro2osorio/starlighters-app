import { useCallback, useEffect, useState } from "react";
import { api, ESTADOS_SOLICITUD, ESTADOS_TAREA, fecha, TIPOS, usd, type ElementoBandeja, type Solicitud } from "../api";
import { useApp } from "../estructura/base";
import { useAvisos } from "../ui/avisos";
import {
  Boton, Buscador, Cargando, Chips, Dato, Encabezado, ErrorVista, Estado, FilaLista, IconoCaja, MensajeError, Orden, Panel,
  Segmentado, tonoDeEstado, Vacio, type Tono,
} from "../ui/componentes";
import type { NombreIcono } from "../ui/iconos";
import { useLista } from "../ui/useLista";
import { abierta, consecuenciaAprobar, decidir, PanelAprobacion, subSolicitud, tituloSolicitud, type Accion } from "./aprobacion";
import { SalidasSeccion } from "./Salidas";

type Seccion = "aprobaciones" | "mensajes" | "salidas";
const SECCIONES: Seccion[] = ["aprobaciones", "mensajes", "salidas"];

/** Bandeja: aprobaciones (decidir rápido, también varias a la vez), mensajes del equipo y salidas. */
export function Bandeja() {
  const { ruta, reemplazar, estado } = useApp();
  const pedida = ruta.partes[0] as Seccion | undefined;
  const seccion: Seccion = pedida && SECCIONES.includes(pedida) ? pedida : estado?.aprobaciones_pendientes ? "aprobaciones" : "mensajes";
  const id = ruta.partes[1] ? Number(ruta.partes[1]) : null;
  const abrir = (s: Seccion, i?: number | null) => reemplazar(`bandeja/${s}${i ? `/${i}` : ""}`);

  return (
    <div className="pantalla">
      <Encabezado titulo="Bandeja" descripcion="Lo que el equipo te entrega y lo que espera tu decisión." />
      <Segmentado etiqueta="Sección de la Bandeja" valor={seccion} onChange={(s) => abrir(s)} opciones={[
        { valor: "aprobaciones", texto: "Aprobaciones", n: estado?.aprobaciones_pendientes ?? 0 },
        { valor: "mensajes", texto: "Mensajes", n: estado?.bandeja_sin_leer ?? 0 },
        { valor: "salidas", texto: "Salidas" },
      ]} />
      {seccion === "aprobaciones" ? <Aprobaciones id={id} abrir={(i) => abrir("aprobaciones", i)} />
        : seccion === "mensajes" ? <Mensajes id={id} abrir={(i) => abrir("mensajes", i)} irAprobaciones={() => abrir("aprobaciones")} />
        : <SalidasSeccion id={id} abrir={(i) => abrir("salidas", i)} />}
    </div>
  );
}

/* ================================================================== */
/* Aprobaciones                                                        */
/* ================================================================== */
function Aprobaciones({ id, abrir }: { id: number | null; abrir: (id: number | null) => void }) {
  const { version, refrescar } = useApp();
  const { avisar, confirmar } = useAvisos();
  const [cual, setCual] = useState<"abiertas" | "historial">("abiertas");
  const [lista, setLista] = useState<Solicitud[] | null>(null);
  const [error, setError] = useState("");
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [fallos, setFallos] = useState<{ nombre: string; error: string }[]>([]);
  const [pidiendo, setPidiendo] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(() => {
    api<Solicitud[]>(`/aprobaciones?cual=${cual}`).then((l) => { setLista(l); setError(""); }).catch((e) => setError(e.message));
  }, [cual]);
  useEffect(() => { cargar(); }, [cargar, version]);
  useEffect(() => { setSel(new Set()); setFallos([]); }, [cual]);
  // Si una solicitud deja de estar en la lista, sale de la selección.
  useEffect(() => { if (lista) setSel((s) => new Set([...s].filter((x) => lista.some((y) => y.id === x)))); }, [lista]);

  const l = useLista<Solicitud, "todas" | "etapas" | "conectores", "recientes" | "antiguas" | "costo">(lista, {
    texto: (s) => `${tituloSolicitud(s)} ${subSolicitud(s)}`,
    filtros: { todas: () => true, etapas: (s) => s.tipo === "punto", conectores: (s) => s.tipo === "conector" },
    ordenes: { recientes: (a, b) => b.id - a.id, antiguas: (a, b) => a.id - b.id, costo: (a, b) => b.costo_actual - a.costo_actual },
    filtro: "todas", orden: cual === "abiertas" ? "antiguas" : "recientes",
  });

  const elegidas = (lista ?? []).filter((s) => sel.has(s.id));
  const marcar = (s: Solicitud) => setSel((x) => { const n = new Set(x); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; });
  const todasMarcadas = l.visibles.length > 0 && l.visibles.every((s) => sel.has(s.id));
  const marcarTodas = () => setSel(todasMarcadas ? new Set() : new Set(l.visibles.map((s) => s.id)));
  const nombre = (s: Solicitud) => `${tituloSolicitud(s)}${s.video_tema ? ` · «${s.video_tema}»` : ""}`;

  /** Ejecuta una decisión sobre varias, de una en una, y dice exactamente cuáles fallaron. */
  const enLote = async (accion: Accion, cuales: Solicitud[], nota = "") => {
    setOcupado(true);
    const mal: { s: Solicitud; error: string }[] = [];
    for (const s of cuales) {
      try { await decidir(s, accion, nota); } catch (e) { mal.push({ s, error: (e as Error).message }); }
    }
    setOcupado(false);
    setFallos(mal.map((f) => ({ nombre: nombre(f.s), error: f.error })));
    setSel(new Set(mal.map((f) => f.s.id)));
    const bien = cuales.length - mal.length;
    const verbo = { aprobar: "aprobadas", rechazar: "devueltas con cambios", pausar: "pausadas", reanudar: "reanudadas" }[accion];
    avisar(mal.length ? `${bien} de ${cuales.length} ${verbo}. ${mal.length} fallaron: mira la lista.` : `${bien} ${verbo}`, { tono: mal.length ? "error" : "ok" });
    cargar(); refrescar();
  };

  const aprobarVarias = async () => {
    if (await confirmar({
      titulo: `¿Aprobar ${elegidas.length}?`,
      texto: "Cada una sigue su camino: las etapas siguientes empiezan y gastan dentro del tope. Las aprobaciones no se pueden deshacer.",
      lista: elegidas.map((s) => `${nombre(s)} — ${consecuenciaAprobar(s)}`), boton: `Aprobar ${elegidas.length}`,
    })) enLote("aprobar", elegidas);
  };
  const pausarVarias = async () => {
    const cuales = elegidas.filter((s) => s.estado !== "pausada");
    if (!cuales.length) { avisar("Todas las elegidas ya están pausadas.", { tono: "info" }); return; }
    if (await confirmar({ titulo: `¿Pausar ${cuales.length}?`, texto: "Quedan esperando sin avanzar hasta que las reanudes.", lista: cuales.map(nombre), boton: `Pausar ${cuales.length}` }))
      enLote("pausar", cuales);
  };

  const elegida = lista?.find((s) => s.id === id);
  return (
    <>
      <div className="barra-lista">
        <Chips etiqueta="Cuáles" valor={cual} onChange={(v) => { setCual(v); abrir(null); }}
          opciones={[{ valor: "abiertas", texto: "Esperan tu decisión" }, { valor: "historial", texto: "Historial" }]} />
        <span className="separador" />
        <Buscador valor={l.busqueda} onChange={l.setBusqueda} placeholder="Buscar por etapa, video o agente" />
        <span className="espacio" />
        <Orden valor={l.orden} onChange={l.setOrden} opciones={[{ valor: "antiguas", texto: "Más antiguas" }, { valor: "recientes", texto: "Más recientes" }, { valor: "costo", texto: "Mayor costo" }]} />
      </div>

      {!!fallos.length && (
        <MensajeError cerrar={() => setFallos([])}>
          <strong>No se pudieron decidir {fallos.length}:</strong>
          <ul className="lista-fallos">{fallos.map((f, i) => <li key={i}><strong>{f.nombre}</strong>: {f.error}</li>)}</ul>
          Siguen seleccionadas para que lo intentes otra vez.
        </MensajeError>
      )}

      {cual === "abiertas" && !!elegidas.length && (
        <div className="barra-seleccion" role="region" aria-label="Acciones sobre las seleccionadas">
          <strong>{elegidas.length} seleccionada{elegidas.length > 1 ? "s" : ""}</strong>
          <span className="espacio" />
          <Boton variante="primario" icono="check" pequeño cargando={ocupado} onClick={aprobarVarias}>Aprobar</Boton>
          <Boton pequeño disabled={ocupado} onClick={() => setPidiendo(true)}>Pedir cambios</Boton>
          <Boton variante="fantasma" pequeño icono="pausa" disabled={ocupado} onClick={pausarVarias}>Pausar</Boton>
          <Boton variante="fantasma" pequeño disabled={ocupado} onClick={() => setSel(new Set())}>Quitar selección</Boton>
        </div>
      )}

      {error && !lista ? <ErrorVista mensaje={error} reintentar={cargar} />
        : !lista ? <Cargando filas={2} />
        : !lista.length ? (
          <Vacio icono="check" titulo={cual === "abiertas" ? "Nada espera tu decisión" : "Aún no has decidido nada"}
            texto={cual === "abiertas" ? "Cuando un agente termine una etapa, la verás aquí para aprobarla o pedir cambios." : "Tus aprobaciones quedarán registradas aquí."} />
        ) : !l.visibles.length ? <Vacio icono="buscar" titulo="Ninguna coincide" texto="Prueba con otra búsqueda."><Boton onClick={l.limpiar}>Quitar filtros</Boton></Vacio> : (
          <>
            {cual === "abiertas" && (
              <label className="casilla marcar-todas">
                <input type="checkbox" checked={todasMarcadas} onChange={marcarTodas} /> Seleccionar todas ({l.visibles.length})
              </label>
            )}
            <ul className="lista">
              {l.visibles.map((s) => (
                <li key={s.id} className="fila-con-casilla">
                  {cual === "abiertas" && (
                    <label className="casilla-fila" title="Seleccionar">
                      <input type="checkbox" checked={sel.has(s.id)} onChange={() => marcar(s)} aria-label={`Seleccionar: ${nombre(s)}`} />
                    </label>
                  )}
                  <FilaLista inicio={<IconoCaja icono={s.tipo === "punto" ? "check" : "conectores"} tono={abierta(s) ? "acento" : "neutro"} />}
                    titulo={tituloSolicitud(s)} sub={`${subSolicitud(s)} · ${fecha(s.fecha)}`} seleccionada={s.id === id}
                    lado={<Estado tono={tonoDeEstado(s.estado)}>{ESTADOS_SOLICITUD[s.estado] ?? s.estado}</Estado>}
                    onClick={() => abrir(s.id)} />
                </li>
              ))}
            </ul>
          </>
        )}

      {elegida && <PanelAprobacion key={elegida.id} s={elegida} onCerrar={() => abrir(null)} alDecidir={() => { abrir(null); cargar(); }} />}
      {pidiendo && (
        <CambiosVarios elegidas={elegidas.map(nombre)} cerrar={() => setPidiendo(false)}
          enviar={(nota) => { setPidiendo(false); enLote("rechazar", elegidas, nota); }} />
      )}
    </>
  );
}

/** Pedir cambios a varias a la vez: un mismo comentario para todas, viendo la lista completa antes de confirmar. */
function CambiosVarios({ elegidas, cerrar, enviar }: { elegidas: string[]; cerrar: () => void; enviar: (nota: string) => void }) {
  const [nota, setNota] = useState("");
  return (
    <div className="velo" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
      <form className="dialogo" role="dialog" aria-modal="true" aria-labelledby="cv-titulo"
        onSubmit={(e) => { e.preventDefault(); if (nota.trim()) enviar(nota); }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cerrar(); } }}>
        <h2 id="cv-titulo">Pedir cambios a {elegidas.length}</h2>
        <p className="texto-dialogo">El mismo comentario vuelve a cada agente y cada uno rehace su parte (gasta dentro del tope).</p>
        <ul className="lista-dialogo">{elegidas.map((n, i) => <li key={i}>{n}</li>)}</ul>
        <label className="campo"><span className="rotulo">Qué hay que cambiar</span>
          <textarea autoFocus rows={4} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Sé concreto: cada agente lo recibe tal cual." />
        </label>
        <div className="acciones">
          <button type="button" className="boton fantasma" onClick={cerrar}>Cancelar</button>
          <Boton variante="primario" type="submit" disabled={!nota.trim()}>Pedir cambios a {elegidas.length}</Boton>
        </div>
      </form>
    </div>
  );
}

/* ================================================================== */
/* Mensajes                                                            */
/* ================================================================== */
const AVISOS: Record<string, string> = {
  tope: "Tope de gasto", tope_80: "Tope de gasto al 80 %", limite_mensajes: "Límite de mensajes", limite_pasos: "Límite de pasos",
  bucle: "Bucle detectado", devoluciones: "Devoluciones", sin_avance: "Sin avance", parado: "Parar todo", error: "Error",
  reinicio: "Reinicio", agente_inactivo: "Agente desactivado",
  aprobacion: "Aprobación pendiente", decision: "Tu decisión", aprobacion_cancelada: "Aprobación cancelada", publicacion: "Publicación",
};
type FiltroServidor = "todos" | "resultados" | "preguntas" | "avisos" | "aprobaciones";

const iconoMensaje = (m: ElementoBandeja): { icono: NombreIcono; tono: Tono } =>
  m.aviso === "aprobacion" ? { icono: "check", tono: "acento" }
    : m.aviso ? { icono: "campana", tono: ["error", "bucle", "tope"].includes(m.aviso) ? "peligro" : "neutro" }
    : m.tipo === "pregunta" ? { icono: "pregunta", tono: m.respondida ? "neutro" : "acento" }
    : m.tipo === "resultado" ? { icono: "archivo", tono: "neutro" }
    : { icono: "info", tono: "neutro" };
const tipoMensaje = (m: ElementoBandeja) => (m.aviso ? AVISOS[m.aviso] ?? "Aviso" : TIPOS[m.tipo]);
const marcarLeido = (id: number, leido: boolean) => api(`/bandeja/${id}/leido`, { body: { leido } });

function Mensajes({ id, abrir, irAprobaciones }: { id: number | null; abrir: (id: number | null) => void; irAprobaciones: () => void }) {
  const { version, refrescar } = useApp();
  const { avisar } = useAvisos();
  const [filtro, setFiltro] = useState<FiltroServidor>("todos");
  const [soloSinLeer, setSoloSinLeer] = useState(false);
  const [lista, setLista] = useState<ElementoBandeja[] | null>(null);
  const [error, setError] = useState("");
  const [sel, setSel] = useState<Set<number>>(new Set());

  const cargar = useCallback(() => {
    api<ElementoBandeja[]>(`/bandeja?filtro=${filtro}${soloSinLeer ? "&no_leidos=1" : ""}`)
      .then((l) => { setLista(l); setError(""); }).catch((e) => setError(e.message));
  }, [filtro, soloSinLeer]);
  useEffect(() => { cargar(); }, [cargar, version]);
  useEffect(() => { setSel(new Set()); }, [filtro, soloSinLeer]);

  const l = useLista<ElementoBandeja, "todo", "recientes" | "antiguos">(lista, {
    texto: (m) => `${m.contenido} ${m.de} ${tipoMensaje(m)} ${m.hilo_titulo ?? ""}`,
    filtros: { todo: () => true },
    ordenes: { recientes: (a, b) => b.id - a.id, antiguos: (a, b) => a.id - b.id },
    filtro: "todo", orden: "recientes",
  });

  const elegidos = (lista ?? []).filter((m) => sel.has(m.id));
  const marcarVarios = async (leido: boolean) => {
    const cuales = elegidos.filter((m) => !!m.leido !== leido);
    try {
      for (const m of cuales) await marcarLeido(m.id, leido);
      avisar(`${cuales.length} marcado${cuales.length === 1 ? "" : "s"} como ${leido ? "leído" : "no leído"}${cuales.length === 1 ? "" : "s"}`, {
        deshacer: async () => { for (const m of cuales) await marcarLeido(m.id, !leido); cargar(); refrescar(); },
      });
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    setSel(new Set()); cargar(); refrescar();
  };
  const leerTodo = async () => {
    try { const r = await api<{ marcados: number }>("/bandeja/leer-todo", { body: {} }); avisar(r.marcados ? `${r.marcados} marcados como leídos` : "No había nada sin leer", { tono: r.marcados ? "ok" : "info" }); }
    catch (e) { avisar((e as Error).message, { tono: "error" }); }
    cargar(); refrescar();
  };
  const marcar = (m: ElementoBandeja) => setSel((x) => { const n = new Set(x); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; });
  const todos = l.visibles.length > 0 && l.visibles.every((m) => sel.has(m.id));

  const elegido = lista?.find((m) => m.id === id);
  return (
    <>
      <div className="barra-lista">
        <Chips etiqueta="Qué mostrar" valor={filtro} onChange={(v) => { setFiltro(v); abrir(null); }} opciones={[
          { valor: "todos", texto: "Todo" }, { valor: "resultados", texto: "Resultados" }, { valor: "preguntas", texto: "Preguntas" },
          { valor: "avisos", texto: "Avisos" }, { valor: "aprobaciones", texto: "Sobre aprobaciones" },
        ]} />
        <button type="button" className={`chip ${soloSinLeer ? "activo" : ""}`} aria-pressed={soloSinLeer} onClick={() => setSoloSinLeer(!soloSinLeer)}>Solo sin leer</button>
      </div>
      <div className="barra-lista">
        <Buscador valor={l.busqueda} onChange={l.setBusqueda} placeholder="Buscar en los mensajes" />
        <span className="espacio" />
        <Orden valor={l.orden} onChange={l.setOrden} opciones={[{ valor: "recientes", texto: "Más recientes" }, { valor: "antiguos", texto: "Más antiguos" }]} />
        <Boton variante="fantasma" icono="check" onClick={leerTodo}>Marcar todo como leído</Boton>
      </div>

      {!!elegidos.length && (
        <div className="barra-seleccion" role="region" aria-label="Acciones sobre los seleccionados">
          <strong>{elegidos.length} seleccionado{elegidos.length > 1 ? "s" : ""}</strong>
          <span className="espacio" />
          <Boton pequeño onClick={() => marcarVarios(true)}>Marcar como leído</Boton>
          <Boton pequeño onClick={() => marcarVarios(false)}>Marcar como no leído</Boton>
          <Boton variante="fantasma" pequeño onClick={() => setSel(new Set())}>Quitar selección</Boton>
        </div>
      )}

      {error && !lista ? <ErrorVista mensaje={error} reintentar={cargar} />
        : !lista ? <Cargando filas={4} />
        : !lista.length ? (
          <Vacio icono="bandeja" titulo={soloSinLeer ? "Lo has leído todo" : "No hay nada aquí"}
            texto={soloSinLeer ? "Quita «Solo sin leer» para ver los anteriores." : "Cuando el equipo entregue algo o te pregunte, aparecerá aquí."} />
        ) : !l.visibles.length ? <Vacio icono="buscar" titulo="Ningún mensaje coincide"><Boton onClick={l.limpiar}>Quitar búsqueda</Boton></Vacio> : (
          <>
            <label className="casilla marcar-todas"><input type="checkbox" checked={todos} onChange={() => setSel(todos ? new Set() : new Set(l.visibles.map((m) => m.id)))} /> Seleccionar todos ({l.visibles.length})</label>
            <ul className="lista">
              {l.visibles.map((m) => {
                const ic = iconoMensaje(m);
                return (
                  <li key={m.id} className="fila-con-casilla">
                    <label className="casilla-fila"><input type="checkbox" checked={sel.has(m.id)} onChange={() => marcar(m)} aria-label="Seleccionar mensaje" /></label>
                    <FilaLista inicio={<IconoCaja icono={ic.icono} tono={ic.tono} />} sinLeer={!m.leido} seleccionada={m.id === id}
                      titulo={m.contenido.split("\n")[0]}
                      sub={`${tipoMensaje(m)} · ${m.aviso ? "Sistema" : m.de} · ${fecha(m.fecha)}`}
                      lado={m.tipo === "pregunta" && !m.aviso && !m.respondida ? <span className="accion-fila">Responder</span> : undefined}
                      onClick={() => abrir(m.id)} />
                  </li>
                );
              })}
            </ul>
          </>
        )}
      {elegido && <PanelMensaje key={elegido.id} m={elegido} onCerrar={() => abrir(null)} alCambiar={cargar} irAprobaciones={irAprobaciones} />}
    </>
  );
}

/** Detalle de un mensaje: texto completo, entrega, responder a una pregunta y marcar como no leído. */
export function PanelMensaje({ m, onCerrar, alCambiar, irAprobaciones }: {
  m: ElementoBandeja; onCerrar: () => void; alCambiar: () => void; irAprobaciones?: () => void;
}) {
  const { ir, refrescar, estado } = useApp();
  const { avisar, confirmar } = useAvisos();
  const [respuesta, setRespuesta] = useState("");
  const [enviando, setEnviando] = useState(false);
  const pregunta = m.tipo === "pregunta" && !m.aviso && !m.respondida;

  // Al abrirlo queda leído (las preguntas, al responderlas), como antes.
  useEffect(() => {
    if (!m.leido && m.tipo !== "pregunta") marcarLeido(m.id, true).then(() => { alCambiar(); refrescar(); }).catch(() => {});
  }, [m.id]);

  const responder = async () => {
    if (!respuesta.trim()) return;
    if (!(await confirmar({ titulo: `¿Responder a ${m.de}?`, texto: "Tu respuesta vuelve al agente y sigue trabajando (gasta dentro del tope).", boton: "Enviar respuesta" }))) return;
    setEnviando(true);
    try {
      await api(`/bandeja/${m.id}/responder`, { body: { contenido: respuesta } });
      avisar(`Respuesta enviada a ${m.de}`); setRespuesta(""); alCambiar(); refrescar(); onCerrar();
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    setEnviando(false);
  };
  const noLeido = async () => {
    try {
      await marcarLeido(m.id, false);
      avisar("Marcado como no leído", { deshacer: async () => { await marcarLeido(m.id, true); alCambiar(); refrescar(); } });
      alCambiar(); refrescar(); onCerrar();
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
  };

  return (
    <Panel tipo={tipoMensaje(m)} onCerrar={onCerrar} pie={
      pregunta ? <Boton variante="primario" icono="enviar" cargando={enviando} disabled={!respuesta.trim() || !!estado?.parado} onClick={responder}>Responder</Boton>
        : m.aviso === "aprobacion" && irAprobaciones ? <Boton variante="primario" icono="check" onClick={irAprobaciones}>Ir a Aprobaciones</Boton>
        : m.hilo_id ? <Boton variante="primario" icono="conversaciones" onClick={() => ir(`conversaciones/${m.hilo_id}`)}>Ver conversación</Boton>
        : <Boton onClick={onCerrar}>Cerrar</Boton>
    }>
      <div>
        <h2>{m.aviso ? tipoMensaje(m) : `${TIPOS[m.tipo]} de ${m.de}`}</h2>
        <p className="subtitulo">{fecha(m.fecha)}{m.hilo_titulo ? ` · ${m.hilo_titulo}` : ""}</p>
      </div>
      <p className="texto-mensaje">{m.contenido}</p>
      {m.salida_contenido && (
        <div className="apilado"><div className="rotulo-seccion">{m.salida_titulo ?? "Entrega"} · borrador</div><div className="texto-largo">{m.salida_contenido}</div></div>
      )}
      {m.tipo === "pregunta" && !m.aviso && m.respondida ? <p className="ok pequeño">Ya respondiste esta pregunta.</p> : null}
      {pregunta && (
        <label className="campo"><span className="rotulo">Tu respuesta</span>
          <textarea autoFocus rows={4} value={respuesta} onChange={(e) => setRespuesta(e.target.value)} placeholder="Escribe tu respuesta…"
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) responder(); }} />
          <span className="ayuda">{estado?.parado ? "Todo está parado: pulsa Reanudar para responder." : "Ctrl+Enter para enviar."}</span>
        </label>
      )}
      <div className="datos">
        {m.costo > 0 && <Dato rotulo="Costo de esta respuesta"><span className="numero">{usd(m.costo)}</span></Dato>}
        {m.hilo_estado && <Dato rotulo="Estado del encargo"><Estado tono={tonoDeEstado(m.hilo_estado)}>{ESTADOS_TAREA[m.hilo_estado] ?? m.hilo_estado}</Estado></Dato>}
      </div>
      <div className="fila">
        {m.hilo_id && (pregunta || m.aviso === "aprobacion") && <Boton variante="fantasma" icono="conversaciones" onClick={() => ir(`conversaciones/${m.hilo_id}`)}>Ver conversación</Boton>}
        {!!m.leido && <Boton variante="fantasma" onClick={noLeido}>Marcar como no leído</Boton>}
      </div>
    </Panel>
  );
}
