/** Interfaz común del motor. Los agentes solo hablan con esto, nunca con un SDK concreto. */
export interface MensajeLLM { rol: "usuario" | "asistente"; texto: string }

export interface PeticionLLM {
  modelo: string;
  sistema: string;
  mensajes: MensajeLLM[];
  /** Límite de salida en tokens (incluye el razonamiento interno del modelo). */
  maxTokens: number;
  /** Si se da, la respuesta debe ser JSON que cumpla este esquema. */
  esquemaJson?: Record<string, unknown>;
}

export interface RespuestaLLM {
  texto: string;
  tokensEntrada: number;
  tokensSalida: number;
  costoUsd: number;
  /** true si el costo es una estimación y no un cobro real (sesión de suscripción). */
  costoEstimado: boolean;
  modelo: string;
}

export interface ProveedorLLM {
  readonly nombre: string;
  responder(p: PeticionLLM): Promise<RespuestaLLM>;
  /** Comprueba que el motor está configurado, sin gastar tokens. */
  probar(): Promise<{ ok: boolean; detalle: string }>;
}

export class ErrorMotor extends Error {
  constructor(message: string, readonly estado = 502) { super(message); }
}
