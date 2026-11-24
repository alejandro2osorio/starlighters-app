import { statSync } from "node:fs";
import { join } from "node:path";
import { buscarEjecutable, cola, dentroDe, ejecutarProceso } from "./proceso.js";
import type { Contexto, DefinicionConector, Deteccion, ResultadoUso } from "./tipos.js";

/** Codificadores de video en orden de preferencia: GPU (NVENC) y luego CPU. */
function codificadores(det: Deteccion, preferencia: string): string[] {
  const cpu = det.extra?.libx264 ? ["libx264"] : ["mpeg4"];
  if (preferencia === "cpu" || !det.extra?.nvenc) return cpu;
  return ["h264_nvenc", ...cpu];
}

const opcionesDe = (enc: string) =>
  enc === "h264_nvenc" ? ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "23"]
  : enc === "libx264" ? ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-threads", "4"]
  : ["-c:v", "mpeg4", "-q:v", "4", "-threads", "4"];

/**
 * Lanza FFmpeg probando primero NVENC; si la GPU falla (sin memoria, controlador viejo),
 * repite en CPU. Devuelve el codificador que funcionó.
 */
async function codificar(ctx: Contexto, det: Deteccion, entradas: string[], salida: string, extra: string[] = []) {
  const exe = String(det.extra?.ruta);
  const intentos = codificadores(det, ctx.config.codificador ?? "auto");
  let ultimo = "";
  for (const enc of intentos) {
    const r = await ejecutarProceso(exe, [
      "-hide_banner", "-loglevel", "error", "-y", ...entradas, ...opcionesDe(enc),
      "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", ...extra, salida,
    ], { señal: ctx.señal, cwd: ctx.carpeta });
    if (r.codigo === 0) return { codificador: enc, avisoGpu: enc !== intentos[0] ? ultimo : undefined };
    ultimo = cola(r.stderr);
  }
  throw new Error(`FFmpeg falló: ${ultimo}`);
}

const nombreCodificador = (enc: string) =>
  enc === "h264_nvenc" ? "GPU NVIDIA (NVENC)" : enc === "libx264" ? "CPU (libx264)" : "CPU (mpeg4)";

function resultado(ruta: string, cod: { codificador: string; avisoGpu?: string }, que: string): ResultadoUso {
  const kb = Math.round(statSync(ruta).size / 1024);
  return {
    resumen: `${que} con ${nombreCodificador(cod.codificador)} (${kb} KB).${cod.avisoGpu ? " NVENC falló y se usó la CPU." : ""}`,
    archivos: [ruta],
    datos: { codificador: cod.codificador, kb, avisoGpu: cod.avisoGpu },
  };
}

export const ffmpeg: DefinicionConector = {
  clave: "ffmpeg",
  nombre: "FFmpeg (montaje y render)",
  tipo: "montaje",
  ordenes: ["montar_video"],
  usoComercial: "si",
  notaLicencia: "FFmpeg es software libre (LGPL/GPL); lo que produce se puede usar comercialmente.",
  pesado: true,
  limiteMinutos: 20,
  limitePruebaMinutos: 2,
  camposConfig: [
    { clave: "ruta", etiqueta: "Ruta de ffmpeg.exe", ayuda: "Vacío = buscarlo automáticamente (PATH, winget, C:\\Herramientas\\ffmpeg)." },
    { clave: "codificador", etiqueta: "Codificador", ayuda: "auto (NVENC si funciona, si no CPU) o cpu." },
    { clave: "limite_minutos", etiqueta: "Límite de tiempo por orden (minutos)" },
  ],
  instrucciones: [
    "Abre PowerShell y ejecuta: winget install ffmpeg",
    "Es la compilación «full» de gyan.dev: incluye NVENC y el filtro Whisper.",
    "Cierra y vuelve a abrir la app (o pulsa Detectar de nuevo).",
    "Alternativa manual: descarga ffmpeg-release-essentials.zip de gyan.dev, descomprímelo en C:\\Herramientas\\ffmpeg y pon aquí la ruta de bin\\ffmpeg.exe.",
  ],

  async detectar(config) {
    const ruta = buscarEjecutable(["ffmpeg"], config.ruta || undefined);
    if (!ruta) return { instalado: false, detalle: config.ruta ? `No existe ${config.ruta}` : "No se encontró ffmpeg.exe." };
    const v = await ejecutarProceso(ruta, ["-hide_banner", "-version"]);
    if (v.codigo !== 0) return { instalado: false, detalle: `ffmpeg no arranca: ${cola(v.stderr)}` };
    const [enc, fil] = await Promise.all([
      ejecutarProceso(ruta, ["-hide_banner", "-encoders"]),
      ejecutarProceso(ruta, ["-hide_banner", "-filters"]),
    ]);
    const version = v.stdout.split(/\r?\n/)[0].replace(/^ffmpeg version\s+/, "").split(" ")[0];
    const nvenc = /\bh264_nvenc\b/.test(enc.stdout);
    return {
      instalado: true, version,
      detalle: `ffmpeg ${version}. ${nvenc ? "NVENC disponible (se confirma en la prueba)." : "Sin NVENC: se usará la CPU."}`,
      extra: {
        ruta, nvenc, libx264: /\blibx264\b/.test(enc.stdout),
        filtroWhisper: /^\s*\S*\s+whisper\s/m.test(fil.stdout),
        ffprobe: buscarEjecutable(["ffprobe"], join(ruta, "..", "ffprobe.exe")) ?? null,
      },
    };
  },

  async probar(ctx) {
    const det = await this.detectar(ctx.config, ctx.detectarOtro);
    if (!det.instalado) throw new Error(det.detalle);
    const salida = join(ctx.carpeta, `prueba-${Date.now()}.mp4`);
    const cod = await codificar(ctx, det, [
      "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=3",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
    ], salida, ["-shortest"]);
    return resultado(salida, cod, "Clip de prueba de 3 s, 1280×720, renderizado");
  },

  /** montar_video: una imagen fija y un audio → MP4. Entradas y salida dentro de la carpeta de salidas. */
  async ejecutar(orden, entrada, ctx) {
    if (orden !== "montar_video") throw new Error(`FFmpeg no sabe hacer «${orden}».`);
    const det = await this.detectar(ctx.config, ctx.detectarOtro);
    if (!det.instalado) throw new Error(det.detalle);
    const base = String(entrada.base ?? ctx.carpeta);
    const imagen = dentroDe(base, String(entrada.imagen ?? ""));
    const audio = dentroDe(base, String(entrada.audio ?? ""));
    const salida = join(ctx.carpeta, `montaje-${Date.now()}.mp4`);
    const cod = await codificar(ctx, det, ["-loop", "1", "-i", imagen, "-i", audio], salida, ["-shortest", "-r", "30"]);
    return resultado(salida, cod, "Video montado");
  },
};
