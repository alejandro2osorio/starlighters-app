import { useCallback, useEffect, useRef, useState } from "react";
import { api, usd, type EstadoApp, type ResumenAgente } from "./api";
import { AjustesPantalla } from "./pantallas/AjustesPantalla";
import { Agentes } from "./pantallas/Agentes";
import { Bandeja, type SeccionBandeja } from "./pantallas/Bandeja";
import { Produccion } from "./pantallas/Produccion";
import { Conversaciones } from "./pantallas/Conversaciones";
import { Chat } from "./pantallas/Chat";
import { Conectores } from "./pantallas/Conectores";
import { Gastos } from "./pantallas/Gastos";

export const PANTALLAS = [
  "Inicio", "Canales", "Nichos", "Producción", "Agentes", "Conectores",
  "Bandeja", "Conversaciones", "Gastos", "Informes", "Ajustes",
] as const;
type Pantalla = (typeof PANTALLAS)[number];

export function App() {
  const [pantalla, setPantalla] = useState<Pantalla>("Inicio");
  const [chatAbierto, setChatAbierto] = useState(true);
  const [agentes, setAgentes] = useState<ResumenAgente[]>([]);
  const [agenteChat, setAgenteChat] = useState<number | null>(null);
  const [gasto, setGasto] = useState<{ mes: number; tope: number } | null>(null);
  const [estado, setEstado] = useState<EstadoApp | null>(null);
  /** Sube cada vez que cambia algo en la mensajería, para que Bandeja y Conversaciones se recarguen. */
  const [version, setVersion] = useState(0);
  const [hiloElegido, setHiloElegido] = useState<number | null>(null);
  const [seccion, setSeccion] = useState<SeccionBandeja>("mensajes");
  const firma = useRef("");

  const refrescar = useCallback(() => {
    api<ResumenAgente[]>("/agentes").then(setAgentes).catch(() => {});
    api<{ mes: number; tope: number }>("/gastos").then(setGasto).catch(() => {});
    api<EstadoApp>("/estado").then(setEstado).catch(() => {});
  }, []);
  useEffect(() => { refrescar(); }, [refrescar]);

  // Estado en vivo: los agentes trabajan en segundo plano.
  useEffect(() => {
    const t = setInterval(() => {
      api<EstadoApp>("/estado").then((e) => {
        setEstado(e);
        const f = `${e.turnos_en_cola}|${e.trabajando}|${e.bandeja_sin_leer}|${e.parado}|${e.aprobaciones_pendientes}`;
        if (f !== firma.current) {
          firma.current = f;
          setVersion((v) => v + 1);
          api<{ mes: number; tope: number }>("/gastos").then(setGasto).catch(() => {});
        }
      }).catch(() => {});
    }, 2500);
    return () => clearInterval(t);
  }, []);

  const pararOReanudar = async () => {
    await api(estado?.parado ? "/reanudar" : "/parar", { body: {} }).catch(() => {});
    refrescar(); setVersion((v) => v + 1);
  };
  const abrirHilo = (id: number) => { setHiloElegido(id); setPantalla("Conversaciones"); };
  const verAprobaciones = () => { setSeccion("aprobaciones"); setPantalla("Bandeja"); };

  const abrirChat = (a: ResumenAgente) => { setAgenteChat(a.id); setChatAbierto(true); };
  const proporcion = gasto && gasto.tope > 0 ? gasto.mes / gasto.tope : 0;
  const colorGasto = !gasto ? "" : proporcion >= 1 ? "rojo" : proporcion >= 0.8 ? "ambar" : "";

  return (
    <div className="app">
      <nav className="lateral" aria-label="Pantallas">
        <h1>Starlighters</h1>
        {PANTALLAS.map((p) => (
          <button key={p} className={p === pantalla ? "activa" : ""} onClick={() => { setPantalla(p); refrescar(); }}>{p}</button>
        ))}
      </nav>
      <header className="superior">
        <select aria-label="Canal activo"><option>Sin canales</option></select>
        <button className={`gasto ${colorGasto}`} onClick={() => setPantalla("Gastos")}>
          Gasto del mes: {gasto ? `${usd(gasto.mes)} / ${usd(gasto.tope)}` : "…"}
        </button>
        <button className={estado?.aprobaciones_pendientes ? "con-aviso" : ""} onClick={verAprobaciones}>
          Aprobaciones pendientes ({estado?.aprobaciones_pendientes ?? 0})
        </button>
        <button className={estado?.bandeja_sin_leer ? "con-aviso" : ""} onClick={() => setPantalla("Bandeja")}>
          Bandeja ({estado?.bandeja_sin_leer ?? 0})
        </button>
        {estado?.trabajando && <span className="tenue pequeño">Trabajando: {estado.trabajando}{estado.turnos_en_cola > 1 ? ` (+${estado.turnos_en_cola - 1} en cola)` : ""}</span>}
        <span className="espacio" />
        {estado?.parado
          ? <button className="reanudar" onClick={pararOReanudar}>Reanudar</button>
          : <button className="parar" onClick={pararOReanudar}>Parar todo</button>}
        <button>Nuevo canal</button>
        <button onClick={() => setChatAbierto(!chatAbierto)}>{chatAbierto ? "Ocultar chat" : "Chat"}</button>
      </header>
      <main className="contenido">
        <h2>{pantalla}</h2>
        {pantalla === "Agentes" ? <Agentes abrirChat={abrirChat} alCambiar={refrescar} />
          : pantalla === "Conectores" ? <Conectores />
          : pantalla === "Bandeja" ? <Bandeja alCambiar={refrescar} version={version} abrirHilo={abrirHilo}
              seccion={seccion} setSeccion={setSeccion} pendientes={estado?.aprobaciones_pendientes ?? 0} />
          : pantalla === "Producción" ? <Produccion version={version} alCambiar={refrescar} abrirHilo={abrirHilo} verAprobaciones={verAprobaciones} />
          : pantalla === "Conversaciones" ? <Conversaciones version={version} hiloInicial={hiloElegido} />
          : pantalla === "Gastos" ? <Gastos alCambiar={refrescar} />
          : pantalla === "Ajustes" ? <AjustesPantalla alCambiar={refrescar} />
          : <p className="tenue">Pantalla pendiente de una fase posterior.</p>}
      </main>
      {chatAbierto && <Chat agentes={agentes} agenteId={agenteChat} elegir={setAgenteChat} alGastar={refrescar} parado={!!estado?.parado} />}
    </div>
  );
}
