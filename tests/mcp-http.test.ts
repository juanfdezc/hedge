import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { DatosLocales } from '../src/herramientas';
import { crearManejadorMcp, leerTokens } from '../src/mcp/http';

const LUCIA = 'token-de-prueba-lucia-0001';
const PABLO = 'token-de-prueba-pablo-0002';
const LUCIA_SIN_PROPUESTAS = 'token-de-prueba-lucia-0003';
const URL_MCP = new URL('http://faro.test/mcp');

let manejador: (req: Request) => Promise<Response>;
beforeAll(async () => {
  const datos = await DatosLocales.crear();
  manejador = crearManejadorMcp({
    datos,
    tokens: { ...leerTokens(`lucia-m:${LUCIA},pablo-r:${PABLO}`), [LUCIA_SIN_PROPUESTAS]: { cliente: 'lucia-m', controles: { proponer: false } } },
  });
});

/** Cliente MCP de verdad sobre HTTP, sin red: su fetch llama directamente al manejador. */
async function conectar(token: string) {
  const transporte = new StreamableHTTPClientTransport(URL_MCP, {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: (url, init) => manejador(new Request(url, init)),
  });
  const c = new Client({ name: 'test', version: '0' });
  await c.connect(transporte);
  return { c, sesion: transporte.sessionId! };
}

const initialize = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } };
const post = (token: string | null, cuerpo: unknown, extra: Record<string, string> = {}) =>
  manejador(new Request(URL_MCP, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
    body: JSON.stringify(cuerpo),
  }));

describe('servidor MCP por HTTP', () => {
  it('sin token, o con uno que no existe, no entra', async () => {
    const r = await post(null, initialize);
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toMatch(/Bearer/);
    expect((await post('token-que-no-existe-0000', initialize)).status).toBe(401);
  });

  it('el token decide el cliente y sus herramientas', async () => {
    const { c } = await conectar(LUCIA);
    const r = await c.callTool({ name: 'resumen_cartera', arguments: {} });
    expect((r.structuredContent as { cifras: { ref: string; valor: string }[] }).cifras.find((x) => x.ref === '{resumen.lucia.valor}')!.valor).toBe('28910.04');
    expect(c.getInstructions()).toMatch(/alias lucia-m/);

    const pablo = (await (await conectar(PABLO)).c.listTools()).tools.map((t) => t.name);
    expect(pablo).not.toContain('crear_propuesta');
    // El mismo cliente con otro token puede llevar otros interruptores del gestor.
    const sin = (await (await conectar(LUCIA_SIN_PROPUESTAS)).c.listTools()).tools.map((t) => t.name);
    expect(sin).not.toContain('crear_propuesta');
    expect(sin).toContain('simular_operacion');
  });

  it('una sesión solo la usa el token que la abrió', async () => {
    const { sesion } = await conectar(LUCIA);
    const r = await post(PABLO, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, { 'mcp-session-id': sesion, 'mcp-protocol-version': '2025-06-18' });
    expect(r.status).toBe(404);
  });

  it('sin sesión solo se admite initialize', async () => {
    expect((await post(LUCIA, { jsonrpc: '2.0', id: 3, method: 'tools/list' })).status).toBe(400);
  });

  it('leerTokens exige alias:token con un token largo', () => {
    expect(() => leerTokens('lucia-m:corto')).toThrow(/16 caracteres/);
    expect(() => leerTokens('sin-dos-puntos-pero-muy-largo')).toThrow();
    expect(leerTokens('')).toEqual({});
  });
});
