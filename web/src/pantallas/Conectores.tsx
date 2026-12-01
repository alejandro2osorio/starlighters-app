import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ESTADOS_COLA, fecha, LICENCIAS, TIPOS_CONECTOR, type Conector, type ResumenAgente, type TareaCola } from "../api";
import { useApp } from "../estructura/base";
import { useAvisos } from "../ui/avisos";
import {
  Avatar, Boton, Buscador, Campo, Cargando, Chips, Dato, DetallesTecnicos, Encabezado, ErrorVista, Estado, Etiqueta, FilaLista,
  IconoCaja, Interruptor, MensajeError, Orden, Panel, Seccion, Vacio,
} from "../ui/componentes";
import { Icono } from "../ui/iconos";
import { useLista } from "../ui/useLista";
import { ICONO_TIPO } from "./Agentes";
import { estadoConector, nombreCorto, ponerPermiso } from "./permisos";

const seg = (ms?: number) => (ms === undefined ? "" : `${(ms / 1000).toFixed(1)} s`);
const activaCola = (t: TareaCola) => t.estado === "en_curso" || t.estado === "en_espera";

/** Datos de la pantalla Conectores: catálogo, agentes y cola de tareas pesadas (se refresca sola mientras hay tareas). */
function useConectores() {
  const { version } = useApp();
  const [lista, setLista] = useState<Conector[] | null>(null);
  const [agentes, setAgentes] = useState<ResumenAgente[]>([]);
  const [cola, setCola] = useState<TareaCola[]>([]);
  const [error, setError] = useState("");
  const [detectando, setDetectando] = useState(false);

  const cargar = useCallback(async (detectar = false) => {
    if (detectar) setDetectando(true);
    try {
      const [c, a] = await Promise.all([api<Conector[]>(`/conectores${detectar ? "?detectar=1" : ""}`), api<ResumenAgente[]>("/agentes")]);
      setLista(c); setAgentes(a); setError("");
    } catch (e) { setError((e as Error).message); }
    setDetectando(false);
  }, []);
  const cargarCola = useCallback(() => api<TareaCola[]>("/cola").then(setCola).catch(() => {}), []);
  useEffect(() => { cargar(); cargarCola(); }, [cargar, cargarCola, version]);
  const hayActivas = cola.some(activaCola);
  useEffect(() => {
    const t = setInterval(cargarCola, hayActivas ? 1000 : 5000);
    return () => clearInterval(t);
  }, [hayActivas, cargarCola]);
  // Al terminar una tarea, refrescar los contadores de uso.
  useEffect(() => { if (!hayActivas) cargar(); }, [hayActivas, cargar]);
  return { lista, agentes, cola, error, detectando, cargar, cargarCola };
}

export function Conectores() {
  const { ruta, reemplazar } = useApp();
  const { avisar } = useAvisos();
  const d = useConectores();
  const [asistente, setAsistente] = useState(ruta.partes[0] === "nuevo");
  const seleccion = ruta.partes[0] && ruta.partes[0] !== "nuevo" ? ruta.partes[0] : null;

  const l = useLista<Conector, "todos" | "listos" | "apagados" | "instalar" | "pronto", "estado" | "nombre" | "tipo">(d.lista, {
    texto: (c) => `${c.nombre} ${TIPOS_CONECTOR[c.tipo] ?? c.tipo}`,
    filtros: {
      todos: () => true, listos: (c) => !c.futuro && c.activado,
      apagados: (c) => !c.futuro && c.deteccion.instalado && !c.activado,
      instalar: (c) => !c.futuro && !c.deteccion.instalado, pronto: (c) => c.futuro,
    },
    ordenes: {
      estado: (a, b) => rango(a) - rango(b) || a.nombre.localeCompare(b.nombre, "es"),
      nombre: (a, b) => a.nombre.localeCompare(b.nombre, "es"),
      tipo: (a, b) => (TIPOS_CONECTOR[a.tipo] ?? a.tipo).localeCompare(TIPOS_CONECTOR[b.tipo] ?? b.tipo, "es"),
    },
    filtro: "todos", orden: "estado",
  });

  const enCola = d.cola.filter(activaCola);
  const recientes = d.cola.filter((t) => !activaCola(t)).slice(0, 8);
  const elegido = d.lista?.find((c) => c.clave === seleccion);
  const cancelarTarea = async (t: TareaCola) => {
    try { await api(`/cola/${t.id}/cancelar`, { body: {} }); avisar(`«${t.titulo}» cancelada`); } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    d.cargarCola();
  };

  return (
    <div className="pantalla">
      <Encabezado titulo="Conectores" descripcion="Las herramientas que usan los agentes. Todas empiezan apagadas y solo escriben en la carpeta de salidas.">
        <Boton variante="fantasma" icono="recargar" cargando={d.detectando} onClick={() => d.cargar(true)}>{d.detectando ? "Detectando…" : "Detectar de nuevo"}</Boton>
        <Boton variante="primario" icono="mas" onClick={() => setAsistente(true)}>Añadir conector</Boton>
      </Encabezado>

      {!!enCola.length && (
        <Seccion titulo="Trabajando ahora" n={enCola.length}>
          <ul className="lista compacta">
            {enCola.map((t) => (
              <li key={t.id} className="fila-simple">
                <Estado tono="acento" activo={t.estado === "en_curso"}>{ESTADOS_COLA[t.estado]}</Estado>
                <span className="espacio">{t.titulo}<span className="muy-tenue pequeño"> · se corta a los {Math.round(t.limiteMs / 60000)} min</span></span>
                <Boton variante="fantasma" pequeño icono="parar" onClick={() => cancelarTarea(t)}>Cancelar</Boton>
              </li>
            ))}
          </ul>
        </Seccion>
      )}

      <div className="barra-lista">
        <Buscador valor={l.busqueda} onChange={l.setBusqueda} placeholder="Buscar conector" />
        <Chips etiqueta="Filtrar conectores" valor={l.filtro} onChange={l.setFiltro} opciones={[
          { valor: "todos", texto: "Todos", n: l.conteos.todos }, { valor: "listos", texto: "Listos", n: l.conteos.listos },
          { valor: "apagados", texto: "Apagados", n: l.conteos.apagados }, { valor: "instalar", texto: "Falta instalar", n: l.conteos.instalar },
          { valor: "pronto", texto: "Pronto", n: l.conteos.pronto },
        ]} />
        <span className="espacio" />
        <Orden valor={l.orden} onChange={l.setOrden} opciones={[{ valor: "estado", texto: "Estado" }, { valor: "nombre", texto: "Nombre" }, { valor: "tipo", texto: "Para qué sirve" }]} />
      </div>

      {d.error && !d.lista ? <ErrorVista mensaje={d.error} reintentar={() => d.cargar()} />
        : !d.lista ? <Cargando filas={4} />
        : !l.visibles.length ? <Vacio icono="buscar" titulo="Ningún conector coincide"><Boton onClick={l.limpiar}>Quitar filtros</Boton></Vacio> : (
          <ul className="lista">
            {l.visibles.map((c) => <li key={c.clave}><FilaConector c={c} seleccionada={c.clave === seleccion} abrir={() => reemplazar(`conectores/${c.clave}`)} alCambiar={() => { d.cargar(); d.cargarCola(); }} /></li>)}
          </ul>
        )}

      {!!recientes.length && (
        <DetallesTecnicos titulo={`Últimas tareas pesadas (${recientes.length})`}>
          {recientes.map((t) => (
            <div key={t.id} className="fila-simple">
              <Estado tono={t.estado === "hecha" ? "neutro" : "peligro"}>{ESTADOS_COLA[t.estado]}</Estado>
              <span className="espacio">{t.titulo} <span className="muy-tenue">{seg(t.duracionMs)}</span><br /><span className={t.estado === "hecha" ? "muy-tenue" : "error"}>{t.resumen ?? t.error}</span></span>
            </div>
          ))}
        </DetallesTecnicos>
      )}

      {elegido && <PanelConector key={elegido.clave} c={elegido} agentes={d.agentes} tareas={d.cola.filter((t) => t.conector === elegido.clave)}
        onCerrar={() => reemplazar("conectores")} alCambiar={() => { d.cargar(); d.cargarCola(); }} />}
      {asistente && d.lista && <Asistente lista={d.lista} agentes={d.agentes} cola={d.cola} recargar={async () => { await d.cargar(); await d.cargarCola(); }}
        cerrar={() => { setAsistente(false); if (ruta.partes[0] === "nuevo") reemplazar("conectores"); }} />}
    </div>
  );
}

const rango = (c: Conector) => (c.futuro ? 3 : !c.deteccion.instalado ? 2 : c.activado ? 0 : 1);

/* ------------------------------------------------------------------ */
/* Encender / apagar / probar (con confirmación y Deshacer)            */
/* ------------------------------------------------------------------ */
function useAccionesConector(c: Conector, alCambiar: () => void) {
  const { avisar, confirmar } = useAvisos();
  const { refrescar } = useApp();
  const n = nombreCorto(c);
  const llamar = (accion: "activar" | "desactivar") => api(`/conectores/${c.clave}/${accion}`, { body: {} });
  const encender = async () => {
    if (!(await confirmar({ titulo: `¿Encender ${n}?`, texto: "Los agentes con permiso podrán usarlo. Es una herramienta local: no cuesta dinero.", boton: "Encender" }))) return false;
    try {
      await llamar("activar");
      avisar(`${n} encendido`, { deshacer: async () => { await llamar("desactivar"); alCambiar(); } });
      alCambiar(); return true;
    } catch (e) { avisar((e as Error).message, { tono: "error" }); return false; }
  };
  const apagar = async () => {
    if (!(await confirmar({ titulo: `¿Apagar ${n}?`, texto: "Los agentes dejarán de poder usarlo hasta que lo enciendas otra vez.", boton: "Apagar", peligro: true }))) return;
    try {
      await llamar("desactivar");
      avisar(`${n} apagado`, { deshacer: async () => { await llamar("activar"); alCambiar(); } });
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    alCambiar();
  };
  const probar = async () => {
    try { await api(`/conectores/${c.clave}/probar`, { body: {} }); avisar(`Prueba de ${n} en marcha`, { tono: "info" }); }
    catch (e) { avisar((e as Error).message, { tono: "error" }); }
    alCambiar(); refrescar();
  };
  return { encender, apagar, probar };
}

function FilaConector({ c, seleccionada, abrir, alCambiar }: { c: Conector; seleccionada: boolean; abrir: () => void; alCambiar: () => void }) {
  const e = estadoConector(c);
  const { encender, apagar, probar } = useAccionesConector(c, alCambiar);
  const n = c.permisos.length;
  return (
    <div className={`fila-conector ${c.futuro ? "atenuado" : ""}`}>
      <FilaLista inicio={<IconoCaja icono={ICONO_TIPO[c.tipo] ?? "conectores"} />} titulo={nombreCorto(c)} seleccionada={seleccionada} flecha={false}
        sub={`${TIPOS_CONECTOR[c.tipo] ?? c.tipo} · ${c.futuro ? "llega en una fase posterior" : n === 0 ? "ningún agente asignado" : n === 1 ? "1 agente asignado" : `${n} agentes asignados`}`}
        lado={<Estado tono={e.tono}>{e.texto}</Estado>} onClick={abrir} />
      <div className="acciones-conector">
        {!c.futuro && <Boton variante="fantasma" pequeño disabled={!c.activado} title={c.activado ? undefined : "Enciéndelo para probarlo"} onClick={probar}>Probar</Boton>}
        <Interruptor activo={c.activado} disabled={c.futuro || !c.deteccion.instalado} etiqueta={c.activado ? `Apagar ${nombreCorto(c)}` : `Encender ${nombreCorto(c)}`}
          onChange={(v) => (v ? encender() : apagar())} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panel de un conector                                                */
/* ------------------------------------------------------------------ */
function PanelConector({ c, agentes, tareas, onCerrar, alCambiar }: {
  c: Conector; agentes: ResumenAgente[]; tareas: TareaCola[]; onCerrar: () => void; alCambiar: () => void;
}) {
  const e = estadoConector(c);
  const { encender, apagar, probar } = useAccionesConector(c, alCambiar);
  const ultima = tareas[0];
  return (
    <Panel tipo="Conector" onCerrar={onCerrar} pie={c.futuro ? <Boton onClick={onCerrar}>Cerrar</Boton> : (
      <>
        {c.activado ? <Boton variante="primario" icono="play" onClick={probar}>Probar</Boton>
          : <Boton variante="primario" icono="rayo" disabled={!c.deteccion.instalado} onClick={encender}>Encender</Boton>}
        {c.activado && <Boton onClick={apagar}>Apagar</Boton>}
      </>
    )}>
      <div className="cabeza-ficha">
        <span className="icono-caja grande"><Icono nombre={ICONO_TIPO[c.tipo] ?? "conectores"} tamaño={22} /></span>
        <div><h2>{nombreCorto(c)}</h2><p className="subtitulo">{TIPOS_CONECTOR[c.tipo] ?? c.tipo}</p></div>
      </div>
      <div className="datos">
        <Dato rotulo="Estado"><Estado tono={e.tono}>{e.texto}</Estado></Dato>
        <Dato rotulo="Licencia"><Etiqueta tono={c.uso_comercial === "si" ? "neutro" : "acento"}>{LICENCIAS[c.uso_comercial]}</Etiqueta></Dato>
      </div>
      {ultima && (
        <div className={`caja-situacion tono-${activaCola(ultima) ? "acento" : ultima.estado === "hecha" ? "neutro" : "peligro"}`}>
          <Icono nombre={activaCola(ultima) ? "reloj" : ultima.estado === "hecha" ? "check" : "alerta"} tamaño={16} />
          <span>Última prueba: {ESTADOS_COLA[ultima.estado]} {seg(ultima.duracionMs)}{ultima.resumen || ultima.error ? ` — ${ultima.resumen ?? ultima.error}` : ""}</span>
        </div>
      )}
      {c.futuro && <p className="nota-suave">{c.instrucciones.join(" ")}</p>}
      {!c.futuro && !c.deteccion.instalado && <ComoInstalar c={c} />}
      {!c.futuro && <PermisosConector c={c} agentes={agentes} alCambiar={alCambiar} />}
      {!c.futuro && !!c.campos_config.length && <ConfigConector c={c} alCambiar={alCambiar} />}
      <DetallesTecnicos>
        <span>{c.deteccion.detalle}</span>
        {c.deteccion.version && <span>Versión: {c.deteccion.version}</span>}
        <span>Órdenes que entiende: {c.ordenes.join(", ")}</span>
        <span>{c.nota_licencia}</span>
        <span>Usos registrados: {c.usos.n}{c.usos.ultimo ? ` · último: ${fecha(c.usos.ultimo)}` : ""}</span>
        {c.pesado && <span>Tarea pesada: corre en la cola, de una en una, con límite de tiempo.</span>}
      </DetallesTecnicos>
    </Panel>
  );
}

function ComoInstalar({ c }: { c: Conector }) {
  return (
    <div className="apilado">
      <div className="rotulo-seccion">Cómo instalarlo</div>
      <ol className="pasos-instalar">{c.instrucciones.map((p, i) => <li key={i}>{p}</li>)}</ol>
      <p className="muy-tenue pequeño">Cuando termines, pulsa «Detectar de nuevo».</p>
    </div>
  );
}

/** Quién puede usar el conector y si pide aprobación en cada uso. Cada cambio se confirma y se puede deshacer. */
function PermisosConector({ c, agentes, alCambiar }: { c: Conector; agentes: ResumenAgente[]; alCambiar: () => void }) {
  const { avisar, confirmar } = useAvisos();
  const n = nombreCorto(c);
  const lista = agentes.filter((a) => a.activo || c.permisos.some((p) => p.agente_id === a.id));
  const cambiar = async (a: ResumenAgente, cambios: { permitido: boolean; exige_aprobacion?: boolean }, inverso: { permitido: boolean; exige_aprobacion?: boolean }, texto: string) => {
    try {
      await ponerPermiso(c, a.id, cambios);
      avisar(texto, { deshacer: async () => { const f = (await api<Conector[]>("/conectores")).find((x) => x.clave === c.clave)!; await ponerPermiso(f, a.id, inverso); alCambiar(); } });
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    alCambiar();
  };
  const permitir = async (a: ResumenAgente, si: boolean) => {
    const corto = a.nombre.split(" ")[0];
    const p = c.permisos.find((x) => x.agente_id === a.id);
    if (!(await confirmar(si
      ? { titulo: `¿Dar a ${corto} permiso para usar ${n}?`, texto: "Cada uso pedirá tu aprobación. Puedes cambiarlo después.", boton: "Dar permiso" }
      : { titulo: `¿Quitar a ${corto} el permiso de ${n}?`, texto: `${corto} ya no podrá usarlo.`, boton: "Quitar permiso", peligro: true }))) return;
    cambiar(a, { permitido: si }, si ? { permitido: false } : { permitido: true, exige_aprobacion: p ? !!p.exige_aprobacion : true },
      si ? `${n} asignado a ${corto}` : `${n} quitado a ${corto}`);
  };
  const aprobacion = async (a: ResumenAgente, exige: boolean) => {
    const corto = a.nombre.split(" ")[0];
    if (!(await confirmar({
      titulo: exige ? `¿Pedir tu aprobación cada vez que ${corto} use ${n}?` : `¿Dejar que ${corto} use ${n} sin pedirte aprobación?`,
      texto: exige ? "Cada uso esperará tu decisión en la Bandeja." : "Podrá usarlo directamente, dentro de su permiso.", boton: exige ? "Pedir aprobación" : "No pedir aprobación", peligro: !exige,
    }))) return;
    cambiar(a, { permitido: true, exige_aprobacion: exige }, { permitido: true, exige_aprobacion: !exige }, exige ? "Ahora pide tu aprobación" : "Ya no pide tu aprobación");
  };
  return (
    <div className="apilado">
      <div className="rotulo-seccion">Quién puede usarlo</div>
      {!lista.length ? <p className="muy-tenue pequeño">No hay agentes activos.</p> : (
        <div className="tabla-permisos" role="table" aria-label={`Permisos de ${n}`}>
          <div className="fila-permiso cabecera" role="row"><span role="columnheader">Agente</span><span role="columnheader">Puede usarlo</span><span role="columnheader">Pide aprobación</span></div>
          {lista.map((a) => {
            const p = c.permisos.find((x) => x.agente_id === a.id);
            return (
              <div key={a.id} className={`fila-permiso ${a.activo ? "" : "atenuado"}`} role="row">
                <span role="cell" className="agente-permiso"><Avatar nombre={a.nombre} tamaño={26} />{a.nombre}</span>
                <span role="cell"><Interruptor activo={!!p} etiqueta={`${a.nombre} puede usar ${n}`} onChange={(v) => permitir(a, v)} /></span>
                <span role="cell"><Interruptor activo={!!p?.exige_aprobacion} disabled={!p} etiqueta={`Pedir aprobación a ${a.nombre}`} onChange={(v) => aprobacion(a, v)} /></span>
              </div>
            );
          })}
        </div>
      )}
      <p className="muy-tenue pequeño">Estos conectores son locales: no cuestan dinero.</p>
    </div>
  );
}

function ConfigConector({ c, alCambiar }: { c: Conector; alCambiar: () => void }) {
  const { avisar } = useAvisos();
  const [config, setConfig] = useState(c.config);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => setConfig(c.config), [c.config]);
  const cambiado = JSON.stringify(config) !== JSON.stringify(c.config);
  const guardar = async () => {
    setGuardando(true);
    try {
      const det = await api<Conector["deteccion"]>(`/conectores/${c.clave}/config`, { method: "PUT", body: config });
      avisar(det.instalado ? "Configuración guardada. Encontrado." : `Configuración guardada. ${det.detalle}`, { tono: det.instalado ? "ok" : "info" });
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    setGuardando(false); alCambiar();
  };
  return (
    <DetallesTecnicos titulo="Configuración">
      <div className="apilado">
        {c.campos_config.map((f) => (
          <Campo key={f.clave} etiqueta={f.etiqueta} ayuda={f.ayuda}>
            <input value={config[f.clave] ?? ""} placeholder={f.ayuda} onChange={(e) => setConfig({ ...config, [f.clave]: e.target.value })} />
          </Campo>
        ))}
        <Boton pequeño className="alinear-inicio" cargando={guardando} disabled={!cambiado} onClick={guardar}>Guardar y comprobar</Boton>
      </div>
    </DetallesTecnicos>
  );
}

/* ------------------------------------------------------------------ */
/* Asistente «Añadir conector»: solo con el catálogo que ya existe      */
/* ------------------------------------------------------------------ */
const PASOS = ["Elegir", "Instalar", "Encender", "Asignar", "Probar"] as const;

function Asistente({ lista, agentes, cola, recargar, cerrar }: {
  lista: Conector[]; agentes: ResumenAgente[]; cola: TareaCola[]; recargar: () => Promise<void>; cerrar: () => void;
}) {
  const { avisar, confirmar } = useAvisos();
  const [paso, setPaso] = useState(0);
  const [clave, setClave] = useState<string | null>(null);
  const [comprobando, setComprobando] = useState(false);
  const [config, setConfig] = useState<Record<string, string>>({});
  const [elegidos, setElegidos] = useState<Set<number>>(new Set());
  const [exige, setExige] = useState(true);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const c = lista.find((x) => x.clave === clave) ?? null;
  const n = c ? nombreCorto(c) : "";
  const tareas = c ? cola.filter((t) => t.conector === c.clave) : [];
  const activos = useMemo(() => agentes.filter((a) => a.activo), [agentes]);

  const elegir = (x: Conector) => {
    setClave(x.clave); setConfig(x.config); setError("");
    setElegidos(new Set(x.permisos.map((p) => p.agente_id)));
    setPaso(x.deteccion.instalado ? (x.activado ? 3 : 2) : 1);
  };
  const comprobar = async () => {
    if (!c) return;
    setComprobando(true); setError("");
    try {
      if (JSON.stringify(config) !== JSON.stringify(c.config)) await api(`/conectores/${c.clave}/config`, { method: "PUT", body: config });
      else await api(`/conectores?detectar=1`);
      await recargar();
    } catch (e) { setError((e as Error).message); }
    setComprobando(false);
  };
  const encender = async () => {
    if (!c) return;
    if (!(await confirmar({ titulo: `¿Encender ${n}?`, texto: "Los agentes con permiso podrán usarlo. Es una herramienta local: no cuesta dinero.", boton: "Encender" }))) return;
    setOcupado(true); setError("");
    try { await api(`/conectores/${c.clave}/activar`, { body: {} }); avisar(`${n} encendido`); await recargar(); setPaso(3); }
    catch (e) { setError((e as Error).message); }
    setOcupado(false);
  };
  const asignar = async () => {
    if (!c) return;
    const antes = new Set(c.permisos.map((p) => p.agente_id));
    const dar = activos.filter((a) => elegidos.has(a.id) && !antes.has(a.id));
    const quitar = agentes.filter((a) => antes.has(a.id) && !elegidos.has(a.id));
    const cambiarAprob = activos.filter((a) => elegidos.has(a.id) && antes.has(a.id) && !!c.permisos.find((p) => p.agente_id === a.id)?.exige_aprobacion !== exige);
    if (!dar.length && !quitar.length && !cambiarAprob.length) { setPaso(4); return; }
    const lineas = [
      ...dar.map((a) => `Dar permiso a ${a.nombre}${exige ? " (pide tu aprobación)" : " (sin aprobación)"}`),
      ...cambiarAprob.map((a) => `${a.nombre}: ${exige ? "pedirá tu aprobación" : "ya no pedirá tu aprobación"}`),
      ...quitar.map((a) => `Quitar permiso a ${a.nombre}`),
    ];
    if (!(await confirmar({ titulo: `¿Cambiar quién puede usar ${n}?`, lista: lineas, boton: "Guardar permisos", peligro: !exige }))) return;
    setOcupado(true); setError("");
    const fallos: string[] = [];
    for (const a of [...dar, ...cambiarAprob]) { try { await ponerPermiso(c, a.id, { permitido: true, exige_aprobacion: exige }); } catch (e) { fallos.push(`${a.nombre}: ${(e as Error).message}`); } }
    for (const a of quitar) { try { await ponerPermiso(c, a.id, { permitido: false }); } catch (e) { fallos.push(`${a.nombre}: ${(e as Error).message}`); } }
    await recargar();
    setOcupado(false);
    if (fallos.length) setError(`No se pudo cambiar: ${fallos.join(" · ")}`);
    else { avisar("Permisos guardados"); setPaso(4); }
  };
  const probar = async () => {
    if (!c) return;
    setError("");
    try { await api(`/conectores/${c.clave}/probar`, { body: {} }); await recargar(); }
    catch (e) { setError((e as Error).message); }
  };

  const ultima = tareas[0];
  return (
    <div className="velo" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
      <div className="dialogo asistente" role="dialog" aria-modal="true" aria-labelledby="asis-titulo"
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cerrar(); } }}>
        <div className="asistente-cabeza">
          <h2 id="asis-titulo">Añadir conector{c ? ` · ${n}` : ""}</h2>
          <button type="button" className="boton solo-icono" aria-label="Cerrar asistente" onClick={cerrar}><Icono nombre="cerrar" /></button>
        </div>
        <ol className="pasos" aria-label="Pasos">
          {PASOS.map((p, i) => (
            <li key={p} className={i < paso ? "hecho" : i === paso ? "actual" : ""} aria-current={i === paso ? "step" : undefined}>
              <span className="num">{i < paso ? <Icono nombre="check" tamaño={12} grosor={3} /> : i + 1}</span>{p}
            </li>
          ))}
        </ol>

        <div className="asistente-cuerpo">
          {paso === 0 && (
            <>
              <p className="tenue">Elige una de las herramientas que la app ya sabe usar.</p>
              <ul className="lista compacta">
                {[...lista].sort((a, b) => rango(a) - rango(b)).map((x) => {
                  const e = estadoConector(x);
                  return (
                    <li key={x.clave}>
                      <FilaLista inicio={<IconoCaja icono={ICONO_TIPO[x.tipo] ?? "conectores"} />} titulo={nombreCorto(x)}
                        sub={TIPOS_CONECTOR[x.tipo] ?? x.tipo} lado={<Estado tono={e.tono}>{e.texto}</Estado>}
                        onClick={x.futuro ? undefined : () => elegir(x)} flecha={!x.futuro} />
                    </li>
                  );
                })}
              </ul>
              <p className="muy-tenue pequeño">Conectar herramientas nuevas (personalizadas o MCP) llegará más adelante.</p>
            </>
          )}

          {paso === 1 && c && (
            <>
              {c.deteccion.instalado ? (
                <div className="caja-situacion tono-acento"><Icono nombre="check" tamaño={16} /><span>Encontrado. {c.deteccion.detalle}</span></div>
              ) : (
                <>
                  <div className="caja-situacion tono-peligro"><Icono nombre="alerta" tamaño={16} /><span>Aún no está instalado en esta PC.</span></div>
                  <ComoInstalar c={c} />
                </>
              )}
              {!!c.campos_config.length && (
                <div className="apilado">
                  <div className="rotulo-seccion">Si ya lo tienes en otra carpeta</div>
                  {c.campos_config.map((f) => (
                    <Campo key={f.clave} etiqueta={f.etiqueta} ayuda={f.ayuda}>
                      <input value={config[f.clave] ?? ""} placeholder={f.ayuda} onChange={(e) => setConfig({ ...config, [f.clave]: e.target.value })} />
                    </Campo>
                  ))}
                </div>
              )}
            </>
          )}

          {paso === 2 && c && (
            <>
              <p>Al encender <strong>{n}</strong>, los agentes a los que des permiso podrán usarlo. Solo escribe en la carpeta de salidas.</p>
              <div className="datos">
                <Dato rotulo="Licencia"><Etiqueta tono={c.uso_comercial === "si" ? "neutro" : "acento"}>{LICENCIAS[c.uso_comercial]}</Etiqueta></Dato>
                <Dato rotulo="Costo">Sin costo (local)</Dato>
              </div>
              <p className="tenue pequeño">{c.nota_licencia}</p>
            </>
          )}

          {paso === 3 && c && (
            <>
              <p className="tenue">Elige qué agentes pueden usar {n}.</p>
              <ul className="lista compacta">
                {activos.map((a) => (
                  <li key={a.id}>
                    <label className="fila-elegir">
                      <input type="checkbox" checked={elegidos.has(a.id)} onChange={() => setElegidos((s) => { const x = new Set(s); if (x.has(a.id)) x.delete(a.id); else x.add(a.id); return x; })} />
                      <Avatar nombre={a.nombre} tamaño={28} />
                      <span className="espacio">{a.nombre}<span className="muy-tenue pequeño"> · {a.cargo}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="ajuste-fila">
                <div className="espacio"><div className="rotulo-ajuste">Pedir mi aprobación en cada uso</div><div className="ayuda-ajuste">Recomendado. Cada uso esperará tu decisión en la Bandeja.</div></div>
                <Interruptor activo={exige} etiqueta="Pedir mi aprobación en cada uso" onChange={setExige} />
              </div>
            </>
          )}

          {paso === 4 && c && (
            <>
              <p>Haz una prueba corta para confirmar que {n} funciona. No cuesta dinero.</p>
              {ultima ? (
                <div className={`caja-situacion tono-${activaCola(ultima) ? "acento" : ultima.estado === "hecha" ? "neutro" : "peligro"}`}>
                  <Icono nombre={activaCola(ultima) ? "reloj" : ultima.estado === "hecha" ? "check" : "alerta"} tamaño={16} />
                  <span>{ESTADOS_COLA[ultima.estado]} {seg(ultima.duracionMs)}{ultima.resumen || ultima.error ? ` — ${ultima.resumen ?? ultima.error}` : ""}</span>
                </div>
              ) : <p className="muy-tenue pequeño">Aún no se ha probado.</p>}
            </>
          )}
          <MensajeError cerrar={() => setError("")}>{error}</MensajeError>
        </div>

        <div className="acciones">
          {paso > 0 && <Boton variante="fantasma" icono="izquierda" onClick={() => setPaso(paso === 1 || !c ? 0 : paso - 1)}>Atrás</Boton>}
          <span className="espacio" />
          {paso === 1 && c && (c.deteccion.instalado
            ? <Boton variante="primario" onClick={() => setPaso(c.activado ? 3 : 2)}>Siguiente</Boton>
            : <Boton variante="primario" icono="recargar" cargando={comprobando} onClick={comprobar}>Comprobar de nuevo</Boton>)}
          {paso === 2 && c && (c.activado
            ? <Boton variante="primario" onClick={() => setPaso(3)}>Siguiente</Boton>
            : <Boton variante="primario" icono="rayo" cargando={ocupado} onClick={encender}>Encender {n}</Boton>)}
          {paso === 3 && <Boton variante="primario" cargando={ocupado} onClick={asignar}>Guardar y seguir</Boton>}
          {paso === 4 && <>
            <Boton icono="play" disabled={!!ultima && activaCola(ultima)} onClick={probar}>{ultima ? "Probar otra vez" : "Probar ahora"}</Boton>
            <Boton variante="primario" icono="check" onClick={cerrar}>Terminar</Boton>
          </>}
        </div>
      </div>
    </div>
  );
}

