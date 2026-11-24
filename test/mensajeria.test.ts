import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { guardarAjustes, leerAjustes } from "../src/server/ajustes.js";
import { crearServidor } from "../src/server/app.js";
import { credencialesEnMemoria, CLAVE_ANTHROPIC } from "../src/server/credenciales.js";
import { abrirBaseDeDatos } from "../src/server/db.js";
import { ErrorDetenido, type PeticionLLM, type ProveedorLLM } from "../src/server/llm/proveedor.js";
import { llamarConTope } from "../src/server/gastos.js";
import { costoDe, costoMaximo, tokensAproximados } from "../src/server/llm/precios.js";
import { buscarAgente, ESQUEMA_TURNO, parecido, resumen5 } from "../src/server/mensajeria.js";

type Msg = { para: string; tipo: string; contenido: string; texto_largo?: string };
/** Guion por agente: recibe el número de turno de ese agente (desde 0) y devuelve sus mensajes. */
/** Si devuelve un texto, se entrega tal cual (para simular respuestas que no son JSON). */
type Guion = Record<string, (n: number, p: PeticionLLM) => Msg[] | string | Promise<Msg[] | string>>;

function motorGuion(guion: Guion, llamadas: { agente: string; p: PeticionLLM }[] = []): ProveedorLLM {
  const turnos = new Map<string, number>();
  return {
    nombre: "guion",
    async probar() { return { ok: true, detalle: "ok" }; },
    async responder(p) {
      const agente = /^Eres ([^,]+),/.exec(p.sistema)![1];
      const n = turnos.get(agente) ?? 0;
      turnos.set(agente, n + 1);
      llamadas.push({ agente, p });
      const salida = await (guion[agente]?.(n, p) ?? []);
      const texto = typeof salida === "string" ? salida : JSON.stringify({ mensajes: salida.map((m) => ({ texto_largo: "", ...m })) });
      return { texto, tokensEntrada: 400, tokensSalida: 100, costoUsd: 0.0001, costoEstimado: false, modelo: p.modelo };
    },
  };
}

async function montar(guion: Guion, ajustes: Record<string, string> = {}) {
  const db = abrirBaseDeDatos(":memory:");
  guardarAjustes(db, { carpeta_salidas: mkdtempSync(join(tmpdir(), "sl-salidas-")), ...ajustes });
  const ins = db.prepare("INSERT INTO agentes (nombre, cargo, instrucciones) VALUES (?, ?, 'Respondes corto.')");
  for (const [n, c] of [["Andrés Montoya", "Director General"], ["Camila Herrera", "Investigadora de Tendencias"], ["Stanley Kubrick", "Guionista Principal"]]) ins.run(n, c);
  const cred = credencialesEnMemoria();
  cred.guardar(CLAVE_ANTHROPIC, "sk-ant-prueba");
  const llamadas: { agente: string; p: PeticionLLM }[] = [];
  const motor = motorGuion(guion, llamadas);
  const app = await crearServidor(db, { credenciales: cred, crearMotor: () => motor });
  const ordenar = async (contenido: string) => {
    const r = await app.inject({ method: "POST", url: "/api/ordenes", payload: { contenido } });
    await app.mensajeria.esperar();
    return r;
  };
  const bandeja = async (q = "") => (await app.inject({ method: "GET", url: `/api/bandeja${q}` })).json();
  const tareas = () => db.prepare("SELECT t.id, t.estado, t.intentos, a.nombre FROM tareas t JOIN agentes a ON a.id = t.agente_id ORDER BY t.id").all() as { id: number; estado: string; intentos: number; nombre: string }[];
  return { db, app, llamadas, ordenar, bandeja, tareas };
}

const ficha = "Ficha del hombre de Taured:\n- Dato 1 (leyenda)\n- Dato 2 (no verificado)\n- Dato 3\n- Dato 4\n- Dato 5\n- Dato 6";

/** Andrés reparte a Camila, Camila entrega con texto largo, Andrés informa al dueño. */
const guionNormal: Guion = {
  "Andrés Montoya": (n) => n === 0
    ? [{ para: "Camila Herrera", tipo: "orden", contenido: "Investiga en 5 líneas la leyenda del hombre de Taured." }]
    : [{ para: "dueño", tipo: "resultado", contenido: "Camila entregó la ficha del hombre de Taured. Está en la Bandeja." }],
  "Camila Herrera": () => [{ para: "Andrés Montoya", tipo: "resultado", contenido: "Ficha lista: 6 datos, todos marcados.", texto_largo: ficha }],
};

describe("caso de prueba de la 1D", () => {
  it("orden a Andrés → reparte a Camila → ella responde → el resultado llega a la Bandeja", async () => {
    const { app, llamadas, ordenar, bandeja, tareas, db } = await montar(guionNormal);
    const r = await ordenar("Prepárame una ficha corta sobre el hombre de Taured.");
    expect(r.statusCode).toBe(202);
    const { hilo } = r.json();

    expect(llamadas.map((l) => l.agente)).toEqual(["Andrés Montoya", "Camila Herrera", "Andrés Montoya"]);
    expect(llamadas.every((l) => l.p.modelo === "claude-haiku-5-5")).toBe(true);
    expect(llamadas.every((l) => l.p.esquemaJson)).toBe(true);
    expect(tareas()).toEqual([
      { id: hilo, estado: "entregada", intentos: 0, nombre: "Andrés Montoya" },
      { id: hilo + 1, estado: "entregada", intentos: 0, nombre: "Camila Herrera" },
    ]);

    const b = await bandeja();
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ de: "Andrés Montoya", tipo: "resultado", leido: 0, hilo_id: hilo, salida_contenido: ficha });

    // Cada respuesta de agente queda en Gastos, con su tarea.
    const g = db.prepare("SELECT agente_id, real, concepto, tarea_id FROM gastos ORDER BY id").all() as { real: number; concepto: string; tarea_id: number }[];
    expect(g).toHaveLength(3);
    expect(g.every((x) => x.real === 0.0001 && x.concepto === `mensajería · hilo #${hilo}`)).toBe(true);
    expect(g.map((x) => x.tarea_id)).toEqual([hilo, hilo + 1, hilo + 1]);

    // El texto largo vive en salidas; el mensaje solo lleva el resumen y la referencia.
    const m = db.prepare("SELECT contenido, salida_id FROM mensajes WHERE de = 'Camila Herrera'").get() as { contenido: string; salida_id: number };
    expect(m.contenido).toBe("Ficha lista: 6 datos, todos marcados.");
    expect(m.salida_id).toBeGreaterThan(0);

    // Conversaciones: el hilo y sus 4 mensajes, solo lectura.
    const hilos = (await app.inject({ method: "GET", url: "/api/hilos" })).json();
    expect(hilos[0]).toMatchObject({ id: hilo, estado: "entregada", mensajes: 4 });
    expect(hilos[0].costo).toBeCloseTo(0.0003);
    const det = (await app.inject({ method: "GET", url: `/api/hilos/${hilo}` })).json();
    expect(det.mensajes.map((x: { de: string; tipo: string }) => `${x.de}:${x.tipo}`)).toEqual([
      "dueño:orden", "Andrés Montoya:orden", "Camila Herrera:resultado", "Andrés Montoya:resultado",
    ]);
    for (const metodo of ["POST", "PUT", "DELETE"] as const) {
      expect((await app.inject({ method: metodo, url: `/api/hilos/${hilo}` })).statusCode).toBe(404);
    }

    // La orden queda también en el chat de Andrés.
    const chat = (await app.inject({ method: "GET", url: "/api/agentes/1/chat" })).json();
    expect(chat.map((c: { rol: string }) => c.rol)).toEqual(["dueño", "agente"]);
  });

  it("al entregar, las tareas que quedaron abiertas se cierran y no se adjunta el texto de una orden", async () => {
    const { ordenar, bandeja, tareas } = await montar({
      "Andrés Montoya": (n) => [
        [{ para: "Camila Herrera", tipo: "orden", contenido: "Títulos.", texto_largo: "Brief largo de la orden." }],
        [{ para: "Camila Herrera", tipo: "orden", contenido: "Mejor investiga primero." }],
        [{ para: "dueño", tipo: "resultado", contenido: "Hecho." }],
      ][n] ?? [],
      "Camila Herrera": (n) => n === 0
        ? [{ para: "Andrés Montoya", tipo: "observacion", contenido: "Los títulos no son mi función." }]
        : [{ para: "Andrés Montoya", tipo: "resultado", contenido: "Base lista." }],
    });
    await ordenar("Títulos para Taured.");
    expect(tareas().map((t) => t.estado)).toEqual(["entregada", "bloqueada", "entregada"]);
    expect((await bandeja("?filtro=resultados"))[0].salida_id).toBeNull();
  });

  it("Andrés se informa con el texto completo de lo que entregó Camila", async () => {
    const { llamadas, ordenar } = await montar(guionNormal);
    await ordenar("Ficha del hombre de Taured.");
    expect(llamadas[2].p.mensajes[0].texto).toContain("Dato 6");
  });
});

describe("reglas de los tipos de mensaje", () => {
  it("solo Andrés da órdenes; un agente entrega a Andrés aunque escriba al dueño", async () => {
    const { ordenar, db, llamadas } = await montar({
      ...guionNormal,
      "Camila Herrera": () => [
        { para: "Stanley Kubrick", tipo: "orden", contenido: "Escribe el guion ya." },
        { para: "dueño", tipo: "resultado", contenido: "Ficha lista." },
      ],
    });
    await ordenar("Ficha del hombre de Taured.");
    expect(llamadas.map((l) => l.agente)).not.toContain("Stanley Kubrick");
    const ordenes = db.prepare("SELECT de FROM mensajes WHERE tipo = 'orden'").all() as { de: string }[];
    expect(ordenes.map((o) => o.de)).toEqual(["dueño", "Andrés Montoya"]);
    expect(db.prepare("SELECT para FROM mensajes WHERE de = 'Camila Herrera'").get()).toMatchObject({ para: "Andrés Montoya" });
  });

  it("una pregunta al dueño espera en la Bandeja; al responderla, el trabajo sigue", async () => {
    const { app, ordenar, bandeja, tareas, db } = await montar({
      ...guionNormal,
      "Camila Herrera": (n) => n === 0
        ? [{ para: "dueño", tipo: "pregunta", contenido: "¿Lo quieres como leyenda o como caso real?" }]
        : [{ para: "Andrés Montoya", tipo: "resultado", contenido: "Ficha lista, como leyenda." }],
    });
    const { hilo } = (await ordenar("Ficha del hombre de Taured.")).json();
    const [p] = await bandeja("?filtro=preguntas");
    expect(p).toMatchObject({ de: "Camila Herrera", tipo: "pregunta", respondida: 0 });
    expect(tareas().map((t) => t.estado)).toEqual(["en_curso", "bloqueada"]);

    const r = await app.inject({ method: "POST", url: `/api/bandeja/${p.id}/responder`, payload: { contenido: "Como leyenda." } });
    expect(r.statusCode).toBe(200);
    await app.mensajeria.esperar();
    expect(tareas().map((t) => t.estado)).toEqual(["entregada", "entregada"]);
    expect((await bandeja("?filtro=preguntas"))[0]).toMatchObject({ respondida: 1, leido: 1 });
    expect((await bandeja("?filtro=resultados"))[0]).toMatchObject({ hilo_id: hilo });
    // Responder dos veces no reabre nada.
    expect(db.prepare("SELECT COUNT(*) AS n FROM mensajes WHERE de = 'dueño'").get()).toMatchObject({ n: 2 });
  });

  it("si Andrés pregunta al dueño, el resto del hilo sigue y luego él retoma", async () => {
    const { app, ordenar, bandeja, tareas } = await montar({
      "Andrés Montoya": (n) => [
        [{ para: "Camila Herrera", tipo: "orden", contenido: "Investiga el hombre de Taured." },
          { para: "dueño", tipo: "pregunta", contenido: "¿Para qué canal es?" }],
        [],
        [{ para: "dueño", tipo: "resultado", contenido: "Ficha lista para Susurros de lo invisible." }],
      ][n] ?? [],
      "Camila Herrera": () => [{ para: "Andrés Montoya", tipo: "resultado", contenido: "Ficha lista." }],
    });
    await ordenar("Ficha del hombre de Taured.");
    expect(tareas().map((t) => t.estado)).toEqual(["bloqueada", "entregada"]);
    const [p] = await bandeja("?filtro=preguntas");
    await app.inject({ method: "POST", url: `/api/bandeja/${p.id}/responder`, payload: { contenido: "Susurros de lo invisible." } });
    await app.mensajeria.esperar();
    expect(tareas().map((t) => t.estado)).toEqual(["entregada", "entregada"]);
    expect(await bandeja("?filtro=avisos")).toHaveLength(0);
  });

  it("máximo 2 devoluciones por tarea; a la tercera se corta y avisa", async () => {
    const { ordenar, bandeja, tareas } = await montar({
      "Andrés Montoya": (n) => n === 0
        ? [{ para: "Camila Herrera", tipo: "orden", contenido: "Investiga el hombre de Taured." }]
        : [{ para: "Camila Herrera", tipo: "observacion", contenido: ["Falta la fuente del pasaporte.", "Marca el hotel como leyenda.", "Cita el periódico de 1954."][n - 1] ?? "Otra cosa." }],
      "Camila Herrera": (n) => [{ para: "Andrés Montoya", tipo: "resultado", contenido: ["Ficha inicial lista.", "Añadí la fuente del pasaporte.", "Marqué el hotel como leyenda.", "Cité el periódico."][n] }],
    }, { max_pasos: "20" });
    await ordenar("Ficha del hombre de Taured.");
    expect(tareas()[1]).toMatchObject({ estado: "bloqueada", intentos: 3 });
    expect((await bandeja("?filtro=avisos"))[0]).toMatchObject({ aviso: "devoluciones" });
  });
});

describe("respuestas que no son JSON válido", () => {
  const cortada = '{"mensajes":[{"para":"Andrés Montoya","tipo":"resultado","contenido":"Tres ideas: 1) La linterna\n\n[Respuesta cortada por el límite de salida]';
  const rechazadas = (db: DatabaseSync) =>
    db.prepare("SELECT concepto, detalle FROM gastos WHERE resultado = 'rechazada' ORDER BY id").all() as { concepto: string; detalle: string }[];

  it("falla y luego funciona: un reintento con el doble de salida y el hilo sigue", async () => {
    const { ordenar, bandeja, tareas, llamadas, db } = await montar({
      ...guionNormal,
      "Camila Herrera": (n) => n === 0 ? cortada : guionNormal["Camila Herrera"](n, {} as PeticionLLM),
    });
    await ordenar("Tres ideas de leyendas cortas.");
    const deCamila = llamadas.filter((l) => l.agente === "Camila Herrera");
    expect(deCamila).toHaveLength(2);
    expect(deCamila[1].p.maxTokens).toBe(deCamila[0].p.maxTokens * 2);
    expect(tareas().map((t) => t.estado)).toEqual(["entregada", "entregada"]);
    expect(await bandeja("?filtro=avisos")).toHaveLength(0);
    // El reintento pasó por llamarConTope: tiene su propia fila de gasto.
    expect(db.prepare("SELECT COUNT(*) AS n FROM gastos WHERE concepto LIKE '%(reintento)'").get()).toMatchObject({ n: 1 });
    expect(rechazadas(db)).toEqual([{ concepto: expect.not.stringContaining("reintento"), detalle: cortada }]);
  });

  it("falla dos veces: se bloquea el hilo, avisa en la Bandeja y guarda los dos textos", async () => {
    const { ordenar, bandeja, tareas, llamadas, db } = await montar({
      ...guionNormal,
      "Camila Herrera": (n) => (n === 0 ? cortada : "esto no es JSON"),
    });
    const { hilo } = (await ordenar("Tres ideas de leyendas cortas.")).json();
    expect(llamadas.filter((l) => l.agente === "Camila Herrera")).toHaveLength(2);
    expect(tareas().map((t) => t.estado)).toEqual(["bloqueada", "bloqueada"]);
    const [a] = await bandeja("?filtro=avisos");
    expect(a).toMatchObject({ aviso: "error", hilo_id: hilo, leido: 0 });
    expect(a.contenido).toMatch(/Camila Herrera respondió dos veces/);
    expect(rechazadas(db).map((g) => g.detalle)).toEqual([cortada, "esto no es JSON"]);
  });

  it("el reintento también respeta el tope: sin margen no se llama", async () => {
    const guion = { ...guionNormal, "Camila Herrera": () => cortada };
    // Primera pasada: cuánto reserva la primera llamada de Camila.
    const medir = await montar(guion);
    await medir.ordenar("Uno.");
    const primera = (medir.db.prepare("SELECT estimado FROM gastos WHERE agente_id = 2 ORDER BY id").get() as { estimado: number }).estimado;
    // Con un tope de Camila que cubre la primera llamada pero no el reintento con el doble de salida.
    const { ordenar, bandeja, llamadas, db } = await montar(guion);
    db.prepare("UPDATE agentes SET tope_gasto = ? WHERE id = 2").run(primera + 0.00001);
    await ordenar("Uno.");
    expect(llamadas.filter((l) => l.agente === "Camila Herrera")).toHaveLength(1);
    expect((await bandeja("?filtro=avisos"))[0].aviso).toBe("tope");
  });
});

describe("reserva de peor caso", () => {
  it("cubre el gasto #27 (≈4.600 caracteres → 2.403 tokens reales, salida llena)", () => {
    const real = costoDe("claude-haiku-5-5", { entrada: 2403, salida: 1500 });
    expect(real).toBeCloseTo(0.0009903, 7);
    expect(costoMaximo("claude-haiku-5-5", "x".repeat(4597), 1500)).toBeGreaterThanOrEqual(real);
  });

  it("el esquema JSON cuenta en la reserva", async () => {
    const db = abrirBaseDeDatos(":memory:");
    const motor: ProveedorLLM = {
      nombre: "fijo", async probar() { return { ok: true, detalle: "ok" }; },
      async responder(p) { return { texto: "{}", tokensEntrada: 1, tokensSalida: 1, costoUsd: 0, costoEstimado: false, modelo: p.modelo }; },
    };
    const peticion = { modelo: "claude-haiku-5-5", sistema: "Eres X.", mensajes: [{ rol: "usuario" as const, texto: "Hola" }], maxTokens: 100 };
    await llamarConTope(db, motor, { agenteId: null, concepto: "sin esquema", peticion });
    await llamarConTope(db, motor, { agenteId: null, concepto: "con esquema", peticion: { ...peticion, esquemaJson: ESQUEMA_TURNO } });
    const [sin, con] = db.prepare("SELECT estimado FROM gastos ORDER BY id").all() as { estimado: number }[];
    const extra = costoDe("claude-haiku-5-5", { entrada: tokensAproximados(JSON.stringify(ESQUEMA_TURNO)), salida: 0 });
    // El redondeo se hace sobre el texto entero: puede variar en un token.
    expect(Math.abs(con.estimado - sin.estimado - extra)).toBeLessThanOrEqual(costoDe("claude-haiku-5-5", { entrada: 1, salida: 0 }) + 1e-12);
  });

  it("en un hilo con reintento, ninguna llamada cuesta más de lo reservado", async () => {
    const { db } = await montarConCobro();
    const filas = db.prepare("SELECT estimado, real FROM gastos").all() as { estimado: number; real: number }[];
    expect(filas.length).toBeGreaterThanOrEqual(4);
    for (const g of filas) expect(g.real).toBeLessThanOrEqual(g.estimado);
  });
});

/** Motor que cobra como el gasto #27: entrada a 1,91 caracteres por token y la salida entera. */
async function montarConCobro() {
  const base = await montar({});
  let camila = 0;
  const motor: ProveedorLLM = {
    nombre: "cobro",
    async probar() { return { ok: true, detalle: "ok" }; },
    async responder(p) {
      const agente = /^Eres ([^,]+),/.exec(p.sistema)![1];
      const entrada = Math.ceil((p.sistema.length + p.mensajes.reduce((n, m) => n + m.texto.length, 0) + JSON.stringify(p.esquemaJson ?? "").length) / 1.91);
      const msgs = agente === "Andrés Montoya"
        ? [{ para: "Camila Herrera", tipo: "orden", contenido: "Tres ideas de leyendas cortas." }]
        : [{ para: "Andrés Montoya", tipo: "resultado", contenido: "Tres ideas listas." }];
      const texto = agente === "Camila Herrera" && camila++ === 0 ? "cortada" : JSON.stringify({ mensajes: msgs.map((m) => ({ texto_largo: "", ...m })) });
      return { texto, tokensEntrada: entrada, tokensSalida: p.maxTokens, costoUsd: costoDe(p.modelo, { entrada, salida: p.maxTokens }), costoEstimado: false, modelo: p.modelo };
    },
  };
  const cred = credencialesEnMemoria();
  cred.guardar(CLAVE_ANTHROPIC, "sk-ant-prueba");
  const app = await crearServidor(base.db, { credenciales: cred, crearMotor: () => motor });
  await app.inject({ method: "POST", url: "/api/ordenes", payload: { contenido: "Tres ideas." } });
  await app.mensajeria.esperar();
  return { db: base.db };
}

describe("frenos", () => {
  it("máximo de mensajes por tarea", async () => {
    const { ordenar, bandeja, tareas, db } = await montar(guionNormal, { max_mensajes_tarea: "2" });
    const { hilo } = (await ordenar("Ficha del hombre de Taured.")).json();
    expect(tareas().map((t) => t.estado)).toEqual(["bloqueada", "bloqueada"]);
    const [a] = await bandeja("?filtro=avisos");
    expect(a).toMatchObject({ aviso: "limite_mensajes", hilo_id: hilo });
    expect(db.prepare("SELECT COUNT(*) AS n FROM gastos").get()).toMatchObject({ n: 1 });
  });

  it("máximo de pasos encadenados", async () => {
    const { ordenar, bandeja, llamadas } = await montar(guionNormal, { max_pasos: "2" });
    await ordenar("Ficha del hombre de Taured.");
    expect(llamadas).toHaveLength(2);
    expect((await bandeja("?filtro=avisos"))[0]).toMatchObject({ aviso: "limite_pasos" });
  });

  it("el tope mensual se revisa antes de cada llamada: sin margen no se llama y se avisa", async () => {
    const { ordenar, bandeja, llamadas, tareas } = await montar(guionNormal, { tope_mensual_usd: "0.0001" });
    await ordenar("Ficha del hombre de Taured.");
    expect(llamadas).toHaveLength(0);
    expect(tareas()[0].estado).toBe("bloqueada");
    const [a] = await bandeja("?filtro=avisos");
    expect(a.aviso).toBe("tope");
    expect(a.contenido).toMatch(/Tope mensual alcanzado/);
  });

  it("avisa una sola vez al pasar el 80 % del tope", async () => {
    const { ordenar, bandeja, db } = await montar(guionNormal, { tope_mensual_usd: "1" });
    db.prepare("INSERT INTO gastos (concepto, estimado, real) VALUES ('previo', 0.85, 0.85)").run();
    await ordenar("Uno.");
    await ordenar("Dos.");
    const avisos = (await bandeja("?filtro=avisos")).filter((x: { aviso: string }) => x.aviso === "tope_80");
    expect(avisos).toHaveLength(1);
  });

  it("Parar todo corta la llamada en curso al instante y nada nuevo arranca hasta Reanudar", async () => {
    let empezó!: () => void;
    const enCurso = new Promise<void>((ok) => { empezó = ok; });
    const { app, db, bandeja, tareas } = await montar({
      ...guionNormal,
      "Andrés Montoya": (_n, p) => new Promise<Msg[]>((_ok, mal) => {
        empezó();
        p.señal!.addEventListener("abort", () => mal(new ErrorDetenido()));
      }),
    });
    await app.inject({ method: "POST", url: "/api/ordenes", payload: { contenido: "Ficha." } });
    await enCurso;
    const inicio = Date.now();
    const r = await app.inject({ method: "POST", url: "/api/parar" });
    await app.mensajeria.esperar();
    expect(Date.now() - inicio).toBeLessThan(500);
    expect(r.json()).toMatchObject({ hilos: 1 });
    expect(tareas()[0].estado).toBe("bloqueada");
    expect((await bandeja("?filtro=avisos"))[0]).toMatchObject({ aviso: "parado" });
    // Se cuenta el peor caso de la llamada cortada.
    const g = db.prepare("SELECT estimado, real, concepto FROM gastos").get() as { estimado: number; real: number; concepto: string };
    expect(g.real).toBe(g.estimado);
    expect(g.concepto).toMatch(/detenido/);

    expect(leerAjustes(db).parado).toBe("1");
    expect((await app.inject({ method: "POST", url: "/api/ordenes", payload: { contenido: "Otra." } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: "/api/agentes/2/chat", payload: { tipo: "pregunta", contenido: "¿Hola?" } })).statusCode).toBe(409);
    expect((await app.inject({ method: "PUT", url: "/api/ajustes", payload: { parado: "0" } })).json().parado).toBe("1");
    expect((await app.inject({ method: "GET", url: "/api/estado" })).json()).toMatchObject({ parado: true });

    await app.inject({ method: "POST", url: "/api/reanudar" });
    expect((await app.inject({ method: "GET", url: "/api/estado" })).json()).toMatchObject({ parado: false });
  });
});

describe("detección de bucles", () => {
  it("dos agentes que se responden con lo mismo: se corta y se avisa", async () => {
    const { ordenar, bandeja, tareas, llamadas } = await montar({
      "Andrés Montoya": (n) => n === 0 ? [{ para: "Camila Herrera", tipo: "orden", contenido: "Investiga el hombre de Taured." }] : [],
      "Camila Herrera": () => [{ para: "Stanley Kubrick", tipo: "pregunta", contenido: "¿Qué tono usamos para la ficha del hombre de Taured?" }],
      "Stanley Kubrick": () => [{ para: "Camila Herrera", tipo: "pregunta", contenido: "¿Qué tono prefieres tú para la ficha?" }],
    }, { max_pasos: "20" });
    await ordenar("Ficha del hombre de Taured.");
    const [a] = await bandeja("?filtro=avisos");
    expect(a.aviso).toBe("bucle");
    expect(a.contenido).toMatch(/Camila Herrera y Stanley Kubrick/);
    expect(tareas().every((t) => t.estado === "bloqueada")).toBe(true);
    expect(llamadas.length).toBeLessThan(6);
  });

  it("alternar 6 mensajes entre los mismos dos agentes sin entregar nada también es bucle", async () => {
    const { ordenar, bandeja } = await montar({
      "Andrés Montoya": (n) => n === 0 ? [{ para: "Camila Herrera", tipo: "orden", contenido: "Investiga el hombre de Taured." }] : [],
      "Camila Herrera": (n) => [{ para: "Stanley Kubrick", tipo: "pregunta", contenido: ["¿Año del caso?", "¿Aeropuerto exacto?", "¿País del pasaporte?"][n % 3] + ` ${n}` }],
      "Stanley Kubrick": (n) => [{ para: "Camila Herrera", tipo: "observacion", contenido: ["Revisa el hotel.", "Mira la aduana.", "Busca la policía."][n % 3] + ` ${n}` }],
    }, { max_pasos: "30", max_mensajes_tarea: "100" });
    await ordenar("Ficha del hombre de Taured.");
    expect((await bandeja("?filtro=avisos"))[0].aviso).toBe("bucle");
  });

  it("un hilo que se queda sin siguiente paso se cierra con aviso", async () => {
    const { ordenar, bandeja } = await montar({ "Andrés Montoya": () => [] });
    await ordenar("Ficha.");
    expect((await bandeja("?filtro=avisos"))[0].aviso).toBe("sin_avance");
  });
});

describe("Bandeja", () => {
  it("filtra, marca como leído y cuenta lo pendiente", async () => {
    const { app, ordenar, bandeja } = await montar(guionNormal, { max_pasos: "1" });
    await ordenar("Uno.");
    expect((await bandeja()).length).toBe(1);
    expect(await bandeja("?filtro=resultados")).toHaveLength(0);
    expect(await bandeja("?filtro=avisos")).toHaveLength(1);
    expect((await app.inject({ method: "GET", url: "/api/bandeja?filtro=otro" })).statusCode).toBe(400);

    const estado = async () => (await app.inject({ method: "GET", url: "/api/estado" })).json().bandeja_sin_leer;
    expect(await estado()).toBe(1);
    const [a] = await bandeja();
    await app.inject({ method: "POST", url: `/api/bandeja/${a.id}/leido`, payload: { leido: true } });
    expect(await estado()).toBe(0);
    expect(await bandeja("?no_leidos=1")).toHaveLength(0);
    await app.inject({ method: "POST", url: `/api/bandeja/${a.id}/leido`, payload: { leido: false } });
    expect(await estado()).toBe(1);
    expect((await app.inject({ method: "POST", url: "/api/bandeja/leer-todo" })).json()).toEqual({ marcados: 1 });
    expect(await estado()).toBe(0);
  });

  it("sin Andrés activo no se acepta la orden", async () => {
    const { app, db } = await montar(guionNormal);
    db.exec("UPDATE agentes SET activo = 0 WHERE nombre LIKE 'Andr%'");
    const r = await app.inject({ method: "POST", url: "/api/ordenes", payload: { contenido: "Hola." } });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toMatch(/Andrés/);
  });
});

describe("migración y arranque de la 1D", () => {
  it("una base de la 1C gana los estados y columnas nuevas sin perder tareas", () => {
    const archivo = join(mkdtempSync(join(tmpdir(), "sl-1c-")), "vieja.db");
    const vieja = new DatabaseSync(archivo);
    vieja.exec(`CREATE TABLE tareas (id INTEGER PRIMARY KEY, video_id INTEGER, agente_id INTEGER, etapa TEXT NOT NULL,
      estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','en_curso','esperando_aprobacion','bloqueada','hecha')),
      intentos INTEGER NOT NULL DEFAULT 0, costo REAL NOT NULL DEFAULT 0);
      CREATE TABLE mensajes (id INTEGER PRIMARY KEY, de TEXT NOT NULL, para TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('orden','resultado','pregunta','observacion')),
      tarea_id INTEGER REFERENCES tareas(id), contenido TEXT NOT NULL, fecha TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO tareas (etapa, estado) VALUES ('guion', 'hecha');`);
    vieja.close();
    const db = abrirBaseDeDatos(archivo);
    expect(db.prepare("SELECT etapa, estado FROM tareas").get()).toMatchObject({ etapa: "guion", estado: "hecha" });
    db.prepare("INSERT INTO tareas (etapa, estado) VALUES ('x', 'entregada')").run();
    db.prepare("INSERT INTO tareas (etapa, estado) VALUES ('x', 'devuelta')").run();
    const cols = (db.prepare("PRAGMA table_info(mensajes)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(["de_id", "para_id", "salida_id", "costo", "leido", "aviso"]));
    expect(() => db.prepare("INSERT INTO tareas (etapa, estado) VALUES ('x', 'inventado')").run()).toThrow();
  });

  it("un hilo que trabajaba cuando se cerró la app queda bloqueado y avisado al abrirla", async () => {
    const { db } = await montar({});
    db.exec(`INSERT INTO tareas (id, hilo_id, agente_id, etapa, estado, titulo) VALUES (50, 50, 1, 'orden', 'en_curso', 'Vieja');
      INSERT INTO tareas (id, hilo_id, agente_id, ordenante_id, etapa, estado) VALUES (51, 50, 2, 1, 'orden', 'pendiente');`);
    const app2 = await crearServidor(db, { credenciales: credencialesEnMemoria(), crearMotor: () => motorGuion({}) });
    const b = (await app2.inject({ method: "GET", url: "/api/bandeja?filtro=avisos" })).json();
    expect(b[0]).toMatchObject({ aviso: "reinicio", hilo_id: 50 });
    expect(db.prepare("SELECT estado FROM tareas WHERE id = 51").get()).toMatchObject({ estado: "bloqueada" });
  });
});

describe("utilidades de mensajería", () => {
  it("resumen de 5 líneas, parecido y búsqueda de agentes por nombre", () => {
    expect(resumen5("1\n2\n3\n4\n5\n6\n7")).toBe("1\n2\n3\n4\n5\n…");
    expect(parecido("¿Qué tono usamos para la ficha?", "¿Qué tono usamos para la ficha?")).toBe(1);
    expect(parecido("Revisa el hotel", "Busca la policía")).toBe(0);
    const activos = [{ id: 1, nombre: "Andrés Montoya" }, { id: 2, nombre: "Camila Herrera" }] as never[];
    expect(buscarAgente(activos, "andres")).toMatchObject({ id: 1 });
    expect(buscarAgente(activos, "Camila Herrera")).toMatchObject({ id: 2 });
    expect(buscarAgente(activos, "Stanley")).toBeUndefined();
  });
});
