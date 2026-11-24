import Anthropic from "@anthropic-ai/sdk";
import { costoDe } from "./precios.js";
import { ErrorDetenido, ErrorMotor, type PeticionLLM, type ProveedorLLM, type RespuestaLLM } from "./proveedor.js";

/** Motor principal: API de Anthropic con la clave del dueño. */
export class ProveedorAnthropicApi implements ProveedorLLM {
  readonly nombre = "Clave de API de Anthropic";
  private cliente: Anthropic;

  constructor(apiKey: string) {
    // La clave se pasa explícitamente; no se usan variables de entorno ni perfiles.
    this.cliente = new Anthropic({ apiKey, authToken: null, maxRetries: 2 });
  }

  async responder(p: PeticionLLM): Promise<RespuestaLLM> {
    let r: Anthropic.Message;
    try {
      r = await this.cliente.messages.create({
        model: p.modelo,
        max_tokens: p.maxTokens,
        system: p.sistema,
        messages: p.mensajes.map((m) => ({ role: m.rol === "usuario" ? "user" : "assistant", content: m.texto })),
        output_config: {
          effort: "low",
          ...(p.esquemaJson ? { format: { type: "json_schema" as const, schema: p.esquemaJson } } : {}),
        },
      }, { signal: p.señal });
    } catch (e) {
      if (p.señal?.aborted || e instanceof Anthropic.APIUserAbortError) throw new ErrorDetenido();
      throw traducirError(e);
    }
    if (r.stop_reason === "refusal") throw new ErrorMotor("Claude rechazó responder a esta petición.", 422);
    const texto = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
    const uso = {
      entrada: r.usage.input_tokens,
      salida: r.usage.output_tokens,
      cacheEscrita: r.usage.cache_creation_input_tokens ?? 0,
      cacheLeida: r.usage.cache_read_input_tokens ?? 0,
    };
    return {
      texto: r.stop_reason === "max_tokens" ? `${texto}\n\n[Respuesta cortada por el límite de salida]` : texto,
      tokensEntrada: uso.entrada + uso.cacheEscrita + uso.cacheLeida,
      tokensSalida: uso.salida,
      costoUsd: costoDe(p.modelo, uso),
      costoEstimado: false,
      modelo: r.model,
    };
  }

  async probar() {
    try {
      // Listar modelos no consume tokens.
      await this.cliente.models.list({ limit: 1 });
      return { ok: true, detalle: "La clave funciona." };
    } catch (e) {
      return { ok: false, detalle: traducirError(e).message };
    }
  }
}

function traducirError(e: unknown): ErrorMotor {
  if (e instanceof Anthropic.AuthenticationError) return new ErrorMotor("La clave de API no es válida.", 401);
  if (e instanceof Anthropic.PermissionDeniedError) return new ErrorMotor("La clave no tiene permiso para este modelo.", 403);
  if (e instanceof Anthropic.RateLimitError) return new ErrorMotor("Anthropic pide esperar un momento (límite de uso).", 429);
  if (e instanceof Anthropic.BadRequestError) return new ErrorMotor(`Anthropic rechazó la petición: ${e.message}`, 400);
  if (e instanceof Anthropic.APIConnectionError) return new ErrorMotor("No hay conexión con Anthropic.", 503);
  if (e instanceof Anthropic.APIError) return new ErrorMotor(`Error de Anthropic (${e.status}): ${e.message}`, 502);
  return new ErrorMotor(e instanceof Error ? e.message : String(e));
}
