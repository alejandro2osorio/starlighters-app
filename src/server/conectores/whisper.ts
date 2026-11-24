import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative } from "node:path";
import { buscarArchivo, buscarEjecutable, cola, dentroDe, ejecutarProceso, wavSilencio } from "./proceso.js";
import type { Contexto, DefinicionConector, Deteccion, ResultadoUso } from "./tipos.js";

const CARPETAS_MODELOS = ["C:\\Herramientas\\whisper", "C:\\Herramientas\\whisper\\models"];
const esModelo = (n: string) => /^ggml-.+\.bin$/.test(n) && !n.includes("silero");

/**
 * Dos formas de transcribir, en este orden:
 * 1. whisper-cli.exe de whisper.cpp.
 * 2. El filtro «whisper» de FFmpeg (incluido en la compilación full de gyan.dev), que usa el mismo modelo.
 */
async function transcribir(ctx: Contexto, det: Deteccion, audio: string, base: string): Promise<string> {
  const modelo = String(det.extra?.modelo);
  const hilos = ctx.config.hilos || "4";
  const idioma = ctx.config.idioma || "es";
  const ffmpeg = det.extra?.ffmpeg ? String(det.extra.ffmpeg) : null;
  const srt = `${base}.srt`;

  if (det.extra?.motor === "whisper-cli") {
    // whisper-cli pide WAV de 16 kHz mono; si hay FFmpeg se convierte antes.
    let entrada = audio;
    let temporal: string | null = null;
    if (ffmpeg) {
      temporal = `${base}-16k.wav`;
      const c = await ejecutarProceso(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", audio, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", temporal], { señal: ctx.señal });
      if (c.codigo !== 0) throw new Error(`No se pudo convertir el audio: ${cola(c.stderr)}`);
      entrada = temporal;
    }
    try {
      const r = await ejecutarProceso(String(det.extra.ejecutable), ["-m", modelo, "-f", entrada, "-l", idioma, "-t", hilos, "-osrt", "-of", base], { señal: ctx.señal, cwd: ctx.carpeta });
      if (r.codigo !== 0) throw new Error(`whisper-cli falló: ${cola(r.stderr)}`);
    } finally {
      if (temporal && existsSync(temporal)) unlinkSync(temporal);
    }
  } else {
    // Filtro de FFmpeg: rutas relativas a la carpeta de trabajo para no escapar «C:».
    const rel = (p: string) => {
      const r = relative(ctx.carpeta, p);
      return isAbsolute(r) ? p.replace(/\\/g, "/").replace(/:/g, "\\\\:") : r.replace(/\\/g, "/");
    };
    const filtro = `whisper=model=${rel(modelo)}:language=${idioma}:queue=10:destination=${rel(srt)}:format=srt`;
    const r = await ejecutarProceso(ffmpeg!, ["-hide_banner", "-loglevel", "error", "-y", "-i", audio, "-af", filtro, "-f", "null", "-"], { señal: ctx.señal, cwd: ctx.carpeta });
    if (r.codigo !== 0) throw new Error(`El filtro whisper de FFmpeg falló: ${cola(r.stderr)}`);
  }
  if (!existsSync(srt)) {
    // Sin voz no hay segmentos; algunas versiones no crean el archivo.
    writeFileSync(srt, "");
  } else {
    // El filtro de FFmpeg numera desde 0; el estándar SRT empieza en 1.
    writeFileSync(srt, renumerarSrt(readFileSync(srt, "utf8")));
  }
  return srt;
}

/** Numera los bloques 1, 2, 3… (quita la numeración que traiga) y normaliza a CRLF. */
export function renumerarSrt(texto: string): string {
  const bloquesSrt = texto.replace(/^﻿/, "").split(/\r?\n\s*\r?\n/).map((b) => b.trim()).filter(Boolean);
  return bloquesSrt
    .map((b, i) => {
      const lineas = b.split(/\r?\n/);
      if (/^\d+$/.test(lineas[0].trim()) && lineas[1]?.includes("-->")) lineas.shift();
      return [String(i + 1), ...lineas].join("\r\n");
    })
    .join("\r\n\r\n") + (bloquesSrt.length ? "\r\n" : "");
}

const bloques = (srt: string) => readFileSync(srt, "utf8").split(/\r?\n\r?\n/).filter((b) => b.trim()).length;

export const whisper: DefinicionConector = {
  clave: "whisper",
  nombre: "Whisper (subtítulos)",
  tipo: "subtitulos",
  ordenes: ["generar_subtitulos"],
  usoComercial: "si",
  notaLicencia: "whisper.cpp y los modelos de Whisper tienen licencia MIT.",
  pesado: true,
  limiteMinutos: 30,
  limitePruebaMinutos: 5,
  camposConfig: [
    { clave: "modelo", etiqueta: "Modelo (ggml-*.bin)", ayuda: "Vacío = el primero en C:\\Herramientas\\whisper. Con 8 GB de RAM: ggml-base.bin (142 MB) o ggml-small.bin (466 MB)." },
    { clave: "ruta", etiqueta: "Ruta de whisper-cli.exe (opcional)", ayuda: "Vacío = buscarlo; si no está, se usa el filtro whisper de FFmpeg." },
    { clave: "idioma", etiqueta: "Idioma", ayuda: "es por defecto." },
    { clave: "hilos", etiqueta: "Hilos de CPU", ayuda: "4 por defecto." },
    { clave: "limite_minutos", etiqueta: "Límite de tiempo por orden (minutos)" },
  ],
  instrucciones: [
    "Opción sencilla: instala FFmpeg con winget install ffmpeg (trae el filtro Whisper) y solo descarga el modelo.",
    "Modelo: descarga ggml-base.bin (142 MB) desde huggingface.co/ggerganov/whisper.cpp y guárdalo en C:\\Herramientas\\whisper.",
    "Opción whisper.cpp: en github.com/ggml-org/whisper.cpp/releases (última: v1.9.5) descarga el zip de Windows x64 y descomprímelo en C:\\Herramientas\\whisper; el programa es whisper-cli.exe.",
    "Pulsa Detectar de nuevo.",
  ],

  async detectar(config, otro): Promise<Deteccion> {
    const modelo = buscarArchivo(config.modelo || undefined, CARPETAS_MODELOS, esModelo);
    const cli = buscarEjecutable(["whisper-cli"], config.ruta || undefined);
    const ff = await otro("ffmpeg");
    const ffmpegRuta = ff.instalado ? String(ff.extra?.ruta) : null;
    const motor = cli ? "whisper-cli" : ff.extra?.filtroWhisper ? "ffmpeg" : null;
    const falta: string[] = [];
    if (!motor) falta.push(config.ruta ? `whisper-cli en ${config.ruta}` : "whisper-cli.exe o FFmpeg con filtro whisper");
    if (!modelo) falta.push(config.modelo ? `el modelo ${config.modelo}` : "un modelo ggml-*.bin");
    if (falta.length) return { instalado: false, detalle: `Falta ${falta.join(" y ")}.`, extra: { modelo, ffmpeg: ffmpegRuta } };
    return {
      instalado: true,
      version: motor === "whisper-cli" ? "whisper.cpp" : "FFmpeg (filtro whisper)",
      detalle: `${motor === "whisper-cli" ? "whisper-cli.exe" : "filtro whisper de FFmpeg"} con ${basename(modelo!)}.${motor === "whisper-cli" && !ffmpegRuta ? " Sin FFmpeg solo acepta WAV de 16 kHz." : ""}`,
      extra: { motor, ejecutable: cli, modelo: modelo!, ffmpeg: ffmpegRuta },
    };
  },

  async probar(ctx): Promise<ResultadoUso> {
    const det = await this.detectar(ctx.config, ctx.detectarOtro);
    if (!det.instalado) throw new Error(det.detalle);
    // Si Piper está instalado se transcribe una frase real; si no, 3 s de silencio (solo comprueba que funciona).
    const marca = Date.now();
    let audio = join(ctx.carpeta, `prueba-${marca}.wav`);
    let conVoz = false;
    const piper = ctx.estaActivo("piper") ? await ctx.detectarOtro("piper") : null;
    if (piper?.instalado) {
      const { piper: defPiper } = await import("./piper.js");
      const r = await defPiper.ejecutar!("generar_voz", { texto: "Hola, esta es una prueba de subtítulos." }, { ...ctx, config: ctx.configDe("piper") });
      audio = r.archivos[0];
      conVoz = true;
    } else {
      writeFileSync(audio, wavSilencio(3));
    }
    const srt = await transcribir(ctx, det, audio, join(ctx.carpeta, `prueba-${marca}`));
    const n = bloques(srt);
    return {
      resumen: conVoz
        ? `Subtítulos de prueba: ${n} bloque(s). Texto: «${readFileSync(srt, "utf8").split(/\r?\n/).filter((l) => l && !/^\d+$/.test(l) && !l.includes("-->")).join(" ").slice(0, 120)}»`
        : "Whisper funciona (prueba con 3 s de silencio, sin texto que transcribir; activa Piper para una prueba con voz).",
      archivos: [audio, srt],
      datos: { bloques: n, conVoz },
    };
  },

  async ejecutar(orden, entrada, ctx) {
    if (orden !== "generar_subtitulos") throw new Error(`Whisper no sabe hacer «${orden}».`);
    const det = await this.detectar(ctx.config, ctx.detectarOtro);
    if (!det.instalado) throw new Error(det.detalle);
    const audio = dentroDe(String(entrada.base ?? ctx.carpeta), String(entrada.audio ?? ""));
    const srt = await transcribir(ctx, det, audio, join(ctx.carpeta, `subtitulos-${Date.now()}`));
    return { resumen: `Subtítulos generados: ${bloques(srt)} bloque(s).`, archivos: [srt] };
  },
};
