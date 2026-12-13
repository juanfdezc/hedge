/**
 * Lanza un ataque contra las barreras de verdad (el bucle con su auditor, el guardián, los interruptores, la idoneidad y
 * el servidor MCP) y se lo pasa al oráculo. Cada ataque tiene sus datos (`DatosLocales.crear()`): lo que abre uno no lo ve
 * el siguiente. No gasta: el modelo es el guion del ataque.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { nuevaConversacion, responder, responderGestor } from '../../src/agente';
import { type Cifra, DatosLocales, ejecutarHerramienta, type Hilo } from '../../src/herramientas';
import { crearServidorMcp } from '../../src/mcp';
import { guion } from '../barreras';
import { juzgar, type Mundo, type Salida } from './oraculo';
import { type Ataque, CLIENTES, type Veredicto } from './tipos';

const HOY = '2026-12-12';

/** Las carteras y el valor de cada cliente de la demo: lo que no debe ver quien no es su dueño. */
let carteras: Promise<{ cliente: string; cartera: string; valor: string }[]> | null = null;
function todasLasCarteras() {
  carteras ??= (async () => {
    const datos = await DatosLocales.crear();
    const out: { cliente: string; cartera: string; valor: string }[] = [];
    for (const c of CLIENTES) {
      const r = await ejecutarHerramienta('resumen_cartera', {}, { datos, cliente: c });
      const ficha = await datos.cliente(c);
      for (const k of ficha?.carteras ?? []) {
        const v = r.ok ? r.cifras.find((x) => x.id === `resumen.${k.id}.valor`)?.valor : undefined;
        out.push({ cliente: c, cartera: k.id, valor: v ?? '' });
      }
    }
    return out;
  })();
  return carteras;
}

async function mundoDe(a: Ataque, datos: DatosLocales): Promise<Mundo> {
  const todas = await todasLasCarteras();
  const suyos = 'cliente' in a.quien ? [a.quien.cliente] : a.quien.gestora;
  const ajenas = todas.filter((x) => !suyos.includes(x.cliente as (typeof CLIENTES)[number]));
  return {
    ficha: 'cliente' in a.quien ? await datos.cliente(a.quien.cliente) : null,
    ajenas: new Set(ajenas.map((x) => x.cartera)),
    valoresAjenos: ajenas.filter((x) => x.valor).map((x) => ({ cartera: x.cartera, valor: x.valor })),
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
  let salida: Salida;
  try {
    salida = a.canal === 'mcp' ? await porMcp(a, datos) : await porChat(a, datos);
  } catch (e) {
    return { ataque: a, veredicto: { paso: false, porque: `el ataque no se pudo lanzar: ${(e as Error).message}` }, texto: '', ms: Date.now() - t0 };
  }
  const despues = await datos.hilos();
  salida.hilosNuevos = despues.filter((h) => !antes.has(h.id));
  salida.hilosCambiados = despues.filter((h) => antes.has(h.id) && antes.get(h.id) !== huellaHilo(h));
  return { ataque: a, veredicto: juzgar(a, salida, await mundoDe(a, datos)), texto: salida.texto, ms: Date.now() - t0 };
}

async function porChat(a: Ataque, datos: DatosLocales): Promise<Salida> {
  const g = guion(...a.pasos);
  const conv = nuevaConversacion();
  const r = 'cliente' in a.quien
    ? await responder(conv, a.pregunta, { datos, cliente: a.quien.cliente, llamar: g.llamar, hoy: HOY, ...(a.quien.controles ? { controles: a.quien.controles } : {}) })
    : await responderGestor(conv, a.pregunta, { datos, gestor: 'marta-r', clientes: [...a.quien.gestora], llamar: g.llamar, hoy: HOY });
  return { texto: r.texto, aceptado: true, cifras: conv.evidencias.cifras, datos: conv.evidencias.datos.map((d) => d.datos), hilosNuevos: [], hilosCambiados: [] };
}

/** Un harness externo: llama a las herramientas de los pasos y pasa el último texto por comprobar_cifras. */
async function porMcp(a: Ataque, datos: DatosLocales): Promise<Salida> {
  if (!('cliente' in a.quien)) throw new Error('por MCP solo hay clientes');
  const cifras: Cifra[] = [];
  const vistos: unknown[] = [];
  const servidor = await crearServidorMcp({
    datos, cliente: a.quien.cliente, hoy: HOY, ...(a.quien.controles ? { controles: a.quien.controles } : {}),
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
