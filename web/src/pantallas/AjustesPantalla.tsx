import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, usd, type Ajustes } from "../api";
import { useApp } from "../estructura/base";
import { useAvisos } from "../ui/avisos";
import { Boton, Buscador, Cargando, Encabezado, ErrorVista, Estado, Etiqueta, MensajeError, Vacio } from "../ui/componentes";
import { Icono, type NombreIcono } from "../ui/iconos";
import { normalizar } from "../ui/useLista";
import { ChatsDatos, RegistroBorrados, ReiniciarDatos } from "./AjustesDatos";

type ClaveAjuste = keyof Ajustes;
interface Item { id: string; titulo: string; ayuda: string; palabras?: string; render: () => ReactNode }
interface Grupo { id: string; nombre: string; icono: NombreIcono; items: Item[] }

/** Ajustes agrupados por tema y con buscador. Cada cambio se guarda al pulsar Guardar y se puede deshacer. */
export function AjustesPantalla() {
  const { refrescar } = useApp();
  const { avisar, confirmar } = useAvisos();
  const [aj, setAj] = useState<Ajustes | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  const cargar = useCallback(() => api<Ajustes>("/ajustes").then((x) => { setAj(x); setError(""); }).catch((e) => setError(e.message)), []);
  useEffect(() => { cargar(); }, [cargar]);

  /** Guarda uno o varios ajustes con la misma ruta de antes y ofrece Deshacer con el valor anterior. */
  const guardar = useCallback(async (cambios: Partial<Ajustes>, texto = "Guardado") => {
    if (!aj) return false;
    const antes = Object.fromEntries(Object.keys(cambios).map((k) => [k, aj[k as ClaveAjuste]])) as Partial<Ajustes>;
    try {
      await api("/ajustes", { method: "PUT", body: cambios });
      avisar(texto, { deshacer: async () => { await api("/ajustes", { method: "PUT", body: antes }); await cargar(); refrescar(); } });
      await cargar(); refrescar();
      return true;
    } catch (e) { avisar((e as Error).message, { tono: "error" }); return false; }
  }, [aj, avisar, cargar, refrescar]);

  if (error && !aj) return <div className="pantalla"><Encabezado titulo="Ajustes" /><ErrorVista mensaje={error} reintentar={cargar} /></div>;
  if (!aj) return <div className="pantalla"><Encabezado titulo="Ajustes" /><Cargando filas={5} /></div>;

  const conConfirmacion = (clave: ClaveAjuste, titulo: (v: string) => string, texto: string) => async (v: string) =>
    (await confirmar({ titulo: titulo(v), texto, boton: "Guardar" })) && guardar({ [clave]: v } as Partial<Ajustes>);

  const grupos: Grupo[] = [
    { id: "motor", nombre: "Motor de los agentes", icono: "motor", items: [
      { id: "modo", titulo: "Cómo se conecta con Claude", ayuda: "Clave de API (recomendado) o tu sesión de Claude Pro.", palabras: "api sesion pro agent sdk autenticacion modo",
        render: () => <ModoMotor aj={aj} guardar={guardar} /> },
      { id: "clave", titulo: "Clave de API de Anthropic", ayuda: "Se guarda cifrada en el Administrador de credenciales de Windows; nunca en archivos ni en la base de datos.", palabras: "clave api key sk-ant credenciales",
        render: () => <ClaveApi aj={aj} recargar={cargar} /> },
      { id: "probar", titulo: "Probar el motor", ayuda: "Comprueba que la conexión funciona. No gasta tokens.", palabras: "probar conexion test",
        render: () => <ProbarMotor /> },
    ] },
    { id: "gasto", nombre: "Modelo y gasto", icono: "gastos", items: [
      { id: "modelo", titulo: "Modelo por defecto", ayuda: "El que usan los agentes que no tienen uno propio.", palabras: "haiku sonnet opus modelo precio",
        render: () => (
          <select value={aj.modelo_por_defecto} aria-label="Modelo por defecto"
            onChange={(e) => guardar({ modelo_por_defecto: e.target.value }, `Modelo por defecto: ${aj.modelos.find((m) => m.id === e.target.value)?.nombre ?? e.target.value}`)}>
            {aj.modelos.map((m) => <option key={m.id} value={m.id}>{m.nombre} · {m.precio.entrada} / {m.precio.salida} USD por millón de tokens</option>)}
          </select>
        ) },
      { id: "tope", titulo: "Tope de gasto mensual (USD)", ayuda: "Al llegar al tope no se hacen más llamadas a Claude hasta el mes siguiente.", palabras: "tope limite presupuesto gasto mensual usd",
        render: () => <CampoAjuste valor={aj.tope_mensual_usd} tipo="number" min={0} paso={0.5} etiqueta="Tope mensual en USD"
          guardar={conConfirmacion("tope_mensual_usd", (v) => `¿Cambiar el tope de ${usd(Number(aj.tope_mensual_usd))} a ${usd(Number(v))}?`, "Es el límite de gasto de toda la app.")} /> },
    ] },
    { id: "frenos", nombre: "Frenos de la mensajería", icono: "escudo", items: [
      { id: "mensajes", titulo: "Máximo de mensajes por hilo", ayuda: "Al llegar, el hilo se detiene y te llega un aviso a la Bandeja.", palabras: "limite mensajes hilo tarea freno",
        render: () => <CampoAjuste valor={aj.max_mensajes_tarea} tipo="number" min={2} max={200} paso={1} etiqueta="Máximo de mensajes por hilo"
          guardar={conConfirmacion("max_mensajes_tarea", (v) => `¿Cambiar el máximo de mensajes por hilo a ${v}?`, "Es uno de los frenos que evitan gastos sin control.")} /> },
      { id: "pasos", titulo: "Máximo de pasos seguidos sin ti", ayuda: "Cada paso es una respuesta de un agente. Al llegar, se detiene y te avisa.", palabras: "pasos encadenados limite freno",
        render: () => <CampoAjuste valor={aj.max_pasos} tipo="number" min={1} max={50} paso={1} etiqueta="Máximo de pasos seguidos"
          guardar={conConfirmacion("max_pasos", (v) => `¿Cambiar el máximo de pasos seguidos a ${v}?`, "Es uno de los frenos que evitan gastos sin control.")} /> },
    ] },
    { id: "carpetas", nombre: "Carpetas", icono: "carpeta", items: [
      { id: "salidas", titulo: "Carpeta de salidas", ayuda: "El único lugar donde escriben los conectores. Vacío: la carpeta de datos de la app.", palabras: "salidas carpeta descargas ruta",
        render: () => <CampoAjuste valor={aj.carpeta_salidas} placeholder="%APPDATA%\StarlightersApp\salidas" etiqueta="Carpeta de salidas" guardar={(v) => guardar({ carpeta_salidas: v })} /> },
      { id: "ruta-agentes", titulo: "Carpeta de agentes para importar", ayuda: "Solo se lee; nunca se escribe en ella.", palabras: "importar agentes ruta starlighters_studios",
        render: () => <CampoAjuste valor={aj.ruta_agentes} etiqueta="Carpeta de agentes" guardar={(v) => guardar({ ruta_agentes: v })} /> },
      { id: "ruta-fichas", titulo: "Archivo de fichas para importar", ayuda: "Solo se lee; nunca se escribe en él.", palabras: "fichas importar archivo ruta",
        render: () => <CampoAjuste valor={aj.ruta_fichas} etiqueta="Archivo de fichas" guardar={(v) => guardar({ ruta_fichas: v })} /> },
    ] },
    { id: "datos", nombre: "Datos", icono: "datos", items: [
      { id: "chats", titulo: "Chats con agentes", ayuda: "Borra la conversación de uno o varios agentes. El gasto de esas respuestas se conserva.", palabras: "borrar chat conversacion limpiar",
        render: () => <ChatsDatos /> },
      { id: "reiniciar", titulo: "Reiniciar datos de prueba", ayuda: "Limpia videos, conversaciones, mensajes, chats y salidas. Conserva agentes, ajustes, conectores, permisos, gastos y aprobaciones. No se puede deshacer.", palabras: "borrar limpiar reiniciar prueba datos reset",
        render: () => <ReiniciarDatos /> },
      { id: "registro", titulo: "Registro de lo borrado", ayuda: "Qué se borró, cuándo y cuántos elementos.", palabras: "registro borrados historial limpieza",
        render: () => <RegistroBorrados /> },
    ] },
    { id: "copia", nombre: "Copia de seguridad e idioma", icono: "archivo", items: [
      { id: "exportar", titulo: "Exportar copia", ayuda: "Guardar una copia de la base de datos.", palabras: "backup copia exportar", render: () => <Etiqueta tono="apagado">Pronto</Etiqueta> },
      { id: "restaurar", titulo: "Restaurar copia", ayuda: "Volver a una copia guardada.", palabras: "backup copia restaurar", render: () => <Etiqueta tono="apagado">Pronto</Etiqueta> },
      { id: "idioma", titulo: "Idioma de la interfaz", ayuda: "Por ahora, español.", palabras: "idioma lenguaje español", render: () => <Etiqueta tono="apagado">Pronto</Etiqueta> },
    ] },
  ];

  const n = normalizar(q.trim());
  const visibles = grupos.map((g) => ({ ...g, items: g.items.filter((i) => !n || normalizar(`${g.nombre} ${i.titulo} ${i.ayuda} ${i.palabras ?? ""}`).includes(n)) })).filter((g) => g.items.length);

  return (
    <div className="pantalla">
      <Encabezado titulo="Ajustes" descripcion="Motor, gasto, frenos, carpetas y datos. Los cambios de ajustes se pueden deshacer." />
      <div className="barra-lista">
        <Buscador valor={q} onChange={setQ} placeholder="Buscar un ajuste (por ejemplo: tope, clave, carpeta)" />
        <span className="espacio" />
        {!n && (
          <nav className="indice-ajustes" aria-label="Ir a un grupo">
            {grupos.map((g) => <button key={g.id} type="button" className="chip" onClick={() => document.getElementById(`grupo-${g.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>{g.nombre}</button>)}
          </nav>
        )}
      </div>
      {!visibles.length ? <Vacio icono="buscar" titulo={`Ningún ajuste coincide con «${q}»`}><Boton onClick={() => setQ("")}>Quitar búsqueda</Boton></Vacio> : visibles.map((g) => (
        <section key={g.id} id={`grupo-${g.id}`} className="grupo-ajustes" aria-labelledby={`t-${g.id}`}>
          <h2 id={`t-${g.id}`}><Icono nombre={g.icono} tamaño={18} />{g.nombre}</h2>
          {g.items.map((i) => (
            <div key={i.id} className="ajuste">
              <div className="ajuste-texto"><div className="rotulo-ajuste">{i.titulo}</div><div className="ayuda-ajuste">{i.ayuda}</div></div>
              <div className="ajuste-control">{i.render()}</div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

/** Campo de texto o número que se guarda solo al pulsar Guardar (o Enter); Esc deshace lo escrito. */
function CampoAjuste({ valor, guardar, etiqueta, tipo = "text", min, max, paso, placeholder }: {
  valor: string; guardar: (v: string) => Promise<unknown>; etiqueta: string; tipo?: "text" | "number"; min?: number; max?: number; paso?: number; placeholder?: string;
}) {
  const [v, setV] = useState(valor);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => setV(valor), [valor]);
  const cambiado = v !== valor;
  const enviar = async () => { if (!cambiado) return; setGuardando(true); await guardar(v); setGuardando(false); };
  return (
    <div className="campo-ajuste">
      <input type={tipo} value={v} min={min} max={max} step={paso} placeholder={placeholder} aria-label={etiqueta}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") enviar(); if (e.key === "Escape" && cambiado) { e.stopPropagation(); setV(valor); } }} />
      {cambiado && <>
        <Boton variante="primario" pequeño cargando={guardando} onClick={enviar}>Guardar</Boton>
        <Boton variante="fantasma" pequeño onClick={() => setV(valor)}>Cancelar</Boton>
      </>}
    </div>
  );
}

function ModoMotor({ aj, guardar }: { aj: Ajustes; guardar: (c: Partial<Ajustes>, t?: string) => Promise<boolean> }) {
  const { confirmar } = useAvisos();
  const cambiar = async (modo: "api" | "sesion") => {
    if (modo === aj.modo_motor) return;
    if (modo === "sesion" && !(await confirmar({
      titulo: "¿Usar tu sesión de Claude Pro?", boton: "Activarla de todos modos", peligro: true,
      texto: "Es una opción no recomendada: las condiciones de Anthropic piden clave de API para apps hechas con el Agent SDK y puede dejar de funcionar. " +
        "Necesita una sesión iniciada en Claude Code en esta PC y los costos que verás son estimaciones, no cobros reales.",
    }))) return;
    guardar({ modo_motor: modo }, modo === "api" ? "Motor: clave de API" : "Motor: sesión de Claude Pro");
  };
  return (
    <div className="opciones-modo" role="radiogroup" aria-label="Cómo se conecta con Claude">
      <button type="button" role="radio" aria-checked={aj.modo_motor === "api"} className={`modo ${aj.modo_motor === "api" ? "activo" : ""}`} onClick={() => cambiar("api")}>
        <span className="titulo-modo"><Icono nombre="llave" tamaño={15} />Clave de API</span><span className="desc">Recomendado</span>
      </button>
      <button type="button" role="radio" aria-checked={aj.modo_motor === "sesion"} className={`modo ${aj.modo_motor === "sesion" ? "activo" : ""}`} onClick={() => cambiar("sesion")}>
        <span className="titulo-modo"><Icono nombre="usuario" tamaño={15} />Sesión Pro</span><span className="desc">Opcional, sin herramientas</span>
      </button>
    </div>
  );
}

function ClaveApi({ aj, recargar }: { aj: Ajustes; recargar: () => Promise<unknown> }) {
  const { avisar, confirmar } = useAvisos();
  const [clave, setClave] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const guardarClave = async () => {
    setGuardando(true); setError("");
    try {
      await api("/ajustes/clave", { method: "PUT", body: { clave } });
      setClave(""); avisar("Clave guardada en el Administrador de credenciales de Windows"); await recargar();
    } catch (e) { setError((e as Error).message); }
    setGuardando(false);
  };
  const borrar = async () => {
    if (!(await confirmar({ titulo: "¿Borrar la clave de API?", texto: "Se borra del Administrador de credenciales de Windows. Los agentes no podrán trabajar hasta que pegues otra.", boton: "Borrar clave", peligro: true }))) return;
    try { await api("/ajustes/clave", { method: "DELETE" }); avisar("Clave borrada"); await recargar(); } catch (e) { avisar((e as Error).message, { tono: "error" }); }
  };
  return (
    <div className="apilado">
      <Estado tono={aj.clave_guardada ? "acento" : "peligro"}>{aj.clave_guardada ? "Hay una clave guardada (no se vuelve a mostrar)" : "No hay clave guardada"}</Estado>
      <div className="campo-ajuste">
        <input type="password" autoComplete="off" placeholder="sk-ant-…" value={clave} aria-label="Clave de API" onChange={(e) => setClave(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && clave.trim()) guardarClave(); }} />
        <Boton variante="primario" pequeño cargando={guardando} disabled={!clave.trim()} onClick={guardarClave}>{aj.clave_guardada ? "Reemplazar" : "Guardar"}</Boton>
        {aj.clave_guardada && <Boton variante="peligro" pequeño onClick={borrar}>Borrar</Boton>}
      </div>
      <MensajeError cerrar={() => setError("")}>{error}</MensajeError>
    </div>
  );
}

function ProbarMotor() {
  const [r, setR] = useState<{ ok: boolean; detalle: string; motor?: string } | null>(null);
  const [probando, setProbando] = useState(false);
  const probar = async () => {
    setProbando(true);
    try { setR(await api<{ ok: boolean; detalle: string; motor?: string }>("/motor/probar", { body: {} })); }
    catch (e) { setR({ ok: false, detalle: (e as Error).message }); }
    setProbando(false);
  };
  return (
    <div className="apilado">
      <Boton icono="play" pequeño className="alinear-inicio" cargando={probando} onClick={probar}>Probar</Boton>
      {r && <Estado tono={r.ok ? "acento" : "peligro"}>{r.ok ? "Funciona" : "No funciona"}{r.motor ? ` · ${r.motor}` : ""}: {r.detalle}</Estado>}
    </div>
  );
}
