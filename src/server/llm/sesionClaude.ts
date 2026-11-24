import { carpetaDeDatos } from "../datos.js";
import { ErrorDetenido, ErrorMotor, type PeticionLLM, type ProveedorLLM, type RespuestaLLM } from "./proveedor.js";

/**
 * Opción secundaria, desactivada por defecto: usa la sesión de Claude del dueño
 * (plan Pro) mediante el Agent SDK. Las condiciones de Anthropic piden clave de API
 * para apps hechas con el SDK, así que este modo puede dejar de funcionar.
 * Todas las herramientas del SDK quedan apagadas: no lee ni escribe archivos.
 */
export class ProveedorSesionClaude implements ProveedorLLM {
  readonly nombre = "Sesión de Claude (Agent SDK)";

  async responder(p: PeticionLLM): Promise<RespuestaLLM> {
    const { query } = await import("@anthropic-ai/claude-agent-sdk");
    const historial = p.mensajes.map((m) => `${m.rol === "usuario" ? "DUEÑO" : "TÚ"}:\n${m.texto}`).join("\n\n");
    const sistema = p.esquemaJson
      ? `${p.sistema}\n\nResponde solo con JSON válido que cumpla este esquema:\n${JSON.stringify(p.esquemaJson)}`
      : p.sistema;
    // Sin clave de API en el entorno, para que use la sesión iniciada del dueño.
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_AUTH_TOKEN;
    const control = new AbortController();
    if (p.señal?.aborted) throw new ErrorDetenido();
    p.señal?.addEventListener("abort", () => control.abort(), { once: true });
    try {
      for await (const m of query({
        prompt: historial,
        options: {
          model: p.modelo,
          systemPrompt: sistema,
          tools: [],
          maxTurns: 1,
          persistSession: false,
          settingSources: [],
          cwd: carpetaDeDatos(),
          env,
          abortController: control,
        },
      })) {
        if (m.type !== "result") continue;
        if (m.subtype !== "success") throw new ErrorMotor(`La sesión de Claude falló: ${m.errors.join("; ") || m.subtype}`);
        return {
          texto: m.result.trim(),
          tokensEntrada: m.usage.input_tokens + (m.usage.cache_read_input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0),
          tokensSalida: m.usage.output_tokens,
          costoUsd: m.total_cost_usd,
          costoEstimado: true,
          modelo: p.modelo,
        };
      }
    } catch (e) {
      if (p.señal?.aborted) throw new ErrorDetenido();
      if (e instanceof ErrorMotor) throw e;
      throw new ErrorMotor(`No se pudo usar la sesión de Claude: ${e instanceof Error ? e.message : e}`);
    }
    throw new ErrorMotor("La sesión de Claude no devolvió respuesta.");
  }

  async probar() {
    try {
      await import("@anthropic-ai/claude-agent-sdk");
      return { ok: true, detalle: "Agent SDK disponible. Necesita una sesión iniciada en Claude Code en este PC." };
    } catch (e) {
      return { ok: false, detalle: `Agent SDK no disponible: ${e instanceof Error ? e.message : e}` };
    }
  }
}
