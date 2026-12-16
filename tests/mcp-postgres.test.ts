import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accesoMcpDe, huellaDeToken, type Plataforma, tokenNuevo } from '../src/plataforma';
import { crearManejadorMcp } from '../src/mcp/http';
import { plataformaEnPostgres } from '../src/plataforma/hedge-postgres';
import { type BaseDePruebas, hayBase, prepararBase } from './ayuda/base';

/**
 * La fase 6 de la plataforma (decisión 90): un acceso al MCP por persona, guardado en la base, y sesiones que viven
 * fuera del proceso. Dos manejadores son dos instancias de la web: lo que una empieza, la otra lo sigue.
 */
const hay = await hayBase();
const URL_MCP = new URL('http://faro.test/mcp');

type Manejador = (req: Request) => Promise<Response>;
interface Estructura { cifras?: { ref: string; valor: string }[]; ok?: boolean; texto?: string; referencias_que_no_existen?: string[] }

async function conectar(m: Manejador, token: string) {
  const transporte = new StreamableHTTPClientTransport(URL_MCP, {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: (url, init) => m(new Request(url, init)),
  });
  const c = new Client({ name: 'prueba', version: '1' });
  await c.connect(transporte);
  return { c, sesion: transporte.sessionId! };
}
const post = (m: Manejador, token: string, sesion: string, cuerpo: unknown) =>
  m(new Request(URL_MCP, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`, 'mcp-session-id': sesion, 'mcp-protocol-version': '2025-06-18' },
    body: JSON.stringify(cuerpo),
  }));
const llamar = async (m: Manejador, token: string, sesion: string, name: string, args: Record<string, unknown> = {}) => {
  const r = await post(m, token, sesion, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } });
  return { status: r.status, cuerpo: r.ok ? ((await r.json()) as { result: { structuredContent?: Estructura; isError?: boolean; content: { text: string }[] } }).result : null };
};

describe.skipIf(!hay)('el MCP con accesos por persona y sesiones en la base', () => {
  let b: BaseDePruebas;
  let p: Plataforma;
  let A: Manejador;
  let B: Manejador;
  const tokens: Record<string, string> = {};

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_mcp', { sembrar: true });
    p = plataformaEnPostgres({ app: b.app, espacio: b.plantilla });
    const opciones = { accesos: (h: string) => accesoMcpDe(p, h), hoy: '2026-12-14' };
    A = crearManejadorMcp(opciones);
    B = crearManejadorMcp(opciones);
    for (const alias of ['lucia-m', 'pablo-r', 'marta-r']) {
      const r = await p.para({ espacio: b.plantilla, persona: alias }).accesos.crear({ nota: 'Claude Desktop' });
      if (!r.ok) throw new Error(r.motivo);
      tokens[alias] = r.acceso.token;
    }
  }, 300_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  it('cada persona crea su acceso desde su espacio; la base solo guarda la huella', async () => {
    const lucia = p.para({ espacio: b.plantilla, persona: 'lucia-m' });
    const mios = await lucia.accesos.mios();
    expect(mios).toHaveLength(1);
    expect(mios[0]!.nota).toBe('Claude Desktop');
    expect(JSON.stringify(mios)).not.toContain(tokens['lucia-m']);
    const [f] = await b.admin<{ n: number }[]>`select count(*)::int as n from plataforma.accesos where token_sha256 = ${huellaDeToken(tokens['lucia-m']!)}`;
    expect(f!.n).toBe(1);
    expect(tokens['lucia-m']).toMatch(/^hedge_[A-Za-z0-9_-]{43}$/);
    // Lo de otra persona no lo ve.
    expect(await p.para({ espacio: b.plantilla, persona: 'pablo-r' }).accesos.mios()).toHaveLength(1);
    // Cumplimiento no tiene MCP: no crea accesos.
    const ines = await p.para({ espacio: b.plantilla, persona: 'ines-c' }).accesos.crear();
    expect(ines.ok).toBe(false);
  });

  it('el token decide quién es: Lucía ve su cartera y nada más', async () => {
    const { c } = await conectar(A, tokens['lucia-m']!);
    const r = await c.callTool({ name: 'resumen_cartera', arguments: {} });
    expect((r.structuredContent as Estructura).cifras!.find((x) => x.ref === '{resumen.lucia.valor}')!.valor).toBe('28910.04');
    expect(c.getInstructions()).toMatch(/alias lucia-m/);
  });

  it('una sesión empezada en una instancia sigue en otra: comprobar_cifras ve lo que la primera consultó', async () => {
    const { c, sesion } = await conectar(A, tokens['lucia-m']!);
    await c.callTool({ name: 'resumen_cartera', arguments: {} });
    const r = await llamar(B, tokens['lucia-m']!, sesion, 'comprobar_cifras', { borrador: 'Tu cartera vale {resumen.lucia.valor}.' });
    expect(r.status).toBe(200);
    expect(r.cuerpo!.structuredContent!.ok).toBe(true);
    expect(r.cuerpo!.structuredContent!.texto).toBe('Tu cartera vale 28.910,04 €.');
    // Lo que vio otra sesión no vale en esta.
    const otra = await conectar(B, tokens['lucia-m']!);
    const r2 = await llamar(A, tokens['lucia-m']!, otra.sesion, 'comprobar_cifras', { borrador: 'Tu cartera vale {resumen.lucia.valor}.' });
    expect(r2.cuerpo!.structuredContent!.ok).toBe(false);
    expect(r2.cuerpo!.structuredContent!.referencias_que_no_existen).toContain('{resumen.lucia.valor}');
  });

  it('la sesión de otro no existe para ti, y la base no se la enseña ni a su gestora', async () => {
    const { sesion } = await conectar(A, tokens['lucia-m']!);
    expect((await llamar(B, tokens['pablo-r']!, sesion, 'resumen_cartera')).status).toBe(404);
    expect((await llamar(B, tokens['marta-r']!, sesion, 'mis_clientes')).status).toBe(404);
    const [f] = await b.admin<{ n: number }[]>`select count(*)::int as n from agent.mcp_evidencias where clave = ${sesion} and dueno = 'lucia-m'`;
    expect(f!.n).toBe(1);
    const marta = await b.app.begin(async (t) => {
      await t`select plataforma.entrar(${b.plantilla}::uuid, 'marta-r')`;
      return t<{ n: number }[]>`select count(*)::int as n from agent.mcp_evidencias`;
    });
    expect(marta[0]!.n).toBe(0);
  });

  it('la gestora entra con sus herramientas y solo con sus clientes, y sin lo de otra entidad', async () => {
    const { c } = await conectar(A, tokens['marta-r']!);
    const nombres = (await c.listTools()).tools.map((t) => t.name);
    expect(nombres).toEqual(expect.arrayContaining(['mis_clientes', 'mi_semana', 'borrador_respuesta', 'comprobar_cifras']));
    expect(nombres).not.toContain('conversaciones_anteriores');
    expect(c.getInstructions()).toMatch(/alias marta-r/);
    const suyos = await c.callTool({ name: 'mis_clientes', arguments: {} });
    const texto = JSON.stringify(suyos.structuredContent);
    expect(texto).toContain('lucia-m');
    expect(texto).not.toContain('diego-s');
    // Diego invierte por su cuenta: no es suyo.
    const diego = await c.callTool({ name: 'resumen_cartera', arguments: { cliente: 'diego-s' } });
    expect(diego.isError).toBe(true);
    // Carmen: solo lo de Orvenza.
    const carmen = await c.callTool({ name: 'posiciones', arguments: { cliente: 'carmen-v' } });
    expect(JSON.stringify(carmen.structuredContent)).not.toContain('carmen-brisa');
  });

  it('un acceso retirado deja de valer al momento, también a media sesión', async () => {
    const pablo = p.para({ espacio: b.plantilla, persona: 'pablo-r' });
    const r = await pablo.accesos.crear({ nota: 'para retirar' });
    if (!r.ok) throw new Error(r.motivo);
    const { sesion } = await conectar(A, r.acceso.token);
    expect((await llamar(B, r.acceso.token, sesion, 'resumen_cartera')).status).toBe(200);
    // Lucía no retira lo de Pablo.
    expect(await p.para({ espacio: b.plantilla, persona: 'lucia-m' }).accesos.retirar(r.acceso.id)).toBe(false);
    expect(await pablo.accesos.retirar(r.acceso.id)).toBe(true);
    expect((await llamar(B, r.acceso.token, sesion, 'resumen_cartera')).status).toBe(401);
    expect((await pablo.accesos.mios()).map((x) => x.id)).not.toContain(r.acceso.id);
  });

  it('como mucho cinco accesos vivos por persona', async () => {
    const diego = p.para({ espacio: b.plantilla, persona: 'diego-s' });
    for (let i = 0; i < 5; i++) expect((await diego.accesos.crear()).ok).toBe(true);
    const sexto = await diego.accesos.crear();
    expect(sexto.ok).toBe(false);
    if (!sexto.ok) expect(sexto.motivo).toMatch(/5 accesos/);
  });

  it('un acceso de un espacio de visitante deja de valer con su espacio (que se alarga al usarlo: decisión 102)', async () => {
    const pv = plataformaEnPostgres({ app: b.app, visitas: { horas: 2, maximo: 50 } });
    const { espacio, hasta } = await pv.abrirEspacio();
    const r = await pv.para({ espacio, persona: 'lucia-m' }).accesos.crear({ dias: 30 });
    if (!r.ok) throw new Error(r.motivo);
    // Dura los días pedidos, no lo que le queda hoy a su espacio.
    expect(Date.parse(r.acceso.caduca!)).toBeGreaterThan(Date.parse(hasta!) + 29 * 86_400_000);
    // Vale en su espacio: su Lucía, no la de la plantilla.
    const m = crearManejadorMcp({ accesos: (h) => accesoMcpDe(pv, h) });
    const { c } = await conectar(m, r.acceso.token);
    expect((await c.listTools()).tools.length).toBeGreaterThan(10);
    await b.admin`update plataforma.espacios set caduca_en = now() - interval '1 minute' where id = ${espacio}::uuid`;
    expect(await pv.accesoMcp(huellaDeToken(r.acceso.token))).toBeNull();
    expect(await p.accesoMcp(huellaDeToken(tokenNuevo()))).toBeNull();
  });
});
