import { useCallback, useEffect, useState } from "react";
import { api, fecha, fraseConteo, type ChatAgente, type EntradaBorrado, type ResumenReinicio } from "../api";
import { useApp } from "../estructura/base";
import { useAvisos } from "../ui/avisos";
import { Boton, Cargando, MensajeError } from "../ui/componentes";
import { MarcarTodas, useAccionesDatos, useSeleccion } from "../ui/datos";

/** Ajustes › Datos: chats con agentes, reiniciar datos de prueba y registro de lo borrado. */

export function ChatsDatos() {
  const [lista, setLista] = useState<ChatAgente[] | null>(null);
  const [error, setError] = useState("");
  const cargar = useCallback(() => api<ChatAgente[]>("/datos/chats").then((l) => { setLista(l); setError(""); }).catch((e) => setError(e.message)), []);
  useEffect(() => { cargar(); }, [cargar]);
  const sel = useSeleccion(lista ?? []);
  const datos = useAccionesDatos("chats", cargar);
  const ids = sel.elegidos.map((c) => c.id);

  if (error && !lista) return <MensajeError>{error}</MensajeError>;
  if (!lista) return <Cargando filas={1} />;
  if (!lista.length) return <span className="tenue pequeño">No hay chats guardados.</span>;
  return (
    <div className="apilado">
      <MarcarTodas todas={sel.todas} n={lista.length} onChange={sel.marcarTodas} />
      <ul className="lista-chats-datos">
        {lista.map((c) => (
          <li key={c.id}>
            <label className="casilla">
              <input type="checkbox" checked={sel.sel.has(c.id)} onChange={() => sel.marcar(c.id)} />
              {c.nombre} <span className="muy-tenue">· {c.mensajes} mensaje{c.mensajes === 1 ? "" : "s"} · último {fecha(c.ultimo)}</span>
            </label>
          </li>
        ))}
      </ul>
      <Boton variante="peligro" pequeño icono="papelera" className="alinear-inicio" disabled={!ids.length} cargando={datos.ocupado}
        onClick={async () => { if (await datos.borrar(ids)) sel.limpiar(); }}>
        {ids.length ? `Borrar ${ids.length} conversación${ids.length > 1 ? "es" : ""}…` : "Elige qué conversaciones borrar"}
      </Boton>
    </div>
  );
}

export function ReiniciarDatos() {
  const { refrescar, version } = useApp();
  const { avisar, confirmar } = useAvisos();
  const [r, setR] = useState<ResumenReinicio | null>(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const cargar = useCallback(() => api<ResumenReinicio>("/datos/resumen").then((x) => { setR(x); setError(""); }).catch((e) => setError(e.message)), []);
  useEffect(() => { cargar(); }, [cargar, version]);

  const reiniciar = async () => {
    let x: ResumenReinicio;
    try { x = await api<ResumenReinicio>("/datos/resumen"); setR(x); } catch (e) { avisar((e as Error).message, { tono: "error" }); return; }
    if (x.motivos.length) { avisar(`No se puede reiniciar: ${x.motivos.join(" ")}`, { tono: "error" }); return; }
    const c = x.conserva;
    if (!(await confirmar({
      titulo: "¿Reiniciar los datos de prueba?",
      texto: `Se borrarán ${fraseConteo(x.borra)}. No se puede deshacer.\n\nSe conservan: ${c.agentes} agentes, ${c.conectores} conectores, ${c.permisos} permisos, ${c.gastos} gastos (el tope del mes no cambia), ${c.aprobaciones} registros de aprobación y tus ajustes.`,
      boton: "Reiniciar datos", peligro: true, escribir: "BORRAR",
    }))) return;
    setOcupado(true);
    try {
      const res = await api<{ conteo: ResumenReinicio["borra"] }>("/datos/reiniciar", { body: { confirmacion: "BORRAR" } });
      avisar(`Datos de prueba reiniciados: ${fraseConteo(res.conteo)} borrados`);
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    setOcupado(false); cargar(); refrescar();
  };

  return (
    <div className="apilado">
      {error && <MensajeError>{error}</MensajeError>}
      {r && <span className="tenue pequeño">Ahora mismo borraría {fraseConteo(r.borra)}.</span>}
      {!!r?.motivos.length && <ul className="lista-fallos tenue pequeño">{r.motivos.map((m, i) => <li key={i}>{m}</li>)}</ul>}
      <Boton variante="peligro" pequeño icono="papelera" className="alinear-inicio" cargando={ocupado} disabled={!r || !!r.motivos.length} onClick={reiniciar}>
        Reiniciar datos de prueba…
      </Boton>
    </div>
  );
}

const QUE: Record<string, string> = { videos: "Videos", hilos: "Conversaciones", salidas: "Salidas", chats: "Chats", reinicio: "Reinicio de datos de prueba" };

export function RegistroBorrados() {
  const { version } = useApp();
  const [lista, setLista] = useState<EntradaBorrado[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<EntradaBorrado[]>("/datos/registro").then(setLista).catch((e) => setError(e.message)); }, [version]);
  if (error) return <MensajeError>{error}</MensajeError>;
  if (!lista) return <Cargando filas={1} />;
  if (!lista.length) return <span className="tenue pequeño">Aún no se ha borrado nada.</span>;
  return (
    <ul className="registro-borrados">
      {lista.slice(0, 20).map((e) => {
        let detalle = "";
        try { detalle = fraseConteo(JSON.parse(e.detalle ?? "{}")); } catch { /* detalle ilegible: se omite */ }
        return <li key={e.id}><strong>{QUE[e.que] ?? e.que}</strong> · {fecha(e.fecha)} · {e.cantidad} elemento{e.cantidad === 1 ? "" : "s"}{detalle && detalle !== "nada" ? ` (${detalle})` : ""}</li>;
      })}
    </ul>
  );
}
