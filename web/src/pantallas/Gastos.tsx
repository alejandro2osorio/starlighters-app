import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { api, fecha, usd } from "../api";
import { useApp } from "../estructura/base";
import { useAvisos } from "../ui/avisos";
import {
  Avatar, Boton, Buscador, Cargando, Chips, Dato, DetallesTecnicos, Encabezado, ErrorVista, FilaLista, IconoCaja, MensajeError, Orden,
  Panel, Progreso, Seccion, Vacio,
} from "../ui/componentes";
import { useLista } from "../ui/useLista";

interface Movimiento {
  id: number; fecha: string; concepto: string | null; estimado: number; real: number | null; agente: string | null;
  conector: string | null; duracion_ms: number | null; resultado: string | null; detalle: string | null;
}
interface Datos { mes: number; tope: number; lista: Movimiento[] }

const LIMITE = 200;
const importe = (g: Movimiento) => g.real ?? g.estimado;
const quien = (g: Movimiento) => g.agente ?? (g.conector ? "Tú (pruebas de conectores)" : "Sin agente (importación)");
const dia = (f: string) => new Date(f.replace(" ", "T") + "Z").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const claveDia = (f: string) => new Date(f.replace(" ", "T") + "Z").toLocaleDateString("sv");

/** Gastos: consumo frente al tope, por agente y por día (de los últimos movimientos) y la lista de movimientos. */
export function Gastos() {
  const { version, refrescar } = useApp();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState("");
  const [cambiandoTope, setCambiandoTope] = useState(false);
  const [panel, setPanel] = useState<{ tipo: "agente"; nombre: string } | { tipo: "mov"; id: number } | null>(null);
  const [agente, setAgente] = useState("");

  const cargar = useCallback(() => {
    api<Datos>("/gastos").then((d) => { setDatos(d); setError(""); }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { cargar(); }, [cargar, version]);

  const lista = datos?.lista ?? null;
  const porAgente = useMemo(() => {
    const m = new Map<string, { total: number; n: number }>();
    for (const g of lista ?? []) { const k = quien(g); const x = m.get(k) ?? { total: 0, n: 0 }; x.total += importe(g); x.n++; m.set(k, x); }
    return [...m].map(([nombre, v]) => ({ nombre, ...v })).sort((a, b) => b.total - a.total);
  }, [lista]);
  const porDia = useMemo(() => {
    const m = new Map<string, { etiqueta: string; total: number }>();
    for (const g of lista ?? []) { const k = claveDia(g.fecha); const x = m.get(k) ?? { etiqueta: dia(g.fecha), total: 0 }; x.total += importe(g); m.set(k, x); }
    return [...m].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14).map(([, v]) => v);
  }, [lista]);

  const l = useLista<Movimiento, "todos" | "claude" | "conectores" | "curso", "recientes" | "costo">(
    lista ? lista.filter((g) => !agente || quien(g) === agente) : null, {
      texto: (g) => `${g.concepto ?? ""} ${quien(g)} ${g.conector ?? ""}`,
      filtros: { todos: () => true, claude: (g) => !g.conector, conectores: (g) => !!g.conector, curso: (g) => g.real === null },
      ordenes: { recientes: (a, b) => b.id - a.id, costo: (a, b) => importe(b) - importe(a) },
      filtro: "todos", orden: "recientes",
    });

  if (error && !datos) return <div className="pantalla"><Encabezado titulo="Gastos" /><ErrorVista mensaje={error} reintentar={cargar} /></div>;
  if (!datos) return <div className="pantalla"><Encabezado titulo="Gastos" /><Cargando filas={4} /></div>;

  const restante = Math.max(0, datos.tope - datos.mes);
  const maxAgente = porAgente[0]?.total ?? 0;
  const maxDia = Math.max(0, ...porDia.map((d) => d.total));
  const incompleto = datos.lista.length >= LIMITE;
  const mov = panel?.tipo === "mov" ? datos.lista.find((g) => g.id === panel.id) : undefined;
  const ag = panel?.tipo === "agente" ? porAgente.find((a) => a.nombre === panel.nombre) : undefined;

  return (
    <div className="pantalla">
      <Encabezado titulo="Gastos" descripcion="Lo que llevas gastado en Claude este mes frente a tu tope.">
        <Boton variante="primario" icono="editar" onClick={() => setCambiandoTope(true)}>Cambiar tope</Boton>
      </Encabezado>

      <section className="resumen-gasto" aria-label="Gasto del mes">
        <div className="cifra-grande">
          <span className="numero">{usd(datos.mes).replace(" USD", "")}</span>
          <span className="muy-tenue"> de {usd(datos.tope)}</span>
        </div>
        <Progreso valor={datos.mes} max={datos.tope} etiqueta="Gasto del mes frente al tope" />
        <p className="tenue pequeño">
          {datos.mes >= datos.tope ? "Llegaste al tope: no se hacen más llamadas a Claude hasta el mes que viene o hasta que lo subas."
            : `Quedan ${usd(restante)}. Antes de cada llamada se reserva el peor caso; al terminar queda el costo real.`}
        </p>
      </section>

      <div className="dos-columnas-gasto">
        <Seccion titulo="Por agente">
          {!porAgente.length ? <p className="muy-tenue pequeño">Sin gastos todavía.</p> : (
            <ul className="lista compacta">
              {porAgente.map((a) => (
                <li key={a.nombre}>
                  <FilaLista inicio={<Avatar nombre={a.nombre} tamaño={30} />} titulo={a.nombre} seleccionada={panel?.tipo === "agente" && panel.nombre === a.nombre}
                    sub={<span className="barra-relativa"><span style={{ width: `${maxAgente ? (a.total / maxAgente) * 100 : 0}%` }} /></span>}
                    lado={<span className="numero">{usd(a.total)}</span>} onClick={() => setPanel({ tipo: "agente", nombre: a.nombre })} />
                </li>
              ))}
            </ul>
          )}
        </Seccion>
        <Seccion titulo="Por día">
          {!porDia.length ? <p className="muy-tenue pequeño">Sin gastos todavía.</p> : (
            <ul className="barras-dia">
              {porDia.map((d) => (
                <li key={d.etiqueta}>
                  <span className="etq">{d.etiqueta}</span>
                  <span className="barra-relativa"><span style={{ width: `${maxDia ? (d.total / maxDia) * 100 : 0}%` }} /></span>
                  <span className="numero">{usd(d.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </Seccion>
      </div>
      <p className="nota-suave">
        Por agente y por día se calculan con los últimos {LIMITE} movimientos{incompleto ? "; puede que falten movimientos más antiguos" : ""}. El total del mes de arriba sí es completo.
      </p>

      <Seccion titulo="Movimientos" n={l.visibles.length}>
        <div className="barra-lista">
          <Buscador valor={l.busqueda} onChange={l.setBusqueda} placeholder="Buscar por concepto" />
          <Chips etiqueta="Tipo" valor={l.filtro} onChange={l.setFiltro} opciones={[
            { valor: "todos", texto: "Todos" }, { valor: "claude", texto: "Claude", n: l.conteos.claude },
            { valor: "conectores", texto: "Conectores", n: l.conteos.conectores }, { valor: "curso", texto: "En curso", n: l.conteos.curso },
          ]} />
          <label className="orden"><span className="oculto-visual">Agente</span>
            <select value={agente} onChange={(e) => setAgente(e.target.value)} aria-label="Filtrar por agente">
              <option value="">Todos los agentes</option>{porAgente.map((a) => <option key={a.nombre} value={a.nombre}>{a.nombre}</option>)}
            </select>
          </label>
          <span className="espacio" />
          <Orden valor={l.orden} onChange={l.setOrden} opciones={[{ valor: "recientes", texto: "Más recientes" }, { valor: "costo", texto: "Mayor costo" }]} />
        </div>
        {!datos.lista.length ? <Vacio icono="gastos" titulo="Sin gastos todavía" texto="Cada llamada a Claude quedará registrada aquí con su costo." />
          : !l.visibles.length ? <Vacio icono="buscar" titulo="Ningún movimiento coincide"><Boton onClick={() => { l.limpiar(); setAgente(""); }}>Quitar filtros</Boton></Vacio> : (
            <ul className="lista compacta">
              {l.visibles.map((g) => (
                <li key={g.id}>
                  <FilaLista inicio={<IconoCaja icono={g.conector ? "conectores" : "motor"} />} titulo={g.concepto ?? "Llamada"}
                    sub={`${quien(g)} · ${fecha(g.fecha)}`} seleccionada={panel?.tipo === "mov" && panel.id === g.id}
                    lado={g.real === null ? <span className="ok">en curso</span> : <span className="numero">{usd(g.real)}</span>}
                    onClick={() => setPanel({ tipo: "mov", id: g.id })} />
                </li>
              ))}
            </ul>
          )}
      </Seccion>

      {mov && (
        <Panel tipo="Movimiento" onCerrar={() => setPanel(null)} pie={<Boton onClick={() => setPanel(null)}>Cerrar</Boton>}>
          <div><h2>{mov.concepto ?? "Llamada"}</h2><p className="subtitulo">{quien(mov)} · {fecha(mov.fecha)}</p></div>
          <div className="datos">
            <Dato rotulo="Costo real">{mov.real === null ? "En curso" : <span className="numero">{usd(mov.real)}</span>}</Dato>
            <Dato rotulo="Reservado antes (peor caso)"><span className="numero">{usd(mov.estimado)}</span></Dato>
          </div>
          <DetallesTecnicos>
            {mov.conector && <span>Conector: {mov.conector}</span>}
            {mov.duracion_ms != null && <span>Duración: {(mov.duracion_ms / 1000).toFixed(1)} s</span>}
            {mov.resultado && <span>Resultado: {mov.resultado}</span>}
            {mov.detalle && <span>Detalle: {mov.detalle}</span>}
            <span>Movimiento n.º {mov.id}</span>
          </DetallesTecnicos>
        </Panel>
      )}
      {ag && (
        <Panel tipo="Gasto por agente" onCerrar={() => setPanel(null)} pie={
          <Boton variante="primario" onClick={() => { setAgente(ag.nombre); setPanel(null); }}>Ver solo sus movimientos</Boton>
        }>
          <div><h2>{ag.nombre}</h2><p className="subtitulo">Según los últimos {LIMITE} movimientos</p></div>
          <div className="datos">
            <Dato rotulo="Total"><span className="numero">{usd(ag.total)}</span></Dato>
            <Dato rotulo="Llamadas">{ag.n}</Dato>
            <Dato rotulo="Promedio por llamada"><span className="numero">{usd(ag.total / ag.n)}</span></Dato>
            <Dato rotulo="Parte del mes">{datos.mes > 0 ? `${Math.round((ag.total / datos.mes) * 100)} %` : "—"}</Dato>
          </div>
          <div className="apilado">
            <div className="rotulo-seccion">Últimos movimientos</div>
            {datos.lista.filter((g) => quien(g) === ag.nombre).slice(0, 8).map((g) => (
              <div key={g.id} className="fila-simple"><span className="espacio">{g.concepto ?? "Llamada"}<br /><span className="muy-tenue pequeño">{fecha(g.fecha)}</span></span><span className="numero">{usd(importe(g))}</span></div>
            ))}
          </div>
        </Panel>
      )}
      {cambiandoTope && <CambiarTope actual={datos.tope} gastado={datos.mes} cerrar={() => setCambiandoTope(false)} alGuardar={() => { cargar(); refrescar(); }} />}
    </div>
  );
}

/** Cambiar el tope mensual global: muestra el antes y el después y pide confirmación. */
function CambiarTope({ actual, gastado, cerrar, alGuardar }: { actual: number; gastado: number; cerrar: () => void; alGuardar: () => void }) {
  const { avisar } = useAvisos();
  const [valor, setValor] = useState(String(actual));
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const n = Number(valor);
  const valido = valor.trim() !== "" && Number.isFinite(n) && n >= 0;

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (!valido) return;
    setGuardando(true); setError("");
    try {
      await api("/ajustes", { method: "PUT", body: { tope_mensual_usd: valor } });
      avisar(`Tope cambiado de ${usd(actual)} a ${usd(n)}`, {
        deshacer: async () => { await api("/ajustes", { method: "PUT", body: { tope_mensual_usd: String(actual) } }); alGuardar(); },
      });
      alGuardar(); cerrar();
    } catch (er) { setError((er as Error).message); }
    setGuardando(false);
  };

  return (
    <div className="velo" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
      <form className="dialogo" role="dialog" aria-modal="true" aria-labelledby="tope-titulo" onSubmit={guardar}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cerrar(); } }}>
        <h2 id="tope-titulo">Cambiar el tope mensual</h2>
        <p className="texto-dialogo">Al llegar al tope, la app no hace más llamadas a Claude hasta el mes siguiente. Llevas {usd(gastado)} este mes.</p>
        <label className="campo"><span className="rotulo">Tope (USD)</span>
          <input autoFocus type="number" min="0" step="0.5" value={valor} onChange={(e) => setValor(e.target.value)} />
          {valido && n !== actual && <span className="ayuda">De {usd(actual)} a {usd(n)}{n < gastado ? " · ya lo superaste: se frena todo al instante" : ""}</span>}
        </label>
        <MensajeError>{error}</MensajeError>
        <div className="acciones">
          <button type="button" className="boton fantasma" onClick={cerrar}>Cancelar</button>
          <Boton variante="primario" type="submit" cargando={guardando} disabled={!valido || n === actual}>Guardar tope</Boton>
        </div>
      </form>
    </div>
  );
}
