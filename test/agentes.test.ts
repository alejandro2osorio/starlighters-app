import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crearServidor } from "../src/server/app.js";
import { credencialesEnMemoria, CLAVE_ANTHROPIC } from "../src/server/credenciales.js";
import { abrirBaseDeDatos } from "../src/server/db.js";
import { leerFichasEmpresa } from "../src/server/importar.js";
import { costoDe } from "../src/server/llm/precios.js";
import type { PeticionLLM, ProveedorLLM } from "../src/server/llm/proveedor.js";

/** Motor falso: responde al instante y cobra 0,001 USD. */
function motorFalso(registro: PeticionLLM[] = []): ProveedorLLM {
  return {
    nombre: "falso",
    async probar() { return { ok: true, detalle: "ok" }; },
    async responder(p) {
      registro.push(p);
      const texto = p.esquemaJson
        ? JSON.stringify({
            instrucciones: Array.from({ length: 12 }, (_, i) => `Línea ${i + 1}`).join("\n"),
            recibe: "r", entrega: "e", habla_con: "h", herramientas: "t", pide_aprobacion: "p", si_falla: "f",
          })
        : "Respuesta corta.";
      return { texto, tokensEntrada: 100, tokensSalida: 50, costoUsd: 0.001, costoEstimado: false, modelo: p.modelo };
    },
  };
}

async function montar(opciones: { clave?: boolean; registro?: PeticionLLM[] } = {}) {
  const db = abrirBaseDeDatos(":memory:");
  const cred = credencialesEnMemoria();
  if (opciones.clave !== false) cred.guardar(CLAVE_ANTHROPIC, "sk-ant-prueba");
  const app = await crearServidor(db, {
    credenciales: cred,
    crearMotor: (_modo, clave) => {
      if (!clave) throw Object.assign(new Error("Falta la clave"), { estado: 412 });
      return motorFalso(opciones.registro);
    },
  });
  return { db, cred, app };
}

const nuevo = { nombre: "Prueba", cargo: "Pruebas", instrucciones: "Respondes corto." };

describe("criterio de aceptación 1B", () => {
  it("se crea un agente, se le pregunta y el costo aparece en Gastos", async () => {
    const { app } = await montar();
    const a = (await app.inject({ method: "POST", url: "/api/agentes", payload: nuevo })).json();
    expect(a.id).toBeGreaterThan(0);

    const r = await app.inject({ method: "POST", url: `/api/agentes/${a.id}/chat`, payload: { tipo: "pregunta", contenido: "¿Hola?" } });
    expect(r.statusCode).toBe(200);
    expect(r.json().respuesta.costo).toBe(0.001);

    const g = (await app.inject({ method: "GET", url: "/api/gastos" })).json();
    expect(g.mes).toBeCloseTo(0.001);
    expect(g.lista[0]).toMatchObject({ agente: "Prueba", real: 0.001, concepto: "chat (pregunta)" });
    expect(g.lista[0].chat_id).toBe(r.json().respuesta.id);

    const chat = (await app.inject({ method: "GET", url: `/api/agentes/${a.id}/chat` })).json();
    expect(chat.map((m: { rol: string }) => m.rol)).toEqual(["dueño", "agente"]);
  });
});

describe("chat", () => {
  it("usa Haiku 5.5 por defecto y distingue Pregunta de Orden", async () => {
    const registro: PeticionLLM[] = [];
    const { app } = await montar({ registro });
    const a = (await app.inject({ method: "POST", url: "/api/agentes", payload: nuevo })).json();
    await app.inject({ method: "POST", url: `/api/agentes/${a.id}/chat`, payload: { tipo: "orden", contenido: "Haz algo" } });
    expect(registro[0].modelo).toBe("claude-haiku-5-5");
    expect(registro[0].sistema).toContain("ORDEN");
    expect(registro[0].maxTokens).toBe(1500);
  });

  it("pide la clave si no está guardada", async () => {
    const { app } = await montar({ clave: false });
    const a = (await app.inject({ method: "POST", url: "/api/agentes", payload: nuevo })).json();
    const r = await app.inject({ method: "POST", url: `/api/agentes/${a.id}/chat`, payload: { tipo: "pregunta", contenido: "x" } });
    expect(r.statusCode).toBe(412);
  });

  it("no habla con un agente desactivado", async () => {
    const { app } = await montar();
    const a = (await app.inject({ method: "POST", url: "/api/agentes", payload: { ...nuevo, activo: false } })).json();
    const r = await app.inject({ method: "POST", url: `/api/agentes/${a.id}/chat`, payload: { tipo: "pregunta", contenido: "x" } });
    expect(r.statusCode).toBe(409);
  });
});

describe("topes", () => {
  it("el tope mensual por defecto es 5 USD y bloquea antes de llamar al motor", async () => {
    const registro: PeticionLLM[] = [];
    const { app, db } = await montar({ registro });
    expect((await app.inject({ method: "GET", url: "/api/ajustes" })).json().tope_mensual_usd).toBe("5");
    db.exec("INSERT INTO gastos (concepto, estimado, real) VALUES ('previo', 5, 5)");
    const a = (await app.inject({ method: "POST", url: "/api/agentes", payload: nuevo })).json();
    const r = await app.inject({ method: "POST", url: `/api/agentes/${a.id}/chat`, payload: { tipo: "pregunta", contenido: "x" } });
    expect(r.statusCode).toBe(402);
    expect(r.json().error).toContain("Tope mensual");
    expect(registro).toHaveLength(0);
  });

  it("respeta el tope del agente", async () => {
    const { app } = await montar();
    const a = (await app.inject({ method: "POST", url: "/api/agentes", payload: { ...nuevo, tope_gasto: 0 } })).json();
    const r = await app.inject({ method: "POST", url: `/api/agentes/${a.id}/chat`, payload: { tipo: "pregunta", contenido: "x" } });
    expect(r.statusCode).toBe(402);
  });

  it("calcula el costo con los precios de Haiku 5.5", () => {
    expect(costoDe("claude-haiku-5-5", { entrada: 10_000, salida: 1_000_000 })).toBeCloseTo(0.501);
    expect(costoDe("claude-haiku-5-5", { entrada: 200_000, salida: 0 })).toBeCloseTo(0.1);
  });

  it("Fable 5.2: precio 8/40 USD, peor caso y Gastos con su tarifa, sin ser el modelo por defecto", async () => {
    expect(costoDe("claude-fable-5-2", { entrada: 1_000_000, salida: 1_000_000 })).toBeCloseTo(48);
    const registro: PeticionLLM[] = [];
    const { app, db } = await montar({ registro });
    const aj = (await app.inject({ method: "GET", url: "/api/ajustes" })).json();
    expect(aj.modelo_por_defecto).toBe("claude-haiku-5-5");
    expect(aj.modelos.map((m: { id: string }) => m.id)).toContain("claude-fable-5-2");

    const a = (await app.inject({ method: "POST", url: "/api/agentes", payload: { ...nuevo, modelo: "claude-fable-5-2", limite_salida: 1000 } })).json();
    expect(a.modelo).toBe("claude-fable-5-2");
    await app.inject({ method: "POST", url: `/api/agentes/${a.id}/chat`, payload: { tipo: "pregunta", contenido: "x" } });
    expect(registro[0].modelo).toBe("claude-fable-5-2");
    // La reserva del peor caso usa la tarifa de Fable: 1000 tokens de salida ya son 0,04 USD.
    const g = db.prepare("SELECT estimado FROM gastos").get() as { estimado: number };
    expect(g.estimado).toBeGreaterThan(0.04);

    // Con el tope casi agotado, Fable se bloquea donde Haiku pasaría.
    db.exec("INSERT INTO gastos (concepto, estimado, real) VALUES ('previo', 4.97, 4.97)");
    const r = await app.inject({ method: "POST", url: `/api/agentes/${a.id}/chat`, payload: { tipo: "pregunta", contenido: "x" } });
    expect(r.statusCode).toBe(402);
  });
});

describe("clave de API", () => {
  it("se guarda en el almacén y nunca se devuelve al panel", async () => {
    const { app, cred, db } = await montar({ clave: false });
    await app.inject({ method: "PUT", url: "/api/ajustes/clave", payload: { clave: "sk-ant-secreta" } });
    expect(cred.leer(CLAVE_ANTHROPIC)).toBe("sk-ant-secreta");
    const aj = (await app.inject({ method: "GET", url: "/api/ajustes" })).body;
    expect(aj).not.toContain("sk-ant-secreta");
    expect(JSON.parse(aj).clave_guardada).toBe(true);
    expect(JSON.stringify(db.prepare("SELECT * FROM ajustes").all())).not.toContain("sk-ant-secreta");
    await app.inject({ method: "DELETE", url: "/api/ajustes/clave" });
    expect(cred.leer(CLAVE_ANTHROPIC)).toBeNull();
  });

  it("el modo sesión está desactivado por defecto", async () => {
    const { app } = await montar();
    expect((await app.inject({ method: "GET", url: "/api/ajustes" })).json().modo_motor).toBe("api");
  });
});

describe("importar agentes", () => {
  function origen() {
    const dir = mkdtempSync(join(tmpdir(), "sl-origen-"));
    const agentes = join(dir, "agents");
    mkdirSync(agentes);
    writeFileSync(join(agentes, "stanley.md"),
      "---\nname: stanley\ndescription: Guionista Principal.\n---\n\nEres Stanley Kubrick, Guionista Principal de Starlighters Studios.\n");
    writeFileSync(join(agentes, "daniela.md"),
      "---\nname: daniela\ndescription: Revisora.\n---\n\nEres Daniela Ortiz, Revisora de Calidad de Starlighters Studios.\n");
    const fichas = join(dir, "fichas-agentes.md");
    writeFileSync(fichas, [
      "# Fichas", "## Zona Creativa",
      "### Stanley Kubrick – Guionista Principal", "- **Recibe:** el tema.", "- **Entrega:** el guion.", "- **Trabaja con:** Saul.",
      "### Daniela Ortiz – Revisora de Calidad", "- **Recibe:** guiones.",
    ].join("\n"));
    return { agentes, fichas };
  }

  it("muestra una vista previa, no guarda nada hasta confirmar y no toca los archivos", async () => {
    const { agentes, fichas } = origen();
    const antes = readFileSync(fichas, "utf8");
    const { app, db } = await montar();
    await app.inject({ method: "PUT", url: "/api/ajustes", payload: { ruta_agentes: agentes, ruta_fichas: fichas } });

    const prep = (await app.inject({ method: "POST", url: "/api/importar/preparar", payload: {} })).json();
    expect(prep.borradores).toHaveLength(2);
    const stanley = prep.borradores.find((b: { archivo: string }) => b.archivo === "stanley.md");
    expect(stanley).toMatchObject({ nombre: "Stanley Kubrick", cargo: "Guionista Principal", activo: true, redactado_por: "claude", lineas: 12 });
    expect(stanley.ficha_completa).toContain("**Entrega:** el guion.");
    expect(prep.borradores.find((b: { archivo: string }) => b.archivo === "daniela.md").activo).toBe(false);
    expect(db.prepare("SELECT COUNT(*) AS n FROM agentes").get()).toEqual({ n: 0 });
    // El costo de redactar queda en Gastos.
    expect((db.prepare("SELECT COUNT(*) AS n FROM gastos WHERE concepto LIKE 'importar%'").get() as { n: number }).n).toBe(2);

    // El dueño edita Stanley y descarta a Daniela.
    const r = await app.inject({
      method: "POST", url: "/api/importar/guardar",
      payload: { id: prep.id, elegidos: [{ ...stanley, instrucciones: "Editado por el dueño" }] },
    });
    expect(r.json().guardados).toEqual(["Stanley Kubrick"]);
    const fila = db.prepare("SELECT * FROM agentes").all() as Record<string, unknown>[];
    expect(fila).toHaveLength(1);
    expect(fila[0]).toMatchObject({ nombre: "Stanley Kubrick", instrucciones: "Editado por el dueño", origen: "importado:stanley.md" });
    expect(String(fila[0].ficha_completa)).toContain("Eres Stanley Kubrick");
    expect(readFileSync(fichas, "utf8")).toBe(antes);
  });

  it("sin clave usa la plantilla sin costo", async () => {
    const { agentes, fichas } = origen();
    const { app, db } = await montar({ clave: false });
    await app.inject({ method: "PUT", url: "/api/ajustes", payload: { ruta_agentes: agentes, ruta_fichas: fichas } });
    const prep = (await app.inject({ method: "POST", url: "/api/importar/preparar", payload: {} })).json();
    expect(prep.borradores[0].redactado_por).toBe("plantilla");
    expect(prep.borradores[0].lineas).toBeGreaterThanOrEqual(10);
    expect(db.prepare("SELECT COUNT(*) AS n FROM gastos").get()).toEqual({ n: 0 });
  });

  it("lee las secciones de fichas-agentes.md", () => {
    const m = leerFichasEmpresa("### Saul Goodman – Director Legal\n- **Recibe:** guiones.\n## Otra");
    expect(m.get("saul")).toMatchObject({ nombre: "Saul Goodman", cargo: "Director Legal", recibe: "guiones." });
  });
});

describe("migración", () => {
  it("añade las columnas nuevas a una base de la 1A", () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-mig-"));
    const archivo = join(dir, "vieja.db");
    const vieja = abrirBaseDeDatos(archivo);
    vieja.exec("ALTER TABLE agentes DROP COLUMN ficha_completa");
    vieja.close();
    const db = abrirBaseDeDatos(archivo);
    const cols = (db.prepare("PRAGMA table_info(agentes)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain("ficha_completa");
  });
});
