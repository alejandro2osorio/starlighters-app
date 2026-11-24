import { ErrorCancelado } from "./proceso.js";
import type { ResultadoUso } from "./tipos.js";

export type EstadoTareaPesada = "en_espera" | "en_curso" | "hecha" | "error" | "cancelada" | "tiempo_agotado";

export interface TareaPesada {
  id: number;
  titulo: string;
  conector: string;
  estado: EstadoTareaPesada;
  limiteMs: number;
  creada: string;
  inicio?: string;
  fin?: string;
  duracionMs?: number;
  resumen?: string;
  error?: string;
  archivos?: string[];
}

interface Interna {
  tarea: TareaPesada;
  trabajo: (señal: AbortSignal) => Promise<ResultadoUso>;
  control: AbortController;
  alTerminar: (t: TareaPesada) => void;
}

/**
 * Cola de tareas pesadas: UNA sola a la vez (el PC tiene 8 GB de RAM),
 * cada una con límite de tiempo y cancelable.
 */
export class ColaPesada {
  private siguienteId = 1;
  private espera: Interna[] = [];
  private actual: Interna | null = null;
  private historial: TareaPesada[] = [];

  encolar(op: {
    titulo: string; conector: string; limiteMs: number;
    trabajo: (señal: AbortSignal) => Promise<ResultadoUso>;
    alTerminar?: (t: TareaPesada) => void;
  }): TareaPesada {
    const tarea: TareaPesada = {
      id: this.siguienteId++, titulo: op.titulo, conector: op.conector, estado: "en_espera",
      limiteMs: op.limiteMs, creada: new Date().toISOString(),
    };
    this.espera.push({ tarea, trabajo: op.trabajo, control: new AbortController(), alTerminar: op.alTerminar ?? (() => {}) });
    queueMicrotask(() => this.avanzar());
    return tarea;
  }

  /** Cancela una tarea en espera o en curso. Devuelve false si ya había terminado. */
  cancelar(id: number): boolean {
    const i = this.espera.findIndex((x) => x.tarea.id === id);
    if (i >= 0) {
      const [x] = this.espera.splice(i, 1);
      this.cerrar(x, "cancelada", { error: "Cancelada antes de empezar." });
      return true;
    }
    if (this.actual?.tarea.id === id) {
      this.actual.control.abort(new ErrorCancelado("cancelada"));
      return true;
    }
    return false;
  }

  listar(): TareaPesada[] {
    return [...(this.actual ? [this.actual.tarea] : []), ...this.espera.map((x) => x.tarea), ...this.historial];
  }

  ocupada() { return this.actual !== null || this.espera.length > 0; }

  /** Para pruebas: espera a que la cola quede vacía. */
  async vaciar() {
    while (this.ocupada()) await new Promise((r) => setTimeout(r, 10));
  }

  private async avanzar() {
    if (this.actual || !this.espera.length) return;
    const x = this.espera.shift()!;
    this.actual = x;
    x.tarea.estado = "en_curso";
    x.tarea.inicio = new Date().toISOString();
    const reloj = setTimeout(() => x.control.abort(new ErrorCancelado("tiempo_agotado")), x.tarea.limiteMs);
    try {
      const r = await Promise.race([
        x.trabajo(x.control.signal),
        // Por si el trabajo no atiende la señal: la cola no se queda bloqueada.
        new Promise<never>((_, mal) => x.control.signal.addEventListener("abort", () => mal(x.control.signal.reason), { once: true })),
      ]);
      this.cerrar(x, "hecha", { resumen: r.resumen, archivos: r.archivos });
    } catch (e) {
      if (e instanceof ErrorCancelado) this.cerrar(x, e.motivo, { error: e.message });
      else this.cerrar(x, "error", { error: e instanceof Error ? e.message : String(e) });
    } finally {
      clearTimeout(reloj);
      this.actual = null;
      queueMicrotask(() => this.avanzar());
    }
  }

  private cerrar(x: Interna, estado: EstadoTareaPesada, datos: Partial<TareaPesada>) {
    Object.assign(x.tarea, datos, { estado, fin: new Date().toISOString() });
    x.tarea.duracionMs = x.tarea.inicio ? Date.parse(x.tarea.fin!) - Date.parse(x.tarea.inicio) : 0;
    this.historial.unshift(x.tarea);
    this.historial.length = Math.min(this.historial.length, 30);
    try { x.alTerminar(x.tarea); } catch (e) { console.error(e); }
  }
}
