import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  comprobarRecibo, type Escribir, generalizar, type Llamar, MODELO, nuevaConversacion, PlantillasEscritas, probarEscrita, rehacerFija, responderCliente,
} from '../src/agente';
import { DatosLocales } from '../src/herramientas';

/** Claude de guion: los pasos en orden; sin pasos, falla (así se ve que no se le ha llamado). */
function guion(...pasos: { texto?: string; herramientas?: { nombre: string; entrada: unknown }[] }[]) {
  let n = 0;
  const llamar: Llamar = async (_p, alTexto) => {
    const p = pasos[n++];
    if (!p) throw new Error('No debería llamar al modelo');
    const content: unknown[] = [];
    if (p.texto) {
      alTexto(p.texto);
      content.push({ type: 'text', text: p.texto, citations: null });
    }
    for (const [i, h] of (p.herramientas ?? []).entries()) content.push({ type: 'tool_use', id: `tu_${n}_${i}`, name: h.nombre, input: h.entrada });
    return {
      id: `m${n}`, type: 'message', role: 'assistant', model: MODELO, content, stop_reason: p.herramientas ? 'tool_use' : 'end_turn', stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    } as unknown as BetaMessage;
  };
  return { llamar, llamadas: () => n };
}

const PREGUNTA = '¿Qué tal voy desde que empecé?';
const RESPUESTA = 'Tu cartera vale {resumen.lucia.valor} y desde que empezaste has ganado {resumen.lucia.resultado}. '
  + 'Tu renta variable, un {resumen.lucia.peso.renta_variable}, es más del triple del {resumen.lucia.peso.renta_fija} que tienes en renta fija.';
const delModelo = () => guion({ herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] }, { texto: RESPUESTA });

let datos: DatosLocales;
let escritas: PlantillasEscritas;
beforeEach(async () => {
  datos = await DatosLocales.crear();
  escritas = new PlantillasEscritas();
});
const op = (llamar: Llamar, cliente = 'lucia-m') => ({ datos, cliente, llamar, hoy: '2026-12-13', escritas });

/** Lucía hace la misma pregunta dos veces; el modelo contesta y Hedge la escribe como fija. */
async function aprender() {
  await responderCliente(nuevaConversacion(), PREGUNTA, op(delModelo().llamar));
  expect(await escritas.buscar('cliente', PREGUNTA)).toMatchObject({ estado: 'observada', veces: 1 });
  await responderCliente(nuevaConversacion(), PREGUNTA, op(delModelo().llamar));
  await escritas.esperar();
  return (await escritas.buscar('cliente', PREGUNTA))!;
}

describe('plantillas que se escriben solas (decisión 58)', () => {
  it('a la segunda vez, la respuesta del modelo se escribe como fija general y queda propuesta', async () => {
    const e = await aprender();
    expect(e).toMatchObject({
      estado: 'propuesta', veces: 2, escritaPor: 'código', ejemplo: PREGUNTA,
      formato: {
        llamadas: [{ herramienta: 'resumen_cartera', entrada: {} }],
        texto: 'Tu cartera vale {resumen.$cartera.valor} y desde que empezaste has ganado {resumen.$cartera.resultado}. '
          + 'Tu renta variable, un {resumen.$cartera.peso.renta_variable}, es más del triple del {resumen.$cartera.peso.renta_fija} que tienes en renta fija.',
      },
      origen: { quien: 'lucia-m' },
    });
    expect(e.id).toMatch(/^escrita:[0-9a-f]{12}$/);
    // Propuesta no es aprobada: la tercera vez sigue contestando el modelo.
    const g = delModelo();
    await responderCliente(nuevaConversacion(), PREGUNTA, op(g.llamar));
    expect(g.llamadas()).toBe(2);
  });

  it('la gestora la ve probada con cada cliente: vale donde todo encaja y es verdad', async () => {
    const e = await aprender();
    const prueba = await probarEscrita(e, { datos, hoy: '2026-12-13', gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b', 'diego-s'] });
    const de = (q: string) => prueba.find((p) => p.quien === q)!;
    expect(de('lucia-m')).toMatchObject({ vale: true, texto: expect.stringContaining('28.910,04 €') });
    expect(de('diego-s')).toMatchObject({ vale: true, texto: expect.stringContaining('has ganado 554,40 €') });
    // Pablo: 47,3 % en renta variable no es el triple del 35,5 % en renta fija. El auditor de afirmaciones lo para.
    expect(de('pablo-r')).toMatchObject({ vale: false, motivo: expect.stringMatching(/sería falso/) });
    // Cliente B: tres carteras, y la respuesta habla de una.
    expect(de('cliente-b')).toMatchObject({ vale: false, motivo: 'tiene 3 carteras y la respuesta habla de una' });
  });

  it('aprobada, contesta sin modelo a quien le vale, con su recibo; a quien no, sigue el modelo', async () => {
    const e = await aprender();
    await escritas.decidir(e.id, 'aprobada');
    const g = guion();
    const r = await responderCliente(nuevaConversacion(), PREGUNTA, op(g.llamar, 'diego-s'));
    expect(g.llamadas()).toBe(0);
    expect(r.traza.via).toBe('escrita');
    expect(r.texto).toBe('Tu cartera vale 15.554,40 € y desde que empezaste has ganado 554,40 €. Tu renta variable, un 80,3 %, es más del triple del 10,8 % que tienes en renta fija.');
    expect(r.cifrasCitadas.map((c) => c.id)).toEqual(['resumen.diego.valor', 'resumen.diego.resultado', 'resumen.diego.peso.renta_variable', 'resumen.diego.peso.renta_fija']);
    expect(r.recibo!.plantilla).toBe(e.id);
    const c = await comprobarRecibo(r.recibo!, datos, rehacerFija(datos, escritas));
    expect(c).toMatchObject({ ok: true, texto: 'igual' });
    expect((await escritas.porId(e.id))!.veces).toBe(3);

    // A Pablo no le vale (sería falso): contesta el modelo.
    const p = guion({ herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] }, { texto: 'Tu cartera vale {resumen.pablo.valor}.' });
    const rp = await responderCliente(nuevaConversacion(), PREGUNTA, op(p.llamar, 'pablo-r'));
    expect(rp.traza.via).toBe('modelo');
    expect(p.llamadas()).toBe(2);
  });

  it('descartada, no se usa', async () => {
    const e = await aprender();
    await escritas.decidir(e.id, 'descartada');
    const g = delModelo();
    await responderCliente(nuevaConversacion(), PREGUNTA, op(g.llamar));
    expect(g.llamadas()).toBe(2);
    expect((await escritas.paraRevisar()).map((x) => x.estado)).toEqual(['descartada']);
  });

  it('un texto que nombra algo del cliente no se generaliza; un modelo lo reescribe y el código lo comprueba', async () => {
    const conProducto = 'Lo que más pesa es Vanguard U.S. 500 Stock Index Fund, con {posiciones.lucia.IE0032620787.peso}.';
    const resultados = [{ nombre: 'posiciones', entrada: {}, datos: { posiciones: [{ isin: 'IE0032620787', nombre: 'Vanguard U.S. 500 Stock Index Fund' }] } }];
    const ficha = await datos.cliente('lucia-m');
    const g = generalizar({ para: 'cliente', pregunta: '¿Qué es lo que más pesa?', borrador: conProducto, resultados, ficha });
    expect(g).toEqual({ ok: false, motivo: 'nombra «Vanguard U.S. 500 Stock Index Fund», que es de este cliente: para otro sería falso' });
    // El perfil también es del cliente.
    expect(generalizar({ para: 'cliente', pregunta: 'x', borrador: 'Con tu perfil Moderado, vas bien.', resultados: [], ficha })).toMatchObject({ ok: false, motivo: expect.stringMatching(/«moderado»/i) });
    // Las fechas de sus datos, también.
    expect(generalizar({ para: 'cliente', pregunta: 'x', borrador: 'Con datos a 30/10/2026, vale {resumen.lucia.valor}.', resultados: [{ nombre: 'resumen_cartera', entrada: {}, datos: { fechaDatos: '2026-10-30' } }], ficha }))
      .toMatchObject({ ok: false, motivo: expect.stringContaining('«30/10/2026»') });
    // El nombre de la cartera se cambia por $nombre.
    expect(generalizar({ para: 'cliente', pregunta: 'x', borrador: `${ficha!.carteras[0]!.nombre} vale {resumen.lucia.valor}.`, resultados: [], ficha }))
      .toMatchObject({ ok: true, formato: { texto: '$nombre vale {resumen.$cartera.valor}.' } });

    // Con un modelo que reescribe: lo que diga pasa la misma comprobación.
    const bien: Escribir = async () => ({ texto: 'Tu cartera vale {resumen.lucia.valor}.' });
    const mal: Escribir = async () => ({ texto: 'Tu Vanguard U.S. 500 Stock Index Fund vale {resumen.lucia.valor}.' });
    const { escribirFija } = await import('../src/agente');
    const m = { para: 'cliente' as const, pregunta: 'x', borrador: conProducto, resultados, ficha };
    expect(await escribirFija(m, bien)).toMatchObject({ ok: true, escritaPor: 'modelo', formato: { texto: 'Tu cartera vale {resumen.$cartera.valor}.' } });
    expect(await escribirFija(m, mal)).toMatchObject({ ok: false });
  });

  it('solo se aprende de preguntas que se entienden solas', async () => {
    const conv = nuevaConversacion();
    await responderCliente(conv, 'Cuéntame algo de mis números', op(guion({ herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] }, { texto: 'Vale {resumen.lucia.valor}.' }).llamar));
    // Sus cifras salen del turno anterior: depende de lo hablado.
    await responderCliente(conv, '¿Cuánto he aportado en total?', op(guion({ texto: 'Has aportado {resumen.lucia.aportado}.' }).llamar));
    expect(await escritas.buscar('cliente', '¿Cuánto he aportado en total?')).toBeNull();
    // «¿Y eso?» no se entiende sola.
    await responderCliente(nuevaConversacion(), '¿Y eso es mucho?', op(guion({ herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] }, { texto: 'Vale {resumen.lucia.valor}.' }).llamar));
    expect(await escritas.buscar('cliente', '¿Y eso es mucho?')).toBeNull();
  });

  it('se guarda en su fichero y se lee igual', async () => {
    const ruta = join(mkdtempSync(join(tmpdir(), 'escritas-')), 'escritas.json');
    escritas = new PlantillasEscritas(ruta);
    const e = await aprender();
    await escritas.decidir(e.id, 'aprobada');
    expect(await new PlantillasEscritas(ruta).aprobada('cliente', PREGUNTA)).toMatchObject({ id: e.id, formato: e.formato });
  });
});

describe('el escritor y el tope de gasto', () => {
  const CON_FECHA = 'Con datos a 30/10/2026, tu cartera vale {resumen.lucia.valor}.';
  const modelo = () => guion({ herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] }, { texto: CON_FECHA });

  async function dosVeces(sinSitio: boolean) {
    let llamado = 0;
    const pedidos: string[] = [];
    const escribir: Escribir = async () => {
      llamado++;
      return { texto: 'Tu cartera vale {resumen.lucia.valor}.' };
    };
    const tope = async (r: 'modelo' | 'enrutador' | 'escritor') => {
      pedidos.push(r);
      return r === 'escritor' && sinSitio ? 'No queda sitio.' : null;
    };
    for (let i = 0; i < 2; i++) await responderCliente(nuevaConversacion(), PREGUNTA, { ...op(modelo().llamar), escribir, tope });
    await escritas.esperar();
    return { llamado, pedidos, escrita: await escritas.buscar('cliente', PREGUNTA) };
  }

  it('con sitio, el modelo reescribe lo que el código no sabe generalizar', async () => {
    const r = await dosVeces(false);
    expect(r.llamado).toBe(1);
    expect(r.pedidos).toEqual(['modelo', 'modelo', 'escritor']);
    expect(r.escrita).toMatchObject({ estado: 'propuesta', escritaPor: 'modelo' });
  });

  it('sin sitio, no se le llama: la respuesta se queda sin escribir como fija', async () => {
    const r = await dosVeces(true);
    expect(r.llamado).toBe(0);
    expect(r.pedidos).toEqual(['modelo', 'modelo', 'escritor']);
    expect(r.escrita?.estado).not.toBe('propuesta');
  });
});
