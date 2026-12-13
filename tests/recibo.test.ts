import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  comprobarRecibo, huella, type Llamar, menuCliente, menuGestora, MODELO, nuevaConversacion, type Recibo, rehacerFija, responder,
  responderPlantilla, responderPlantillaGestor,
} from '../src/agente';
import { type Datos, DatosLocales } from '../src/herramientas';

/** Claude de guion: devuelve los pasos en orden. */
function guion(...pasos: { texto?: string; herramientas?: { nombre: string; entrada: unknown }[] }[]): Llamar {
  let n = 0;
  return async (_params, alTexto) => {
    const p = pasos[n++];
    if (!p) throw new Error('El guion se ha acabado');
    const content: unknown[] = [];
    if (p.texto) {
      alTexto(p.texto);
      content.push({ type: 'text', text: p.texto, citations: null });
    }
    for (const [i, h] of (p.herramientas ?? []).entries()) content.push({ type: 'tool_use', id: `tu_${n}_${i}`, name: h.nombre, input: h.entrada });
    return {
      id: `msg_${n}`, type: 'message', role: 'assistant', model: MODELO, content, stop_reason: p.herramientas ? 'tool_use' : 'end_turn', stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    } as unknown as BetaMessage;
  };
}

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const op = (llamar: Llamar) => ({ datos, cliente: 'lucia-m', llamar, hoy: '2026-12-13' });
const EXCEL = 'Movimientos de la cartera.xlsx';

/** Un recibo con algo cambiado, con su huella rehecha: un recibo falso pero coherente consigo mismo. */
const falsificar = (r: Recibo, cambio: (r: Recibo) => void): Recibo => {
  const otro = structuredClone(r);
  cambio(otro);
  const { id: _, ...sinId } = otro;
  return { ...otro, id: huella(sinId) };
};

describe('cada respuesta se puede repetir (decisión 57)', () => {
  it('una respuesta del modelo: el recibo se comprueba entero y el texto sale igual letra a letra', async () => {
    const llamar = guion(
      { herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] },
      { texto: 'Tu cartera vale {resumen.lucia.valor} y vas ganando {resumen.lucia.resultado}.' },
    );
    const r = await responder(nuevaConversacion(), '¿Cómo voy?', op(llamar));
    const recibo = r.recibo!;
    expect(recibo.id).toMatch(/^[0-9a-f]{64}$/);
    expect(recibo).toMatchObject({
      hoy: '2026-12-13', quien: { cliente: 'lucia-m' }, via: 'modelo',
      llamadas: [{ nombre: 'resumen_cartera', entrada: {} }],
      cifras: [{ id: 'resumen.lucia.valor', nombre: 'resumen.lucia.valor', valor: '28910.04', llamada: 0 }, { id: 'resumen.lucia.resultado', valor: '4710.04', llamada: 0 }],
      borrador: 'Tu cartera vale {resumen.lucia.valor} y vas ganando {resumen.lucia.resultado}.',
      texto: 'Tu cartera vale 28.910,04 € y vas ganando 4.710,04 €.',
    });
    expect(recibo.fuentes).toEqual([{ fichero: EXCEL, huella: expect.stringMatching(/^[0-9a-f]{64}$/) }]);

    const c = await comprobarRecibo(recibo, datos);
    expect(c).toMatchObject({ ok: true, integro: true, texto: 'igual', fuentes: [{ estado: 'igual' }], llamadas: [{ estado: 'igual' }] });
    expect(c.cifras.every((x) => x.estado === 'igual')).toBe(true);
    expect(c.resumen).toBe('La consulta al motor da lo mismo, el fichero del banco es el mismo, las 2 cifras salen iguales y el texto sale igual, letra a letra.');

    // La misma pregunta, con la misma respuesta, da el mismo recibo.
    const otra = await responder(nuevaConversacion(), '¿Cómo voy?', op(guion(
      { herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] },
      { texto: 'Tu cartera vale {resumen.lucia.valor} y vas ganando {resumen.lucia.resultado}.' },
    )));
    expect(otra.recibo!.id).toBe(recibo.id);
  });

  it('solo guarda las consultas de las que salen sus cifras, también de turnos anteriores', async () => {
    const conv = nuevaConversacion();
    await responder(conv, '¿Cómo voy?', op(guion(
      { herramientas: [{ nombre: 'resumen_cartera', entrada: {} }, { nombre: 'fiscalidad', entrada: { anio: 2026 } }] },
      { texto: 'Tu cartera vale {resumen.lucia.valor}.' },
    )));
    const r = await responder(conv, '¿Y cuánto he aportado?', op(guion({ texto: 'Has aportado {resumen.lucia.aportado}.' })));
    expect(r.recibo!.llamadas.map((l) => l.nombre)).toEqual(['resumen_cartera']);
    expect((await comprobarRecibo(r.recibo!, datos)).ok).toBe(true);
  });

  it('si alguien toca el recibo, deja de cuadrar', async () => {
    const r = await responder(nuevaConversacion(), '¿Cómo voy?', op(guion(
      { herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] },
      { texto: 'Tu cartera vale {resumen.lucia.valor}.' },
    )));
    const tocado = { ...r.recibo!, texto: 'Tu cartera vale 38.910,04 €.' };
    const c = await comprobarRecibo(tocado, datos);
    expect(c).toMatchObject({ ok: false, integro: false });
    expect(c.resumen).toBe('El recibo no cuadra con su huella: alguien lo ha cambiado.');

    // Y uno falso, con su huella rehecha: el motor no da esa cifra ni ese texto.
    const falso = falsificar(r.recibo!, (x) => {
      x.cifras[0]!.valor = '38910.04';
      x.texto = 'Tu cartera vale 38.910,04 €.';
    });
    const f = await comprobarRecibo(falso, datos);
    expect(f).toMatchObject({ ok: false, integro: true, cifras: [{ estado: 'distinta' }] });
  });

  it('si el fichero del banco ha cambiado desde entonces, lo dice', async () => {
    const r = await responder(nuevaConversacion(), '¿Cómo voy?', op(guion(
      { herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] },
      { texto: 'Tu cartera vale {resumen.lucia.valor}.' },
    )));
    const otroFichero: Datos = Object.assign(Object.create(datos), {
      documento: async (f: string) => {
        const d = await datos.documento(f);
        return d && { ...d, bytes: new Uint8Array([...d.bytes, 0]) };
      },
    });
    const c = await comprobarRecibo(r.recibo!, otroFichero);
    expect(c).toMatchObject({ ok: false, fuentes: [{ fichero: EXCEL, estado: 'cambiado' }] });
    expect(c.resumen).toContain('un fichero del banco ha cambiado desde entonces');
  });

  it('lo que envió algo al gestor no se repite al comprobar', async () => {
    const r = await responder(nuevaConversacion(), 'Pásale esto a mi gestor', op(guion(
      { herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] },
      { herramientas: [{ nombre: 'derivar_a_gestor', entrada: { mensaje: 'Lucía pregunta por su cartera, que vale {resumen.lucia.valor}.' } }] },
      { texto: 'Se lo he pasado a tu gestor. Tu cartera vale {resumen.lucia.valor}.' },
    )));
    const antes = (await datos.hilos({ cliente: 'lucia-m' })).length;
    const c = await comprobarRecibo(r.recibo!, datos);
    expect(c.ok).toBe(true);
    expect((await datos.hilos({ cliente: 'lucia-m' })).length).toBe(antes);
  });

  it('todas las respuestas fijas, de los cuatro clientes y la gestora, se repiten igual', async () => {
    const malas: string[] = [];
    let n = 0;
    const comprobar = async (quien: string, id: string, recibo: Recibo) => {
      n++;
      const c = await comprobarRecibo(recibo, datos, rehacerFija(datos));
      if (!c.ok || c.texto !== 'igual') malas.push(`${quien} · ${id}: ${c.resumen} ${JSON.stringify(c.llamadas.filter((l) => l.estado !== 'igual'))}`);
    };
    for (const cliente of ['lucia-m', 'pablo-r', 'cliente-b', 'diego-s']) {
      const ficha = (await datos.cliente(cliente))!;
      for (const o of menuCliente(ficha)) {
        const r = await responderPlantilla(nuevaConversacion(), o.id, { datos, cliente, hoy: '2026-12-13' });
        await comprobar(cliente, o.id, r.recibo!);
      }
    }
    for (const o of menuGestora()) {
      const r = await responderPlantillaGestor(nuevaConversacion(), o.id, { datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b'], hoy: '2026-12-13' });
      await comprobar('gestora', o.id, r.recibo!);
    }
    expect(malas).toEqual([]);
    expect(n).toBeGreaterThan(60);
  }, 120_000);
});
