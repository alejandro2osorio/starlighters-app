import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icono, type NombreIcono } from "./iconos";

/* ------------------------------------------------------------------ */
/* Tonos: un solo acento; rojo solo para peligro.                      */
/* ------------------------------------------------------------------ */
export type Tono = "acento" | "neutro" | "peligro" | "apagado";

/** Traducción única de cualquier estado del servidor a un tono visual. */
export function tonoDeEstado(estado: string | null | undefined): Tono {
  switch (estado) {
    case "trabajando": case "en_curso": case "esperando": case "esperando_aprobacion": case "pendiente":
    case "reanudada": case "devuelta": case "pausada": case "pausado": case "en_espera": case "borrador":
      return "acento";
    case "sin_herramienta": case "bloqueada": case "cancelada": case "cancelado": case "detenido":
    case "error": case "tiempo_agotado": case "descartada":
      return "peligro";
    case "desactivado": case "inactivo": case "futuro":
      return "apagado";
    default:
      return "neutro";
  }
}

/* ------------------------------------------------------------------ */
/* Botones                                                             */
/* ------------------------------------------------------------------ */
type Variante = "primario" | "secundario" | "fantasma" | "peligro" | "peligro-lleno";

export function Boton({ variante = "secundario", icono, pequeño, cargando, children, className = "", ...resto }: {
  variante?: Variante; icono?: NombreIcono; pequeño?: boolean; cargando?: boolean; children?: ReactNode;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...resto} disabled={resto.disabled || cargando}
      className={`boton ${variante} ${pequeño ? "pequeño" : ""} ${className}`}>
      {cargando ? <Icono nombre="recargar" tamaño={pequeño ? 14 : 16} className="girando" />
        : icono && <Icono nombre={icono} tamaño={pequeño ? 14 : 16} grosor={2} />}
      {children}
    </button>
  );
}

/** Botón de solo icono: siempre con etiqueta accesible (también como título). */
export function BotonIcono({ icono, etiqueta, pequeño, className = "", ...resto }: {
  icono: NombreIcono; etiqueta: string; pequeño?: boolean;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={etiqueta} title={etiqueta} {...resto}
      className={`boton solo-icono ${pequeño ? "pequeño" : ""} ${className}`}>
      <Icono nombre={icono} tamaño={pequeño ? 16 : 18} />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Etiquetas, estados, contadores, avatar                              */
/* ------------------------------------------------------------------ */
export function Etiqueta({ tono = "neutro", children }: { tono?: Tono; children: ReactNode }) {
  return <span className={`etiqueta tono-${tono}`}>{children}</span>;
}

/** Punto de color + texto. `activo` hace latir el punto (alguien está trabajando). */
export function Estado({ tono = "neutro", activo, children }: { tono?: Tono; activo?: boolean; children: ReactNode }) {
  return <span className={`estado tono-${tono} ${activo ? "activo" : ""}`}><span className="punto-estado" />{children}</span>;
}

export function Contador({ n, etiqueta }: { n: number; etiqueta?: string }) {
  if (!n) return null;
  return <span className="contador" aria-label={etiqueta ? `${n} ${etiqueta}` : undefined}>{n > 99 ? "99+" : n}</span>;
}

const FONDOS_AVATAR = ["#3a2f6b", "#2c3d5c", "#3d2f4f", "#2f4a48", "#4a3a2c", "#41304a", "#2e3a52", "#3f3550", "#33414a"];
export const iniciales = (nombre: string) => nombre.split(/\s+/).filter((p) => /^\p{L}/u.test(p)).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
export function Avatar({ nombre, tamaño = 36 }: { nombre: string; tamaño?: number }) {
  let h = 0;
  for (const c of nombre) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span className="avatar" aria-hidden="true"
      style={{ width: tamaño, height: tamaño, fontSize: Math.round(tamaño * 0.36), background: FONDOS_AVATAR[h % FONDOS_AVATAR.length] }}>
      {iniciales(nombre)}
    </span>
  );
}

export function IconoCaja({ icono, tono = "neutro" }: { icono: NombreIcono; tono?: Tono }) {
  return <span className={`icono-caja tono-${tono}`}><Icono nombre={icono} /></span>;
}

/* ------------------------------------------------------------------ */
/* Interruptor, chips, segmentado                                      */
/* ------------------------------------------------------------------ */
export function Interruptor({ activo, onChange, etiqueta, disabled }: {
  activo: boolean; onChange: (v: boolean) => void; etiqueta: string; disabled?: boolean;
}) {
  return (
    <button type="button" role="switch" aria-checked={activo} aria-label={etiqueta} title={etiqueta} disabled={disabled}
      className={`interruptor ${activo ? "encendido" : ""}`} onClick={() => onChange(!activo)}>
      <span />
    </button>
  );
}

export type Opcion<K extends string> = { valor: K; texto: string; n?: number };

/** Filtros rápidos de una lista. */
export function Chips<K extends string>({ opciones, valor, onChange, etiqueta }: {
  opciones: Opcion<K>[]; valor: K; onChange: (v: K) => void; etiqueta: string;
}) {
  return (
    <div className="chips" role="radiogroup" aria-label={etiqueta}>
      {opciones.map((o) => (
        <button key={o.valor} type="button" role="radio" aria-checked={valor === o.valor}
          className={`chip ${valor === o.valor ? "activo" : ""}`} onClick={() => onChange(o.valor)}>
          {o.texto}{o.n !== undefined && <span className="n">{o.n}</span>}
        </button>
      ))}
    </div>
  );
}

/** Pestañas de una misma pantalla. */
export function Segmentado<K extends string>({ opciones, valor, onChange, etiqueta }: {
  opciones: Opcion<K>[]; valor: K; onChange: (v: K) => void; etiqueta: string;
}) {
  return (
    <div className="segmentado" role="tablist" aria-label={etiqueta}>
      {opciones.map((o) => (
        <button key={o.valor} type="button" role="tab" aria-selected={valor === o.valor}
          className={valor === o.valor ? "activo" : ""} onClick={() => onChange(o.valor)}>
          {o.texto}{!!o.n && <Contador n={o.n} />}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Buscar y ordenar listas                                             */
/* ------------------------------------------------------------------ */
export function Buscador({ valor, onChange, placeholder = "Buscar", etiqueta }: {
  valor: string; onChange: (v: string) => void; placeholder?: string; etiqueta?: string;
}) {
  return (
    <div className="buscador">
      <Icono nombre="buscar" tamaño={16} />
      <input type="search" value={valor} placeholder={placeholder} aria-label={etiqueta ?? placeholder}
        onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && valor) { e.stopPropagation(); onChange(""); } }} />
    </div>
  );
}

export function Orden<K extends string>({ opciones, valor, onChange }: { opciones: Opcion<K>[]; valor: K; onChange: (v: K) => void }) {
  return (
    <label className="orden">
      <Icono nombre="orden" tamaño={14} />
      <span className="oculto-visual">Ordenar por</span>
      <select value={valor} onChange={(e) => onChange(e.target.value as K)}>
        {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
      </select>
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Estructura de pantalla                                              */
/* ------------------------------------------------------------------ */
export function Encabezado({ titulo, descripcion, children }: { titulo: string; descripcion?: string; children?: ReactNode }) {
  return (
    <div className="encabezado">
      <div className="titulos"><h1>{titulo}</h1>{descripcion && <p>{descripcion}</p>}</div>
      {children}
    </div>
  );
}

export function Seccion({ titulo, n, acciones, children }: { titulo: string; n?: number; acciones?: ReactNode; children: ReactNode }) {
  return (
    <section className="seccion">
      <div className="cabeza"><h2>{titulo}{n !== undefined && ` · ${n}`}</h2><span className="espacio" />{acciones}</div>
      {children}
    </section>
  );
}

/** Elemento de lista clicable que abre su detalle. */
export function FilaLista({ inicio, titulo, sub, lado, seleccionada, sinLeer, onClick, flecha = true }: {
  inicio?: ReactNode; titulo: ReactNode; sub?: ReactNode; lado?: ReactNode;
  seleccionada?: boolean; sinLeer?: boolean; onClick?: () => void; flecha?: boolean;
}) {
  return (
    <button type="button" className={`fila-lista ${seleccionada ? "seleccionada" : ""} ${sinLeer ? "sin-leer" : ""}`}
      onClick={onClick} aria-current={seleccionada || undefined}>
      {inicio}
      <span className="cuerpo"><span className="titulo">{titulo}</span>{sub && <span className="sub">{sub}</span>}</span>
      {lado && <span className="lado">{lado}</span>}
      {flecha && <Icono nombre="derecha" tamaño={16} className="flecha" />}
    </button>
  );
}

/** Barra de gasto frente al tope; en rojo desde el 80 %. */
export function Progreso({ valor, max, etiqueta }: { valor: number; max: number; etiqueta: string }) {
  const p = max > 0 ? Math.min(1, valor / max) : 0;
  return (
    <div className={`progreso ${p >= 0.8 ? "alto" : ""}`} role="progressbar" aria-label={etiqueta}
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={Number(valor.toFixed(2))}>
      <span style={{ width: `${Math.max(p * 100, valor > 0 ? 2 : 0)}%` }} />
    </div>
  );
}

export function Campo({ etiqueta, ayuda, error, children }: { etiqueta: string; ayuda?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <label className="campo">
      <span className="rotulo">{etiqueta}</span>
      {children}
      {error ? <span className="ayuda error">{error}</span> : ayuda && <span className="ayuda">{ayuda}</span>}
    </label>
  );
}

export function DetallesTecnicos({ children, titulo = "Detalles técnicos" }: { children: ReactNode; titulo?: string }) {
  return (
    <details className="detalles-tecnicos">
      <summary><Icono nombre="derecha" tamaño={14} />{titulo}</summary>
      <div className="contenido-detalles">{children}</div>
    </details>
  );
}

/* ------------------------------------------------------------------ */
/* Estados de carga, vacío y error: siempre dicen qué hacer después.   */
/* ------------------------------------------------------------------ */
export function Cargando({ filas = 3 }: { filas?: number }) {
  return (
    <div className="apilado" aria-busy="true" aria-label="Cargando">
      {Array.from({ length: filas }, (_, i) => <div key={i} className="esqueleto" />)}
    </div>
  );
}

export function Vacio({ icono = "info", titulo, texto, children }: { icono?: NombreIcono; titulo: string; texto?: ReactNode; children?: ReactNode }) {
  return (
    <div className="estado-vista">
      <div className="icono-grande"><Icono nombre={icono} tamaño={22} /></div>
      <h3>{titulo}</h3>
      {texto && <p>{texto}</p>}
      {children && <div className="acciones">{children}</div>}
    </div>
  );
}

export function ErrorVista({ mensaje, reintentar }: { mensaje: string; reintentar?: () => void }) {
  return (
    <div className="estado-vista error" role="alert">
      <div className="icono-grande"><Icono nombre="alerta" tamaño={22} /></div>
      <h3>No se pudo cargar</h3>
      <p>{mensaje.replace(/\.$/, "")}.{reintentar ? " Vuelve a intentarlo en un momento." : ""}</p>
      {reintentar && <div className="acciones"><Boton icono="recargar" onClick={reintentar}>Reintentar</Boton></div>}
    </div>
  );
}

/** Error en línea (por ejemplo, al guardar un formulario). */
export function MensajeError({ children, cerrar }: { children: ReactNode; cerrar?: () => void }) {
  if (!children) return null;
  return (
    <div className="mensaje-error" role="alert">
      <Icono nombre="alerta" tamaño={16} /><span className="texto-error">{children}</span>
      {cerrar && <BotonIcono icono="cerrar" etiqueta="Cerrar" pequeño onClick={cerrar} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panel de detalle a la derecha (no saca de la lista)                 */
/* ------------------------------------------------------------------ */
export function Panel({ tipo, onCerrar, pie, children }: { tipo: string; onCerrar: () => void; pie?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const id = useId();
  const cerrar = useRef(onCerrar);
  cerrar.current = onCerrar;
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("[data-cerrar]")?.focus();
    // Esc cierra el panel desde cualquier sitio, salvo con un diálogo abierto o mientras se escribe algo.
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".velo")) return;
      const f = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
      if (f && (f.tagName === "TEXTAREA" || f.tagName === "INPUT") && f.value) return;
      cerrar.current();
    };
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("keydown", tecla);
      if (anterior && document.contains(anterior)) anterior.focus();
    };
  }, []);
  const capa = document.getElementById("capa-panel");
  const panel = (
    <aside ref={ref} className="panel-detalle" aria-labelledby={id} role="complementary">
      <div className="cabeza">
        <span className="tipo" id={id}>{tipo}</span>
        <BotonIcono icono="cerrar" etiqueta="Cerrar detalle (Esc)" onClick={onCerrar} data-cerrar="" />
      </div>
      <div className="cuerpo">{children}</div>
      {pie && <div className="pie">{pie}</div>}
    </aside>
  );
  return capa ? createPortal(panel, capa) : panel;
}

export function Dato({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return <div className="dato"><div className="rotulo">{rotulo}</div><div className="valor">{children}</div></div>;
}
