import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { buscarArchivo, buscarEjecutable, cola, duracionWav, ejecutarProceso } from "./proceso.js";
import type { Contexto, DefinicionConector, Deteccion, ResultadoUso } from "./tipos.js";

const CARPETAS_VOCES = ["C:\\Herramientas\\piper\\voces", "C:\\Herramientas\\piper"];
const esVozEspañol = (n: string) => /^es_[A-Z]{2}-.+\.onnx$/.test(n);

/**
 * Piper admite dos formas:
 * - «exe»: el piper.exe clásico (rhasspy/piper, archivado), texto por la entrada estándar.
 * - «python»: el paquete actual piper-tts (OHF-Voice/piper1-gpl), `python -m piper … -- texto`.
 */
async function localizar(config: Record<string, string>) {
  const exe = buscarEjecutable(["piper"], config.ruta || undefined);
  if (exe && !/python/i.test(basename(exe))) return { modo: "exe" as const, exe, args: [] as string[] };
  const python = buscarEjecutable(["python", "py"], config.python || undefined);
  if (python) {
    const r = await ejecutarProceso(python, ["-c", "import piper, sys; print(getattr(piper, '__version__', 'piper-tts'))"]).catch(() => null);
    if (r?.codigo === 0) return { modo: "python" as const, exe: python, args: ["-m", "piper"], version: r.stdout.trim() };
  }
  return null;
}

async function hablar(ctx: Contexto, det: Deteccion, texto: string, salida: string) {
  const exe = String(det.extra?.ejecutable);
  const modelo = String(det.extra?.modelo);
  const base = det.extra?.modo === "python" ? ["-m", "piper"] : [];
  const args = [...base, "-m", modelo, "-f", salida];
  const r = det.extra?.modo === "python"
    ? await ejecutarProceso(exe, [...args, "--", texto], { señal: ctx.señal, cwd: ctx.carpeta })
    : await ejecutarProceso(exe, args, { señal: ctx.señal, cwd: ctx.carpeta, entrada: texto });
  if (r.codigo !== 0 || !existsSync(salida)) throw new Error(`Piper falló: ${cola(r.stderr || r.stdout)}`);
  const seg = duracionWav(readFileSync(salida));
  if (!seg) throw new Error("Piper no produjo un WAV válido.");
  return seg;
}

export const piper: DefinicionConector = {
  clave: "piper",
  nombre: "Piper (voz local en español)",
  tipo: "voz",
  ordenes: ["generar_voz"],
  usoComercial: "por_verificar",
  notaLicencia: "El programa es libre (piper-tts es GPL-3). Cada voz tiene su propia licencia: revisa la ficha (MODEL_CARD) de la voz antes de usarla en videos publicados.",
  pesado: true,
  limiteMinutos: 10,
  limitePruebaMinutos: 2,
  camposConfig: [
    { clave: "modelo", etiqueta: "Archivo de voz (.onnx)", ayuda: "Vacío = la primera voz es_XX en C:\\Herramientas\\piper\\voces. Debe tener su .onnx.json al lado." },
    { clave: "ruta", etiqueta: "Ruta de piper.exe (opcional)", ayuda: "Solo si usas el piper.exe clásico. Vacío = usar el paquete de Python piper-tts." },
    { clave: "python", etiqueta: "Ruta de python.exe (opcional)", ayuda: "Vacío = el python del PATH." },
    { clave: "limite_minutos", etiqueta: "Límite de tiempo por orden (minutos)" },
  ],
  instrucciones: [
    "Instala el paquete: en PowerShell, python -m pip install piper-tts",
    "Aviso: tienes Python 3.14; si pip no encuentra una versión compatible, instala Python 3.12 y usa esa ruta en «Ruta de python.exe».",
    "Descarga una voz en español: python -m piper.download_voices es_ES-davefx-medium --data-dir C:\\Herramientas\\piper\\voces",
    "Otras voces: es_ES (carlfm, davefx, mls_10246, mls_9972, sharvard) y es_MX (ald, claude), en huggingface.co/rhasspy/piper-voices.",
    "Revisa la licencia en la ficha de la voz y pulsa Detectar de nuevo.",
  ],

  async detectar(config): Promise<Deteccion> {
    const loc = await localizar(config);
    const modelo = buscarArchivo(config.modelo || undefined, CARPETAS_VOCES, esVozEspañol);
    const falta: string[] = [];
    if (!loc) falta.push("el programa (piper-tts o piper.exe)");
    if (!modelo) falta.push(config.modelo ? `la voz ${config.modelo}` : "una voz en español (.onnx)");
    else if (!existsSync(`${modelo}.json`)) falta.push(`${basename(modelo)}.json junto a la voz`);
    if (falta.length) return { instalado: false, detalle: `Falta ${falta.join(" y ")}.`, extra: { modelo, ejecutable: loc?.exe ?? null } };
    return {
      instalado: true,
      version: loc!.modo === "python" ? `piper-tts ${loc!.version ?? ""}`.trim() : "piper.exe",
      detalle: `${loc!.modo === "python" ? "piper-tts (Python)" : "piper.exe"} con la voz ${basename(modelo!, ".onnx")}.`,
      extra: { modo: loc!.modo, ejecutable: loc!.exe, modelo: modelo!, carpetaModelo: dirname(modelo!) },
    };
  },

  async probar(ctx): Promise<ResultadoUso> {
    const det = await this.detectar(ctx.config, ctx.detectarOtro);
    if (!det.instalado) throw new Error(det.detalle);
    const salida = join(ctx.carpeta, `prueba-${Date.now()}.wav`);
    const seg = await hablar(ctx, det, "Hola. Esta es una prueba de voz de Starlighters Studios.", salida);
    return { resumen: `Voz de prueba generada: ${seg.toFixed(1)} s.`, archivos: [salida], datos: { segundos: seg } };
  },

  async ejecutar(orden, entrada, ctx) {
    if (orden !== "generar_voz") throw new Error(`Piper no sabe hacer «${orden}».`);
    const texto = String(entrada.texto ?? "").trim();
    if (!texto) throw new Error("Falta el texto.");
    const det = await this.detectar(ctx.config, ctx.detectarOtro);
    if (!det.instalado) throw new Error(det.detalle);
    const salida = join(ctx.carpeta, `voz-${Date.now()}.wav`);
    const seg = await hablar(ctx, det, texto, salida);
    return { resumen: `Voz generada: ${seg.toFixed(1)} s.`, archivos: [salida], datos: { segundos: seg } };
  },
};
