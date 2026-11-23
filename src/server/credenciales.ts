import { Entry } from "@napi-rs/keyring";

/**
 * Almacén de claves. En Windows usa el Administrador de credenciales
 * (cifrado por el sistema). Las claves nunca se escriben en archivos ni en la base de datos.
 */
export interface Credenciales {
  leer(nombre: string): string | null;
  guardar(nombre: string, valor: string): void;
  borrar(nombre: string): void;
}

const SERVICIO = "StarlightersApp";

export const credencialesDelSistema: Credenciales = {
  leer: (nombre) => new Entry(SERVICIO, nombre).getPassword() ?? null,
  guardar: (nombre, valor) => new Entry(SERVICIO, nombre).setPassword(valor),
  borrar: (nombre) => {
    try { new Entry(SERVICIO, nombre).deletePassword(); } catch { /* ya no estaba */ }
  },
};

/** Para pruebas: guarda en memoria. */
export function credencialesEnMemoria(): Credenciales {
  const m = new Map<string, string>();
  return {
    leer: (n) => m.get(n) ?? null,
    guardar: (n, v) => void m.set(n, v),
    borrar: (n) => void m.delete(n),
  };
}

export const CLAVE_ANTHROPIC = "anthropic_api_key";
