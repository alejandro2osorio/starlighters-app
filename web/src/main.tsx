import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ProveedorAvisos } from "./ui/avisos";
import "./estilos.css";
import "./estructura.css";
import "./pantallas.css";

createRoot(document.getElementById("root")!).render(<ProveedorAvisos><App /></ProveedorAvisos>);
