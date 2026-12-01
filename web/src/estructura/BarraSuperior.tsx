import { usd } from "../api";
import { useAvisos } from "../ui/avisos";
import { Boton, BotonIcono, Estado, Progreso } from "../ui/componentes";
import { Icono } from "../ui/iconos";
import { api } from "../api";
import { useApp } from "./base";

/** Barra superior: buscador (Ctrl+K), aprobaciones pendientes, gasto del mes y Parar todo, siempre visibles. */
export function BarraSuperior({ abrirPaleta, chatAbierto, alternarChat }: {
  abrirPaleta: () => void; chatAbierto: boolean; alternarChat: () => void;
}) {
  const { estado, gasto, ir, refrescar } = useApp();
  const { avisar } = useAvisos();
  const pendientes = estado?.aprobaciones_pendientes ?? 0;

  const parar = async () => {
    try {
      await api("/parar", { body: {} });
      avisar("Todo parado. Ningún agente trabaja ni gasta hasta que pulses Reanudar.");
    } catch (e) { avisar(`No se pudo parar: ${(e as Error).message}`, { tono: "error" }); }
    refrescar();
  };
  const reanudar = async () => {
    try { await api("/reanudar", { body: {} }); avisar("Reanudado. Lo cancelado no vuelve solo: retómalo en Producción."); }
    catch (e) { avisar(`No se pudo reanudar: ${(e as Error).message}`, { tono: "error" }); }
    refrescar();
  };

  return (
    <header className="barra-superior">
      <button type="button" className="boton boton-buscar" onClick={abrirPaleta} aria-label="Buscar o ir a… (Ctrl+K)" aria-keyshortcuts="Control+K">
        <Icono nombre="buscar" tamaño={16} />
        <span className="espacio">Buscar o ir a…</span>
        <kbd className="tecla">Ctrl K</kbd>
      </button>
      {estado?.trabajando && (
        <span className="trabajando-ahora" title="Quién está trabajando ahora">
          <Estado tono="acento" activo>{estado.trabajando}{estado.turnos_en_cola > 1 ? ` · ${estado.turnos_en_cola - 1} en cola` : ""}</Estado>
        </span>
      )}
      <span className="espacio" />
      <button type="button" className={`boton fantasma indicador ${pendientes ? "con-pendientes" : ""}`} onClick={() => ir("bandeja/aprobaciones")}
        title="Ver aprobaciones pendientes">
        {pendientes ? <span className="punto-acento" /> : <Icono nombre="check" tamaño={16} />}
        {pendientes === 0 ? "Sin aprobaciones" : pendientes === 1 ? "1 aprobación" : `${pendientes} aprobaciones`}
      </button>
      <button type="button" className="boton fantasma indicador gasto-indicador" onClick={() => ir("gastos")}
        title="Gasto del mes frente al tope · ver Gastos">
        <span className="gasto-cifras">
          <span><strong className="numero">{gasto ? usd(gasto.mes).replace(" USD", "") : "…"}</strong>
            <span className="muy-tenue"> / {gasto ? usd(gasto.tope) : "…"}</span></span>
          <Progreso valor={gasto?.mes ?? 0} max={gasto?.tope ?? 0} etiqueta="Gasto del mes frente al tope" />
        </span>
      </button>
      {estado?.parado
        ? <Boton variante="primario" icono="play" onClick={reanudar}>Reanudar</Boton>
        : <Boton variante="peligro" icono="parar" onClick={parar} title="Detiene al instante a todos los agentes y lo pendiente">Parar todo</Boton>}
      <BotonIcono icono="panelChat" etiqueta={chatAbierto ? "Ocultar chat" : "Mostrar chat"} onClick={alternarChat} aria-pressed={chatAbierto} />
    </header>
  );
}
