import { spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { constants, setPriority } from "node:os";
import { delimiter, join, relative, resolve, isAbsolute } from "node:path";

export class ErrorCancelado extends Error {
  constructor(readonly motivo: "cancelada" | "tiempo_agotado") {
    super(motivo === "cancelada" ? "Cancelada por el dueño." : "Se agotó el tiempo límite.");
  }
}

export interface SalidaProceso { codigo: number | null; stdout: string; stderr: string }

const MAX_SALIDA = 512 * 1024;

/**
 * Ejecuta un programa sin shell, con prioridad baja para no bloquear el PC.
 * Si la señal se aborta, mata el proceso.
 */
export function ejecutarProceso(
  exe: string, args: string[],
  op: { señal?: AbortSignal; cwd?: string; entrada?: string } = {},
): Promise<SalidaProceso> {
  return new Promise((ok, mal) => {
    if (op.señal?.aborted) return mal(motivoDe(op.señal));
    const hijo = spawn(exe, args, { cwd: op.cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    try { if (hijo.pid) setPriority(hijo.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* sin permiso: sigue */ }
    let stdout = "", stderr = "";
    hijo.stdout.on("data", (d: Buffer) => { if (stdout.length < MAX_SALIDA) stdout += d.toString("utf8"); });
    hijo.stderr.on("data", (d: Buffer) => { if (stderr.length < MAX_SALIDA) stderr += d.toString("utf8"); });
    const alAbortar = () => hijo.kill();
    op.señal?.addEventListener("abort", alAbortar, { once: true });
    hijo.on("error", (e) => { op.señal?.removeEventListener("abort", alAbortar); mal(e); });
    hijo.on("close", (codigo) => {
      op.señal?.removeEventListener("abort", alAbortar);
      if (op.señal?.aborted) return mal(motivoDe(op.señal));
      ok({ codigo, stdout, stderr });
    });
    hijo.stdin.on("error", () => { /* el programa cerró la entrada */ });
    if (op.entrada !== undefined) hijo.stdin.end(op.entrada, "utf8");
    else hijo.stdin.end();
  });
}

function motivoDe(s: AbortSignal) {
  return s.reason instanceof ErrorCancelado ? s.reason : new ErrorCancelado("cancelada");
}

/** Últimas líneas de un texto, para mensajes de error cortos. */
export function cola(texto: string, lineas = 4) {
  return texto.trim().split(/\r?\n/).slice(-lineas).join(" | ").slice(0, 600);
}

/** Carpetas donde se buscan programas además del PATH. */
function carpetasExtra(nombre: string): string[] {
  const local = process.env.LOCALAPPDATA ?? "";
  const r = [
    join(local, "Microsoft", "WinGet", "Links"),
    join("C:\\Herramientas", nombre), join("C:\\Herramientas", nombre, "bin"),
  ];
  // Paquetes de winget (p. ej. Gyan.FFmpeg_…\ffmpeg-9.1-full_build\bin).
  const paquetes = join(local, "Microsoft", "WinGet", "Packages");
  if (existsSync(paquetes)) {
    for (const p of leer(paquetes).filter((d) => d.toLowerCase().includes(nombre.toLowerCase()))) {
      const base = join(paquetes, p);
      r.push(base);
      for (const sub of leer(base)) r.push(join(base, sub, "bin"), join(base, sub));
    }
  }
  return r;
}

const leer = (d: string) => { try { return readdirSync(d); } catch { return []; } };
const esArchivo = (p: string) => { try { return statSync(p).isFile(); } catch { return false; } };

/** Busca un ejecutable: ruta configurada, luego PATH, luego carpetas habituales. */
export function buscarEjecutable(nombres: string[], configurada?: string): string | null {
  if (configurada) return esArchivo(configurada) ? resolve(configurada) : null;
  const dirs = [...(process.env.PATH ?? "").split(delimiter).filter(Boolean), ...nombres.flatMap(carpetasExtra)];
  for (const dir of dirs) {
    for (const n of nombres) {
      for (const cand of [n, `${n}.exe`]) {
        const p = join(dir, cand);
        if (esArchivo(p)) return p;
      }
    }
  }
  return null;
}

/** Busca un archivo de modelo: ruta configurada o el primero que cumpla el filtro en las carpetas dadas. */
export function buscarArchivo(configurada: string | undefined, carpetas: string[], filtro: (nombre: string) => boolean): string | null {
  if (configurada) return esArchivo(configurada) ? resolve(configurada) : null;
  for (const c of carpetas) {
    const f = leer(c).sort().find(filtro);
    if (f && esArchivo(join(c, f))) return join(c, f);
  }
  return null;
}

/** Comprueba que una ruta queda dentro de la carpeta de salidas; si no, lanza error. */
export function dentroDe(base: string, ruta: string): string {
  const abs = resolve(base, ruta);
  const rel = relative(resolve(base), abs);
  if (rel.startsWith("..") || isAbsolute(rel)) throw new Error(`Ruta fuera de la carpeta de salidas: ${ruta}`);
  return abs;
}

/** WAV PCM de 16 bits mono con silencio, sin depender de ningún programa. */
export function wavSilencio(segundos: number, frecuencia = 16000): Buffer {
  const datos = segundos * frecuencia * 2;
  const b = Buffer.alloc(44 + datos);
  b.write("RIFF", 0); b.writeUInt32LE(36 + datos, 4); b.write("WAVE", 8);
  b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(frecuencia, 24); b.writeUInt32LE(frecuencia * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(datos, 40);
  return b;
}

/** Duración en segundos de un WAV PCM leyendo su cabecera, o null si no lo es. */
export function duracionWav(b: Buffer): number | null {
  if (b.length < 44 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") return null;
  let i = 12;
  let bytesPorSegundo = 0;
  while (i + 8 <= b.length) {
    const id = b.toString("ascii", i, i + 4);
    const tam = b.readUInt32LE(i + 4);
    if (id === "fmt ") bytesPorSegundo = b.readUInt32LE(i + 16);
    if (id === "data") return bytesPorSegundo ? Math.min(tam, b.length - i - 8) / bytesPorSegundo : null;
    i += 8 + tam + (tam % 2);
  }
  return null;
}
