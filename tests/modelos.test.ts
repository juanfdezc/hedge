import { describe, expect, it } from 'vitest';
import { costeUso, type Llamar, MODELO, modeloChat, esfuerzoChat, nuevaConversacion, responder } from '../src/agente';
import { DatosLocales } from '../src/herramientas';

/** Un Claude de guion que apunta con qué modelo y qué esfuerzo se le llama. */
function espia() {
  const vistos: { model: string; effort: unknown }[] = [];
  const llamar: Llamar = async (params) => {
    vistos.push({ model: params.model, effort: params.output_config?.effort });
    return {
      id: 'm', type: 'message', role: 'assistant', model: params.model, content: [{ type: 'text', text: 'Eso lo miro con calma.', citations: null }],
      stop_reason: 'end_turn', stop_sequence: null, stop_details: null, container: null, context_management: null,
      usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    } as unknown as Awaited<ReturnType<Llamar>>;
  };
  return { llamar, vistos };
}

describe('el modelo del chat se elige por variable', () => {
  it('sin variable, el de por defecto y esfuerzo medio', () => {
    expect(modeloChat({})).toBe(MODELO);
    expect(MODELO).toBe('claude-opus-5-5');
    expect(esfuerzoChat({})).toBe('medium');
  });

  it('FARO_MODELO y FARO_ESFUERZO los cambian; un valor que no vale es un error claro', () => {
    expect(modeloChat({ FARO_MODELO: ' claude-sonnet-5-5 ' })).toBe('claude-sonnet-5-5');
    expect(esfuerzoChat({ FARO_ESFUERZO: 'xhigh' })).toBe('xhigh');
    expect(() => modeloChat({ FARO_MODELO: 'gpt-4' })).toThrow(/FARO_MODELO/);
    expect(() => esfuerzoChat({ FARO_ESFUERZO: 'mucho' })).toThrow(/FARO_ESFUERZO/);
  });

  it('el bucle llama con el modelo y el esfuerzo pedidos, y la traza y el recibo lo dicen', async () => {
    const datos = await DatosLocales.crear();
    const { llamar, vistos } = espia();
    const r = await responder(nuevaConversacion(), '¿Me cuentas algo?', { datos, cliente: 'lucia-m', llamar, hoy: '2026-12-12', modelo: 'claude-sonnet-5-5', esfuerzo: 'low' });
    expect(vistos).toEqual([{ model: 'claude-sonnet-5-5', effort: 'low' }]);
    expect(r.traza).toMatchObject({ modelo: 'claude-sonnet-5-5', esfuerzo: 'low' });
    expect(r.recibo?.versiones.modelo).toBe('claude-sonnet-5-5');
  });

  it('sin opción, el bucle usa el de la variable de entorno', async () => {
    const datos = await DatosLocales.crear();
    const { llamar, vistos } = espia();
    const antes = { m: process.env.FARO_MODELO, e: process.env.FARO_ESFUERZO };
    process.env.FARO_MODELO = 'claude-sonnet-5-5';
    process.env.FARO_ESFUERZO = 'high';
    try {
      await responder(nuevaConversacion(), '¿Me cuentas algo?', { datos, cliente: 'lucia-m', llamar, hoy: '2026-12-12' });
    } finally {
      if (antes.m === undefined) delete process.env.FARO_MODELO; else process.env.FARO_MODELO = antes.m;
      if (antes.e === undefined) delete process.env.FARO_ESFUERZO; else process.env.FARO_ESFUERZO = antes.e;
    }
    expect(vistos).toEqual([{ model: 'claude-sonnet-5-5', effort: 'high' }]);
  });

  it('el coste sale del precio de cada modelo; de uno sin precio no se inventa', () => {
    const uso = { entrada: 1_000_000, salida: 100_000, cacheLeida: 2_000_000, cacheEscrita: 100_000 };
    expect(costeUso(uso, 'claude-opus-5-5')).toBeCloseTo(4 + 2 + 0.4 + 0.5, 6);
    expect(costeUso(uso, 'claude-sonnet-5-5')).toBeCloseTo(2 + 1 + 0.2 + 0.25, 6);
    expect(costeUso(uso, 'claude-otro-9')).toBeNull();
  });
});
