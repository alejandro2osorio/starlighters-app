import type { DefinicionConector, OrdenGenerica, TipoConector, UsoComercial } from "./tipos.js";

/**
 * Interfaz común de los conectores de imagen (lista para fases posteriores).
 * - generar_imagen: { prompt, ancho, alto, semilla? } → imagen PNG en la carpeta de salidas.
 * - buscar_imagen: { consulta, orientacion? } → imágenes con su licencia y su autor.
 */
export interface PeticionImagen { prompt: string; ancho: number; alto: number; semilla?: number }
export interface BusquedaImagen { consulta: string; orientacion?: "horizontal" | "vertical" | "cuadrada" }
export interface ImagenEncontrada { url: string; autor: string; licencia: string; fuente: string }

/** Conector vacío: aparece en la pantalla, siempre desactivado, y no ejecuta nada. */
function futuro(d: {
  clave: string; nombre: string; tipo: TipoConector; ordenes: OrdenGenerica[];
  usoComercial: UsoComercial; notaLicencia: string; pesado: boolean; motivo: string; instrucciones: string[];
}): DefinicionConector {
  return {
    ...d,
    futuro: true,
    limiteMinutos: 10,
    limitePruebaMinutos: 2,
    camposConfig: [],
    async detectar() { return { instalado: false, detalle: d.motivo }; },
    async probar() { throw new Error(`${d.nombre}: ${d.motivo}`); },
  };
}

export const sdLocal = futuro({
  clave: "sd15_local",
  nombre: "Stable Diffusion 1.5 local (imágenes)",
  tipo: "imagen",
  ordenes: ["generar_imagen"],
  usoComercial: "por_verificar",
  notaLicencia: "Licencia CreativeML OpenRAIL-M: permite uso comercial con restricciones de uso. Hay que revisarla antes de publicar.",
  pesado: true,
  motivo: "Opción futura. Aún no se descarga ningún modelo (unos 2 a 4 GB). Con una GTX 1650 de 4 GB y 8 GB de RAM funcionaría lento.",
  instrucciones: ["Se preparará en una fase posterior, con tu aprobación antes de descargar el modelo."],
});

export const bancoImagenes = futuro({
  clave: "banco_imagenes",
  nombre: "Bancos de imágenes libres (Pexels, Pixabay)",
  tipo: "imagen",
  ordenes: ["buscar_imagen"],
  usoComercial: "por_verificar",
  notaLicencia: "Las licencias de Pexels y Pixabay permiten uso comercial con condiciones; cada imagen guardará su autor y su licencia.",
  pesado: false,
  motivo: "Alternativa a Stable Diffusion. Se conectará más adelante; necesitará una clave gratuita del banco elegido.",
  instrucciones: ["Se conectará en una fase posterior. La clave se guardará en el Administrador de credenciales de Windows."],
});

export const vozNube = futuro({
  clave: "voz_nube",
  nombre: "Voz en la nube",
  tipo: "voz",
  ordenes: ["generar_voz"],
  usoComercial: "por_verificar",
  notaLicencia: "Depende del servicio que se elija.",
  pesado: false,
  motivo: "Conector vacío. Se configurará en una fase posterior.",
  instrucciones: ["Se configurará en una fase posterior."],
});

export const youtube = futuro({
  clave: "youtube",
  nombre: "YouTube (publicación)",
  tipo: "publicacion",
  ordenes: ["publicar"],
  usoComercial: "si",
  notaLicencia: "Publicar siempre exige aprobación del dueño. Se conectará por OAuth en la fase 2.",
  pesado: false,
  motivo: "Conector vacío. La conexión por OAuth llega en la fase 2.",
  instrucciones: ["Se conectará por OAuth en la fase 2."],
});
