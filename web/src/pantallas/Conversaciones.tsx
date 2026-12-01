import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ESTADOS_TAREA, fecha, TIPOS, usd, type TipoMensaje } from "../api";
import { useApp } from "../estructura/base";
import {
  Avatar, Boton, Buscador, Cargando, Chips, Dato, Encabezado, ErrorVista, Estado, Etiqueta, Panel, tonoDeEstado, Vacio,
} from "../ui/componentes";
import { Icono } from "../ui/iconos";
import { useLista } from "../ui/useLista";

interface Hilo { id: number; titulo: string; estado: string; creado: string; actualizado?: string; agente: string; mensajes: number; costo: number; agentes: string | null }
interface Tarea { id: number; titulo: string; estado: string; intentos: number; costo: number; agente: string; ordenante: string | null }
interface Mensaje {
  id: number; de: string; para: string; tipo: TipoMensaje; contenido: string; fecha: string; costo: number;
  aviso: string | null; tarea_id: number; salida_titulo: string | null; salida_contenido: string | null;
}
interface Detalle { hilo: Hilo; tareas: Tarea[]; mensajes: Mensaje[] }

/** El servidor llama «dueño» al usuario: aquí se muestra «Tú». */
const quien = (n: string) => (n === "dueño" ? "Tú" : n);
const nombresDe = (h: Hilo) => (h.agentes ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** Registro de los hilos entre agentes, solo lectura. Lista a la izquierda, hilo abierto a la derecha. */
export function Conversaciones() {
  const { version, ruta, reemplazar, abrirChat, agentes: equipo } = useApp();
  const [hilos, setHilos] = useState<Hilo[] | null>(null);
  const [error, setError] = useState("");
  const [agente, setAgente] = useState("");
  const elegido = ruta.partes[0] ? Number(ruta.partes[0]) : null;

  const cargar = useCallback(() => {
    api<Hilo[]>("/hilos").then((h) => { setHilos(h); setError(""); }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { cargar(); }, [cargar, version]);

  const nombres = useMemo(() => [...new Set((hilos ?? []).flatMap(nombresDe))].sort((a, b) => a.localeCompare(b, "es")), [hilos]);
  const filtrados = useMemo(() => (hilos ?? []).filter((h) => !agente || nombresDe(h).includes(agente)), [hilos, agente]);
  const l = useLista<Hilo, "todos" | "abiertos" | "esperan" | "cerrados", "recientes" | "costo">(hilos ? filtrados : null, {
    texto: (h) => `#${h.id} ${h.titulo} ${h.agentes ?? ""}`,
    filtros: {
      todos: () => true,
      abiertos: (h) => ["pendiente", "en_curso", "devuelta"].includes(h.estado),
      esperan: (h) => h.estado === "esperando_aprobacion",
      cerrados: (h) => ["entregada", "hecha", "bloqueada"].includes(h.estado),
    },
    ordenes: { recientes: (a, b) => b.id - a.id, costo: (a, b) => b.costo - a.costo },
    filtro: "todos", orden: "recientes",
  });

  const director = equipo.find((a) => a.activo && /andr[eé]s/i.test(a.nombre));
  return (
    <div className="pantalla ancha">
      <Encabezado titulo="Conversaciones" descripcion="Cómo se reparte el trabajo entre los agentes. Solo lectura.">
        <Boton variante="primario" icono="ordenar" onClick={() => abrirChat(director?.id)}>Dar una orden</Boton>
      </Encabezado>
      <div className="dos-paneles">
        <div className="columna-hilos">
          <Buscador valor={l.busqueda} onChange={l.setBusqueda} placeholder="Buscar hilo" />
          <div className="fila-filtros">
            <label className="orden"><Icono nombre="agentes" tamaño={14} /><span className="oculto-visual">Agente</span>
              <select value={agente} onChange={(e) => setAgente(e.target.value)} aria-label="Filtrar por agente">
                <option value="">Todos los agentes</option>
                {nombres.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <Chips etiqueta="Estado del hilo" valor={l.filtro} onChange={l.setFiltro} opciones={[
              { valor: "todos", texto: "Todos" }, { valor: "abiertos", texto: "En marcha" }, { valor: "esperan", texto: "Esperan" }, { valor: "cerrados", texto: "Cerrados" },
            ]} />
          </div>
          {error && !hilos ? <ErrorVista mensaje={error} reintentar={cargar} />
            : !hilos ? <Cargando filas={4} />
            : !hilos.length ? <Vacio icono="conversaciones" titulo="Aún no hay hilos" texto="Cada orden que das a Andrés desde el chat abre un hilo aquí." />
            : !l.visibles.length ? <Vacio icono="buscar" titulo="Ningún hilo coincide"><Boton onClick={() => { l.limpiar(); setAgente(""); }}>Quitar filtros</Boton></Vacio> : (
              <ul className="lista">
                {l.visibles.map((h) => (
                  <li key={h.id}>
                    <button type="button" className={`fila-hilo ${h.id === elegido ? "seleccionada" : ""}`} aria-current={h.id === elegido || undefined}
                      onClick={() => reemplazar(`conversaciones/${h.id}`)}>
                      <span className="titulo">{h.titulo}</span>
                      <span className="sub"><Estado tono={tonoDeEstado(h.estado)}>{ESTADOS_TAREA[h.estado] ?? h.estado}</Estado><span>{h.mensajes} mensajes · {usd(h.costo)}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
        <div className="columna-hilo">
          {elegido ? <HiloAbierto id={elegido} agenteInicial={agente} />
            : <Vacio icono="conversaciones" titulo="Elige un hilo" texto="Verás quién hizo qué, en qué orden y cuánto costó." />}
        </div>
      </div>
    </div>
  );
}

function HiloAbierto({ id, agenteInicial }: { id: number; agenteInicial: string }) {
  const { version } = useApp();
  const [d, setD] = useState<Detalle | null>(null);
  const [error, setError] = useState("");
  const [agente, setAgente] = useState(agenteInicial);
  const [tipo, setTipo] = useState<"" | TipoMensaje>("");
  const [tarea, setTarea] = useState<Tarea | null>(null);

  const cargar = useCallback(() => {
    api<Detalle>(`/hilos/${id}`).then((x) => { setD(x); setError(""); }).catch((e) => setError(e.message));
  }, [id]);
  useEffect(() => { setD(null); setTarea(null); cargar(); }, [cargar]);
  useEffect(() => { cargar(); }, [version, cargar]);
  useEffect(() => { setAgente(agenteInicial); }, [agenteInicial, id]);

  if (error && !d) return <ErrorVista mensaje={error} reintentar={cargar} />;
  if (!d) return <Cargando filas={4} />;
  const nombres = [...new Set(d.mensajes.flatMap((m) => [m.de, m.para]))].sort((a, b) => a.localeCompare(b, "es"));
  const visibles = d.mensajes.filter((m) => (!agente || m.de === agente || m.para === agente) && (!tipo || m.tipo === tipo));
  const tareaDe = (tid: number) => d.tareas.find((t) => t.id === tid);

  return (
    <div className="hilo-abierto">
      <div>
        <h2>{d.hilo.titulo}</h2>
        <p className="subtitulo"><Estado tono={tonoDeEstado(d.hilo.estado)}>{ESTADOS_TAREA[d.hilo.estado] ?? d.hilo.estado}</Estado> · empezó el {fecha(d.hilo.creado)}</p>
      </div>

      <div className="apilado">
        <div className="rotulo-seccion">Tareas · {d.tareas.length}</div>
        <ul className="lista compacta">
          {d.tareas.map((t) => (
            <li key={t.id}>
              <button type="button" className={`fila-tarea ${tarea?.id === t.id ? "seleccionada" : ""}`} onClick={() => setTarea(t)}>
                <Avatar nombre={t.agente} tamaño={28} />
                <span className="cuerpo"><span className="titulo">{t.titulo}</span><span className="sub">{t.agente} · {t.ordenante ? `lo encargó ${t.ordenante}` : "lo encargaste tú"} · {usd(t.costo)}</span></span>
                <Estado tono={tonoDeEstado(t.estado)}>{ESTADOS_TAREA[t.estado] ?? t.estado}</Estado>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="apilado">
        <div className="barra-lista">
          <span className="rotulo-seccion espacio">Mensajes · {visibles.length}</span>
          <label className="orden"><Icono nombre="agentes" tamaño={14} /><span className="oculto-visual">Agente</span>
            <select value={agente} onChange={(e) => setAgente(e.target.value)} aria-label="Mensajes de o para">
              <option value="">Todos</option>{nombres.map((n) => <option key={n} value={n}>{quien(n)}</option>)}
            </select>
          </label>
          <Chips etiqueta="Tipo de mensaje" valor={tipo} onChange={setTipo} opciones={[
            { valor: "", texto: "Todos" }, ...(Object.entries(TIPOS) as [TipoMensaje, string][]).map(([k, v]) => ({ valor: k, texto: v })),
          ]} />
        </div>
        <ol className="registro-hilo">
          {visibles.map((m) => (
            <li key={m.id} className={m.aviso ? "es-aviso" : ""}>
              <Avatar nombre={quien(m.de)} tamaño={30} />
              <div className="cuerpo">
                <div className="meta">
                  <strong>{quien(m.de)}</strong><span className="muy-tenue">→ {quien(m.para)}</span>
                  <Etiqueta tono={m.tipo === "orden" ? "acento" : "neutro"}>{TIPOS[m.tipo]}</Etiqueta>
                  <span className="muy-tenue pequeño">{fecha(m.fecha)}{m.costo > 0 ? ` · ${usd(m.costo)}` : ""}</span>
                </div>
                <div className="texto-mensaje">{m.contenido}</div>
                {m.salida_contenido && (
                  <details className="detalles-tecnicos"><summary><Icono nombre="derecha" tamaño={14} />{m.salida_titulo ?? "Entrega"}</summary>
                    <div className="texto-largo" style={{ marginTop: 8 }}>{m.salida_contenido}</div></details>
                )}
                {tareaDe(m.tarea_id) && m.tarea_id !== d.hilo.id && <span className="muy-tenue pequeño">Tarea: {tareaDe(m.tarea_id)!.titulo}</span>}
              </div>
            </li>
          ))}
          {!visibles.length && <li className="sin-resultados">Ningún mensaje con esos filtros.</li>}
        </ol>
      </div>

      {tarea && (
        <Panel tipo="Tarea" onCerrar={() => setTarea(null)} pie={<Boton onClick={() => setTarea(null)}>Cerrar</Boton>}>
          <div><h2>{tarea.titulo}</h2><p className="subtitulo">{tarea.agente} · {tarea.ordenante ? `lo encargó ${tarea.ordenante}` : "lo encargaste tú"}</p></div>
          <div className="datos">
            <Dato rotulo="Estado"><Estado tono={tonoDeEstado(tarea.estado)}>{ESTADOS_TAREA[tarea.estado] ?? tarea.estado}</Estado></Dato>
            <Dato rotulo="Costo"><span className="numero">{usd(tarea.costo)}</span></Dato>
            <Dato rotulo="Devoluciones">{tarea.intentos}</Dato>
          </div>
          <div className="apilado">
            <div className="rotulo-seccion">Sus mensajes</div>
            {d.mensajes.filter((m) => m.tarea_id === tarea.id).map((m) => (
              <div key={m.id} className="mensaje-compacto">
                <div className="muy-tenue pequeño">{quien(m.de)} → {quien(m.para)} · {TIPOS[m.tipo]} · {fecha(m.fecha)}</div>
                <div className="texto-mensaje">{m.contenido}</div>
              </div>
            ))}
            {!d.mensajes.some((m) => m.tarea_id === tarea.id) && <p className="muy-tenue pequeño">Esta tarea aún no tiene mensajes.</p>}
          </div>
        </Panel>
      )}
    </div>
  );
}

