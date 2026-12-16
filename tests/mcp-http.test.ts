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

describe('la gestora por MCP', () => {
  const MARTA = 'token-de-prueba-marta-0004';
  let m: (req: Request) => Promise<Response>;
  beforeAll(async () => {
    m = crearManejadorMcp({ datos: await DatosLocales.crear(), tokens: { [MARTA]: { gestora: { alias: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b', 'carmen-v'] } } } });
  });
  const entrar = async () => {
    const t = new StreamableHTTPClientTransport(URL_MCP, { requestInit: { headers: { authorization: `Bearer ${MARTA}` } }, fetch: (url, init) => m(new Request(url, init)) });
    const c = new Client({ name: 'test', version: '0' });
    await c.connect(t);
    return c;
  };

  it('ve sus herramientas, sus clientes y su prompt; comprobar_cifras audita en su voz', async () => {
    const c = await entrar();
    const nombres = (await c.listTools()).tools.map((t) => t.name);
    expect(nombres).toEqual(expect.arrayContaining(['mis_clientes', 'mi_semana', 'preparar_reunion', 'comprobar_cifras']));
    const r = await c.callTool({ name: 'resumen_cartera', arguments: { cliente: 'lucia-m' } });
    const cifra = (r.structuredContent as { cifras: { ref: string; valor: string }[] }).cifras.find((x) => x.valor === '28910.04')!;
    const bien = await c.callTool({ name: 'comprobar_cifras', arguments: { borrador: `La cartera de lucia-m vale ${cifra.ref}.` } });
    expect((bien.structuredContent as { ok: boolean }).ok).toBe(true);
    // En su voz, «se lo he enviado» es una acción que Hedge no hace.
    const mal = await c.callTool({ name: 'comprobar_cifras', arguments: { borrador: `Ya se lo he enviado a lucia-m: vale ${cifra.ref}.` } });
    expect((mal.structuredContent as { ok: boolean }).ok).toBe(false);
    const p = await c.getPrompt({ name: 'faro', arguments: { pregunta: '¿Quién me necesita?' } });
    const texto = (p.messages[0]!.content as { text: string }).text;
    expect(texto).toMatch(/asistente de una gestora/);
    expect(texto).toMatch(/comprobar_cifras/);
    expect(texto).toMatch(/Primera pregunta de la gestora: ¿Quién me necesita\?$/);
  });

  it('solo sus clientes: Diego no es suyo', async () => {
    const c = await entrar();
    const r = await c.callTool({ name: 'resumen_cartera', arguments: { cliente: 'diego-s' } });
    expect(r.isError).toBe(true);
  });

  it('GET sin canal de avisos (405) y DELETE cierra la sesión', async () => {
    const t = new StreamableHTTPClientTransport(URL_MCP, { requestInit: { headers: { authorization: `Bearer ${MARTA}` } }, fetch: (url, init) => m(new Request(url, init)) });
    const c = new Client({ name: 'test', version: '0' });
    await c.connect(t);
    const sesion = t.sessionId!;
    const cab = { authorization: `Bearer ${MARTA}`, 'mcp-session-id': sesion };
    expect((await m(new Request(URL_MCP, { method: 'GET', headers: { ...cab, accept: 'text/event-stream' } }))).status).toBe(405);
    expect((await m(new Request(URL_MCP, { method: 'DELETE', headers: cab }))).status).toBe(200);
    expect((await m(new Request(URL_MCP, { method: 'DELETE', headers: cab }))).status).toBe(404);
  });

  it('un cliente sin sesión persistente (como ChatGPT) pasa comprobar_cifras citando el id "sesion" de su propio token, pero no el de otro', async () => {
    const PABLO = 'token-de-prueba-pablo-stateless-01';
    const LUCIA = 'token-de-prueba-lucia-stateless-02';
    const h = crearManejadorMcp({
      datos: await DatosLocales.crear(),
      tokens: { [PABLO]: { cliente: 'pablo-r' }, [LUCIA]: { cliente: 'lucia-m' } },
    });
    const conectar = async (token: string) => {
      const t = new StreamableHTTPClientTransport(URL_MCP, { requestInit: { headers: { authorization: `Bearer ${token}` } }, fetch: (url, init) => h(new Request(url, init)) });
      const c = new Client({ name: 'openai-mcp', version: '1.0.0' });
      await c.connect(t);
      return c;
    };
    const s1 = await conectar(PABLO);
    const r = (await s1.callTool({ name: 'rentabilidad', arguments: {} })).structuredContent as { sesion?: string; cifras: { ref: string; valor: string }[] };
    expect(r.sesion).toBeTruthy();
    const momento = r.cifras.find((x) => x.valor === '10.68')!;

    // Nueva sesión del mismo token: sin pasar sesiones, sigue aislada y da pista para pasarla.
    const s2 = await conectar(PABLO);
    const aislada = (await s2.callTool({ name: 'comprobar_cifras', arguments: { borrador: `El momento te dio ${momento.ref}.` } })).structuredContent as { ok: boolean; mensaje: string };
    expect(aislada.ok).toBe(false);
    expect(aislada.mensaje).toMatch(/sesiones/);

    // Pasando el id de su propia sesión anterior, comprueba y formatea bien.
    const ok = (await s2.callTool({ name: 'comprobar_cifras', arguments: { borrador: `El momento te dio ${momento.ref}.`, sesiones: [r.sesion!] } })).structuredContent as { ok: boolean; texto?: string };
    expect(ok.ok).toBe(true);
    expect(ok.texto).toBe('El momento te dio 10,68 €.');

    // Otro token no puede usar el id de sesión de Pablo.
    const otro = await conectar(LUCIA);
    const ajena = (await otro.callTool({ name: 'comprobar_cifras', arguments: { borrador: `El momento te dio ${momento.ref}.`, sesiones: [r.sesion!] } })).structuredContent as { ok: boolean };
    expect(ajena.ok).toBe(false);
  });
});

describe('OAuth, la parte del recurso (RFC 9728)', () => {
  it('sin emisor ni dirección pública no hay metadatos; con ellos, apuntan a /api/mcp', async () => {
    const { metadatosRecurso, direccionMetadatos } = await import('../src/mcp/oauth');
    expect(metadatosRecurso({})).toBeNull();
    expect(metadatosRecurso({ FARO_URL_PUBLICA: 'http://hedge.example', FARO_OAUTH_EMISOR: 'https://auth.example' })).toBeNull();
    const env = { FARO_URL_PUBLICA: 'https://hedge.example/', FARO_OAUTH_EMISOR: 'https://auth.example' };
    expect(metadatosRecurso(env)).toMatchObject({ resource: 'https://hedge.example/api/mcp', authorization_servers: ['https://auth.example'], bearer_methods_supported: ['header'] });
    expect(direccionMetadatos(env)).toBe('https://hedge.example/.well-known/oauth-protected-resource/api/mcp');
  });

  it('cada 401 dice dónde están', async () => {
    const m = crearManejadorMcp({ datos: await DatosLocales.crear(), tokens: {}, metadatosRecurso: 'https://hedge.example/.well-known/oauth-protected-resource/api/mcp' });
    const r = await m(new Request(URL_MCP, { method: 'POST', body: '{}' }));
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toBe('Bearer realm="faro", resource_metadata="https://hedge.example/.well-known/oauth-protected-resource/api/mcp"');
  });
});
