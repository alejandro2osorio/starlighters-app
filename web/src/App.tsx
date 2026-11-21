import { useState } from "react";

export const PANTALLAS = [
  "Inicio", "Canales", "Nichos", "Producción", "Agentes", "Conectores",
  "Bandeja", "Conversaciones", "Gastos", "Informes", "Ajustes",
] as const;

export function App() {
  const [pantalla, setPantalla] = useState<(typeof PANTALLAS)[number]>("Inicio");
  const [chatAbierto, setChatAbierto] = useState(true);

  return (
    <div className="app">
      <nav className="lateral" aria-label="Pantallas">
        <h1>Starlighters</h1>
        {PANTALLAS.map((p) => (
          <button key={p} className={p === pantalla ? "activa" : ""} onClick={() => setPantalla(p)}>{p}</button>
        ))}
      </nav>
      <header className="superior">
        <select aria-label="Canal activo"><option>Sin canales</option></select>
        <span>Gasto del mes: $0 / sin tope</span>
        <button>Aprobaciones pendientes (0)</button>
        <span className="espacio" />
        <button className="parar">Parar todo</button>
        <button>Nuevo canal</button>
        <button onClick={() => setChatAbierto(!chatAbierto)}>{chatAbierto ? "Ocultar chat" : "Chat"}</button>
      </header>
      <main className="contenido">
        <h2>{pantalla}</h2>
        <p>Pantalla vacía (fase 1A).</p>
      </main>
      {chatAbierto && (
        <aside className="chat" aria-label="Chat">
          <h3>Chat por agente</h3>
          <p>Elige un agente para hablar con él.</p>
          <select aria-label="Tipo"><option>Pregunta</option><option>Orden</option></select>
          <textarea disabled placeholder="Disponible en la fase 1B" />
        </aside>
      )}
    </div>
  );
}
