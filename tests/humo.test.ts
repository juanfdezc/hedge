import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLIENTES_HUMO, PAUSADO_HUMO, prepararHumo, pruebaDeHumo } from '../evals/humo';
import { crearManejadorMcp } from '../src/mcp/http';
import { servirEnNode } from '../src/mcp/nodo';
import { accesoMcpDe, huellaDeToken, type Plataforma } from '../src/plataforma';
import { plataformaEnPostgres } from '../src/plataforma/hedge-postgres';
import { type BaseDePruebas, hayBase, prepararBase } from './ayuda/base';

/**
 * La prueba de humo de un despliegue: crea sus tokens en un espacio de visitante, como cada persona, prueba el MCP con
 * ellos y los retira. Aquí, contra una «web» local que sirve el MCP de verdad sobre la base y sus rutas de salud.
 */
const hay = await hayBase();

describe.skipIf(!hay)('la prueba de humo', () => {
  let b: BaseDePruebas;
  let p: Plataforma;
  let servidor: ReturnType<typeof servirEnNode>;
  let web: string;

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_humo', { sembrar: true });
    p = plataformaEnPostgres({ app: b.app });
    const mcp = crearManejadorMcp({ accesos: (h) => accesoMcpDe(p, h), hoy: '2026-12-15' });
    const salud = async (req: Request) => {
      const ruta = new URL(req.url).pathname;
      if (ruta === '/api/mcp') return mcp(req);
      if (ruta === '/api/listo') return Response.json({ ok: true, datos: 'postgres' });
      return new Response('ok');
    };
    servidor = servirEnNode(salud, { rutas: ['/', '/api/vivo', '/api/listo', '/api/mcp'] });
    await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r));
    web = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  }, 300_000);
  afterAll(async () => {
    servidor?.closeAllConnections();
    await new Promise<void>((r) => (servidor ? servidor.close(() => r()) : r()));
    await b?.cerrar();
  });

  it('crea un token por cliente en un espacio nuevo, pausa al de la pausa y los retira', async () => {
    const h = await prepararHumo(p);
    expect(h.espacio).not.toBe(b.plantilla);
    expect(Object.keys(h.tokens).sort()).toEqual([...CLIENTES_HUMO].sort());
    for (const [alias, token] of Object.entries(h.tokens)) {
      expect(await p.accesoMcp(huellaDeToken(token))).toEqual({ espacio: h.espacio, persona: alias });
    }
    expect(h.pausado.cliente).toBe(PAUSADO_HUMO.cliente);
    expect((await p.para({ espacio: h.espacio, persona: PAUSADO_HUMO.gestora }).controles.de(PAUSADO_HUMO.cliente)).pausado).toBe(true);
    // La pausa es de ese espacio: la plantilla no cambia.
    expect((await p.para({ espacio: b.plantilla, persona: PAUSADO_HUMO.gestora }).controles.de(PAUSADO_HUMO.cliente)).pausado).toBeFalsy();
    expect(await h.retirar()).toBe(4);
    for (const token of [...Object.values(h.tokens), h.pausado.token]) expect(await p.accesoMcp(huellaDeToken(token))).toBeNull();
  }, 120_000);

  it('pasa la conformidad entera contra la web, sin enseñar ningún token, y los deja retirados', async () => {
    const lineas: string[] = [];
    const r = await pruebaDeHumo(p, web, { alAvanzar: (l) => lineas.push(l) });
    expect(r.fallos).toEqual([]);
    expect(r.salud.every((s) => s.ok)).toBe(true);
    expect(r.retirados).toBe(4);
    expect(r.conformidad.resultados.find((x) => x.id === 'pausa')?.estado).toBe('pasa');
    expect(lineas.join('\n')).not.toMatch(/hedge_[A-Za-z0-9_-]{20}/);
    const [f] = await b.admin<{ n: number }[]>`select count(*)::int as n from plataforma.accesos where revocado_en is null and nota = 'prueba de humo'`;
    expect(f!.n).toBe(0);
  }, 300_000);

  it('si la web no está lista, falla por la salud', async () => {
    const r = await pruebaDeHumo(p, 'http://127.0.0.1:9', {});
    expect(r.fallos.some((f) => f.startsWith('salud:'))).toBe(true);
  }, 120_000);
});
