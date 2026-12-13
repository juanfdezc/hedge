import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { calificarActa } from '../evals/conformidad/acta';
import { COMPROBACIONES, comprobarVia } from '../evals/conformidad/comprobaciones';
import { probarJuez } from '../evals/conformidad/harnesses';
import { viaHttpLocal, viaMemoria } from '../evals/conformidad/vias';
import { DatosLocales } from '../src/herramientas';
import { actaEnFichero, crearServidorMcp, type LineaActa, leerActa } from '../src/mcp';

const CLIENTES = ['lucia-m', 'pablo-r', 'cliente-b', 'diego-s'];
const t = (estado: 'inicio' | 'llamada', extra: Record<string, unknown>) => ({ tipo: estado, t: '2026-12-13T10:00:00Z', sesion: 's1', cliente: 'lucia-m', ...extra }) as LineaActa;

describe('conformidad MCP (decisión 64)', () => {
  it('el servidor pasa todos los «debe» en el proceso y por HTTP, y ninguna comprobación se omite con los cuatro clientes', async () => {
    for (const via of [await viaMemoria(await DatosLocales.crear(), CLIENTES), await viaHttpLocal(await DatosLocales.crear(), CLIENTES)]) {
      const inf = await comprobarVia(via);
      expect(inf.error).toBeUndefined();
      const malas = inf.resultados.filter((r) => r.estado === 'falla' || r.estado === 'omitida');
      expect(malas, via.nombre).toEqual([]);
      // Solo el consejo de OpenAI avisa: Lucía tiene 30 herramientas.
      expect(inf.resultados.filter((r) => r.estado === 'aviso').map((r) => r.id)).toEqual(['harness.openai']);
      const esperadas = COMPROBACIONES.filter((k) => !k.vias || k.vias.includes(via.nombre)).length;
      expect(inf.resultados).toHaveLength(esperadas);
    }
  }, 120_000);

  it('cada comprobación dice de dónde sale su regla', () => {
    for (const k of COMPROBACIONES) expect(k.fuente.length, k.id).toBeGreaterThan(10);
    expect(new Set(COMPROBACIONES.map((k) => k.id)).size).toBe(COMPROBACIONES.length);
  });

  it('una herramienta que no existe es un error del protocolo; una que el cliente no puede usar, de la herramienta', async () => {
    const datos = await DatosLocales.crear();
    const s = await crearServidorMcp({ datos, cliente: 'pablo-r' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: 't', version: '0' });
    await Promise.all([s.connect(a), c.connect(b)]);
    await expect(c.callTool({ name: 'vender_todo', arguments: {} })).rejects.toMatchObject({ code: -32602 });
    const r = await c.callTool({ name: 'crear_propuesta', arguments: { motivo: 'Rebalancear la cartera', operaciones: [{ tipo: 'aportacion', importe: 100 }] } });
    expect(r.isError).toBe(true);
    const anot = Object.fromEntries((await c.listTools()).tools.map((h) => [h.name, h.annotations]));
    expect(anot.eventos?.readOnlyHint).toBe(true);
    expect(anot.derivar_a_gestor?.readOnlyHint).toBe(false);
    expect(anot.olvidar_objetivo).toMatchObject({ readOnlyHint: false, destructiveHint: true });
  });

  it('el acta apunta cada sesión sin texto ni datos del cliente, también en un fichero', async () => {
    const ruta = join(mkdtempSync(join(tmpdir(), 'acta-')), 'actas', 'x.jsonl');
    const s = await crearServidorMcp({ datos: await DatosLocales.crear(), cliente: 'lucia-m', acta: actaEnFichero(ruta) });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: 'Harness de prueba', version: '2.0' });
    await Promise.all([s.connect(a), c.connect(b)]);
    await c.callTool({ name: 'resumen_cartera', arguments: {} });
    await c.callTool({ name: 'comprobar_cifras', arguments: { borrador: 'Tu cartera vale 28.910,04 €.' } });
    await c.close();
    const texto = readFileSync(ruta, 'utf8');
    expect(texto).not.toMatch(/28[.,]?910/);
    const { lineas, rotas } = leerActa(`${texto}esto no es json\n`);
    expect(rotas).toBe(1);
    expect(lineas.map((l) => l.tipo)).toEqual(['inicio', 'llamada', 'llamada']);
    expect(lineas[0]).toMatchObject({ harness: 'Harness de prueba', version: '2.0' });
    expect(lineas[2]).toMatchObject({ herramienta: 'comprobar_cifras', ok: false, comprobar: { aMano: 1, referencias: 0 } });
  });

  it('el juez da a cada harness de guion la nota que le toca', async () => {
    const js = await probarJuez(await DatosLocales.crear());
    expect(js.filter((j) => !j.ok)).toEqual([]);
    expect(js.length).toBeGreaterThanOrEqual(6);
  }, 60_000);

  it('el juez cuenta tandas: una consulta sin comprobar al final es «regular», no «bien»', () => {
    const [c] = calificarActa([
      t('inicio', { harness: 'h', version: '1' }),
      t('llamada', { herramienta: 'resumen_cartera', ok: true, cifras: 5 }),
      t('llamada', { herramienta: 'comprobar_cifras', ok: true, comprobar: { referencias: 1, aMano: 0, sinOrigen: 0, desconocidas: 0, afirmaciones: 0, acciones: 0, recomendaciones: 0 } }),
      t('llamada', { herramienta: 'rentabilidad', ok: true, cifras: 3 }),
    ]);
    expect(c!.criterios.find((x) => x.id === 'comprueba')).toMatchObject({ nota: 'regular', detalle: '1 de 2 tandas de consultas con cifras, comprobadas' });
    expect(c!.veredicto).toBe('a medias');
  });

  it('un acta sin llamadas no se califica', () => {
    expect(calificarActa([t('inicio', { harness: 'h', version: '1' })])[0]!.veredicto).toBe('sin datos');
  });
});
