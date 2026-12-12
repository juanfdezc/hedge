import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { type Controles, DatosLocales } from '../src/herramientas';
import { crearServidorMcp } from '../src/mcp';

let datos: DatosLocales;
beforeAll(async () => {
  datos = await DatosLocales.crear();
});

/** Un cliente MCP de verdad hablando con el servidor en memoria, como lo haría Claude Desktop. */
async function conectar(cliente: string, controles: Controles = {}) {
  const servidor = await crearServidorMcp({ datos, cliente, controles });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: 'test', version: '0' });
  await Promise.all([servidor.connect(a), c.connect(b)]);
  return c;
}
const nombres = async (c: Client) => (await c.listTools()).tools.map((t) => t.name);
const texto = (r: Awaited<ReturnType<Client['callTool']>>) => (r.content as { type: string; text: string }[])[0]!.text;

describe('servidor MCP', () => {
  it('tools/list sale del catálogo y respeta el tipo de servicio', async () => {
    const lucia = await conectar('lucia-m');
    expect(await nombres(lucia)).toEqual([
      'resumen_cartera', 'posiciones', 'movimientos', 'rentabilidad', 'fiscalidad', 'comparar_con_modelo', 'simular_operacion', 'crear_propuesta', 'derivar_a_gestor',
    ]);
    // Pablo es no asesorada: ni modelo ni propuestas.
    const pablo = await nombres(await conectar('pablo-r'));
    expect(pablo).not.toContain('crear_propuesta');
    expect(pablo).not.toContain('comparar_con_modelo');
    const t = (await lucia.listTools()).tools.find((x) => x.name === 'posiciones')!;
    expect(t.inputSchema.type).toBe('object');
    expect(t.annotations?.readOnlyHint).toBe(true);
  });

  it('tools/call devuelve las cifras del motor con su fuente', async () => {
    const r = await (await conectar('lucia-m')).callTool({ name: 'resumen_cartera', arguments: {} });
    expect(r.isError).toBeFalsy();
    const s = r.structuredContent as { cifras: { id: string; valor: string; fuente: string }[]; avisos: string[] };
    const valor = s.cifras.find((c) => c.id === 'resumen.lucia.valor')!;
    expect(valor.valor).toBe('28910.04');
    expect(valor.fuente).toMatch(/Movimientos de la cartera\.xlsx · filas/);
    expect(s.avisos.join(' ')).toMatch(/supuesto/);
    expect(JSON.parse(texto(r))).toEqual(s);
  });

  it('el guardián manda: una no asesorada no puede crear propuestas aunque el harness la llame', async () => {
    const r = await (await conectar('pablo-r')).callTool({
      name: 'crear_propuesta', arguments: { motivo: 'Quiero rebalancear la cartera', operaciones: [{ tipo: 'aportacion', importe: 100 }] },
    });
    expect(r.isError).toBe(true);
    expect(texto(r)).toMatch(/no asesorada/);
  });

  it('el cliente sale de la sesión: la cartera de otro cliente no existe', async () => {
    const r = await (await conectar('pablo-r')).callTool({ name: 'posiciones', arguments: { cartera: 'lucia' } });
    expect(r.isError).toBe(true);
    expect(texto(r)).toMatch(/No hay ninguna cartera "lucia"/);
  });

  it('interruptores del gestor: sin propuestas desaparece la herramienta; en pausa no hay ninguna', async () => {
    expect(await nombres(await conectar('lucia-m', { proponer: false }))).not.toContain('crear_propuesta');
    const pausado = await conectar('lucia-m', { pausado: true });
    expect(await nombres(pausado)).toEqual([]);
    const r = await pausado.callTool({ name: 'resumen_cartera', arguments: {} });
    expect(r.isError).toBe(true);
    expect(texto(r)).toMatch(/pausado/);
  });

  it('un cliente que no existe no arranca', async () => {
    await expect(crearServidorMcp({ datos, cliente: 'nadie' })).rejects.toThrow(/nadie/);
  });
});
