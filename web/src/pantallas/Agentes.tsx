import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ESTADOS, usd, type Agente, type Conector, type ResumenAgente } from "../api";
import { useApp } from "../estructura/base";
import { useAvisos } from "../ui/avisos";
import {
  Avatar, Boton, BotonIcono, Buscador, Cargando, Chips, Dato, DetallesTecnicos, Encabezado, ErrorVista, Estado, FilaLista,
  Interruptor, Orden, Panel, tonoDeEstado, Vacio,
} from "../ui/componentes";
import { Icono, type NombreIcono } from "../ui/iconos";
import { normalizar, useLista } from "../ui/useLista";
import { FichaAgente } from "./FichaAgente";
import { Importar } from "./Importar";
import { estadoConector, nombreCorto, ponerPermiso } from "./permisos";

export const ICONO_TIPO: Record<string, NombreIcono> = {
  montaje: "montaje", voz: "voz", subtitulos: "subtitulos", imagen: "imagen", video: "video", busqueda: "web", publicacion: "subir",
};
const estadoAgente = (a: ResumenAgente) => (a.activo ? ESTADOS[a.estado] ?? a.estado : "Desactivado");
const tonoAgente = (a: ResumenAgente) => (a.activo ? tonoDeEstado(a.estado) : "apagado");

/** Agentes: el equipo, su estado y gasto; detalle en el panel; ficha completa para crear o editar. */
export function Agentes() {
  const { ruta } = useApp();
  const [a, b] = ruta.partes;
  if (a === "importar") return <Importar />;
  if (a === "nuevo") return <FichaAgente id={null} />;
  if (a && b === "editar") return <FichaAgente id={Number(a)} />;
  return <ListaAgentes seleccion={a ? Number(a) : null} />;
}

function ListaAgentes({ seleccion }: { seleccion: number | null }) {
  const { version, ir, reemplazar } = useApp();
  const [lista, setLista] = useState<ResumenAgente[] | null>(null);
  const [error, setError] = useState("");
  const cargar = useCallback(() => {
    api<ResumenAgente[]>("/agentes").then((l) => { setLista(l); setError(""); }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { cargar(); }, [cargar, version]);

  const l = useLista<ResumenAgente, "todos" | "activos" | "trabajando" | "inactivos", "nombre" | "gasto" | "estado">(lista, {
    texto: (x) => `${x.nombre} ${x.cargo}`,
    filtros: {
      todos: () => true, activos: (x) => !!x.activo,
      trabajando: (x) => !!x.activo && x.estado !== "libre", inactivos: (x) => !x.activo,
    },
    ordenes: {
      nombre: (x, y) => x.nombre.localeCompare(y.nombre, "es"),
      gasto: (x, y) => y.gasto_mes - x.gasto_mes,
      estado: (x, y) => (y.activo - x.activo) || estadoAgente(x).localeCompare(estadoAgente(y), "es"),
    },
    filtro: "todos", orden: "nombre",
  });

  const elegido = lista?.find((x) => x.id === seleccion);
  return (
    <div className="pantalla">
      <Encabezado titulo="Agentes" descripcion="Tu equipo: qué hace cada uno, qué puede usar y cuánto gasta.">
        <Boton variante="fantasma" icono="descargar" onClick={() => ir("agentes/importar")}>Importar fichas</Boton>
        <Boton variante="primario" icono="mas" onClick={() => ir("agentes/nuevo")}>Crear agente</Boton>
      </Encabezado>
      <div className="barra-lista">
        <Buscador valor={l.busqueda} onChange={l.setBusqueda} placeholder="Buscar por nombre o cargo" />
        <Chips etiqueta="Filtrar agentes" valor={l.filtro} onChange={l.setFiltro} opciones={[
          { valor: "todos", texto: "Todos", n: l.conteos.todos }, { valor: "activos", texto: "Activos", n: l.conteos.activos },
          { valor: "trabajando", texto: "Ocupados", n: l.conteos.trabajando }, { valor: "inactivos", texto: "Desactivados", n: l.conteos.inactivos },
        ]} />
        <span className="espacio" />
        <Orden valor={l.orden} onChange={l.setOrden} opciones={[{ valor: "nombre", texto: "Nombre" }, { valor: "gasto", texto: "Gasto del mes" }, { valor: "estado", texto: "Estado" }]} />
      </div>
      {error && !lista ? <ErrorVista mensaje={error} reintentar={cargar} />
        : !lista ? <Cargando filas={6} />
        : !lista.length ? (
          <Vacio icono="agentes" titulo="Aún no hay agentes" texto="Crea uno desde cero o importa las fichas del equipo desde starlighters_studios (los archivos no se modifican).">
            <Boton onClick={() => ir("agentes/importar")}>Importar fichas</Boton>
            <Boton variante="primario" icono="mas" onClick={() => ir("agentes/nuevo")}>Crear agente</Boton>
          </Vacio>
        ) : !l.visibles.length ? <Vacio icono="buscar" titulo="Ningún agente coincide"><Boton onClick={l.limpiar}>Quitar filtros</Boton></Vacio> : (
          <>
            <div className="cabecera-tabla" aria-hidden="true"><span>Agente</span><span>Estado</span><span className="derecha">Gasto del mes</span></div>
            <ul className="lista">
              {l.visibles.map((x) => (
                <li key={x.id} className={x.activo ? "" : "atenuado"}>
                  <FilaLista inicio={<Avatar nombre={x.nombre} />} titulo={x.nombre} sub={x.cargo} seleccionada={x.id === seleccion}
                    lado={<>
                      <span className="col-estado"><Estado tono={tonoAgente(x)} activo={!!x.activo && x.estado === "trabajando"}>{estadoAgente(x)}</Estado></span>
                      <span className="col-gasto numero">{usd(x.gasto_mes)}{x.tope_gasto != null && <span className="muy-tenue"> / {usd(x.tope_gasto)}</span>}</span>
                    </>}
                    onClick={() => reemplazar(`agentes/${x.id}`)} />
                </li>
              ))}
            </ul>
          </>
        )}
      {elegido && <PanelAgente key={elegido.id} resumen={elegido} onCerrar={() => reemplazar("agentes")} alCambiar={cargar} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panel de un agente                                                  */
/* ------------------------------------------------------------------ */
function PanelAgente({ resumen, onCerrar, alCambiar }: { resumen: ResumenAgente; onCerrar: () => void; alCambiar: () => void }) {
  const { ir, abrirChat, refrescar } = useApp();
  const { avisar, confirmar } = useAvisos();
  const [ficha, setFicha] = useState<Agente | null>(null);
  const [conectores, setConectores] = useState<Conector[] | null>(null);
  const [error, setError] = useState("");
  const corto = resumen.nombre.split(" ")[0];

  const cargar = useCallback(() => {
    api<Agente>(`/agentes/${resumen.id}`).then(setFicha).catch((e) => setError(e.message));
    api<Conector[]>("/conectores").then(setConectores).catch((e) => setError(e.message));
  }, [resumen.id]);
  useEffect(() => { cargar(); }, [cargar]);

  const ponerActivo = async (activo: boolean) => {
    const ok = await confirmar({
      titulo: activo ? `¿Activar a ${corto}?` : `¿Desactivar a ${corto}?`,
      texto: activo ? `${corto} podrá recibir tareas y gastar dentro de su tope.` : `${corto} dejará de recibir tareas y no gastará. Sus datos se conservan.`,
      boton: activo ? "Activar" : "Desactivar", peligro: !activo,
    });
    if (!ok) return;
    const poner = (v: boolean) => api(`/agentes/${resumen.id}`, { method: "PUT", body: { activo: v ? 1 : 0 } });
    try {
      await poner(activo);
      avisar(`${corto} ${activo ? "activado" : "desactivado"}`, { deshacer: async () => { await poner(!activo); cargar(); alCambiar(); refrescar(); } });
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    cargar(); alCambiar(); refrescar();
  };

  const cambiar = async (c: Conector, cambios: { permitido: boolean; exige_aprobacion?: boolean }, textoOk: string, inverso: { permitido: boolean; exige_aprobacion?: boolean }) => {
    try {
      await ponerPermiso(c, resumen.id, cambios);
      avisar(textoOk, {
        deshacer: async () => {
          const fresco = (await api<Conector[]>("/conectores")).find((x) => x.clave === c.clave)!;
          await ponerPermiso(fresco, resumen.id, inverso); cargar(); alCambiar();
        },
      });
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    cargar(); alCambiar();
  };
  const añadir = async (c: Conector) => {
    if (await confirmar({ titulo: `¿Dar a ${corto} permiso para usar ${nombreCorto(c)}?`, texto: "Cada uso pedirá tu aprobación. Puedes cambiarlo después.", boton: "Dar permiso" }))
      cambiar(c, { permitido: true }, `${nombreCorto(c)} asignado a ${corto}`, { permitido: false });
  };
  const quitar = async (c: Conector) => {
    if (await confirmar({ titulo: `¿Quitar a ${corto} el permiso de ${nombreCorto(c)}?`, texto: `${corto} ya no podrá usarlo.`, boton: "Quitar permiso", peligro: true })) {
      const p = c.permisos.find((x) => x.agente_id === resumen.id);
      cambiar(c, { permitido: false }, `${nombreCorto(c)} quitado a ${corto}`, { permitido: true, exige_aprobacion: p ? !!p.exige_aprobacion : true });
    }
  };
  const aprobacion = async (c: Conector, exige: boolean) => {
    if (await confirmar({
      titulo: exige ? `¿Pedir tu aprobación en cada uso de ${nombreCorto(c)}?` : `¿Dejar que ${corto} use ${nombreCorto(c)} sin pedirte aprobación?`,
      texto: exige ? "Cada uso esperará tu decisión en la Bandeja." : "Podrá usarlo directamente, dentro de su permiso. Es una herramienta local sin costo en dinero.",
      boton: exige ? "Pedir aprobación" : "No pedir aprobación", peligro: !exige,
    })) cambiar(c, { permitido: true, exige_aprobacion: exige }, exige ? "Ahora pide tu aprobación" : "Ya no pide tu aprobación", { permitido: true, exige_aprobacion: !exige });
  };

  const asignados = (conectores ?? []).filter((c) => c.permisos.some((p) => p.agente_id === resumen.id));
  const disponibles = (conectores ?? []).filter((c) => !c.futuro && !c.permisos.some((p) => p.agente_id === resumen.id));
  const activo = !!(ficha?.activo ?? resumen.activo);

  return (
    <Panel tipo="Agente" onCerrar={onCerrar} pie={
      <>
        <Boton variante="primario" icono="chat" disabled={!activo} title={!activo ? "Actívalo para hablar con él" : undefined}
          onClick={() => abrirChat(resumen.id)}>Hablar con {corto}</Boton>
        <Boton icono="editar" onClick={() => ir(`agentes/${resumen.id}/editar`)}>Editar ficha</Boton>
      </>
    }>
      <div className="cabeza-ficha">
        <Avatar nombre={resumen.nombre} tamaño={52} />
        <div><h2>{resumen.nombre}</h2><p className="subtitulo">{resumen.cargo}</p></div>
      </div>
      {error && <p className="error pequeño">{error}</p>}
      <div className="datos">
        <Dato rotulo="Estado"><Estado tono={tonoAgente({ ...resumen, activo: activo ? 1 : 0 })} activo={activo && resumen.estado === "trabajando"}>{estadoAgente({ ...resumen, activo: activo ? 1 : 0 })}</Estado></Dato>
        <Dato rotulo="Gasto del mes"><span className="numero">{usd(resumen.gasto_mes)}</span>{resumen.tope_gasto != null && <span className="muy-tenue"> de {usd(resumen.tope_gasto)}</span>}</Dato>
        <Dato rotulo="Qué hace ahora"><span className="muy-tenue">Pronto</span></Dato>
        <Dato rotulo="Modelo">{ficha?.modelo ?? "Por defecto"}</Dato>
      </div>

      <div className="ajuste-fila">
        <div className="espacio"><div className="rotulo-ajuste">Activo</div><div className="ayuda-ajuste">Si lo desactivas no recibe tareas ni gasta.</div></div>
        <Interruptor activo={activo} etiqueta={activo ? `Desactivar a ${corto}` : `Activar a ${corto}`} onChange={ponerActivo} disabled={!ficha} />
      </div>

      <div className="apilado">
        <div className="rotulo-seccion">Conectores que puede usar</div>
        {!conectores ? <Cargando filas={1} /> : (
          <>
            {!asignados.length && <p className="muy-tenue pequeño">Aún no puede usar ninguno. Añádelo abajo.</p>}
            <ul className="lista compacta">
              {asignados.map((c) => {
                const p = c.permisos.find((x) => x.agente_id === resumen.id)!;
                const e = estadoConector(c);
                return (
                  <li key={c.clave} className="conector-asignado">
                    <span className="icono-caja"><Icono nombre={ICONO_TIPO[c.tipo] ?? "conectores"} /></span>
                    <span className="espacio">
                      <span className="nombre-asignado">{nombreCorto(c)}</span>
                      <span className="muy-tenue pequeño">{e.texto}{e.tono === "peligro" ? "" : p.exige_aprobacion ? " · pide tu aprobación" : " · sin aprobación"}</span>
                    </span>
                    <Interruptor activo={!!p.exige_aprobacion} etiqueta="Pedir mi aprobación en cada uso" onChange={(v) => aprobacion(c, v)} />
                    <BotonIcono icono="cerrar" etiqueta={`Quitar ${nombreCorto(c)}`} pequeño onClick={() => quitar(c)} />
                  </li>
                );
              })}
            </ul>
            <AñadirConector disponibles={disponibles} elegir={añadir} />
          </>
        )}
      </div>

      <div className="fila-pronto"><Icono nombre="rayo" tamaño={16} /><span className="espacio">Skills</span><span>Pronto</span></div>

      {ficha?.instrucciones && (
        <DetallesTecnicos titulo="Instrucciones de trabajo"><div className="texto-largo">{ficha.instrucciones}</div></DetallesTecnicos>
      )}
    </Panel>
  );
}

/** Buscador para añadir un conector a un agente. */
function AñadirConector({ disponibles, elegir }: { disponibles: Conector[]; elegir: (c: Conector) => void }) {
  const [q, setQ] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const lista = useMemo(() => disponibles.filter((c) => normalizar(`${c.nombre} ${c.tipo}`).includes(normalizar(q.trim()))), [disponibles, q]);
  const i = Math.min(sel, Math.max(lista.length - 1, 0));
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [abierto]);
  if (!disponibles.length) return <p className="muy-tenue pequeño">Ya puede usar todos los conectores disponibles.</p>;
  const escoger = (c: Conector) => { setAbierto(false); setQ(""); elegir(c); };
  return (
    <div className="añadir" ref={ref}>
      <div className="buscador ancho-completo">
        <Icono nombre="mas" tamaño={16} />
        <input value={q} placeholder="Añadir conector…" aria-label="Añadir conector" role="combobox" aria-expanded={abierto}
          onFocus={() => setAbierto(true)} onChange={(e) => { setQ(e.target.value); setAbierto(true); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setAbierto(true); setSel(Math.min(i + 1, lista.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel(Math.max(i - 1, 0)); }
            else if (e.key === "Enter" && abierto && lista[i]) { e.preventDefault(); escoger(lista[i]); }
            else if (e.key === "Escape" && abierto) { e.stopPropagation(); setAbierto(false); }
          }} />
      </div>
      {abierto && (
        <div className="lista-emergente en-linea" role="listbox">
          {!lista.length && <p className="muy-tenue pequeño" style={{ padding: 10 }}>Ningún conector coincide.</p>}
          {lista.map((c, k) => (
            <div key={c.clave} role="option" aria-selected={k === i} className={`op-emergente ${k === i ? "activa" : ""}`}
              onMouseMove={() => setSel(k)} onClick={() => escoger(c)}>
              <Icono nombre={ICONO_TIPO[c.tipo] ?? "conectores"} tamaño={16} />
              <span className="cuerpo"><span className="nombre">{nombreCorto(c)}</span><span className="sub">{estadoConector(c).texto}</span></span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
