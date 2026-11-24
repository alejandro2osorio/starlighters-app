import { useEffect, useState } from "react";
import { api, type Ajustes } from "../api";

export function AjustesPantalla({ alCambiar }: { alCambiar: () => void }) {
  const [aj, setAj] = useState<Ajustes | null>(null);
  const [clave, setClave] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [prueba, setPrueba] = useState("");

  const cargar = () => api<Ajustes>("/ajustes").then(setAj);
  useEffect(() => { cargar(); }, []);
  if (!aj) return <p className="tenue">Cargando…</p>;

  const guardar = async (cambios: Partial<Ajustes>) => {
    setMensaje("");
    try {
      await api("/ajustes", { method: "PUT", body: cambios });
      await cargar(); alCambiar();
      setMensaje("Guardado.");
    } catch (e) { setMensaje((e as Error).message); }
  };

  const guardarClave = async () => {
    try {
      await api("/ajustes/clave", { method: "PUT", body: { clave } });
      setClave(""); setMensaje("Clave guardada en el Administrador de credenciales de Windows."); cargar();
    } catch (e) { setMensaje((e as Error).message); }
  };

  const borrarClave = async () => {
    if (!confirm("¿Borrar la clave de API del almacén de credenciales?")) return;
    await api("/ajustes/clave", { method: "DELETE" });
    setMensaje("Clave borrada."); cargar();
  };

  const cambiarModo = (modo: "api" | "sesion") => {
    if (modo === "sesion" && !confirm(
      "La sesión de Claude (plan Pro) con el Agent SDK es una opción no recomendada: las condiciones de Anthropic piden " +
      "clave de API para apps hechas con el SDK y puede dejar de funcionar. Necesita una sesión iniciada en Claude Code en este PC " +
      "y los costos que verás son estimaciones, no cobros reales. ¿Activarla de todos modos?")) return;
    guardar({ modo_motor: modo });
  };

  const probar = async () => {
    setPrueba("Probando…");
    const r = await api<{ ok: boolean; detalle: string; motor?: string }>("/motor/probar", { body: {} });
    setPrueba(`${r.ok ? "✔" : "✖"} ${r.motor ? `${r.motor}: ` : ""}${r.detalle}`);
  };

  return (
    <section className="ficha">
      <h3>Motor de los agentes (Claude)</h3>
      <label className="casilla">
        <input type="radio" checked={aj.modo_motor === "api"} onChange={() => cambiarModo("api")} />
        Clave de API de Anthropic (recomendado)
      </label>
      <label className="casilla">
        <input type="radio" checked={aj.modo_motor === "sesion"} onChange={() => cambiarModo("sesion")} />
        Sesión de Claude del dueño, plan Pro con Agent SDK (opcional, desactivado por defecto)
      </label>

      <h4>Clave de API</h4>
      <p>{aj.clave_guardada ? "Hay una clave guardada. Por seguridad no se vuelve a mostrar." : "No hay clave guardada."}</p>
      <div className="fila">
        <input type="password" autoComplete="off" placeholder="sk-ant-…" value={clave} onChange={(e) => setClave(e.target.value)} size={40} />
        <button className="primario" disabled={!clave.trim()} onClick={guardarClave}>{aj.clave_guardada ? "Reemplazar clave" : "Guardar clave"}</button>
        {aj.clave_guardada && <button onClick={borrarClave}>Borrar clave</button>}
      </div>
      <p className="tenue">Se guarda cifrada en el Administrador de credenciales de Windows, nunca en archivos ni en la base de datos.</p>
      <div className="fila"><button onClick={probar}>Probar motor</button><span>{prueba}</span></div>
      <p className="tenue">La prueba no gasta tokens.</p>

      <h4>Modelo y gasto</h4>
      <div className="rejilla">
        <label>Modelo por defecto
          <select value={aj.modelo_por_defecto} onChange={(e) => guardar({ modelo_por_defecto: e.target.value })}>
            {aj.modelos.map((m) => <option key={m.id} value={m.id}>{m.nombre} ({m.precio.entrada} / {m.precio.salida} USD por millón de tokens)</option>)}
          </select>
        </label>
        <label>Tope de gasto mensual (USD)
          <input type="number" min="0" step="0.5" defaultValue={aj.tope_mensual_usd}
            onBlur={(e) => e.target.value !== aj.tope_mensual_usd && guardar({ tope_mensual_usd: e.target.value })} />
        </label>
      </div>

      <h4>Frenos de la mensajería entre agentes</h4>
      <div className="rejilla">
        <label>Máximo de mensajes por tarea (hilo)
          <input type="number" min="2" max="200" defaultValue={aj.max_mensajes_tarea}
            onBlur={(e) => e.target.value !== aj.max_mensajes_tarea && guardar({ max_mensajes_tarea: e.target.value })} />
        </label>
        <label>Máximo de pasos encadenados sin intervención tuya
          <input type="number" min="1" max="50" defaultValue={aj.max_pasos}
            onBlur={(e) => e.target.value !== aj.max_pasos && guardar({ max_pasos: e.target.value })} />
        </label>
      </div>
      <p className="tenue">Al llegar a un límite, el hilo se detiene y te llega un aviso a la Bandeja. Cada paso es una respuesta de un agente.</p>

      <h4>Origen de la importación de agentes (solo lectura)</h4>
      <div className="rejilla">
        <label>Carpeta de agentes
          <input defaultValue={aj.ruta_agentes} onBlur={(e) => e.target.value !== aj.ruta_agentes && guardar({ ruta_agentes: e.target.value })} />
        </label>
        <label>Archivo de fichas
          <input defaultValue={aj.ruta_fichas} onBlur={(e) => e.target.value !== aj.ruta_fichas && guardar({ ruta_fichas: e.target.value })} />
        </label>
      </div>
      <h4>Carpeta de salidas</h4>
      <label>Único lugar donde los conectores escriben (vacío = carpeta de datos\salidas)
        <input defaultValue={aj.carpeta_salidas} placeholder="%APPDATA%\StarlightersApp\salidas"
          onBlur={(e) => e.target.value !== aj.carpeta_salidas && guardar({ carpeta_salidas: e.target.value })} />
      </label>
      {mensaje && <p className="ok">{mensaje}</p>}
    </section>
  );
}
