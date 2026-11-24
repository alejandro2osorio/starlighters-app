import { useCallback, useEffect, useState } from "react";
import { api, type ResumenAgente } from "../api";

interface Permiso { agente_id: number; nombre: string; tope: number | null; exige_aprobacion: number }
interface Conector {
  id: number; clave: string; nombre: string; tipo: string; ordenes: string[];
  activado: boolean; futuro: boolean; pesado: boolean; uso_comercial: "si" | "no" | "por_verificar"; nota_licencia: string;
  deteccion: { instalado: boolean; detalle: string; version?: string; extra?: Record<string, unknown> };
  instrucciones: string[]; campos_config: { clave: string; etiqueta: string; ayuda?: string }[];
  config: Record<string, string>; permisos: Permiso[]; usos: { n: number; ultimo: string | null };
}
interface Tarea {
  id: number; titulo: string; conector: string; estado: string; limiteMs: number;
  creada: string; inicio?: string; duracionMs?: number; resumen?: string; error?: string; archivos?: string[];
}

const TIPOS: Record<string, string> = {
  montaje: "Montaje y render", voz: "Voz", subtitulos: "Subtítulos", imagen: "Imagen",
  video: "Video", busqueda: "Búsqueda", publicacion: "Publicación",
};
const LICENCIA: Record<string, string> = { si: "Uso comercial: sí", no: "Uso comercial: no", por_verificar: "Uso comercial: por verificar" };
const ESTADO_TAREA: Record<string, string> = {
  en_espera: "En espera", en_curso: "En curso", hecha: "Hecha", error: "Error", cancelada: "Cancelada", tiempo_agotado: "Tiempo agotado",
};
const seg = (ms?: number) => (ms === undefined ? "" : `${(ms / 1000).toFixed(1)} s`);

export function Conectores() {
  const [lista, setLista] = useState<Conector[]>([]);
  const [agentes, setAgentes] = useState<ResumenAgente[]>([]);
  const [tareas, setTareas] = useState<Tarea[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  const cargar = useCallback(async (detectar = false) => {
    setError("");
    try {
      const [c, a] = await Promise.all([api<Conector[]>(`/conectores${detectar ? "?detectar=1" : ""}`), api<ResumenAgente[]>("/agentes")]);
      setLista(c); setAgentes(a);
    } catch (e) { setError((e as Error).message); } finally { setCargando(false); }
  }, []);
  const cargarCola = useCallback(() => api<Tarea[]>("/cola").then(setTareas).catch(() => {}), []);

  useEffect(() => { cargar(); cargarCola(); }, [cargar, cargarCola]);
  const activa = tareas.some((t) => t.estado === "en_curso" || t.estado === "en_espera");
  useEffect(() => {
    const id = setInterval(() => { cargarCola(); }, activa ? 1000 : 5000);
    return () => clearInterval(id);
  }, [activa, cargarCola]);
  // Al terminar una tarea, refrescar contadores de uso.
  useEffect(() => { if (!activa) cargar(); }, [activa, cargar]);

  const accion = async (f: () => Promise<unknown>) => {
    setError("");
    try { await f(); await cargar(); await cargarCola(); } catch (e) { setError((e as Error).message); }
  };

  const enCola = tareas.filter((t) => t.estado === "en_curso" || t.estado === "en_espera");
  const recientes = tareas.filter((t) => t.estado !== "en_curso" && t.estado !== "en_espera").slice(0, 8);

  return (
    <section>
      <div className="fila">
        <button onClick={() => { setCargando(true); cargar(true); }}>{cargando ? "Detectando…" : "Detectar de nuevo"}</button>
        <span className="tenue">Todo conector nace desactivado. Las tareas pesadas corren de una en una.</span>
      </div>
      {error && <p className="error">{error}</p>}

      <article className="borrador">
        <strong>Cola de tareas pesadas</strong>
        {!enCola.length && <span className="tenue">No hay tareas en curso.</span>}
        {enCola.map((t) => (
          <div key={t.id} className="fila">
            <span className={`etiqueta ${t.estado === "en_curso" ? "trabajando" : "esperando"}`}>{ESTADO_TAREA[t.estado]}</span>
            <span>{t.titulo}</span>
            <span className="tenue">límite {Math.round(t.limiteMs / 60000)} min</span>
            <button onClick={() => accion(() => api(`/cola/${t.id}/cancelar`, { body: {} }))}>Cancelar</button>
          </div>
        ))}
        {!!recientes.length && (
          <details>
            <summary>Últimas tareas</summary>
            {recientes.map((t) => (
              <div key={t.id} className="fila">
                <span className={`etiqueta ${t.estado === "hecha" ? "" : "sin_herramienta"}`}>{ESTADO_TAREA[t.estado]}</span>
                <span>{t.titulo}</span><span className="tenue">{seg(t.duracionMs)}</span>
                <span className={t.estado === "hecha" ? "" : "error"}>{t.resumen ?? t.error}</span>
              </div>
            ))}
          </details>
        )}
      </article>

      <div className="conectores">
        {lista.map((c) => (
          <TarjetaConector key={c.clave} c={c} agentes={agentes} tareas={tareas.filter((t) => t.conector === c.clave)} accion={accion} />
        ))}
      </div>
    </section>
  );
}

function TarjetaConector({ c, agentes, tareas, accion }: {
  c: Conector; agentes: ResumenAgente[]; tareas: Tarea[]; accion: (f: () => Promise<unknown>) => Promise<void>;
}) {
  const [config, setConfig] = useState(c.config);
  useEffect(() => setConfig(c.config), [c.config]);
  const ultima = tareas[0];
  const estado = c.futuro ? "Vacío (fase posterior)" : !c.deteccion.instalado ? "No instalado" : c.activado ? "Activado" : "Desactivado";
  const claseEstado = c.futuro ? "" : !c.deteccion.instalado ? "sin_herramienta" : c.activado ? "trabajando" : "esperando";

  const activar = () => {
    if (!confirm(`¿Activar ${c.nombre}? Los agentes con permiso podrán usarlo.`)) return;
    accion(() => api(`/conectores/${c.clave}/activar`, { body: {} }));
  };
  const permiso = (a: ResumenAgente) => c.permisos.find((p) => p.agente_id === a.id);
  const ponerPermiso = (a: ResumenAgente, cambios: { permitido: boolean; exige_aprobacion?: boolean; tope?: number | null }) => {
    const p = permiso(a);
    accion(() => api(`/conectores/${c.clave}/permisos/${a.id}`, {
      method: "PUT",
      body: { tope: p?.tope ?? null, exige_aprobacion: p ? !!p.exige_aprobacion : true, ...cambios },
    }));
  };

  return (
    <article className={`borrador ${c.futuro ? "descartado" : ""}`}>
      <div className="fila">
        <strong>{c.nombre}</strong>
        <span className="etiqueta">{TIPOS[c.tipo] ?? c.tipo}</span>
        <span className={`etiqueta ${claseEstado}`}>{estado}</span>
        <span className={`etiqueta ${c.uso_comercial === "si" ? "" : "esperando"}`} title={c.nota_licencia}>{LICENCIA[c.uso_comercial]}</span>
        <span className="espacio" />
        {!c.futuro && (c.activado
          ? <button onClick={() => accion(() => api(`/conectores/${c.clave}/desactivar`, { body: {} }))}>Desactivar</button>
          : <button disabled={!c.deteccion.instalado} onClick={activar}>Activar</button>)}
        {!c.futuro && <button className="primario" disabled={!c.activado} onClick={() => accion(() => api(`/conectores/${c.clave}/probar`, { body: {} }))}>Probar</button>}
      </div>
      <p className="tenue pequeño">{c.deteccion.detalle} Órdenes: {c.ordenes.join(", ")}. Usos registrados: {c.usos.n}.</p>
      <p className="tenue pequeño">{c.nota_licencia}</p>
      {ultima && (
        <p className={ultima.estado === "hecha" ? "ok" : ultima.estado === "en_curso" || ultima.estado === "en_espera" ? "tenue" : "error"}>
          Última prueba: {ESTADO_TAREA[ultima.estado]} {seg(ultima.duracionMs)} — {ultima.resumen ?? ultima.error ?? "…"}
          {ultima.archivos?.length ? <span className="tenue pequeño"> ({ultima.archivos.join(", ")})</span> : null}
        </p>
      )}

      {!c.futuro && !c.deteccion.instalado && (
        <details open>
          <summary>Cómo instalarlo</summary>
          <ol>{c.instrucciones.map((p, i) => <li key={i}>{p}</li>)}</ol>
        </details>
      )}
      {c.futuro && <p className="tenue pequeño">{c.instrucciones.join(" ")}</p>}

      {!!c.campos_config.length && (
        <details>
          <summary>Configuración</summary>
          <div className="rejilla">
            {c.campos_config.map((f) => (
              <label key={f.clave} title={f.ayuda}>{f.etiqueta}
                <input value={config[f.clave] ?? ""} placeholder={f.ayuda} onChange={(e) => setConfig({ ...config, [f.clave]: e.target.value })} />
              </label>
            ))}
          </div>
          <button onClick={() => accion(() => api(`/conectores/${c.clave}/config`, { method: "PUT", body: config }))}>Guardar configuración</button>
        </details>
      )}

      {!c.futuro && (
        <details>
          <summary>Permisos por agente ({c.permisos.length})</summary>
          {!agentes.length && <p className="tenue">No hay agentes todavía.</p>}
          <table className="tabla">
            <thead><tr><th>Agente</th><th>Puede usarlo</th><th>Exige aprobación</th></tr></thead>
            <tbody>
              {agentes.map((a) => {
                const p = permiso(a);
                return (
                  <tr key={a.id} className={a.activo ? "" : "tenue"}>
                    <td>{a.nombre}</td>
                    <td><input type="checkbox" checked={!!p} onChange={(e) => ponerPermiso(a, { permitido: e.target.checked })} /></td>
                    <td><input type="checkbox" disabled={!p} checked={!!p?.exige_aprobacion}
                      onChange={(e) => ponerPermiso(a, { permitido: true, exige_aprobacion: e.target.checked })} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="tenue pequeño">«Exige aprobación» se aplicará cuando existan las aprobaciones (parte 1E). Estos conectores locales no cuestan dinero.</p>
        </details>
      )}
    </article>
  );
}
