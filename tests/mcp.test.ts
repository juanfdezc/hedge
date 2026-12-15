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
async function conectar(cliente: string, controles: Controles | (() => Controles) = {}) {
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
      'resumen_cartera', 'posiciones', 'movimientos', 'rentabilidad', 'fiscalidad', 'comparar_con_modelo', 'simular_operacion', 'crear_propuesta', 'derivar_a_gestor', 'mensajes_gestor', 'eventos', 'vision_comite', 'buscar_informes', 'como_me_afecta', 'plan_al_modelo', 'evolucion', 'ficha_producto', 'comparar_productos', 'costes_cartera', 'huecos_gestor', 'pedir_cita', 'periodo', 'escenarios_banco', 'borrador_renta', 'cierre_fiscal', 'objetivos', 'apuntar_objetivo', 'olvidar_objetivo', 'que_significa', 'analizar_fondo', 'estilo_fondo', 'buscar_en_fondo', 'fondo_frente_indice', 'solapamiento_fondos', 'rentabilidad_real', 'exposicion_divisas', 'calendario_rentas', 'costes_en_el_tiempo', 'semaforo_recompra', 'antes_de_firmar', 'vigias', 'apuntar_vigia', 'quitar_vigia', 'acta_reunion', 'comprobar_cifras',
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
    const s = r.structuredContent as { cifras: { ref: string; valor: string; fuente: string }[]; avisos: string[] };
    // Cada cifra trae la referencia que el harness escribe en su borrador.
    const valor = s.cifras.find((c) => c.ref === '{resumen.lucia.valor}')!;
    expect(valor.valor).toBe('28910.04');
    // Al cliente, la fuente en palabras, como en la web: sin ficheros ni filas.
    expect(valor.fuente).toMatch(/^Tu extracto del banco: 77 movimientos/);
    expect(s.cifras.map((c) => c.fuente).join(' ')).not.toMatch(/\.xlsx|filas? \d/);
    // Lo ganado sobre lo aportado lo da el motor: el asistente no tiene que calcularlo.
    expect(s.cifras.find((c) => c.ref === '{resumen.lucia.sobre_aportado}')?.valor).toBe('19.5');
    // A la gestora, con su fichero y sus filas.
    const servidor = await crearServidorMcp({ datos, gestora: { alias: 'marta-r', clientes: ['lucia-m'] } });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const marta = new Client({ name: 'test', version: '0' });
    await Promise.all([servidor.connect(a), marta.connect(b)]);
    const g = (await marta.callTool({ name: 'resumen_cartera', arguments: { cliente: 'lucia-m' } })).structuredContent as typeof s;
    expect(g.cifras.find((c) => c.ref.endsWith('resumen.lucia.valor}'))!.fuente).toMatch(/Movimientos de la cartera\.xlsx · filas/);
    expect(s.avisos.join(' ')).toMatch(/supuesto/);
    expect(JSON.parse(texto(r))).toEqual(s);
    // Junto a las cifras, lo que tiene que hacer antes de responder (un modelo pequeño se salta las instrucciones del principio).
    expect((s as { antes_de_responder?: string }).antes_de_responder).toMatch(/comprobar_cifras/);
    expect((g as { antes_de_responder?: string }).antes_de_responder).toMatch(/«\{…\}»/);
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

  it('si los interruptores son una función, un cambio del gestor vale en la sesión abierta', async () => {
    let actuales: Controles = {};
    const c = await conectar('lucia-m', () => actuales);
    expect(await nombres(c)).toContain('crear_propuesta');
    expect((await c.callTool({ name: 'resumen_cartera', arguments: {} })).isError).toBeFalsy();
    actuales = { pausado: true };
    expect(await nombres(c)).toEqual([]);
    expect((await c.callTool({ name: 'resumen_cartera', arguments: {} })).isError).toBe(true);
  });

  it('instrucciones y prompt "faro": la ficha del cliente y el auditor pedido como herramienta', async () => {
    const c = await conectar('cliente-b');
    const ins = c.getInstructions()!;
    expect(ins).toMatch(/alias cliente-b/);
    expect(ins).toMatch(/b-discrecional: "[^"]+", servicio gestión discrecional/);
    expect(ins).toMatch(/comprobar_cifras/);
    expect((await c.listPrompts()).prompts.map((p) => p.name)).toEqual(['faro']);
    const p = await c.getPrompt({ name: 'faro', arguments: { pregunta: '¿Cuánto vale mi cartera?' } });
    const t = (p.messages[0]!.content as { text: string }).text;
    expect(t).toMatch(/^Eres Hedge/);
    expect(t).toMatch(/pasa el borrador, con sus referencias, por comprobar_cifras/);
    expect(t).not.toMatch(/Un auditor revisa cada respuesta/);
    expect(t).toMatch(/Primera pregunta del cliente: ¿Cuánto vale mi cartera\?$/);
  });

  it('comprobar_cifras: acepta lo que salió de una herramienta y señala lo inventado', async () => {
    const c = await conectar('lucia-m');
    const comprobar = async (borrador: string, mensaje_cliente?: string) =>
      (await c.callTool({ name: 'comprobar_cifras', arguments: { borrador, ...(mensaje_cliente ? { mensaje_cliente } : {}) } })).structuredContent as {
        ok: boolean; texto?: string; sin_origen?: string[]; a_mano?: { texto: string; escribe: string | null }[]; referencias_que_no_existen?: string[];
        cifras: { texto: string; origen: string }[];
      };
    // Antes de llamar a ninguna herramienta, ninguna referencia existe.
    expect((await comprobar('Tu cartera vale {resumen.lucia.valor}.')).referencias_que_no_existen).toEqual(['{resumen.lucia.valor}']);
    await c.callTool({ name: 'resumen_cartera', arguments: {} });
    // Bien: con referencias, y devuelve el texto con los números puestos para enviarlo tal cual.
    const bien = await comprobar('Tu cartera vale {resumen.lucia.valor} y has ganado {resumen.lucia.resultado}. La retención es del 19 %.');
    expect(bien.ok).toBe(true);
    expect(bien.texto).toBe('Tu cartera vale 28.910,04 € y has ganado 4.710,04 €. La retención es del 19 %.');
    expect(bien.cifras[0]!.origen).toMatch(/Tu extracto del banco/);
    // Copiar el número no vale: dice qué referencia escribir.
    const copiado = await comprobar('Tu cartera vale 28.910,04 €.');
    expect(copiado.ok).toBe(false);
    expect(copiado.a_mano).toEqual([{ texto: '28.910,04 €', escribe: '{resumen.lucia.valor}' }]);
    // Cifras buenas, afirmación falsa: «has perdido» con un resultado positivo (decisión 56).
    const falsa = (await c.callTool({ name: 'comprobar_cifras', arguments: { borrador: 'Desde que empezaste has perdido {resumen.lucia.resultado}.' } })).structuredContent as { ok: boolean; afirmaciones_falsas: { frase: string }[] };
    expect(falsa.ok).toBe(false);
    expect(falsa.afirmaciones_falsas[0]!.frase).toBe('Desde que empezaste has perdido 4.710,04 €.');
    const mal = await comprobar('Tu cartera vale {resumen.lucia.valor} y el año que viene ganará unos 1.500 €.');
    expect(mal.ok).toBe(false);
    expect(mal.sin_origen).toEqual(['1.500 €']);
    // Los números que escribió el cliente sí valen.
    expect((await comprobar('Si aportas 1.500 €, te lo simulo.', '¿Y si aporto 1.500 €?')).ok).toBe(true);
  });

  it('un cliente que no existe no arranca', async () => {
    await expect(crearServidorMcp({ datos, cliente: 'nadie' })).rejects.toThrow(/nadie/);
  });
});
