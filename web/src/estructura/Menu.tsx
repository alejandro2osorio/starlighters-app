import { Contador } from "../ui/componentes";
import { Icono } from "../ui/iconos";
import { GRUPOS, useApp } from "./base";

/** Menú izquierdo agrupado; se pliega a iconos y lo recuerda. */
export function Menu({ plegado, alternar }: { plegado: boolean; alternar: () => void }) {
  const { ruta, ir, estado } = useApp();
  const numeros: Partial<Record<string, number>> = { bandeja: estado?.bandeja_sin_leer ?? 0 };
  return (
    <nav className={`menu ${plegado ? "plegado" : ""}`} aria-label="Menú principal">
      <div className="marca">
        <span className="logo"><Icono nombre="estrella" tamaño={16} relleno /></span>
        <span className="texto-menu">Starlighters</span>
      </div>
      {GRUPOS.map((g) => (
        <div key={g.nombre} className="grupo" role="group" aria-label={g.nombre}>
          <div className="grupo-titulo">{g.nombre}</div>
          {g.pantallas.map((p) => {
            const activa = ruta.pantalla === p.clave;
            const n = numeros[p.clave] ?? 0;
            return (
              <button key={p.clave} type="button" className={`opcion ${activa ? "activa" : ""} ${p.pronto ? "pronto" : ""}`}
                aria-current={activa ? "page" : undefined} title={p.pronto ? `${p.nombre} · Pronto` : p.nombre}
                onClick={() => ir(p.clave)}>
                <Icono nombre={p.icono} />
                <span className="texto-menu">{p.nombre}</span>
                {p.pronto && <span className="pronto-etq">Pronto</span>}
                {!!n && <Contador n={n} etiqueta="sin leer" />}
              </button>
            );
          })}
        </div>
      ))}
      <span className="espacio" />
      <button type="button" className="opcion" onClick={alternar} title={plegado ? "Expandir menú" : "Plegar menú"}
        aria-label={plegado ? "Expandir menú" : "Plegar menú"} aria-expanded={!plegado}>
        <Icono nombre={plegado ? "desplegar" : "plegar"} />
        <span className="texto-menu">Plegar menú</span>
      </button>
    </nav>
  );
}
