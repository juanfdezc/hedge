import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { comprobarRecibo, type Llamar, leerSenal, MODELO, nuevaConversacion, rehacerFija, responderCliente, responderPlantilla, ultimaRespuesta } from '../src/agente';
import { DatosLocales, ejecutarHerramienta, ejecutarHerramientaGestor, glosarioDe, resumirDudas, terminosEn, type Glosario } from '../src/herramientas';

/** Un Claude que no debe llamarse, o que contesta un texto y guarda lo que le llegó. */
function claude(texto?: string) {
  const vistos: unknown[] = [];
  const llamar: Llamar = async (p, alTexto) => {
    if (!texto) throw new Error('No debería llamar al modelo');
    vistos.push(p);
    alTexto(texto);
    return {
      id: 'm', type: 'message', role: 'assistant', model: MODELO, content: [{ type: 'text', text: texto, citations: null }], stop_reason: 'end_turn', stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    } as unknown as BetaMessage;
  };
  return { llamar, vistos };
}

let g: Glosario;
let datos: DatosLocales;
beforeAll(async () => {
  g = await glosarioDe(await DatosLocales.crear());
});
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const op = (llamar: Llamar, cliente = 'lucia-m') => ({ datos, cliente, llamar, hoy: '2026-12-13' });

/** Una conversación cuya última respuesta es este texto. */
function trasDecir(texto: string, pregunta = '¿Cómo voy?') {
  const c = nuevaConversacion();
  c.mensajes.push({ role: 'user', content: pregunta }, { role: 'assistant', content: texto });
  c.evidencias.usuario.push(pregunta);
  return c;
}
const RESPUESTA = 'Eso es una rentabilidad del 22,0 % anual (TIR). El traspaso no tributa, y la regla de recompra aplaza la pérdida.';

describe('el glosario (decisión 61)', () => {
  it('ninguna definición lleva cifras ni se repite una forma de marcar', () => {
    expect(g.terminos.length).toBeGreaterThan(30);
    const formas = g.terminos.flatMap((t) => t.marcar.map((m) => m.toLowerCase()));
    expect(new Set(formas).size).toBe(formas.length);
    for (const t of g.terminos) expect(t.definicion.replace(/del 1 al 7|1 es lo|y 7 lo/g, ''), t.id).not.toMatch(/\d/);
  });

  it('encuentra las palabras de una respuesta, una vez cada una, en su orden y sin solaparse', () => {
    const ts = terminosEn(g, RESPUESTA);
    expect(ts.map((t) => t.id)).toEqual(['tir', 'traspaso', 'recompra']);
    expect(ts[0]!.forma).toBe('TIR');
    // Las siglas, solo en mayúsculas: «tir» dentro de otra palabra o en minúsculas no cuenta.
    expect(terminosEn(g, 'Voy a retirar algo').map((t) => t.id)).toEqual([]);
    expect(terminosEn(g, 'Tu renta variable pesa mucho').map((t) => t.id)).toEqual(['renta_variable']);
  });

  it('que_significa da la definición y su artículo, sin cifras; con un término que no tiene, lo dice', async () => {
    const r = await ejecutarHerramienta('que_significa', { termino: 'la regla de recompra' }, { datos, cliente: 'lucia-m' });
    expect(r).toMatchObject({ ok: true, cifras: [], datos: { id: 'recompra', ley: 'LIRPF art. 33.5.f y g' } });
    const no = await ejecutarHerramienta('que_significa', { termino: 'VaR' }, { datos, cliente: 'cliente-b' });
    expect(no).toMatchObject({ ok: false, motivo: 'no_encontrada' });
    expect(no.ok ? '' : no.mensaje).toMatch(/informe del banco/);
  });
});

describe('¿lo ha entendido? Las señales (decisión 61)', () => {
  const senal = (texto: string, c = trasDecir(RESPUESTA)) => leerSenal(texto, c, g);

  it('pregunta por un término: con «qué es» delante, o la palabra suelta que Hedge acaba de usar', () => {
    expect(senal('¿Qué es la TIR?')).toMatchObject({ tipo: 'que_es', termino: { id: 'tir' } });
    expect(senal('no entiendo lo de la regla de recompra')).toMatchObject({ tipo: 'que_es', termino: { id: 'recompra' } });
    expect(senal('¿Qué significa traspasar?')).toMatchObject({ tipo: 'que_es', termino: { id: 'traspaso' } });
    expect(senal('¿FIFO?', trasDecir('Se vende por FIFO.'))).toMatchObject({ tipo: 'que_es', termino: { id: 'fifo' } });
    // Suelta, solo si la acaba de usar Hedge; «¿y la renta variable?» es otra pregunta.
    expect(senal('¿FIFO?')).toBeNull();
    expect(senal('¿Y la renta variable?', trasDecir('Tu renta variable pesa un 79,0 %.'))).toBeNull();
    // Sin respuesta anterior también vale.
    expect(leerSenal('¿Qué es un ETF?', nuevaConversacion(), g)).toMatchObject({ tipo: 'que_es', termino: { id: 'etf' } });
  });

  it('lo que el glosario no tiene se apunta como palabra, corta; lo que no es un término, no', () => {
    expect(senal('¿Qué es el VaR?')).toMatchObject({ tipo: 'que_es', palabra: 'var', terminos: [] });
    expect(senal('¿Qué es lo que más pesa en mi cartera?')).toBeNull();
    expect(senal('¿Qué es mejor, vender o traspasar?')).toBeNull();
    expect(senal('¿Qué tengo que hacer?')).toBeNull();
    expect(senal('¿Qué significa 79,0 %?')).toBeNull();
  });

  it('no ha entendido: «no lo entiendo», «??», «más fácil», con las palabras de la respuesta anterior', () => {
    for (const t of ['No lo entiendo', 'perdona, no me he enterado de nada', '??', '¿Cómo?', 'me he perdido', 'Uf, no entiendo nada', 'sigo sin entenderlo', 'tampoco lo pillo']) {
      expect(senal(t), t).toMatchObject({ tipo: 'no_entiende', sola: true, terminos: [{ id: 'tir' }, { id: 'traspaso' }, { id: 'recompra' }] });
    }
    for (const t of ['Explícamelo más fácil', 'en cristiano, por favor', '¿Me lo puedes decir de otra forma?', 'como si tuviera 5 años']) {
      expect(senal(t), t).toMatchObject({ tipo: 'mas_claro', sola: true });
    }
    // Con otra pregunta detrás, es una señal, pero la sigue el carril de siempre.
    expect(senal('No lo entiendo, ¿cuánto he ganado entonces?')).toMatchObject({ tipo: 'no_entiende', sola: false });
    // Sin respuesta anterior, o si no habla de la respuesta, no.
    expect(leerSenal('No lo entiendo', nuevaConversacion(), g)).toBeNull();
    expect(senal('No entiendo por qué ha bajado el oro')).toBeNull();
    expect(senal('¿Cómo voy?', trasDecir(RESPUESTA, '¿Cuánto vale mi cartera?'))).toBeNull();
  });

  it('la misma pregunta otra vez', () => {
    expect(senal('¿cómo voy?')).toMatchObject({ tipo: 'repite' });
    expect(senal('¿Cómo van mis objetivos?')).toBeNull();
    const c = trasDecir(RESPUESTA, '¿Cuánto pagaría a Hacienda si vendo el S&P 500?');
    expect(senal('cuanto pagaria a hacienda si vendo el s&p 500', c)).toMatchObject({ tipo: 'repite' });
  });
});

describe('¿lo ha entendido? Lo que hace Hedge (decisión 61)', () => {
  it('«¿Qué es la TIR?» sale sin modelo, con la suya; y se apunta la duda sin lo que escribió', async () => {
    const c = nuevaConversacion();
    const r = await responderCliente(c, '¿Qué es la TIR?', op(claude().llamar));
    expect(r.traza.via).toBe('aclaracion');
    expect(r.auditoria.ok).toBe(true);
    expect(r.texto).toMatch(/^\*\*TIR\*\*: Lo que ha rendido tu dinero al año/);
    expect(r.texto).toContain('La tuya: un 22,0 % al año desde que empezaste.');
    expect(r.texto).toContain('en tus 347 días llevas un 20,8 %');
    expect(await datos.dudas.todas()).toMatchObject([{ cliente: 'lucia-m', tipo: 'que_es', terminos: ['tir'] }]);
    expect(JSON.stringify(await datos.dudas.todas())).not.toMatch(/Qué es/);
    // Se repite igual con su recibo.
    expect((await comprobarRecibo(r.recibo!, datos, rehacerFija(datos))).ok).toBe(true);
  });

  it('cada término, con cada cliente, sale sin bloquear y con su artículo si es de la ley', async () => {
    for (const cliente of ['lucia-m', 'pablo-r', 'cliente-b', 'diego-s']) {
      for (const t of g.terminos) {
        const r = await responderPlantilla(nuevaConversacion(), `termino:${t.id}`, { datos, cliente, hoy: '2026-12-13' });
        expect(r.traza.bloqueada, `${cliente} ${t.id}: ${r.texto}`).toBe(false);
        if (t.fuente) expect(r.texto).toContain('(Ley del IRPF, ');
      }
    }
  });

  it('«no lo entiendo» tras una respuesta: sus palabras en claro, sin modelo, y la gestora si hace falta', async () => {
    const c = nuevaConversacion();
    await responderCliente(c, '¿Cuánto pagaría a Hacienda este año?', op(claude().llamar));
    expect(c.ultima).toBe('hacienda');
    const r = await responderCliente(c, 'No lo entiendo', op(claude().llamar));
    expect(r.traza.via).toBe('aclaracion');
    expect(r.texto).toMatch(/^Perdona, lo digo más claro\. En mi respuesta salían estas palabras:/);
    expect(r.texto).toContain('¿quieres que pidamos una cita?');
    expect(c.oferta).toBe('cita');
    const d = (await datos.dudas.todas()).at(-1)!;
    expect(d).toMatchObject({ tipo: 'no_entiende', tras: 'hacienda' });
    expect(d.terminos.length).toBeGreaterThan(0);
    // Otra vez «no lo entiendo»: esas palabras ya se le dieron; las que queden, o el modelo con la nota.
    const explicadas = [...c.explicadas!];
    const m = claude('Te lo digo de otra forma. ¿Qué parte no queda clara?');
    const r2 = await responderCliente(c, 'sigo sin entenderlo', op(m.llamar));
    expect(r2.traza.via ?? 'modelo').toBe('modelo');
    expect(JSON.stringify(m.vistos[0])).toContain('no ha entendido tu respuesta anterior');
    expect(explicadas.length).toBeGreaterThan(0);
    // Quien invierte por su cuenta no tiene gestora: no se le ofrece.
    const cd = nuevaConversacion();
    await responderCliente(cd, '¿Cómo voy?', op(claude().llamar, 'diego-s'));
    const rd = await responderCliente(cd, 'no lo pillo', op(claude().llamar, 'diego-s'));
    expect(rd.texto).not.toMatch(/gestora/);
  });

  it('sin palabras que aclarar, o la misma pregunta otra vez: al modelo, con una nota de lo que ha pasado', async () => {
    const c = trasDecir('Tu cartera va bien.');
    const m = claude('Te lo digo de otra forma: va bien. ¿Qué parte no queda clara?');
    const r = await responderCliente(c, 'no lo entiendo', op(m.llamar));
    expect(r.traza.via ?? 'modelo').toBe('modelo');
    expect(JSON.stringify(m.vistos[0])).toContain('SEÑAL DE LA CONVERSACIÓN');
    expect(c.ultima).toBe('modelo');

    // «¿Cómo voy?» por segunda vez no vuelve a la respuesta fija que no le sirvió.
    const c2 = nuevaConversacion();
    await responderCliente(c2, '¿Cómo voy?', op(claude().llamar));
    const m2 = claude('Vale, más corto: vas ganando. ¿Qué parte no queda clara?');
    const r2 = await responderCliente(c2, '¿cómo voy?', op(m2.llamar));
    expect(r2.traza.via ?? 'modelo').toBe('modelo');
    expect(JSON.stringify(m2.vistos[0])).toContain('pregunta lo mismo otra vez');
    expect((await datos.dudas.todas()).map((d) => d.tipo)).toEqual(['no_entiende', 'repite']);
  });

  it('la última respuesta y el resumen, sin clientes', () => {
    expect(ultimaRespuesta(trasDecir('hola'))).toBe('hola');
    const r = resumirDudas([
      { cliente: 'a', cuando: '', tipo: 'que_es', terminos: ['tir'] },
      { cliente: 'b', cuando: '', tipo: 'no_entiende', terminos: ['tir', 'fifo'], tras: 'hacienda' },
      { cliente: 'b', cuando: '', tipo: 'mas_claro', terminos: [], tras: 'aclarar:tir,fifo' },
      { cliente: 'b', cuando: '', tipo: 'que_es', terminos: [], palabra: 'var' },
    ], g);
    expect(r).toMatchObject({ total: 4, porTipo: { que_es: 2, no_entiende: 1, mas_claro: 1 }, terminos: [{ id: 'tir', termino: 'TIR', veces: 1 }], tras: [{ respuesta: 'aclarar', veces: 1 }, { respuesta: 'hacienda', veces: 1 }], sinGlosario: [{ palabra: 'var', veces: 1 }] });
    expect(JSON.stringify(r)).not.toMatch(/"cliente"/);
  });

  it('la gestora lo ve al preparar la reunión: las palabras, no lo que escribió; y solo de sus clientes', async () => {
    const c = nuevaConversacion();
    await responderCliente(c, '¿Qué es la TIR?', op(claude().llamar));
    await responderCliente(c, '¿Qué es el FIFO?', op(claude().llamar));
    const ctx = { datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b', 'ana-p'], hoy: '2026-12-13' };
    const r = await ejecutarHerramientaGestor('preparar_reunion', { cliente: 'lucia-m' }, ctx);
    expect(r.ok).toBe(true);
    const d = r.ok ? (r.datos as { leCuesta: unknown; temas: string[] }) : null;
    expect(d?.leCuesta).toMatchObject({ veces: 2, perdido: 0, palabras: [{ id: 'fifo', veces: 1 }, { id: 'tir', veces: 1 }] });
    expect(d?.temas).toContain('En el chat le ha costado entender FIFO y TIR: explícaselo con su propia cartera.');
    // Lo de hace más de tres meses ya no cuenta.
    const r2 = await ejecutarHerramientaGestor('preparar_reunion', { cliente: 'lucia-m' }, { ...ctx, hoy: '2099-01-01' });
    expect(r2.ok && (r2.datos as { leCuesta?: unknown }).leCuesta).toBeFalsy();
  });
});
