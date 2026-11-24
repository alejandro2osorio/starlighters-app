import { useEffect, useState } from "react";
import { api, ESTADOS, lineas, usd, type Agente, type Ajustes, type ResumenAgente } from "../api";
import { Importar } from "./Importar";

const VACIO: Partial<Agente> = {
  nombre: "", cargo: "", instrucciones: "", recibe: "", entrega: "", habla_con: "", herramientas: "",
  pide_aprobacion: "", si_falla: "", modelo: null, tope_gasto: null, limite_salida: 1500, activo: 1,
};

const SEIS_CAMPOS: [keyof Agente, string][] = [
  ["recibe", "Recibe"], ["entrega", "Entrega"], ["habla_con", "Habla con"],
  ["herramientas", "Herramientas"], ["pide_aprobacion", "Pide aprobación cuando"], ["si_falla", "Si falla"],
];

export function Agentes({ abrirChat, alCambiar }: { abrirChat: (a: ResumenAgente) => void; alCambiar: () => void }) {
  const [lista, setLista] = useState<ResumenAgente[]>([]);
  const [ficha, setFicha] = useState<Partial<Agente> | null>(null);
  const [importando, setImportando] = useState(false);
  const [error, setError] = useState("");

  const cargar = () => api<ResumenAgente[]>("/agentes").then(setLista).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);

  const abrir = async (id: number) => {
    setError("");
    try { setFicha(await api<Agente>(`/agentes/${id}`)); } catch (e) { setError((e as Error).message); }
  };

  if (importando) {
    return <Importar alTerminar={() => { setImportando(false); cargar(); alCambiar(); }} />;
  }
  if (ficha) {
    return <Ficha inicial={ficha} alCerrar={() => { setFicha(null); cargar(); alCambiar(); }} abrirChat={abrirChat} />;
  }

  return (
    <section>
      <div className="fila">
        <button className="primario" onClick={() => setFicha({ ...VACIO })}>Crear agente</button>
        <button onClick={() => setImportando(true)}>Importar agentes</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!lista.length && <p className="tenue">Aún no hay agentes. Crea uno o importa las fichas de starlighters_studios.</p>}
      <div className="tarjetas">
        {lista.map((a) => (
          <article key={a.id} className={`tarjeta ${a.activo ? "" : "inactiva"}`}>
            <h3>{a.nombre}</h3>
            <p className="tenue">{a.cargo}</p>
            <p>
              <span className={`etiqueta ${a.estado}`}>{a.activo ? ESTADOS[a.estado] ?? a.estado : "Desactivado"}</span>{" "}
              <span className="tenue">Gasto del mes: {usd(a.gasto_mes)}{a.tope_gasto != null && ` / ${usd(a.tope_gasto)}`}</span>
            </p>
            <div className="fila">
              <button onClick={() => abrir(a.id)}>Ficha</button>
              <button disabled={!a.activo} onClick={() => abrirChat(a)}>Chat</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function Ficha({ inicial, alCerrar, abrirChat }: {
  inicial: Partial<Agente>; alCerrar: () => void; abrirChat: (a: ResumenAgente) => void;
}) {
  const [a, setA] = useState(inicial);
  const [ajustes, setAjustes] = useState<Ajustes | null>(null);
  const [error, setError] = useState("");
  const [guardado, setGuardado] = useState("");
  const [verFicha, setVerFicha] = useState(false);
  const nuevo = !a.id;

  useEffect(() => { api<Ajustes>("/ajustes").then(setAjustes).catch(() => {}); }, []);
  const poner = (k: keyof Agente, v: unknown) => { setGuardado(""); setA({ ...a, [k]: v }); };

  const guardar = async () => {
    setError("");
    const { ficha_completa: _f, lineas: _l, id, estado: _e, origen: _o, ...datos } = a;
    try {
      const r = nuevo
        ? await api<Agente>("/agentes", { body: datos })
        : await api<Agente>(`/agentes/${id}`, { method: "PUT", body: datos });
      setA(r);
      setGuardado("Guardado.");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const n = lineas(a.instrucciones);
  return (
    <section className="ficha">
      <div className="fila">
        <button onClick={alCerrar}>← Volver</button>
        <h3>{nuevo ? "Crear agente" : a.nombre}</h3>
        <span className="espacio" />
        {!nuevo && <button disabled={!a.activo} onClick={() => abrirChat(a as ResumenAgente)}>Abrir chat</button>}
      </div>

      <div className="rejilla">
        <label>Nombre<input value={a.nombre ?? ""} onChange={(e) => poner("nombre", e.target.value)} /></label>
        <label>Cargo<input value={a.cargo ?? ""} onChange={(e) => poner("cargo", e.target.value)} /></label>
        <label>Modelo
          <select value={a.modelo ?? ""} onChange={(e) => poner("modelo", e.target.value || null)}>
            <option value="">Por defecto ({ajustes?.modelos.find((m) => m.id === ajustes.modelo_por_defecto)?.nombre ?? "Haiku 5.5"})</option>
            {ajustes?.modelos.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
          </select>
        </label>
        <label>Tope de gasto del mes (USD, vacío = sin tope propio)
          <input type="number" min="0" step="0.01" value={a.tope_gasto ?? ""}
            onChange={(e) => poner("tope_gasto", e.target.value === "" ? null : Number(e.target.value))} />
        </label>
        <label>Límite de salida (tokens)
          <input type="number" min="200" max="16000" step="100" value={a.limite_salida ?? 1500}
            onChange={(e) => poner("limite_salida", Number(e.target.value))} />
        </label>
        <label className="casilla">
          <input type="checkbox" checked={!!a.activo} onChange={(e) => poner("activo", e.target.checked ? 1 : 0)} /> Activo
        </label>
      </div>

      <label>Instrucciones de trabajo <span className={n >= 10 && n <= 15 ? "tenue" : "aviso"}>({n} líneas; se piden de 10 a 15)</span>
        <textarea rows={15} value={a.instrucciones ?? ""} onChange={(e) => poner("instrucciones", e.target.value)} />
      </label>

      <h4>Plantilla de seis campos</h4>
      <div className="rejilla">
        {SEIS_CAMPOS.map(([k, t]) => (
          <label key={k}>{t}<textarea rows={2} value={(a[k] as string) ?? ""} onChange={(e) => poner(k, e.target.value)} /></label>
        ))}
      </div>
      <p className="tenue">Los conectores que puede usar este agente se asignan en la pantalla Conectores, en «Permisos por agente».</p>

      {a.ficha_completa && (
        <details open={verFicha} onToggle={(e) => setVerFicha((e.target as HTMLDetailsElement).open)}>
          <summary>Ficha completa importada (solo lectura)</summary>
          <pre className="fuente">{a.ficha_completa}</pre>
        </details>
      )}

      <div className="fila">
        <button className="primario" onClick={guardar}>{nuevo ? "Crear agente" : "Guardar cambios"}</button>
        {guardado && <span className="ok">{guardado}</span>}
        {error && <span className="error">{error}</span>}
      </div>
    </section>
  );
}
