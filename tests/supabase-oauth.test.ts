import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatosLocales } from '../src/herramientas';
import { crearManejadorMcp } from '../src/mcp/http';
import {
  decidirAutorizacion, huellaOauth, pareceJwt, usuarioAnonimo, verAutorizacion, verificarTokenSupabase,
} from '../src/mcp/supabase-oauth';
import { type Plataforma } from '../src/plataforma';
import { plataformaEnPostgres } from '../src/plataforma/hedge-postgres';
import { type BaseDePruebas, hayBase, prepararBase } from './ayuda/base';

/**
 * OAuth con Supabase Auth (decisión D4), sin red: un Supabase de mentira contesta como su API. Lo que importa: un token
 * solo vale si es de OAuth, de este proyecto y Supabase lo da por bueno; la sesión del MCP sigue aunque el token se
 * renueve; y el permiso queda como un acceso más de la persona, que caduca y se retira igual que un token.
 */
const EMISOR = 'https://ref.supabase.co/auth/v1';
const jwt = (carga: Record<string, unknown>) =>
  `eyJhbGciOiJSUzI1NiJ9.${Buffer.from(JSON.stringify(carga)).toString('base64url')}.firma`;
const deOauth = (sub: string, extra: Record<string, unknown> = {}) => jwt({ iss: EMISOR, sub, client_id: 'cliente-chatgpt', aud: 'authenticated', ...extra });

interface Llamada { url: string; metodo: string; cabeceras: Record<string, string>; cuerpo: unknown }
/** Supabase Auth de mentira: los usuarios vivos y lo que contesta cada ruta. */
function supabaseFalso(vivos: Set<string>) {
  const llamadas: Llamada[] = [];
  const f = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    const cabeceras = Object.fromEntries(new Headers(init?.headers).entries());
    llamadas.push({ url: u, metodo: init?.method ?? 'GET', cabeceras, cuerpo: init?.body ? JSON.parse(String(init.body)) : null });
    const ruta = u.replace(EMISOR, '');
    const token = cabeceras.authorization?.replace(/^Bearer /, '') ?? '';
    const sub = token ? (JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { sub: string }).sub : '';
    if (ruta === '/user') return vivos.has(sub) ? Response.json({ id: sub }) : new Response('{"msg":"invalid JWT"}', { status: 401 });
    if (ruta === '/signup') return Response.json({ access_token: jwt({ iss: EMISOR, sub: 'anonimo-1' }), user: { id: 'anonimo-1' } });
    if (ruta === '/oauth/authorizations/aut-12345678') {
      return Response.json({ authorization_id: 'aut-12345678', redirect_uri: 'https://chatgpt.com/connector/oauth/callback', client: { id: 'c1', name: 'ChatGPT', uri: 'https://chatgpt.com' } });
    }
    if (ruta === '/oauth/authorizations/ya-decidida') return Response.json({ redirect_url: 'https://chatgpt.com/cb?code=x' });
    if (ruta === '/oauth/authorizations/aut-12345678/consent') {
      const accion = (JSON.parse(String(init!.body)) as { action: string }).action;
      return Response.json({ redirect_url: accion === 'approve' ? 'https://chatgpt.com/connector/oauth/callback?code=c0d1g0&state=s' : 'https://chatgpt.com/connector/oauth/callback?error=access_denied&state=s' });
    }
    return new Response('{"msg":"not found"}', { status: 404 });
  }) as typeof fetch;
  return { f, llamadas };
}

describe('OAuth con Supabase Auth', () => {
  it('un token solo vale si es de OAuth, de este proyecto y Supabase lo da por bueno', async () => {
    const s = supabaseFalso(new Set(['u-1']));
    const v = verificarTokenSupabase({ emisor: EMISOR, apikey: 'clave', fetch: s.f });
    expect(await v(deOauth('u-1'))).toEqual({ usuario: 'u-1', asistente: 'cliente-chatgpt' });
    // Supabase dice que no (caducado, firma mala, sesión cerrada).
    expect(await v(deOauth('u-2'))).toBeNull();
    // Sin client_id es una sesión cualquiera, no un permiso de OAuth; de otro proyecto, tampoco. Ni se pregunta.
    const antes = s.llamadas.length;
    expect(await v(jwt({ iss: EMISOR, sub: 'u-1' }))).toBeNull();
    expect(await v(deOauth('u-1', { iss: 'https://otro.supabase.co/auth/v1' }))).toBeNull();
    expect(await v('hedge_token-de-hedge')).toBeNull();
    expect(s.llamadas.length).toBe(antes);
    // La clave va en apikey y el token del usuario, en Authorization.
    expect(s.llamadas[0]!.cabeceras).toMatchObject({ apikey: 'clave', authorization: `Bearer ${deOauth('u-1')}` });
  });

  it('la huella de un permiso es estable, va firmada y no se confunde con un token', () => {
    expect(huellaOauth('secreto', 'u-1')).toBe(huellaOauth('secreto', 'u-1'));
    expect(huellaOauth('secreto', 'u-1')).not.toBe(huellaOauth('otro-secreto', 'u-1'));
    expect(huellaOauth('secreto', 'u-1')).toMatch(/^[0-9a-f]{64}$/);
    expect(pareceJwt(deOauth('u-1'))).toBe(true);
    expect(pareceJwt('hedge_abc')).toBe(false);
  });

  it('el permiso: un usuario anónimo, los detalles de quién pide y la decisión', async () => {
    const s = supabaseFalso(new Set());
    const c = { emisor: EMISOR, apikey: 'clave', fetch: s.f };
    const a = await usuarioAnonimo(c);
    expect(a.usuario).toBe('anonimo-1');
    expect(s.llamadas[0]).toMatchObject({ metodo: 'POST', url: `${EMISOR}/signup` });
    const d = await verAutorizacion(c, a.jwt, 'aut-12345678');
    expect(d).toEqual({ pedir: { id: 'aut-12345678', asistente: { id: 'c1', nombre: 'ChatGPT', web: 'https://chatgpt.com' }, vuelta: 'https://chatgpt.com/connector/oauth/callback' } });
    expect(await verAutorizacion(c, a.jwt, 'ya-decidida')).toEqual({ volver: 'https://chatgpt.com/cb?code=x' });
    expect(await decidirAutorizacion(c, a.jwt, 'aut-12345678', 'approve')).toMatch(/code=c0d1g0/);
    expect(await decidirAutorizacion(c, a.jwt, 'aut-12345678', 'deny')).toMatch(/error=access_denied/);
    expect(s.llamadas.at(-1)).toMatchObject({ metodo: 'POST', cuerpo: { action: 'deny' } });
    // Un id con cosas raras no llega a Supabase.
    await expect(verAutorizacion(c, a.jwt, '../user')).rejects.toThrow(/no es válida/);
  });

  it('la sesión del MCP sigue aunque el token se renueve, y es solo de esa persona', async () => {
    const datos = await DatosLocales.crear();
    const quien: Record<string, string> = { 'u-lucia': 'lucia-m', 'u-pablo': 'pablo-r' };
    let preguntas = 0;
    const m = crearManejadorMcp({
      datos,
      identificar: async (token) => {
        preguntas++;
        const sub = (JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { sub: string }).sub;
        return quien[sub] ? { huella: huellaOauth('s', sub), acceso: { cliente: quien[sub] } } : null;
      },
    });
    let token = deOauth('u-lucia', { iat: 1 });
    const t = new StreamableHTTPClientTransport(new URL('http://faro.test/mcp'), {
      fetch: (url, init) => {
        const h = new Headers(init?.headers);
        h.set('authorization', `Bearer ${token}`);
        return m(new Request(url, { ...init, headers: h }));
      },
    });
    const c = new Client({ name: 'chatgpt', version: '0' });
    await c.connect(t);
    const valor = async () => ((await c.callTool({ name: 'resumen_cartera', arguments: {} })).structuredContent as { cifras: { ref: string; valor: string }[] }).cifras.find((x) => x.ref === '{resumen.lucia.valor}')?.valor;
    expect(await valor()).toBe('28910.04');
    // Una hora después, otro token del mismo usuario: la misma sesión.
    token = deOauth('u-lucia', { iat: 3601 });
    expect(await valor()).toBe('28910.04');
    // El token de otra persona no puede usar esa sesión.
    token = deOauth('u-pablo');
    const r = await m(new Request('http://faro.test/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'mcp-session-id': t.sessionId!, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }),
    }));
    expect(r.status).toBe(404);
    // Un token de Hedge no pasa por la puerta de OAuth.
    const antes = preguntas;
    expect((await m(new Request('http://faro.test/mcp', { method: 'POST', headers: { authorization: 'Bearer hedge_no-existe' }, body: '{}' }))).status).toBe(401);
    expect(preguntas).toBe(antes);
  });
});

const hay = await hayBase();
describe.skipIf(!hay)('el permiso de OAuth en la base', () => {
  let b: BaseDePruebas;
  let p: Plataforma;
  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_oauth', { sembrar: true });
    p = plataformaEnPostgres({ app: b.app });
  }, 300_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  it('queda como un acceso de esa persona en su espacio: se ve en /conectar, dura sus treinta días mientras viva el espacio (decisión 102) y se retira', async () => {
    const { espacio, hasta } = await p.abrirEspacio({ horas: 2 });
    const lucia = p.para({ espacio, persona: 'lucia-m' });
    const huella = huellaOauth('secreto', 'u-lucia');
    const r = await lucia.accesos.vincular(huella, { nota: 'ChatGPT (conectado con OAuth)', dias: 30 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Date.parse(r.caduca!)).toBeGreaterThan(Date.parse(hasta!) + 29 * 86_400_000);
    expect(await p.accesoMcp(huella)).toEqual({ espacio, persona: 'lucia-m' });
    expect((await lucia.accesos.mios()).map((a) => a.nota)).toContain('ChatGPT (conectado con OAuth)');
    // Otra persona del espacio no lo ve ni lo retira.
    expect(await p.para({ espacio, persona: 'pablo-r' }).accesos.retirar(r.id)).toBe(false);
    expect(await lucia.accesos.retirar(r.id)).toBe(true);
    expect(await p.accesoMcp(huella)).toBeNull();
    // Cumplimiento no puede dar permisos.
    const ines = await p.para({ espacio, persona: null }).personas.directorio();
    const cumplimiento = ines.todas().find(([, u]) => u.rol === 'cumplimiento')![0];
    expect((await p.para({ espacio, persona: cumplimiento }).accesos.vincular(huellaOauth('secreto', 'u-ines'))).ok).toBe(false);
  }, 120_000);
});
