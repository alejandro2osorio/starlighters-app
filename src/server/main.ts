import { abrirBaseDeDatos } from "./db.js";
import { crearServidor } from "./app.js";

const PUERTO = Number(process.env.PORT ?? 3000);
const db = abrirBaseDeDatos();
const app = await crearServidor(db);
await app.listen({ host: "127.0.0.1", port: PUERTO });
console.log(`Starlighters en http://127.0.0.1:${PUERTO}`);
