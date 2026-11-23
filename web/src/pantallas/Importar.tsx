import { useState } from "react";
import { api, lineas } from "../api";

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

export function Importar({ alTerminar }: { alTerminar: () => void }) {
  const [usarClaude, setUsarClaude] = useState(true);
  const [cargando, setCargando] = useState(false);
  const [prep, setPrep] = useState<{ id: string; filas: Fila[] } | null>(null);
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState<string[] | null>(null);

  const preparar = async () => {
    setError(""); setCargando(true);
    try {
      const r = await api<{ id: string; borradores: Borrador[] }>("/importar/preparar", { body: { usarClaude } });
      setPrep({ id: r.id, filas: r.borradores.map((b) => ({ ...b, descartado: false })) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCargando(false);
    }
  };

  const cambiar = (i: number, cambios: Partial<Fila>) =>
    setPrep((p) => p && { ...p, filas: p.filas.map((f, j) => (j === i ? { ...f, ...cambios } : f)) });

  const guardar = async () => {
    if (!prep) return;
    setError("");
    const elegidos = prep.filas.filter((f) => !f.descartado).map((f) => ({
      archivo: f.archivo, nombre: f.nombre, cargo: f.cargo, activo: f.activo, instrucciones: f.instrucciones,
      recibe: f.recibe, entrega: f.entrega, habla_con: f.habla_con, herramientas: f.herramientas,
      pide_aprobacion: f.pide_aprobacion, si_falla: f.si_falla,
    }));
    try {
      const r = await api<{ guardados: string[] }>("/importar/guardar", { body: { id: prep.id, elegidos } });
      setHecho(r.guardados);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (hecho) {
    return (
      <section>
        <h3>Importación terminada</h3>
        <p>{hecho.length ? `Guardados: ${hecho.join(", ")}.` : "No se guardó ningún agente."}</p>
        <button className="primario" onClick={alTerminar}>Volver a Agentes</button>
      </section>
    );
  }

  if (!prep) {
    return (
      <section className="ficha">
        <div className="fila"><button onClick={alTerminar}>← Volver</button><h3>Importar agentes</h3></div>
        <p>Se leen los <code>.md</code> de <code>.claude/agents</code> y <code>empresa/fichas-agentes.md</code> (las rutas están en Ajustes).
          Los archivos no se modifican. Antes de guardar verás cada ficha y podrás editarla o descartarla.</p>
        <label className="casilla">
          <input type="checkbox" checked={usarClaude} onChange={(e) => setUsarClaude(e.target.checked)} />
          Que Claude redacte las instrucciones (unos centavos en total; cuenta para el tope y aparece en Gastos)
        </label>
        <p className="tenue">Sin esta opción, o si no hay clave, se arma un borrador fijo sin costo a partir de la ficha.</p>
        <div className="fila">
          <button className="primario" disabled={cargando} onClick={preparar}>{cargando ? "Preparando vista previa…" : "Preparar vista previa"}</button>
          {error && <span className="error">{error}</span>}
        </div>
      </section>
    );
  }

  const nGuardar = prep.filas.filter((f) => !f.descartado).length;
  return (
    <section className="ficha">
      <div className="fila">
        <button onClick={alTerminar}>Cancelar</button>
        <h3>Vista previa: {prep.filas.length} fichas</h3>
        <span className="espacio" />
        <button className="primario" disabled={!nGuardar} onClick={guardar}>Guardar {nGuardar} agentes</button>
      </div>
      {error && <p className="error">{error}</p>}
      {prep.filas.map((f, i) => {
        const n = lineas(f.instrucciones);
        return (
          <article key={f.archivo} className={`borrador ${f.descartado ? "descartado" : ""}`}>
            <div className="fila">
              <strong>{f.nombre}</strong><span className="tenue">{f.cargo} · {f.archivo}</span>
              <span className="etiqueta">{f.redactado_por === "claude" ? "Redactado por Claude" : "Plantilla sin costo"}</span>
              {f.existe && <span className="etiqueta esperando">Ya existe: se actualizará</span>}
              <span className="espacio" />
              <button onClick={() => cambiar(i, { descartado: !f.descartado })}>{f.descartado ? "Recuperar" : "Descartar"}</button>
            </div>
            {f.descartado ? null : (
              <>
                {f.aviso && <p className="aviso">{f.aviso}</p>}
                <div className="rejilla">
                  <label>Nombre<input value={f.nombre} onChange={(e) => cambiar(i, { nombre: e.target.value })} /></label>
                  <label>Cargo<input value={f.cargo} onChange={(e) => cambiar(i, { cargo: e.target.value })} /></label>
                  <label className="casilla">
                    <input type="checkbox" checked={f.activo} onChange={(e) => cambiar(i, { activo: e.target.checked })} />
                    Activo {f.activo ? "" : "(fuera de la fase 1)"}
                  </label>
                </div>
                <label>Instrucciones <span className={n >= 10 && n <= 15 ? "tenue" : "aviso"}>({n} líneas)</span>
                  <textarea rows={14} value={f.instrucciones} onChange={(e) => cambiar(i, { instrucciones: e.target.value })} />
                </label>
                <div className="rejilla">
                  {CAMPOS.map(([k, t]) => (
                    <label key={k}>{t}<textarea rows={2} value={f[k] as string} onChange={(e) => cambiar(i, { [k]: e.target.value })} /></label>
                  ))}
                </div>
                <details><summary>Ficha completa de origen (se guarda tal cual)</summary><pre className="fuente">{f.ficha_completa}</pre></details>
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}
