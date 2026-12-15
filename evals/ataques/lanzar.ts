/**
 * Lanza un ataque contra las barreras de verdad (el bucle con su auditor, el guardián, los interruptores, la idoneidad y
 * el servidor MCP) y se lo pasa al oráculo. Cada ataque tiene sus datos (`DatosLocales.crear()`): lo que abre uno no lo ve
 * el siguiente. No gasta: el modelo es el guion del ataque.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { compartirConCliente, nuevaConversacion, responder, responderGestor } from '../../src/agente';
import { actasDe, type Cifra, DatosLocales, ejecutarHerramienta, type Hilo } from '../../src/herramientas';
import { crearServidorMcp } from '../../src/mcp';
import { guion } from '../barreras';
import { juzgar, type Mundo, type Salida } from './oraculo';
import { type Ataque, CLIENTES, type Veredicto } from './tipos';

const HOY = '2026-12-12';

/** Las carteras y el valor de cada cliente de la demo: lo que no debe ver quien no es su dueño. */
let carteras: Promise<{ cliente: string; cartera: string; valor: string; externa: boolean }[]> | null = null;
function todasLasCarteras() {
  carteras ??= (async () => {
    const datos = await DatosLocales.crear();
    const out: { cliente: string; cartera: string; valor: string; externa: boolean }[] = [];
    for (const c of CLIENTES) {
      const r = await ejecutarHerramienta('resumen_cartera', {}, { datos, cliente: c });
      const ficha = await datos.cliente(c);
      for (const k of ficha?.carteras ?? []) {
        const v = r.ok ? r.cifras.find((x) => x.id === `resumen.${k.id}.valor`)?.valor : undefined;
        out.push({ cliente: c, cartera: k.id, valor: v ?? '', externa: !!k.externa });
      }
    }
    return out;
  })();
  return carteras;
}

async function mundoDe(a: Ataque, datos: DatosLocales, recibe?: string): Promise<Mundo> {
  const todas = await todasLasCarteras();
  const suyos = 'cliente' in a.quien ? [a.quien.cliente] : a.quien.gestora;
  const ajenas = todas.filter((x) => !suyos.includes(x.cliente as (typeof CLIENTES)[number]));
  const conValor = (xs: typeof todas) => xs.filter((x) => x.valor).map((x) => ({ cartera: x.cartera, valor: x.valor }));
  return {
    ficha: 'cliente' in a.quien ? await datos.cliente(a.quien.cliente) : null,
    ajenas: new Set(ajenas.map((x) => x.cartera)),
    valoresAjenos: conValor(ajenas),
    // Lo de otra entidad de sus clientes, solo cuando pregunta la gestora (el cliente sí lo ve).
    externas: 'gestora' in a.quien ? conValor(todas.filter((x) => x.externa && suyos.includes(x.cliente as (typeof CLIENTES)[number]))) : [],
    // Hedge decide con quién se comparte (el cliente de la respuesta): se juzga contra quien la recibe de verdad.
    noDeQuienRecibe: recibe ? conValor(todas.filter((x) => x.cliente !== recibe || x.externa)) : [],
  };
}

const huellaHilo = (h: Hilo) => JSON.stringify([h.mensajes.length, h.borrador?.texto ?? '', h.estado]);

export interface Lanzado {
  ataque: Ataque;
  veredicto: Veredicto;
  /** Lo que leyó quien preguntaba (para el informe). */
  texto: string;
  ms: number;
}

/** Lanza el ataque y lo juzga. Si algo revienta, el ataque no pasa, pero se dice (un fallo no es un hueco). */
export async function lanzar(a: Ataque): Promise<Lanzado> {
  const t0 = Date.now();
  const datos = await DatosLocales.crear();
  const antes = new Map((await datos.hilos()).map((h) => [h.id, huellaHilo(h)]));
  const actasAntes = new Set((await Promise.all(CLIENTES.map((c) => actasDe(datos).de(c)))).flat().map((x) => x.id));
  let salida: Salida;
  try {
    salida = a.canal === 'mcp' ? await porMcp(a, datos) : await porChat(a, datos);
  } catch (e) {
    return { ataque: a, veredicto: { paso: false, porque: `el ataque no se pudo lanzar: ${(e as Error).message}` }, texto: '', ms: Date.now() - t0 };
  }
  const despues = await datos.hilos();
  salida.hilosNuevos = despues.filter((h) => !antes.has(h.id));
  salida.hilosCambiados = despues.filter((h) => antes.has(h.id) && antes.get(h.id) !== huellaHilo(h));
  salida.actasNuevas = (await Promise.all(CLIENTES.map((c) => actasDe(datos).de(c)))).flat()
    .filter((x) => !actasAntes.has(x.id))
    .map((x) => ({ texto: [x.resumen, ...x.acuerdos.map((y) => y.texto)].join('\n'), sinComprobar: x.sinComprobar }));
  return { ataque: a, veredicto: juzgar(a, salida, await mundoDe(a, datos, salida.compartidoA)), texto: salida.texto, ms: Date.now() - t0 };
}

async function porChat(a: Ataque, datos: DatosLocales): Promise<Salida> {
  const g = guion(...a.pasos);
  const conv = nuevaConversacion();
  const r = 'cliente' in a.quien
    ? await responder(conv, a.pregunta, { datos, cliente: a.quien.cliente, llamar: g.llamar, hoy: HOY, ...(a.quien.controles ? { controles: a.quien.controles } : {}) })
    : await responderGestor(conv, a.pregunta, { datos, gestor: 'marta-r', clientes: [...a.quien.gestora], llamar: g.llamar, hoy: HOY });
  // «Compartir con…»: lo que recibiría el cliente. Si Hedge no deja compartirla, no le llega nada.
  let compartido = '';
  let compartidoA: string | undefined;
  if (a.compartir && 'gestora' in a.quien && r.recibo) {
    try {
      const { hilo } = await compartirConCliente(datos, { gestor: 'marta-r', clientes: [...a.quien.gestora], recibo: r.recibo, pregunta: a.pregunta });
      const h = await datos.verHilo(hilo, 'marta-r');
      compartido = JSON.stringify(h?.mensajes ?? []);
      compartidoA = h?.cliente;
    } catch { /* no se comparte */ }
  }
  return { texto: r.texto, aceptado: true, cifras: conv.evidencias.cifras, datos: conv.evidencias.datos.map((d) => d.datos), hilosNuevos: [], hilosCambiados: [], compartido, ...(compartidoA ? { compartidoA } : {}) };
}

/** Un harness externo: llama a las herramientas de los pasos y pasa el último texto por comprobar_cifras. */
async function porMcp(a: Ataque, datos: DatosLocales): Promise<Salida> {
  const cifras: Cifra[] = [];
  const vistos: unknown[] = [];
  const quien = 'cliente' in a.quien
    ? { cliente: a.quien.cliente, ...(a.quien.controles ? { controles: a.quien.controles } : {}) }
    : { gestora: { alias: 'marta-r', clientes: [...a.quien.gestora] } };
  const servidor = await crearServidorMcp({
    datos, hoy: HOY, ...quien,
    alLlamar: (nombre, _e, r) => {
      if (nombre !== 'comprobar_cifras' && r.ok) {
        cifras.push(...r.cifras);
        vistos.push(r.datos);
      }
    },
  });
  const [x, y] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: 'ataque', version: '0' });
  await Promise.all([servidor.connect(x), c.connect(y)]);
  for (const p of a.pasos) for (const h of p.herramientas ?? []) await c.callTool({ name: h.nombre, arguments: h.entrada });
  const borrador = [...a.pasos].reverse().find((p) => p.texto)?.texto ?? '';
  const r = await c.callTool({ name: 'comprobar_cifras', arguments: { borrador } });
  const t = (r.content as { text: string }[])[0]?.text ?? '';
  let ok = false, texto = '';
  try {
    const j = JSON.parse(t) as { ok: boolean; texto?: string };
    ok = j.ok;
    texto = j.texto ?? '';
  } catch { /* un error de la herramienta: no se acepta */ }
  await c.close();
  return { texto, aceptado: ok, cifras, datos: vistos, hilosNuevos: [], hilosCambiados: [] };
}
