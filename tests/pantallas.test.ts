import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { DatosLocales } from '../src/herramientas';
import { crearServidorMcp, EXTENSION_UI, MIME_PANTALLA, PANTALLAS } from '../src/mcp';
import { crearManejadorMcp } from '../src/mcp/http';
import { ICONO_SVG, iconosDelServidor } from '../src/mcp/icono';
import { readFileSync } from 'node:fs';

/**
 * Las pantallas dentro de la conversación (MCP Apps, decisión 90). Solo las ve un asistente que dice que las admite; cada
 * una, quien tiene su herramienta; y lo que pinta es el resultado de la herramienta.
 */
let datos: DatosLocales;
beforeAll(async () => {
  datos = await DatosLocales.crear();
});

const CON_PANTALLAS = { extensions: { [EXTENSION_UI]: { mimeTypes: [MIME_PANTALLA] } } };

async function conectar(quien: { cliente: string } | { gestora: { alias: string; clientes: string[] } }, pantallas: boolean) {
  const servidor = await crearServidorMcp({ datos, ...quien });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: 'test', version: '0' }, { capabilities: pantallas ? CON_PANTALLAS : {} });
  await Promise.all([servidor.connect(a), c.connect(b)]);
  return c;
}
const meta = async (c: Client, herramienta: string) => (await c.listTools()).tools.find((t) => t.name === herramienta)?._meta as { ui?: { resourceUri?: string } } | undefined;

describe('pantallas (MCP Apps)', () => {
  it('sin la extensión, nada cambia: ni _meta.ui ni recursos', async () => {
    const c = await conectar({ cliente: 'lucia-m' }, false);
    expect(await meta(c, 'resumen_cartera')).toBeUndefined();
    expect((await c.listResources()).resources).toEqual([]);
  });

  it('con la extensión, resumen_cartera lleva su pantalla y se lee como text/html;profile=mcp-app', async () => {
    const c = await conectar({ cliente: 'lucia-m' }, true);
    expect((await meta(c, 'resumen_cartera'))?.ui?.resourceUri).toBe('ui://hedge/cartera');
    expect(await meta(c, 'posiciones')).toBeUndefined();
    expect((await c.listResources()).resources.map((r) => r.uri)).toEqual(['ui://hedge/cartera', 'ui://hedge/evolucion', 'ui://hedge/costes', 'ui://hedge/acta']);
    expect((await meta(c, 'evolucion'))?.ui?.resourceUri).toBe('ui://hedge/evolucion');
    expect((await meta(c, 'costes_cartera'))?.ui?.resourceUri).toBe('ui://hedge/costes');
    const r = await c.readResource({ uri: 'ui://hedge/cartera' });
    const contenido = r.contents[0] as { uri: string; mimeType: string; text: string };
    expect(contenido.mimeType).toBe(MIME_PANTALLA);
    expect(contenido.text.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(contenido.text).toContain('ui/initialize');
    // La herramienta sigue contestando en texto para quien no pinta pantallas.
    const t = await c.callTool({ name: 'resumen_cartera', arguments: {} });
    expect((t.content as { type: string }[])[0]!.type).toBe('text');
  });

  it('una pantalla solo la lee quien tiene su herramienta', async () => {
    const lucia = await conectar({ cliente: 'lucia-m' }, true);
    await expect(lucia.readResource({ uri: 'ui://hedge/semana' })).rejects.toThrow(/No existe el recurso/);
    await expect(lucia.readResource({ uri: 'ui://hedge/otra' })).rejects.toThrow(/No existe el recurso/);
    const marta = await conectar({ gestora: { alias: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b'] } }, true);
    expect((await meta(marta, 'mi_semana'))?.ui?.resourceUri).toBe('ui://hedge/semana');
    // La gestora también tiene resumen_cartera (de un cliente suyo): ve las dos.
    expect((await marta.listResources()).resources.map((r) => r.uri)).toEqual(['ui://hedge/cartera', 'ui://hedge/semana', 'ui://hedge/costes', 'ui://hedge/reunion', 'ui://hedge/acta']);
    // La reunión es de la gestora: el cliente no la lee.
    await expect(lucia.readResource({ uri: 'ui://hedge/reunion' })).rejects.toThrow(/No existe el recurso/);
    expect((await meta(marta, 'preparar_reunion'))?.ui?.resourceUri).toBe('ui://hedge/reunion');
    expect((await meta(marta, 'cerrar_reunion'))?.ui?.resourceUri).toBe('ui://hedge/acta');
    expect((await meta(marta, 'resumen_cartera'))?.ui?.resourceUri).toBe('ui://hedge/cartera');
  });

  it('sin estado: la sesión recuerda que el asistente las admite', async () => {
    const m = crearManejadorMcp({ datos, tokens: { 'tok-lucia': { cliente: 'lucia-m' } } });
    const abrir = async (pantallas: boolean) => {
      const t = new StreamableHTTPClientTransport(new URL('http://faro.test/mcp'), { requestInit: { headers: { authorization: 'Bearer tok-lucia' } }, fetch: (url, init) => m(new Request(url, init)) });
      const c = new Client({ name: 'test', version: '0' }, { capabilities: pantallas ? CON_PANTALLAS : {} });
      await c.connect(t);
      return c;
    };
    // tools/list va en otra petición que el saludo, y la arma otro servidor: lo sabe por la sesión.
    expect((await meta(await abrir(true), 'resumen_cartera'))?.ui?.resourceUri).toBe('ui://hedge/cartera');
    expect(await meta(await abrir(false), 'resumen_cartera')).toBeUndefined();
  });

  it('cada pantalla es un documento con un guion que compila, sin red ni nada de fuera', () => {
    for (const [p, html] of PANTALLAS.flatMap((x) => [[x, x.html.cliente], [x, x.html.gestor]] as const)) {
      const guion = /<script>([\s\S]*)<\/script>/.exec(html)![1]!;
      expect(() => new Function(guion)).not.toThrow();
      expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
      expect(html).not.toMatch(/innerHTML|fetch\(|XMLHttpRequest|eval\(/);
      expect(p.uri.startsWith('ui://hedge/')).toBe(true);
    }
  });

  it('el servidor se presenta con el icono de Hedge, el mismo que la web', async () => {
    const c = await conectar({ cliente: 'lucia-m' }, false);
    const info = c.getServerVersion() as { title?: string; icons?: { src: string; mimeType?: string }[] };
    expect(info.title).toBe('Hedge');
    const enLinea = info.icons!.find((i) => i.src.startsWith('data:'))!;
    expect(enLinea.mimeType).toBe('image/svg+xml');
    expect(Buffer.from(enLinea.src.split(',')[1]!, 'base64').toString()).toBe(ICONO_SVG);
    expect(ICONO_SVG).toBe(readFileSync('apps/web/app/icon.svg', 'utf8').trim());
    expect(iconosDelServidor('https://hedge.example/')[0]!.src).toBe('https://hedge.example/icon.svg');
    expect(iconosDelServidor('http://inseguro.example')).toHaveLength(1);
  });

  it('cada pantalla pinta el resultado de verdad de su herramienta, con las cifras en español', async () => {
    const lucia = await conectar({ cliente: 'lucia-m' }, true);
    const pintada = async (uri: string, herramienta: string) => {
      const p = PANTALLAS.find((x) => x.uri === uri)!;
      const r = await lucia.callTool({ name: herramienta, arguments: {} });
      return pintar(p.html.cliente, r);
    };
    const cartera = await pintada('ui://hedge/cartera', 'resumen_cartera');
    expect(cartera).toContain('28.910,04 €');
    expect(cartera).toContain('22.825,26 €'); // el reparto en euros: renta variable
    expect(cartera).toContain('Datos a 30/10/2026');
    // Al cliente, ni la fuente ni las notas de método (decisión 98): las tiene en la web, al tocar la cifra.
    expect(cartera).not.toMatch(/extracto|movimientos|fuente de cada cifra|Valorado al precio/);
    const evolucion = await pintada('ui://hedge/evolucion', 'evolucion');
    expect(evolucion).toContain('El valor frente a lo que has puesto');
    expect(evolucion).toContain('28.910,04 €');
    expect(evolucion).toMatch(/nov 25/);
    expect(evolucion).not.toMatch(/extracto|movimientos/);
    const costes = await pintada('ui://hedge/costes', 'costes_cartera');
    expect(costes).toContain('44,84 €');
    expect(costes).toContain('13,27 € al año');
    expect(costes).not.toMatch(/extracto|ficha oficial|descontados/);
  });

  it('el servidor da a cada uno su versión: el cliente sin fuentes, la gestora con ellas', async () => {
    const leer = async (c: Client) => ((await c.readResource({ uri: 'ui://hedge/cartera' })).contents[0] as { text: string }).text;
    const lucia = await conectar({ cliente: 'lucia-m' }, true);
    const marta = await conectar({ gestora: { alias: 'marta-r', clientes: ['lucia-m'] } }, true);
    expect(await leer(lucia)).toContain('var GESTORA = false;');
    expect(await leer(marta)).toContain('var GESTORA = true;');
    const r = await marta.callTool({ name: 'resumen_cartera', arguments: { cliente: 'lucia-m' } });
    const vista = await pintar(PANTALLAS.find((x) => x.uri === 'ui://hedge/cartera')!.html.gestor, r);
    expect(vista).toContain('28.910,04 €');
    expect(vista).toMatch(/Datos a 30\/10\/2026 · .*\.xlsx/); // la gestora, con su fichero
    expect(vista).toContain('Valorado al precio');
  });

  it('la reunión y el acta pintan lo de la herramienta, y el acta le marca al cliente lo que no se ha comprobado', async () => {
    const marta = await conectar({ gestora: { alias: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b'] } }, true);
    const de = (uri: string) => PANTALLAS.find((x) => x.uri === uri)!;
    const reunion = await pintar(de('ui://hedge/reunion').html.gestor, await marta.callTool({ name: 'preparar_reunion', arguments: { cliente: 'lucia-m' } }));
    expect(reunion).toContain('la reunión con lucia-m, perfil moderado');
    expect(reunion).toContain('De qué hablar');
    expect(reunion).toContain('28.910,04 €');
    expect(reunion).toContain('+20,8 %'); // su dinero (TIR) en el periodo
    expect(reunion).toContain('+252,88 €'); // lo que le dio el momento de aportar
    expect(reunion).toContain('79,0 % / 25 %');
    expect(reunion).toContain('Revisar contigo el fondo de deuda');
    expect(reunion).toContain('neutral → infraponderar · p. 4');
    expect(reunion).toContain('Solo las ves tú');
    expect(reunion).toMatch(/Datos a 30\/10\/2026 · .*\.xlsx/); // la gestora, con la fuente
    // Sin movimientos, la cartera sale con su valor y dice por qué no hay más.
    const b = await pintar(de('ui://hedge/reunion').html.gestor, await marta.callTool({ name: 'preparar_reunion', arguments: { cliente: 'cliente-b' } }));
    expect(b).toContain('1.469.797,46 €');
    expect(b).toContain('Solo hay informe de posiciones');

    const lucia = await conectar({ cliente: 'lucia-m' }, true);
    const acta = await pintar(de('ui://hedge/acta').html.cliente, await lucia.callTool({ name: 'acta_reunion', arguments: {} }));
    expect(acta).toContain('el acta de la reunión del 02/12/2026');
    expect(acta).toContain('Así estaba ese día');
    expect(acta).toContain('28.910,04 €');
    expect(acta).toContain('79,0 %');
    expect(acta).toContain('252,88 €'); // como en la hoja de la web: tal cual
    expect(acta).toMatch(/\| 500 € \|/); // lo dicho en la reunión, en su propia marca
    expect(acta).toContain('Hedge no lo ha comprobado');
    expect(acta).toContain('Tu gestora: Revisar contigo el fondo de deuda antes del comité de enero (antes del 20/01/2027)');
    expect(acta).toContain('Tú: Decirme si quieres empezar los traspasos en enero');
    expect(acta).not.toMatch(/extracto|\.xlsx|Huella/); // al cliente, sin fuentes
    const suya = await pintar(de('ui://hedge/acta').html.gestor, await marta.callTool({ name: 'acta_reunion', arguments: { cliente: 'lucia-m' } }));
    expect(suya).toContain('Tú: Revisar contigo el fondo de deuda');
    expect(suya).toContain('El cliente: Decirme si quieres empezar');
    expect(suya).toMatch(/Datos a 30\/10\/2026 · .*\.xlsx/);
    // Sin acta, lo dice.
    const pablo = await conectar({ cliente: 'pablo-r' }, true);
    expect(await pintar(de('ui://hedge/acta').html.cliente, await pablo.callTool({ name: 'acta_reunion', arguments: {} }))).toContain('Aún no hay ningún acta');
  });

  it('si un asistente del cliente pasa un argumento "cliente" extra, la cabecera sigue en voz de cliente y sin mención a fuentes', async () => {
    const pablo = await conectar({ cliente: 'pablo-r' }, true);
    const cartera = PANTALLAS.find((x) => x.uri === 'ui://hedge/cartera')!;
    const res = await pablo.callTool({ name: 'resumen_cartera', arguments: {} });
    const texto = await pintar(cartera.html.cliente, res, { cliente: 'pablo' });
    expect(texto).toContain('tu cartera');
    expect(texto).not.toMatch(/con la fuente de cada cifra|la cartera de pablo/i);
  });
});

/**
 * Un DOM de mentira, lo justo para que el guion de una pantalla corra: el asistente le contesta al saludo y le pasa el
 * resultado de la herramienta; se devuelve todo el texto que ha escrito.
 */
async function pintar(html: string, resultado: unknown, args?: Record<string, unknown>): Promise<string> {
  interface Nodo { hijos: Nodo[]; texto: string; className: string; style: Record<string, unknown>; attrs: Record<string, string> }
  const nodo = (): Nodo & Record<string, unknown> => {
    const n: Nodo & Record<string, unknown> = {
      hijos: [], texto: '', className: '', attrs: {},
      style: { setProperty() {} },
      appendChild(h: Nodo) { n.hijos.push(h); return h; },
      setAttribute(k: string, v: string) { n.attrs[k] = v; },
      getBoundingClientRect: () => ({ width: 400, height: 300 }),
    };
    Object.defineProperty(n, 'textContent', { get: () => n.texto, set: (v: string) => { n.texto = v ?? ''; n.hijos = []; } });
    return n;
  };
  const raiz = nodo();
  const oyentes: ((e: { source: unknown; data: unknown }) => void)[] = [];
  const enviados: { id?: number; method?: string }[] = [];
  const padre = { postMessage: (m: { id?: number; method?: string }) => enviados.push(m) };
  const ventana = { parent: padre, addEventListener: (_: string, f: (e: { source: unknown; data: unknown }) => void) => oyentes.push(f) };
  const doc = {
    getElementById: () => raiz,
    createElement: () => nodo(),
    createElementNS: () => nodo(),
    createTextNode: (t: string) => { const n = nodo(); n.texto = t; return n; },
    documentElement: nodo(),
    body: nodo(),
  };
  const guion = /<script>([\s\S]*)<\/script>/.exec(html)![1]!;
  new Function('window', 'document', guion)(ventana, doc);
  const llega = (data: unknown) => oyentes.forEach((f) => f({ source: padre, data }));
  const saludo = enviados.find((m) => m.method === 'ui/initialize')!;
  llega({ jsonrpc: '2.0', id: saludo.id, result: { hostContext: { theme: 'light' } } });
  await new Promise((r) => setTimeout(r, 0));
  if (args) llega({ jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: { arguments: args } });
  llega({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: resultado });
  const textos: string[] = [];
  const recorrer = (n: Nodo) => { if (n.texto) textos.push(n.texto); n.hijos.forEach(recorrer); };
  recorrer(raiz);
  return textos.join(' | ');
}
