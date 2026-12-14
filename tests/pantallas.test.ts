import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { DatosLocales } from '../src/herramientas';
import { crearServidorMcp, EXTENSION_UI, MIME_PANTALLA, PANTALLAS } from '../src/mcp';
import { crearManejadorMcp } from '../src/mcp/http';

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
    expect((await c.listResources()).resources.map((r) => r.uri)).toEqual(['ui://hedge/cartera']);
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
    expect((await marta.listResources()).resources.map((r) => r.uri)).toEqual(['ui://hedge/cartera', 'ui://hedge/semana']);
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
    for (const p of PANTALLAS) {
      const guion = /<script>([\s\S]*)<\/script>/.exec(p.html)![1]!;
      expect(() => new Function(guion)).not.toThrow();
      expect(p.html).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
      expect(p.html).not.toMatch(/innerHTML|fetch\(|XMLHttpRequest|eval\(/);
      expect(p.uri.startsWith('ui://hedge/')).toBe(true);
    }
  });
});
