import { useCallback, useEffect, useState } from "react";
import { api, usd, type ResumenAgente } from "./api";
import { AjustesPantalla } from "./pantallas/AjustesPantalla";
import { Agentes } from "./pantallas/Agentes";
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

  const refrescar = useCallback(() => {
    api<ResumenAgente[]>("/agentes").then(setAgentes).catch(() => {});
    api<{ mes: number; tope: number }>("/gastos").then(setGasto).catch(() => {});
  }, []);
  useEffect(() => { refrescar(); }, [refrescar]);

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
        <button>Aprobaciones pendientes (0)</button>
        <span className="espacio" />
        <button className="parar">Parar todo</button>
        <button>Nuevo canal</button>
        <button onClick={() => setChatAbierto(!chatAbierto)}>{chatAbierto ? "Ocultar chat" : "Chat"}</button>
      </header>
      <main className="contenido">
        <h2>{pantalla}</h2>
        {pantalla === "Agentes" ? <Agentes abrirChat={abrirChat} alCambiar={refrescar} />
          : pantalla === "Conectores" ? <Conectores />
          : pantalla === "Gastos" ? <Gastos alCambiar={refrescar} />
          : pantalla === "Ajustes" ? <AjustesPantalla alCambiar={refrescar} />
          : <p className="tenue">Pantalla pendiente de una fase posterior.</p>}
      </main>
      {chatAbierto && <Chat agentes={agentes} agenteId={agenteChat} elegir={setAgenteChat} alGastar={refrescar} />}
    </div>
  );
}
