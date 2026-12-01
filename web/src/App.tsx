import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type EstadoApp, type ResumenAgente } from "./api";
import { CtxApp, infoPantalla, usePreferencia, useRuta, type ContextoApp, type Gasto } from "./estructura/base";
import { BarraSuperior } from "./estructura/BarraSuperior";
import { Menu } from "./estructura/Menu";
import { Paleta } from "./estructura/Paleta";
import { AjustesPantalla } from "./pantallas/AjustesPantalla";
import { Agentes } from "./pantallas/Agentes";
import { Bandeja } from "./pantallas/Bandeja";
import { ANCHO_CHAT, Chat } from "./pantallas/Chat";
import { Conectores } from "./pantallas/Conectores";
import { Conversaciones } from "./pantallas/Conversaciones";
import { Gastos } from "./pantallas/Gastos";
import { Inicio } from "./pantallas/Inicio";
import { NuevoVideo, Produccion } from "./pantallas/Produccion";
import { Pronto } from "./pantallas/Pronto";
import { useAvisos } from "./ui/avisos";
import { Icono } from "./ui/iconos";

export function App() {
  const ruta = useRuta();
  const { avisar } = useAvisos();
  const [menuPlegado, setMenuPlegado] = usePreferencia("menuPlegado", false);
  const [chatAbierto, setChatAbierto] = usePreferencia("chatAbierto", true);
  const [chatAncho, setChatAncho] = usePreferencia("chatAncho", ANCHO_CHAT.inicial);
  const [agenteChat, setAgenteChat] = usePreferencia<number | null>("agenteChat", null);
  const [paleta, setPaleta] = useState(false);
  const [nuevoVideo, setNuevoVideo] = useState(false);

  const [agentes, setAgentes] = useState<ResumenAgente[]>([]);
  const [gasto, setGasto] = useState<Gasto | null>(null);
  const [estado, setEstado] = useState<EstadoApp | null>(null);
  const [version, setVersion] = useState(0);
  const firma = useRef("");

  const refrescar = useCallback(() => {
    api<ResumenAgente[]>("/agentes").then(setAgentes).catch(() => {});
    api<Gasto>("/gastos").then((g) => setGasto({ mes: g.mes, tope: g.tope })).catch(() => {});
    api<EstadoApp>("/estado").then(setEstado).catch(() => {});
    setVersion((v) => v + 1);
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
          api<Gasto>("/gastos").then((g) => setGasto({ mes: g.mes, tope: g.tope })).catch(() => {});
          api<ResumenAgente[]>("/agentes").then(setAgentes).catch(() => {});
        }
      }).catch(() => {});
    }, 2500);
    return () => clearInterval(t);
  }, []);

  // Si el agente recordado para el chat ya no existe o está desactivado, se olvida.
  useEffect(() => {
    if (agenteChat !== null && agentes.length && !agentes.some((a) => a.id === agenteChat && a.activo)) setAgenteChat(null);
  }, [agentes, agenteChat, setAgenteChat]);

  const pararOReanudar = useCallback(async () => {
    const parado = estado?.parado;
    try {
      await api(parado ? "/reanudar" : "/parar", { body: {} });
      avisar(parado ? "Reanudado" : "Todo parado. Ningún agente trabaja ni gasta hasta que pulses Reanudar.");
    } catch (e) { avisar((e as Error).message, { tono: "error" }); }
    refrescar();
  }, [estado?.parado, avisar, refrescar]);

  // Atajos globales: Ctrl+K abre el buscador rápido.
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaleta((p) => !p); return; }
      // «/» lleva al buscador de la lista de la pantalla, si no se está escribiendo en otro sitio.
      const f = document.activeElement as HTMLElement | null;
      const escribiendo = f && (f.tagName === "INPUT" || f.tagName === "TEXTAREA" || f.tagName === "SELECT" || f.isContentEditable);
      if (e.key === "/" && !escribiendo && !document.querySelector(".velo")) {
        const b = document.querySelector<HTMLInputElement>("#contenido .buscador input");
        if (b) { e.preventDefault(); b.focus(); }
      }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  // El título de la pestaña dice dónde estás y si algo espera tu decisión.
  const pendientes = estado?.aprobaciones_pendientes ?? 0;
  useEffect(() => {
    document.title = `${pendientes ? `(${pendientes}) ` : ""}${infoPantalla(ruta.pantalla).nombre} · Starlighters`;
  }, [ruta.pantalla, pendientes]);

  const ctx = useMemo<ContextoApp>(() => ({
    estado, gasto, agentes, version, refrescar,
    ruta: { pantalla: ruta.pantalla, partes: ruta.partes }, ir: ruta.ir, reemplazar: ruta.reemplazar,
    abrirChat: (id?: number) => { if (id !== undefined) setAgenteChat(id); setChatAbierto(true); },
    nuevoVideo: () => setNuevoVideo(true),
  }), [estado, gasto, agentes, version, refrescar, ruta, setAgenteChat, setChatAbierto]);

  const p = ruta.pantalla;
  return (
    <CtxApp.Provider value={ctx}>
      <a className="saltar" href="#contenido" onClick={(e) => { e.preventDefault(); document.getElementById("contenido")?.focus(); }}>Saltar al contenido</a>
      <div className="marco">
        <Menu plegado={menuPlegado} alternar={() => setMenuPlegado(!menuPlegado)} />
        <div className="centro">
          <BarraSuperior abrirPaleta={() => setPaleta(true)} chatAbierto={chatAbierto} alternarChat={() => setChatAbierto(!chatAbierto)} />
          {estado?.parado && (
            <div className="franja-parado" role="status">
              <Icono nombre="parar" tamaño={14} relleno />
              Todo está parado: ningún agente trabaja ni gasta. Lo pendiente quedó cancelado; retómalo en Producción tras pulsar «Reanudar».
            </div>
          )}
          <div className="zona">
            <main id="contenido" tabIndex={-1} key={p}>
              {p === "inicio" ? <Inicio />
                : p === "produccion" ? <Produccion />
                : p === "bandeja" ? <Bandeja />
                : p === "conversaciones" ? <Conversaciones />
                : p === "gastos" ? <Gastos />
                : p === "agentes" ? <Agentes />
                : p === "conectores" ? <Conectores />
                : p === "ajustes" ? <AjustesPantalla />
                : <Pronto clave={p} />}
            </main>
            <div id="capa-panel" />
          </div>
        </div>
        {chatAbierto && (
          <Chat agenteId={agenteChat} elegir={setAgenteChat} ancho={chatAncho} setAncho={setChatAncho} cerrar={() => setChatAbierto(false)} />
        )}
      </div>
      {paleta && (
        <Paleta cerrar={() => setPaleta(false)} acciones={{
          pararOReanudar, chatAbierto,
          alternarChat: () => setChatAbierto(!chatAbierto), alternarMenu: () => setMenuPlegado(!menuPlegado),
        }} />
      )}
      {nuevoVideo && <NuevoVideo cerrar={() => setNuevoVideo(false)} />}
    </CtxApp.Provider>
  );
}

