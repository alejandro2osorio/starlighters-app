/** Juego de iconos propio (trazo de 24×24), sin dependencias. Un nombre = un significado en toda la app. */
const TRAZOS = {
  inicio: "M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z",
  produccion: "M3 4h18v16H3zM7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4",
  bandeja: "M3 13h5l1.5 3h5l1.5-3h5M5 5h14l2 8v6H3v-6z",
  agentes: "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8",
  conectores: "M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4",
  conversaciones: "M4 5h16v10H9l-5 4z",
  canales: "M3 7h18v12H3zM8 3l4 4 4-4",
  nichos: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M15.5 8.5l-2 5-5 2 2-5z",
  informes: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  gastos: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6.5V8M12 16v1.5",
  ajustes: "M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4",
  plegar: "M3 4h18v16H3zM9 4v16M16 10l-2 2 2 2",
  desplegar: "M3 4h18v16H3zM9 4v16M14 10l2 2-2 2",
  chat: "M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z",
  panelChat: "M3 4h18v16H3zM15 4v16",
  buscar: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M21 21l-4.3-4.3",
  mas: "M12 5v14M5 12h14",
  cerrar: "M18 6 6 18M6 6l12 12",
  check: "M5 12l5 5L20 7",
  derecha: "M9 6l6 6-6 6",
  izquierda: "M15 6l-6 6 6 6",
  abajo: "M6 9l6 6 6-6",
  orden: "M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4",
  play: "M7 5v14l12-7z",
  pausa: "M8 5v14M16 5v14",
  parar: "M6 6h12v12H6z",
  recargar: "M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4",
  descargar: "M12 4v12M7 11l5 5 5-5M4 20h16",
  subir: "M12 16V4M7 9l5-5 5 5M4 20h16",
  papelera: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  archivar: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
  datos: "M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6",
  enviar: "M4 12 20 4l-6 16-3-7z",
  pregunta: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2-3 4M12 17v.5",
  ordenar: "M5 21V4h11l-2 4 2 4H5",
  alerta: "M12 3 2 20h20zM12 10v4M12 17v.5",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v5M12 8h.01",
  campana: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
  deshacer: "M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
  ojo: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  reloj: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2",
  archivo: "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6",
  carpeta: "M3 6h6l2 2h10v11H3z",
  llave: "M15 7a4 4 0 1 1-3.5 6L4 20.5V17h3v-3h3l1.5-1.5A4 4 0 0 1 15 7M16 9.5h.01",
  motor: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  escudo: "M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z",
  montaje: "M3 4h18v16H3zM7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4",
  voz: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5 11a7 7 0 0 0 14 0M12 18v3",
  subtitulos: "M3 5h18v14H3zM7 13h4M13 13h4M7 16h8",
  imagen: "M3 5h18v14H3zM8.5 8.5h.01M21 16l-5-5-8 8",
  video: "M3 6h13v12H3zM16 10l5-3v10l-5-3",
  web: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18",
  enlace: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  externo: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  copiar: "M8 8h12v12H8zM4 16V4h12",
  editar: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  usuario: "M20 21v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
  estrella: "M12 2l2.6 6.9L22 12l-7.4 3.1L12 22l-2.6-6.9L2 12l7.4-3.1z",
  rayo: "M13 2 4 14h7l-1 8 9-12h-7z",
} as const;

export type NombreIcono = keyof typeof TRAZOS;

export function Icono({ nombre, tamaño = 18, grosor = 1.8, className = "", relleno = false }: {
  nombre: NombreIcono; tamaño?: number; grosor?: number; className?: string; relleno?: boolean;
}) {
  return (
    <svg className={`icono ${className}`} width={tamaño} height={tamaño} viewBox="0 0 24 24" aria-hidden="true"
      fill={relleno ? "currentColor" : "none"} stroke={relleno ? "none" : "currentColor"}
      strokeWidth={grosor} strokeLinecap="round" strokeLinejoin="round">
      <path d={TRAZOS[nombre]} />
    </svg>
  );
}
