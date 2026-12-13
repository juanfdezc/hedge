import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { describe, expect, it } from 'vitest';
import { auditar, escribirCifra, type Evidencias, type Llamar, MODELO, nombrarCifras, nuevaConversacion, Pluma, ponerCifras, responder } from '../src/agente';
import type { Cifra } from '../src/herramientas';
import { DatosLocales } from '../src/herramientas';

const cifra = (id: string, valor: string, unidad: Cifra['unidad'] = 'EUR'): Cifra => ({ id, etiqueta: id, valor, unidad, evidencias: [] });
const evidencias = (...cs: Cifra[]): Evidencias => {
  const ev: Evidencias = { cifras: [], datos: [], usuario: [] };
  ev.cifras.push(...cs);
  nombrarCifras(ev, 0);
  return ev;
};

describe('referencias: el modelo cita, el código escribe', () => {
  it('escribe cada unidad en español, con los modos', () => {
    expect(escribirCifra(cifra('a', '28910.04'))).toBe('28.910,04 €');
    expect(escribirCifra(cifra('a', '4710.04'), '+')).toBe('+4.710,04 €');
    expect(escribirCifra(cifra('a', '-43.42'), 'abs')).toBe('43,42 €');
    expect(escribirCifra(cifra('a', '28910.04'), '0')).toBe('28.910 €');
    expect(escribirCifra(cifra('a', '28910.05'), '1')).toBe('28.910,1 €');
    expect(escribirCifra(cifra('a', '79.0', '%'))).toBe('79,0 %');
    expect(escribirCifra(cifra('a', '79.0', '%'), '0')).toBe('79 %');
    expect(escribirCifra(cifra('a', '-4.0', '%'), 'abs')).toBe('4,0 %');
    expect(escribirCifra(cifra('a', '54.0', 'pp'), '+')).toBe('+54,0 pp');
    expect(escribirCifra(cifra('a', '0.00'), '+')).toBe('0,00 €');
    expect(escribirCifra(cifra('a', '1500.00'), 'n')).toBe('1.500,00');
  });

  it('pone los números, marca dónde van y señala las referencias que no existen', () => {
    const ev = evidencias(cifra('v', '28910.04'), cifra('p', '79.0', '%'));
    const r = ponerCifras('Vale {v} y {p|0} en bolsa; {x} no existe y {v|raro} tampoco. {"json": 1}', ev);
    expect(r.texto).toBe('Vale 28.910,04 € y 79 % en bolsa; {x} no existe y {v|raro} tampoco. {"json": 1}');
    expect(r.marcado.startsWith('Vale ⟦v⟧28.910,04 €⟦/⟧ y ⟦p⟧79 %⟦/⟧')).toBe(true);
    expect(r.desconocidas).toEqual(['{x}', '{v|raro}']);
    expect(r.puestas.map((p) => r.texto.slice(p.inicio, p.fin))).toEqual(['28.910,04 €', '79 %']);
  });

  it('una cifra que vuelve con otro valor es otra referencia (#2); con el mismo valor, la misma', () => {
    const ev = evidencias(cifra('sim.irpf', '191.51'));
    ev.cifras.push(cifra('sim.irpf', '65.10'), cifra('sim.irpf', '191.51'));
    expect(nombrarCifras(ev, 1)).toEqual(['sim.irpf#2', 'sim.irpf']);
    expect(ponerCifras('{sim.irpf} o {sim.irpf#2}', ev).texto).toBe('191,51 € o 65,10 €');
  });

  it('en el streaming, una referencia partida entre trozos sale ya escrita', () => {
    const ev = evidencias(cifra('resumen.lucia.valor', '28910.04'));
    let salida = '';
    const pluma = new Pluma(ev, (t) => (salida += t));
    for (const trozo of ['Vale {resu', 'men.lucia.', 'valor}. Y { esto', ' no} es nada {abierta']) pluma.escribir(trozo);
    pluma.cerrar();
    expect(salida).toBe('Vale 28.910,04 €. Y { esto no} es nada {abierta');
  });

  it('el auditor, estricto: una cifra del motor escrita a mano no pasa; la ley, lo del cliente, fechas y recuentos, sí', () => {
    const ev = evidencias(cifra('resumen.lucia.valor', '28910.04'), cifra('fiscal.base', '850.59'));
    ev.usuario.push('¿Y si meto 1.000 €?');
    const a = auditar('Tu cartera vale 28.910,04 €.', ev, 'cliente', { estricto: true });
    expect(a.ok).toBe(false);
    expect(a.aMano).toEqual([{ texto: '28.910,04 €', nombre: 'resumen.lucia.valor' }]);
    const p = ponerCifras('Con tus 3 carteras, si metes 1.000 € el 15/12, tu base de {fiscal.base} tributa al 19 % de IRPF.', ev);
    const b = auditar(p.texto, ev, 'cliente', { puestas: p.puestas, estricto: true });
    expect(b.ok).toBe(true);
    expect(b.numeros.find((n) => n.origen?.tipo === 'cifra')).toMatchObject({ texto: '850,59 €', origen: { nombre: 'fiscal.base' } });
    expect(auditar('Ganarás un 7 %.', ev, 'cliente', { estricto: true }).huerfanos.map((h) => h.texto)).toEqual(['7 %']);
  });
});

describe('referencias en el bucle', () => {
  const paso = (n: number, texto?: string, herramientas: { nombre: string; entrada: unknown }[] = []) => ({
    id: `m${n}`, type: 'message', role: 'assistant', model: MODELO,
    content: [...(texto ? [{ type: 'text', text: texto, citations: null }] : []), ...herramientas.map((h, i) => ({ type: 'tool_use', id: `t${n}_${i}`, name: h.nombre, input: h.entrada }))],
    stop_reason: herramientas.length ? 'tool_use' : 'end_turn', stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  }) as unknown as BetaMessage;
  const guion = (...pasos: BetaMessage[]) => {
    const mensajes: unknown[][] = [];
    let n = 0;
    const llamar: Llamar = async (params, alTexto) => {
      mensajes.push(structuredClone(params.messages) as unknown[]);
      const p = pasos[n++]!;
      for (const b of p.content) if (b.type === 'text') alTexto(b.text);
      return p;
    };
    return { llamar, mensajes };
  };

  it('copiar el número en lugar de citarlo hace reescribir, con la referencia que tocaba', async () => {
    const datos = await DatosLocales.crear();
    const g = guion(paso(1, undefined, [{ nombre: 'resumen_cartera', entrada: {} }]), paso(2, 'Tu cartera vale 28.910,04 €.'), paso(3, 'Tu cartera vale {resumen.lucia.valor}.'));
    const r = await responder(nuevaConversacion(), '¿Cuánto vale?', { datos, cliente: 'lucia-m', hoy: '2026-12-12', llamar: g.llamar });
    expect(r.texto).toBe('Tu cartera vale 28.910,04 €.');
    expect(r.traza.reescrituras).toBe(1);
    expect(JSON.stringify(g.mensajes[2]!.at(-1))).toMatch(/escribe \{resumen\.lucia\.valor\}/);
  });

  it('una referencia inventada no llega al cliente', async () => {
    const datos = await DatosLocales.crear();
    const malo = paso(1, 'Ganarás {prevision.anual}.');
    const r = await responder(nuevaConversacion(), '¿Cuánto ganaré?', { datos, cliente: 'lucia-m', hoy: '2026-12-12', llamar: guion(malo, malo, malo).llamar });
    expect(r.traza.bloqueada).toBe(true);
    expect(r.texto).not.toContain('{');
  });

  it('las referencias en lo que escribe para el gestor se ponen antes de enviarlo', async () => {
    const datos = await DatosLocales.crear();
    const g = guion(
      paso(1, undefined, [{ nombre: 'resumen_cartera', entrada: {} }]),
      paso(2, undefined, [{ nombre: 'derivar_a_gestor', entrada: { cartera: 'lucia', motivo: 'pide_gestor', resumen: 'Mi cartera vale {resumen.lucia.valor} y quiero hablar de ella.' } }]),
      paso(3, 'Se lo he pasado a tu gestora.'),
    );
    const r = await responder(nuevaConversacion(), 'Pásaselo a Marta', { datos, cliente: 'lucia-m', hoy: '2026-12-12', llamar: g.llamar });
    expect(r.traza.llamadas.map((l) => l.ok)).toEqual([true, true]);
    const [hilo] = await datos.hilos({ cliente: 'lucia-m' });
    expect(JSON.stringify(hilo)).toContain('Mi cartera vale 28.910,04 € y quiero');
  });
});
