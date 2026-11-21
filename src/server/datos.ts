import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Carpeta de datos de la app, siempre fuera del repositorio. */
export function carpetaDeDatos(): string {
  const dir =
    process.env.STARLIGHTERS_DATA_DIR ??
    join(process.env.APPDATA ?? join(homedir(), ".config"), "StarlightersApp");
  mkdirSync(dir, { recursive: true });
  return dir;
}
