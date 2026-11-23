import type { DatabaseSync } from "node:sqlite";
import { leerAjustes } from "./ajustes.js";
import { costoMaximo } from "./llm/precios.js";
import type { PeticionLLM, ProveedorLLM, RespuestaLLM } from "./llm/proveedor.js";

const DEL_MES = "strftime('%Y-%m', fecha, 'localtime') = strftime('%Y-%m', 'now', 'localtime')";

/** Gasto del mes. Una llamada en curso cuenta por su estimado hasta que se conoce el real. */
export function gastoDelMes(db: DatabaseSync, agenteId?: number): number {
  const sql = `SELECT COALESCE(SUM(COALESCE(real, estimado)), 0) AS t FROM gastos WHERE ${DEL_MES}`;
  const fila = agenteId === undefined
    ? db.prepare(sql).get()
    : db.prepare(`${sql} AND agente_id = ?`).get(agenteId);
  return Number((fila as { t: number }).t);
}

export class ErrorTope extends Error {
  readonly estado = 402;
}

interface Llamada {
  agenteId: number | null;
  concepto: string;
  peticion: PeticionLLM;
}

/**
 * Única puerta al motor: comprueba los topes con el peor caso, reserva ese
 * importe en `gastos`, llama y deja el costo real. Si la llamada falla, el real queda en 0.
 */
export async function llamarConTope(db: DatabaseSync, motor: ProveedorLLM, l: Llamada): Promise<RespuestaLLM & { gastoId: number }> {
  const { peticion } = l;
  const entrada = peticion.sistema + peticion.mensajes.map((m) => m.texto).join("\n");
  const maximo = costoMaximo(peticion.modelo, entrada, peticion.maxTokens);

  const tope = Number(leerAjustes(db).tope_mensual_usd);
  const mes = gastoDelMes(db);
  if (mes + maximo > tope) {
    throw new ErrorTope(
      `Tope mensual alcanzado: llevas ${usd(mes)} de ${usd(tope)} y esta respuesta podría costar hasta ${usd(maximo)}. Sube el tope en Gastos o Ajustes.`,
    );
  }
  if (l.agenteId !== null) {
    const a = db.prepare("SELECT nombre, tope_gasto FROM agentes WHERE id = ?").get(l.agenteId) as
      | { nombre: string; tope_gasto: number | null } | undefined;
    if (a?.tope_gasto != null) {
      const delAgente = gastoDelMes(db, l.agenteId);
      if (delAgente + maximo > a.tope_gasto) {
        throw new ErrorTope(`${a.nombre} llegó a su tope del mes (${usd(delAgente)} de ${usd(a.tope_gasto)}).`);
      }
    }
  }

  const gastoId = Number(
    db.prepare("INSERT INTO gastos (agente_id, concepto, estimado) VALUES (?, ?, ?)")
      .run(l.agenteId, l.concepto, maximo).lastInsertRowid,
  );
  try {
    const r = await motor.responder(peticion);
    db.prepare("UPDATE gastos SET real = ?, concepto = ? WHERE id = ?")
      .run(r.costoUsd, r.costoEstimado ? `${l.concepto} (estimado, sesión)` : l.concepto, gastoId);
    return { ...r, gastoId };
  } catch (e) {
    db.prepare("UPDATE gastos SET real = 0, concepto = ? WHERE id = ?").run(`${l.concepto} (falló)`, gastoId);
    throw e;
  }
}

export function usd(n: number): string {
  return `${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2)} USD`;
}
