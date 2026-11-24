import { useEffect, useState } from "react";
import { api, usd } from "../api";

interface Gasto {
  id: number; fecha: string; concepto: string | null; estimado: number; real: number | null; agente: string | null;
  conector: string | null; duracion_ms: number | null; resultado: string | null; detalle: string | null;
}

export function Gastos({ alCambiar }: { alCambiar: () => void }) {
  const [datos, setDatos] = useState<{ mes: number; tope: number; lista: Gasto[] } | null>(null);
  const [tope, setTope] = useState("");
  const [mensaje, setMensaje] = useState("");

  const cargar = () => api<{ mes: number; tope: number; lista: Gasto[] }>("/gastos").then((d) => { setDatos(d); setTope(String(d.tope)); });
  useEffect(() => { cargar(); }, []);

  const guardarTope = async () => {
    try {
      await api("/ajustes", { method: "PUT", body: { tope_mensual_usd: tope } });
      setMensaje("Tope guardado.");
      cargar(); alCambiar();
    } catch (e) { setMensaje((e as Error).message); }
  };

  if (!datos) return <p className="tenue">Cargando…</p>;
  const porAgente = new Map<string, number>();
  for (const g of datos.lista) {
    const k = g.agente ?? (g.conector ? "Dueño (pruebas de conectores)" : "Sin agente (importación)");
    porAgente.set(k, (porAgente.get(k) ?? 0) + (g.real ?? g.estimado));
  }

  return (
    <section>
      <p><strong>Gasto del mes:</strong> {usd(datos.mes)} de {usd(datos.tope)}</p>
      <div className="fila">
        <label>Tope mensual global (USD) <input type="number" min="0" step="0.5" value={tope} onChange={(e) => setTope(e.target.value)} /></label>
        <button onClick={guardarTope}>Guardar tope</button>
        {mensaje && <span className="tenue">{mensaje}</span>}
      </div>
      <p className="tenue">Al llegar al tope, la app no hace más llamadas a Claude hasta el mes siguiente o hasta que lo subas.
        Antes de cada llamada se reserva el peor caso; al terminar queda el costo real.</p>

      <h4>Por agente (últimos 200 movimientos)</h4>
      <ul>{[...porAgente].map(([k, v]) => <li key={k}>{k}: {usd(v)}</li>)}</ul>

      <h4>Movimientos</h4>
      <table className="tabla">
        <thead><tr><th>Fecha</th><th>Agente</th><th>Conector</th><th>Concepto</th><th>Duración</th><th>Resultado</th><th>Estimado máx.</th><th>Real</th></tr></thead>
        <tbody>
          {datos.lista.map((g) => (
            <tr key={g.id}>
              <td>{new Date(g.fecha.replace(" ", "T") + "Z").toLocaleString()}</td>
              <td>{g.agente ?? "—"}</td><td>{g.conector ?? "—"}</td><td>{g.concepto ?? "—"}</td>
              <td>{g.duracion_ms == null ? "—" : `${(g.duracion_ms / 1000).toFixed(1)} s`}</td>
              <td title={g.detalle ?? ""}>{g.resultado ?? "—"}</td>
              <td>{usd(g.estimado)}</td><td>{g.real === null ? "en curso" : usd(g.real)}</td>
            </tr>
          ))}
          {!datos.lista.length && <tr><td colSpan={8} className="tenue">Sin gastos todavía.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}
