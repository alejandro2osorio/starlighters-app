import { useState } from "react";
import { api, lineas } from "../api";
import { useApp } from "../estructura/base";
import { useAvisos } from "../ui/avisos";
import { Avatar, Boton, Campo, DetallesTecnicos, Encabezado, Etiqueta, Interruptor, MensajeError, Vacio } from "../ui/componentes";

interface Borrador {
  archivo: string; nombre: string; cargo: string; activo: boolean; instrucciones: string;
  recibe: string; entrega: string; habla_con: string; herramientas: string; pide_aprobacion: string; si_falla: string;
  ficha_completa: string; redactado_por: "claude" | "plantilla"; lineas: number; existe: boolean; aviso?: string;
}
type Fila = Borrador & { descartado: boolean };

const CAMPOS: [keyof Borrador, string][] = [
  ["recibe", "Recibe"], ["entrega", "Entrega"], ["habla_con", "Habla con"],
  ["herramientas", "Herramientas"], ["pide_aprobacion", "Pide aprobación cuando"], ["si_falla", "Si falla"],
];

/** Importar fichas de agentes: vista previa editable y luego guardar. Misma lógica que en la fase 1B. */
export function Importar() {
  const { ir, refrescar } = useApp();
  const { confirmar, avisar } = useAvisos();
  const [usarClaude, setUsarClaude] = useState(true);
  const [cargando, setCargando] = useState(false);
  const [prep, setPrep] = useState<{ id: string; filas: Fila[] } | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState<string[] | null>(null);
  const [guardando, setGuardando] = useState(false);

  const preparar = async () => {
    if (usarClaude && !(await confirmar({
      titulo: "¿Preparar con Claude?", boton: "Preparar con Claude",
      texto: "Claude redacta las instrucciones de cada ficha. Cuesta unos centavos en total, cuenta para el tope y aparece en Gastos.",
    }))) return;
    setError(""); setCargando(true);
    try {
      const r = await api<{ id: string; borradores: Borrador[] }>("/importar/preparar", { body: { usarClaude } });
      setPrep({ id: r.id, filas: r.borradores.map((b) => ({ ...b, descartado: false })) });
    } catch (e) { setError((e as Error).message); }
    setCargando(false);
  };
  const cambiar = (i: number, cambios: Partial<Fila>) =>
    setPrep((p) => p && { ...p, filas: p.filas.map((f, j) => (j === i ? { ...f, ...cambios } : f)) });

  const guardar = async () => {
    if (!prep) return;
    setError(""); setGuardando(true);
    const elegidos = prep.filas.filter((f) => !f.descartado).map((f) => ({
      archivo: f.archivo, nombre: f.nombre, cargo: f.cargo, activo: f.activo, instrucciones: f.instrucciones,
      recibe: f.recibe, entrega: f.entrega, habla_con: f.habla_con, herramientas: f.herramientas,
      pide_aprobacion: f.pide_aprobacion, si_falla: f.si_falla,
    }));
    try {
      const r = await api<{ guardados: string[] }>("/importar/guardar", { body: { id: prep.id, elegidos } });
      setHecho(r.guardados); refrescar(); avisar(`${r.guardados.length} agentes guardados`);
    } catch (e) { setError((e as Error).message); }
    setGuardando(false);
  };
  const cancelar = async () => {
    if (prep && !(await confirmar({ titulo: "¿Cancelar la importación?", texto: "Se pierde la vista previa. No se guarda ningún agente.", boton: "Cancelar importación", peligro: true }))) return;
    ir("agentes");
  };

  const migas = <div className="migas"><button type="button" className="enlace" onClick={cancelar}>Agentes</button><span className="muy-tenue">/</span><span>Importar fichas</span></div>;

  if (hecho) {
    return (
      <div className="pantalla">{migas}
        <Vacio icono="check" titulo="Importación terminada" texto={hecho.length ? `Guardados: ${hecho.join(", ")}.` : "No se guardó ningún agente."}>
          <Boton variante="primario" onClick={() => ir("agentes")}>Ver agentes</Boton>
        </Vacio>
      </div>
    );
  }

  if (!prep) {
    return (
      <div className="pantalla">
        {migas}
        <Encabezado titulo="Importar fichas" descripcion="Lee las fichas del equipo desde starlighters_studios. Los archivos no se modifican." />
        <section className="grupo-form">
          <p>Se leen los <code>.md</code> de <code>.claude/agents</code> y <code>empresa/fichas-agentes.md</code> (las rutas están en Ajustes). Antes de guardar verás cada ficha y podrás editarla o descartarla.</p>
          <div className="ajuste-fila">
            <div className="espacio">
              <div className="rotulo-ajuste">Que Claude redacte las instrucciones</div>
              <div className="ayuda-ajuste">Unos centavos en total; cuenta para el tope. Sin esta opción, o sin clave, se arma un borrador fijo sin costo.</div>
            </div>
            <Interruptor activo={usarClaude} etiqueta="Que Claude redacte las instrucciones" onChange={setUsarClaude} />
          </div>
          <MensajeError cerrar={() => setError("")}>{error}</MensajeError>
          <div className="fila"><Boton variante="primario" icono="ojo" cargando={cargando} onClick={preparar}>{cargando ? "Preparando vista previa…" : "Preparar vista previa"}</Boton></div>
        </section>
      </div>
    );
  }

  const nGuardar = prep.filas.filter((f) => !f.descartado).length;
  return (
    <div className="pantalla">
      {migas}
      <Encabezado titulo={`Vista previa · ${prep.filas.length} fichas`} descripcion="Revisa, edita o descarta cada ficha. Nada se guarda hasta que pulses Guardar." />
      <ul className="lista">
        {prep.filas.map((f, i) => {
          const n = lineas(f.instrucciones);
          const abiertaEsta = abierta === f.archivo && !f.descartado;
          return (
            <li key={f.archivo} className={`ficha-importar ${f.descartado ? "atenuado" : ""}`}>
              <div className="cabeza-importar">
                <button type="button" className="fila-lista" onClick={() => setAbierta(abiertaEsta ? null : f.archivo)} disabled={f.descartado} aria-expanded={abiertaEsta}>
                  <Avatar nombre={f.nombre || f.archivo} />
                  <span className="cuerpo"><span className="titulo">{f.nombre}</span><span className="sub">{f.cargo} · {f.archivo}</span></span>
                  <span className="lado">
                    {f.existe && <Etiqueta tono="acento">Ya existe: se actualizará</Etiqueta>}
                    <Etiqueta>{f.redactado_por === "claude" ? "Redactado por Claude" : "Plantilla sin costo"}</Etiqueta>
                  </span>
                </button>
                <Boton variante="fantasma" pequeño onClick={() => cambiar(i, { descartado: !f.descartado })}>{f.descartado ? "Recuperar" : "Descartar"}</Boton>
              </div>
              {abiertaEsta && (
                <div className="cuerpo-importar">
                  {f.aviso && <p className="nota-suave">{f.aviso}</p>}
                  <div className="campos">
                    <Campo etiqueta="Nombre"><input value={f.nombre} onChange={(e) => cambiar(i, { nombre: e.target.value })} /></Campo>
                    <Campo etiqueta="Cargo"><input value={f.cargo} onChange={(e) => cambiar(i, { cargo: e.target.value })} /></Campo>
                  </div>
                  <div className="ajuste-fila">
                    <div className="espacio"><div className="rotulo-ajuste">Activo</div>{!f.activo && <div className="ayuda-ajuste">Fuera de la fase 1</div>}</div>
                    <Interruptor activo={f.activo} etiqueta="Activo" onChange={(v) => cambiar(i, { activo: v })} />
                  </div>
                  <Campo etiqueta="Instrucciones" ayuda={`${n} líneas · se recomiendan de 10 a 15`}>
                    <textarea rows={12} value={f.instrucciones} onChange={(e) => cambiar(i, { instrucciones: e.target.value })} />
                  </Campo>
                  <div className="campos">
                    {CAMPOS.map(([k, t]) => <Campo key={k} etiqueta={t}><textarea rows={2} value={f[k] as string} onChange={(e) => cambiar(i, { [k]: e.target.value })} /></Campo>)}
                  </div>
                  <DetallesTecnicos titulo="Ficha completa de origen (se guarda tal cual)"><pre className="fuente">{f.ficha_completa}</pre></DetallesTecnicos>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="barra-guardar">
        <MensajeError cerrar={() => setError("")}>{error}</MensajeError>
        <span className="espacio muy-tenue pequeño">{prep.filas.length - nGuardar} descartadas</span>
        <Boton variante="fantasma" onClick={cancelar}>Cancelar</Boton>
        <Boton variante="primario" icono="check" cargando={guardando} disabled={!nGuardar} onClick={guardar}>Guardar {nGuardar} agentes</Boton>
      </div>
    </div>
  );
}
