import { useEffect, useState } from "react";
import { api, lineas, type Agente, type Ajustes } from "../api";
import { useApp } from "../estructura/base";
import { useAvisos } from "../ui/avisos";
import { Boton, Campo, Cargando, DetallesTecnicos, Encabezado, ErrorVista, Interruptor, MensajeError } from "../ui/componentes";

const VACIO: Partial<Agente> = {
  nombre: "", cargo: "", instrucciones: "", recibe: "", entrega: "", habla_con: "", herramientas: "",
  pide_aprobacion: "", si_falla: "", modelo: null, tope_gasto: null, limite_salida: 1500, activo: 1,
};
const SEIS_CAMPOS: [keyof Agente, string, string][] = [
  ["recibe", "Recibe", "Qué le llega: órdenes, fichas, datos…"],
  ["entrega", "Entrega", "Qué produce y en qué forma."],
  ["habla_con", "Habla con", "Con qué agentes se comunica."],
  ["herramientas", "Herramientas", "Qué usa para trabajar (texto libre)."],
  ["pide_aprobacion", "Pide aprobación cuando", "En qué casos se detiene y te pregunta."],
  ["si_falla", "Si falla", "Qué hace si algo sale mal."],
];

/** Crear o editar la ficha de un agente. Mismo guardado que en la fase 1B; solo cambia la forma. */
export function FichaAgente({ id }: { id: number | null }) {
  const { ir, refrescar, abrirChat } = useApp();
  const { avisar, confirmar } = useAvisos();
  const [a, setA] = useState<Partial<Agente> | null>(id === null ? { ...VACIO } : null);
  const [original, setOriginal] = useState("");
  const [ajustes, setAjustes] = useState<Ajustes | null>(null);
  const [error, setError] = useState("");
  const [errorCarga, setErrorCarga] = useState("");
  const [guardando, setGuardando] = useState(false);
  const nuevo = id === null;

  useEffect(() => {
    api<Ajustes>("/ajustes").then(setAjustes).catch(() => {});
    if (id === null) { setOriginal(JSON.stringify(VACIO)); return; }
    api<Agente>(`/agentes/${id}`).then((x) => { setA(x); setOriginal(JSON.stringify(x)); }).catch((e) => setErrorCarga(e.message));
  }, [id]);

  const cambiado = a !== null && JSON.stringify(a) !== original;
  // Avisa antes de cerrar la pestaña con cambios sin guardar.
  useEffect(() => {
    if (!cambiado) return;
    const f = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [cambiado]);

  const volver = async () => {
    if (cambiado && !(await confirmar({ titulo: "¿Salir sin guardar?", texto: "Perderás los cambios de esta ficha.", boton: "Salir sin guardar", peligro: true }))) return;
    ir(id === null ? "agentes" : `agentes/${id}`);
  };

  if (errorCarga) return <div className="pantalla"><Encabezado titulo="Ficha del agente" /><ErrorVista mensaje={errorCarga} /></div>;
  if (!a) return <div className="pantalla"><Encabezado titulo="Ficha del agente" /><Cargando filas={5} /></div>;

  const poner = (k: keyof Agente, v: unknown) => setA({ ...a, [k]: v });
  const guardar = async () => {
    setError(""); setGuardando(true);
    const { ficha_completa: _f, lineas: _l, id: idAgente, estado: _e, origen: _o, ...datos } = a;
    try {
      const r = nuevo
        ? await api<Agente>("/agentes", { body: datos })
        : await api<Agente>(`/agentes/${idAgente}`, { method: "PUT", body: datos });
      setA(r); setOriginal(JSON.stringify(r));
      avisar(nuevo ? `${r.nombre} creado` : "Cambios guardados");
      refrescar();
      if (nuevo) ir(`agentes/${r.id}`);
    } catch (e) { setError((e as Error).message); }
    setGuardando(false);
  };

  const n = lineas(a.instrucciones);
  const modeloDefecto = ajustes?.modelos.find((m) => m.id === ajustes.modelo_por_defecto)?.nombre ?? "Haiku 5.5";
  return (
    <div className="pantalla ficha-agente">
      <div className="migas"><button type="button" className="enlace" onClick={volver}>Agentes</button><span className="muy-tenue">/</span><span>{nuevo ? "Nuevo agente" : a.nombre}</span></div>
      <Encabezado titulo={nuevo ? "Crear agente" : a.nombre ?? ""} descripcion={nuevo ? "Rellena lo básico; lo demás puedes completarlo después." : a.cargo ?? ""}>
        {!nuevo && <Boton variante="fantasma" icono="chat" disabled={!a.activo} onClick={() => abrirChat(a.id)}>Hablar</Boton>}
      </Encabezado>

      <section className="grupo-form">
        <h2>Lo básico</h2>
        <div className="campos">
          <Campo etiqueta="Nombre"><input value={a.nombre ?? ""} onChange={(e) => poner("nombre", e.target.value)} autoFocus={nuevo} /></Campo>
          <Campo etiqueta="Cargo"><input value={a.cargo ?? ""} onChange={(e) => poner("cargo", e.target.value)} /></Campo>
        </div>
        <div className="ajuste-fila">
          <div className="espacio"><div className="rotulo-ajuste">Activo</div><div className="ayuda-ajuste">Si está desactivado no recibe tareas ni gasta.</div></div>
          <Interruptor activo={!!a.activo} etiqueta="Activo" onChange={(v) => poner("activo", v ? 1 : 0)} />
        </div>
      </section>

      <section className="grupo-form">
        <h2>Cómo trabaja</h2>
        <Campo etiqueta="Instrucciones de trabajo" ayuda={<span className={n >= 10 && n <= 15 ? "" : "ok"}>{n} líneas · se recomiendan de 10 a 15, cortas y concretas.</span>}>
          <textarea rows={14} value={a.instrucciones ?? ""} onChange={(e) => poner("instrucciones", e.target.value)} />
        </Campo>
        <div className="campos">
          {SEIS_CAMPOS.map(([k, t, ayuda]) => (
            <Campo key={k} etiqueta={t} ayuda={ayuda}><textarea rows={2} value={(a[k] as string) ?? ""} onChange={(e) => poner(k, e.target.value)} /></Campo>
          ))}
        </div>
        <p className="muy-tenue pequeño">Los conectores que puede usar se asignan desde su panel en Agentes o desde Conectores.</p>
      </section>

      <section className="grupo-form">
        <h2>Gasto y modelo</h2>
        <div className="campos">
          <Campo etiqueta="Tope de gasto del mes (USD)" ayuda="Vacío: sin tope propio (cuenta el tope global).">
            <input type="number" min="0" step="0.01" value={a.tope_gasto ?? ""} onChange={(e) => poner("tope_gasto", e.target.value === "" ? null : Number(e.target.value))} />
          </Campo>
          <Campo etiqueta="Modelo">
            <select value={a.modelo ?? ""} onChange={(e) => poner("modelo", e.target.value || null)}>
              <option value="">Por defecto ({modeloDefecto})</option>
              {ajustes?.modelos.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
            </select>
          </Campo>
        </div>
        <DetallesTecnicos>
          <Campo etiqueta="Límite de respuesta (tokens)" ayuda="Lo más largo que puede responder de una vez. Entre 200 y 16000.">
            <input type="number" min="200" max="16000" step="100" value={a.limite_salida ?? 1500} onChange={(e) => poner("limite_salida", Number(e.target.value))} />
          </Campo>
          {a.origen && <span>Origen: {a.origen}</span>}
        </DetallesTecnicos>
      </section>

      {a.ficha_completa && (
        <section className="grupo-form">
          <DetallesTecnicos titulo="Ficha completa importada (solo lectura)"><pre className="fuente">{a.ficha_completa}</pre></DetallesTecnicos>
        </section>
      )}

      <div className="barra-guardar">
        <MensajeError cerrar={() => setError("")}>{error}</MensajeError>
        <span className="espacio muy-tenue pequeño">{cambiado ? "Hay cambios sin guardar" : nuevo ? "" : "Todo guardado"}</span>
        <Boton variante="fantasma" onClick={volver}>{cambiado ? "Cancelar" : "Volver"}</Boton>
        <Boton variante="primario" icono="check" cargando={guardando} disabled={!cambiado && !nuevo} onClick={guardar}>{nuevo ? "Crear agente" : "Guardar cambios"}</Boton>
      </div>
    </div>
  );
}
