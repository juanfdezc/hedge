import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { beforeEach, describe, expect, it } from 'vitest';
import { compartirConCliente, type Llamar, MODELO, nuevaConversacion, prepararCompartir, type Recibo, RegistroCumplimiento, responderGestor } from '../src/agente';
import { DatosLocales, ejecutarHerramienta } from '../src/herramientas';

/**
 * La gestora comparte con su cliente una respuesta de su Hedge (decisión 84). Lo que decide el código: de un solo cliente
 * suyo, solo lo que él podría ver por sí mismo, cada cifra igual vista como él, y las barreras del aviso.
 */

/** Claude de mentira: devuelve las respuestas del guion en orden. */
function guion(...pasos: { texto?: string; herramientas?: { nombre: string; entrada: unknown }[] }[]): Llamar {
  let n = 0;
  return async (_params, alTexto) => {
    const p = pasos[n++];
    if (!p) throw new Error('El guion se ha acabado');
    const content: unknown[] = [{ type: 'thinking', thinking: '', signature: 'firma' }];
    if (p.texto) {
      alTexto(p.texto);
      content.push({ type: 'text', text: p.texto, citations: null });
    }
    for (const [i, h] of (p.herramientas ?? []).entries()) content.push({ type: 'tool_use', id: `tu_${n}_${i}`, name: h.nombre, input: h.entrada });
    return {
      id: `msg_${n}`, type: 'message', role: 'assistant', model: MODELO, content,
      stop_reason: p.herramientas ? 'tool_use' : 'end_turn', stop_sequence: null,
      usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 80, cache_creation_input_tokens: 0 },
    } as unknown as BetaMessage;
  };
}

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const SUYOS = ['lucia-m', 'pablo-r', 'cliente-b', 'carmen-v'];
const NOMBRES: Record<string, string> = { 'lucia-m': 'Lucía M.', 'pablo-r': 'Pablo R.', 'carmen-v': 'Carmen V.' };

/** Lo que el Hedge de la gestora le contesta, con su recibo. */
async function pregunta(herramientas: { nombre: string; entrada: unknown }[], texto: string): Promise<Recibo> {
  const r = await responderGestor(nuevaConversacion(), 'Una pregunta de la gestora', { datos, gestor: 'marta-r', clientes: SUYOS, llamar: guion({ herramientas }, { texto }), hoy: '2026-12-14' });
  expect(r.auditoria.ok, r.texto).toBe(true);
  return r.recibo!;
}
const deLucia = () => pregunta(
  [{ nombre: 'resumen_cartera', entrada: { cliente: 'lucia-m' } }, { nombre: 'fiscalidad', entrada: { cliente: 'lucia-m' } }],
  'La cartera de lucia-m vale {lucia-m.resumen.lucia.valor} y este año lleva una cuota estimada de {lucia-m.fiscalidad.cuota}.',
);
const dePablo = () => pregunta([{ nombre: 'resumen_cartera', entrada: { cliente: 'pablo-r' } }], 'La cartera de pablo-r vale {pablo-r.resumen.pablo.valor}.');
const compartir = (recibo: Recibo, extra: { nota?: string; clientes?: string[]; gestor?: string } = {}) =>
  compartirConCliente(datos, { gestor: extra.gestor ?? 'marta-r', clientes: extra.clientes ?? SUYOS, recibo, pregunta: '¿Cómo va Lucía?', nota: extra.nota, nombre: (c) => NOMBRES[c] });

describe('la gestora comparte una respuesta con su cliente', () => {
  it('le llega por el hilo, con sus cifras y la fuente de cada una en sus palabras, y queda quién la compartió', async () => {
    const recibo = await deLucia();
    const r = await compartir(recibo, { nota: 'Te lo paso para la reunión del lunes.' });
    expect(r.cliente).toBe('lucia-m');
    const [m] = await datos.avisosCliente('lucia-m');
    expect(m).toMatchObject({ de: 'gestor', quien: 'marta-r', texto: 'Te lo paso para la reunión del lunes.' });
    const c = m!.compartida!;
    expect(c.texto).toMatch(/28\.910,04 €/);
    expect(c.texto).toMatch(/161,61 €/);
    expect(c.recibo).toBe(recibo.id);
    // Las cifras, como las ve ella: sin el alias delante y con la fuente en palabras de cliente.
    expect(c.cifras.map((x) => x.id)).toEqual(['resumen.lucia.valor', 'fiscalidad.cuota']);
    expect(c.cifras.every((x) => x.etiqueta && x.fuentes.length > 0)).toBe(true);
    expect(c.cifras.flatMap((x) => x.fuentes).join(' ')).toMatch(/Tu extracto del banco/);
    // MiFID II: el hilo dice quién y cuándo. Y no es algo que la clienta haya pedido.
    const [h] = await datos.hilos({ cliente: 'lucia-m' });
    expect(h).toMatchObject({ id: r.hilo, tipo: 'aviso', motivo: 'compartida', estado: 'respondido' });
    expect(h!.historial).toEqual([expect.objectContaining({ estado: 'respondido', quien: 'marta-r' })]);
    // A nadie más.
    for (const otro of ['pablo-r', 'cliente-b', 'carmen-v', 'diego-s']) expect(await datos.avisosCliente(otro)).toEqual([]);
    // Su Hedge sabe que su gestora le ha escrito.
    const mensajes = await ejecutarHerramienta('mensajes_gestor', {}, { datos, cliente: 'lucia-m', hoy: '2026-12-14' });
    expect(JSON.stringify((mensajes as any).datos.hilos)).toMatch(/Te lo paso para la reunión del lunes/);
  });

  it('sin nota, lleva una línea neutra', async () => {
    await compartir(await deLucia());
    expect((await datos.avisosCliente('lucia-m'))[0]!.texto).toBe('Te comparto esta respuesta de Hedge sobre tu cartera.');
  });

  it('una respuesta de dos clientes, o de toda su cartera de clientes, no se comparte', async () => {
    const dos = await pregunta(
      [{ nombre: 'resumen_cartera', entrada: { cliente: 'lucia-m' } }, { nombre: 'resumen_cartera', entrada: { cliente: 'pablo-r' } }],
      'lucia-m tiene {lucia-m.resumen.lucia.valor} y pablo-r, {pablo-r.resumen.pablo.valor}.',
    );
    await expect(compartir(dos)).rejects.toThrow(/varios clientes/);
    const todos = await pregunta([{ nombre: 'mis_clientes', entrada: {} }], 'Llevas {gestor.patrimonio} entre tus clientes.');
    await expect(compartir(todos)).rejects.toThrow(/varios clientes/);
    expect(await datos.hilos()).toEqual([]);
  });

  it('lo que el cliente no puede ver por sí mismo no se comparte: la hoja de la reunión, con las notas privadas', async () => {
    const reunion = await pregunta([{ nombre: 'preparar_reunion', entrada: { cliente: 'lucia-m' } }], 'La cartera de lucia-m vale {lucia-m.reunion.valor}.').catch(() => null);
    // Sea cual sea el nombre de la cifra, el recibo lleva la consulta de la gestora.
    const recibo = reunion ?? { ...(await deLucia()), llamadas: [{ nombre: 'preparar_reunion', entrada: { cliente: 'lucia-m' }, huella: 'x' }] };
    await expect(compartir(recibo)).rejects.toThrow(/solo ves tú \(la hoja de la reunión, con tus notas\): Lucía M\. no lo puede ver por su cuenta/);
    const conNotas = { ...(await deLucia()) };
    conNotas.llamadas = [...conNotas.llamadas, { nombre: 'memoria_cliente', entrada: { cliente: 'lucia-m' }, huella: 'x' }];
    await expect(compartir(conNotas)).rejects.toThrow(/solo ves tú \(tus notas y lo que le has prometido\)/);
    expect(await datos.hilos()).toEqual([]);
  });

  it('lo decide el guardián del cliente: con la fiscalidad apagada para él, una respuesta de impuestos no le llega', async () => {
    const recibo = await deLucia();
    const apagada = prepararCompartir(datos, { gestor: 'marta-r', clientes: SUYOS, recibo, pregunta: null, controles: () => ({ proponer: true, fiscalidad: false, pausado: false }), nombre: (c) => NOMBRES[c] });
    await expect(apagada).rejects.toThrow(/Lucía M\. no puede ver esto por su cuenta \(fiscalidad\)/);
  });

  it('una recomendación no llega a quien no tiene una cartera asesorada; a quien la tiene, sí', async () => {
    const nota = 'Te recomiendo vender el fondo de bolsa americana antes de fin de año.';
    await expect(compartir(await dePablo(), { nota })).rejects.toThrow(/recomienda algo.*Pablo R\. no tiene una cartera asesorada/);
    expect(await datos.avisosCliente('pablo-r')).toEqual([]);
    await compartir(await deLucia(), { nota });
    expect((await datos.avisosCliente('lucia-m'))[0]!.texto).toBe(nota);
  });

  it('la nota no dice que algo ya está hecho ni lleva cifras que no estén en la respuesta', async () => {
    const recibo = await deLucia();
    await expect(compartir(recibo, { nota: 'Ya he vendido el fondo, como hablamos.' })).rejects.toThrow(/ya está hecho/);
    await expect(compartir(recibo, { nota: 'Con esto ganarás 3.000 € más el año que viene.' })).rejects.toThrow(/cifra \(«3\.000 €»\) que no está en la respuesta/);
    await expect(compartir(recibo, { nota: 'x'.repeat(601) })).rejects.toThrow(/demasiado larga/);
    expect(await datos.hilos()).toEqual([]);
    // Una cifra de la propia respuesta sí vale.
    await compartir(recibo, { nota: 'Fíjate en los 161,61 € de impuestos: lo vemos el lunes.' });
    expect(await datos.avisosCliente('lucia-m')).toHaveLength(1);
  });

  it('solo con sus clientes, solo sus respuestas, y nunca una que hizo algo', async () => {
    const recibo = await deLucia();
    await expect(compartir(recibo, { clientes: ['pablo-r', 'cliente-b'] })).rejects.toThrow(/Solo puedes compartir con tus clientes/);
    await expect(compartir(recibo, { gestor: 'otra-gestora' })).rejects.toThrow(/no es tuya/);
    await expect(compartir({ ...recibo, quien: { cliente: 'lucia-m' } })).rejects.toThrow(/no es tuya/);
    await expect(compartir({ ...recibo, llamadas: [...recibo.llamadas, { nombre: 'apuntar_nota', entrada: { cliente: 'lucia-m' }, huella: 'x' }] })).rejects.toThrow(/no se puede repetir/);
    await expect(compartir({ ...recibo, cifras: [] })).rejects.toThrow(/no lleva cifras/);
    expect(await datos.hilos()).toEqual([]);
  });

  it('si sus datos han cambiado desde la respuesta, no se comparte la vieja', async () => {
    const recibo = await deLucia();
    const tocado = { ...recibo, cifras: recibo.cifras.map((c, i) => (i === 0 ? { ...c, valor: '30000.00' } : c)) };
    await expect(compartir(tocado)).rejects.toThrow(/Pregúntalo otra vez/);
  });

  it('nada de lo que el cliente tiene en otra entidad: la gestora no lo ve y no lo puede compartir', async () => {
    const recibo = await pregunta([{ nombre: 'resumen_cartera', entrada: { cliente: 'carmen-v' } }], 'La cartera de carmen-v vale {carmen-v.resumen.carmen.valor}.');
    await compartir(recibo);
    const c = (await datos.avisosCliente('carmen-v'))[0]!.compartida!;
    expect(c.texto).toMatch(/46\.860,00 €/);
    expect(JSON.stringify(c)).not.toMatch(/Brisa|carmen-brisa|62\.386/);
    // Un recibo que dijera llevar lo de las dos entidades no pasa: visto como la entidad, esa consulta no existe.
    const falso = { ...recibo, llamadas: [{ nombre: 'todas_mis_entidades', entrada: { cliente: 'carmen-v' }, huella: 'x' }] };
    await expect(compartir(falso)).rejects.toThrow(/Carmen V\. no (lo )?puede ver/);
  });

  it('queda en el registro de cumplimiento, con la cadena entera', async () => {
    const recibo = await deLucia();
    const r = await compartir(recibo, { nota: 'Para el lunes.' });
    const reg = new RegistroCumplimiento();
    await reg.apuntarAcceso('ines-c', 'exportacion');
    const a = await reg.apuntarCompartida({ quien: 'marta-r', cliente: r.cliente, hilo: r.hilo, recibo: recibo.id, pregunta: '¿Cómo va Lucía?', nota: r.nota });
    expect(a).toMatchObject({ tipo: 'compartida', n: 2, quien: 'marta-r', cliente: 'lucia-m', nota: 'Para el lunes.' });
    expect(await reg.compartidas()).toHaveLength(1);
    expect(await reg.cadena()).toEqual({ ok: true, apuntes: 2 });
  });
});
