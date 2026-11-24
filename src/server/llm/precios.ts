/**
 * Precios de lista de Anthropic en USD por millón de tokens (noviembre de 2026).
 * Si Anthropic los cambia, se actualizan aquí.
 */
export interface Tarifa { entrada: number; salida: number }
export interface Precio extends Tarifa {
  /** Tarifa cuando la entrada supera `desde` tokens. */
  largo?: Tarifa & { desde: number };
}

export const MODELOS: Record<string, { nombre: string; precio: Precio }> = {
  "claude-haiku-5-5": {
    nombre: "Claude Haiku 5.5",
    precio: { entrada: 0.1, salida: 0.5, largo: { desde: 100_000, entrada: 0.5, salida: 2.5 } },
  },
  "claude-sonnet-5-5": { nombre: "Claude Sonnet 5.5", precio: { entrada: 2, salida: 10 } },
  "claude-opus-5-5": { nombre: "Claude Opus 5.5", precio: { entrada: 4, salida: 20 } },
  "claude-fable-5-2": { nombre: "Claude Fable 5.2", precio: { entrada: 8, salida: 40 } },
};

export const MODELO_POR_DEFECTO = "claude-haiku-5-5";

export function precioDe(modelo: string): Precio {
  const m = MODELOS[modelo];
  if (!m) throw new Error(`Modelo sin precio conocido: ${modelo}`);
  return m.precio;
}

export interface Uso { entrada: number; salida: number; cacheEscrita?: number; cacheLeida?: number }

/** Costo en USD de una llamada según los tokens usados. */
export function costoDe(modelo: string, uso: Uso): number {
  const p = precioDe(modelo);
  const escrita = uso.cacheEscrita ?? 0;
  const leida = uso.cacheLeida ?? 0;
  const t: Tarifa = p.largo && uso.entrada + escrita + leida > p.largo.desde ? p.largo : p;
  const usd = (uso.entrada * t.entrada + escrita * t.entrada * 1.25 + leida * t.entrada * 0.1 + uso.salida * t.salida) / 1_000_000;
  return Math.round(usd * 1e8) / 1e8;
}

/**
 * Estimación conservadora de tokens de un texto, sin llamar a la API:
 * un token cada 2 caracteres y un 20 % de margen (con /2,5 la reserva quedó corta en el gasto #27).
 */
export function tokensAproximados(texto: string): number {
  return Math.ceil((texto.length / 2) * 1.2);
}

/** Peor caso de una llamada: toda la entrada estimada y el límite de salida completo. */
export function costoMaximo(modelo: string, textoEntrada: string, maxTokens: number): number {
  return costoDe(modelo, { entrada: tokensAproximados(textoEntrada), salida: maxTokens });
}
