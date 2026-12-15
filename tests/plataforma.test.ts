import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { beforeEach, describe, expect, it } from 'vitest';
import { type Conversacion, type Llamar, MODELO, nuevaConversacion, type Recibo, responder, responderCliente, responderPlantilla } from '../src/agente';
import { cajonEnMemoria } from '../src/almacen';
import { DatosLocales } from '../src/herramientas';
import {
  type ConversacionGuardada, Conversaciones, mantenerTurno, sinNumeros, ControlesGestora, ESPACIO_DEMO, estadoEnMemoria, firmarSesion, inicialesDe, leerSesionFirmada, type Persona, secretoDeSesion, Turnos, Visitas, costeParaTope, LIMITES, limitesDeEntorno, mensajeTope, RECURSOS, SIN_LIMITES, Topes, contarGasto,
} from '../src/plataforma';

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
      id: `msg_${n}`, type: 'message', role: 'assistant', model: MODELO, content, stop_reason: p.herramientas ? 'tool_use' : 'end_turn', stop_sequence: null,
      usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 80, cache_creation_input_tokens: 0 },
    } as unknown as BetaMessage;
  };
}

describe('conversaciones: una pregunta a la vez, y nada a medias', () => {
  let reloj: Date;
  let cs: Conversaciones;
  beforeEach(() => {
    reloj = new Date('2026-12-14T10:00:00Z');
    cs = new Conversaciones(cajonEnMemoria<ConversacionGuardada>(), { ahora: () => reloj, cesionMs: 60_000 });
  });
  const mas = (ms: number) => (reloj = new Date(reloj.getTime() + ms));
  const visto = (pregunta: string) => ({ visto: { cuando: reloj.toISOString(), pregunta, vista: { texto: `Respuesta a ${pregunta}` } } });

  it('mientras un turno tiene la conversación, otro no la toma; al guardar o soltar, sí', async () => {
    const t = (await cs.tomar('lucia-m'))!;
    expect(t.conv.mensajes).toEqual([]);
    expect(await cs.tomar('lucia-m')).toBeNull();
    // Otra persona no tiene nada que ver.
    const otra = await cs.tomar('pablo-r');
    expect(otra).not.toBeNull();
    await otra!.soltar();
    t.conv.mensajes.push({ role: 'user', content: 'Hola' });
    expect(await t.guardar(visto('Hola'))).toBe(true);
    const t2 = (await cs.tomar('lucia-m'))!;
    expect(t2.id).toBe(t.id);
    expect(t2.conv.mensajes).toEqual([{ role: 'user', content: 'Hola' }]);
    await t2.soltar();
    expect(await cs.tomar('lucia-m')).not.toBeNull();
  });

  it('un turno que falla suelta la conversación como estaba: lo que le hizo no queda', async () => {
    const t = (await cs.tomar('lucia-m'))!;
    t.conv.mensajes.push({ role: 'user', content: 'Primera' });
    await t.guardar(visto('Primera'));
    const malo = (await cs.tomar('lucia-m'))!;
    malo.conv.mensajes.push({ role: 'user', content: 'Se queda sin respuesta' });
    malo.conv.oferta = 'costes';
    await malo.soltar();
    expect(await cs.leer('lucia-m', t.id)).toMatchObject({ mensajes: [{ content: 'Primera' }] });
    expect((await cs.leer('lucia-m', t.id))!.oferta).toBeUndefined();
    expect((await cs.ver('lucia-m', t.id))!.vistos).toHaveLength(1);
    // Cerrar dos veces no hace nada la segunda.
    expect(await malo.guardar()).toBe(false);
    expect((await cs.leer('lucia-m', t.id))!.mensajes).toHaveLength(1);
  });

  it('«ya intentó abrirla» queda guardado aunque el turno no llegue a nada', async () => {
    const t = (await cs.tomar('lucia-m'))!;
    expect(t.abierta).toBe(false);
    t.abierta = true;
    await t.soltar();
    const t2 = (await cs.tomar('lucia-m'))!;
    expect(t2.abierta).toBe(true);
    await t2.guardar();
    expect((await cs.tomar('lucia-m'))!.abierta).toBe(true);
  });

  it('mientras responde, la cesión se renueva: una respuesta larga no la pierde, y al caer, otro la toma en un minuto', async () => {
    const largo = (await cs.tomar('lucia-m'))!;
    // Cinco minutos respondiendo, renovando cada 20 s: nadie se la quita.
    for (let i = 0; i < 15; i++) {
      mas(20_000);
      expect(await largo.renovar()).toBe(true);
      expect(await cs.tomar('lucia-m')).toBeNull();
    }
    largo.conv.mensajes.push({ role: 'user', content: 'Larga' });
    expect(await largo.guardar(visto('Larga'))).toBe(true);
    expect(await largo.renovar()).toBe(false); // cerrado: ya no renueva
    // Uno que cae: deja de renovar y, pasado un minuto, la conversación es de otro.
    const caido = (await cs.tomar('lucia-m'))!;
    mas(20_000);
    expect(await caido.renovar()).toBe(true);
    mas(59_000);
    expect(await cs.tomar('lucia-m')).toBeNull();
    mas(2_000);
    const otro = (await cs.tomar('lucia-m'))!;
    expect(otro).not.toBeNull();
    // El caído vuelve en sí: no la recupera renovando, ni guarda encima.
    expect(await caido.renovar()).toBe(false);
    expect(await caido.guardar()).toBe(false);
    await otro.soltar();
  });

  it('mantenerTurno renueva solo y avisa si la pierde', async () => {
    let veces = 0;
    let sigue = true;
    let perdida = 0;
    const parar = mantenerTurno({ renovar: async () => { veces++; return sigue; } }, { cada: 5, alPerder: () => perdida++ });
    await new Promise((r) => setTimeout(r, 30));
    expect(veces).toBeGreaterThan(1);
    sigue = false;
    await new Promise((r) => setTimeout(r, 30));
    expect(perdida).toBe(1);
    const tras = veces;
    await new Promise((r) => setTimeout(r, 30));
    expect(veces).toBe(tras); // tras perderla, deja de renovar
    parar();
    // Parado a mano, no vuelve a llamar; y una renovación que falla no rompe nada.
    let llamadas = 0;
    const parar2 = mantenerTurno({ renovar: async () => { llamadas++; throw new Error('la base no contesta'); } }, { cada: 5 });
    await new Promise((r) => setTimeout(r, 25));
    parar2();
    const n = llamadas;
    expect(n).toBeGreaterThan(1);
    await new Promise((r) => setTimeout(r, 25));
    expect(llamadas).toBe(n);
  });

  it('si el proceso muere a mitad, la cesión caduca; y el que llega tarde no pisa al que la tomó después', async () => {
    const muerto = (await cs.tomar('lucia-m'))!;
    muerto.conv.mensajes.push({ role: 'user', content: 'Del que tardó' });
    mas(59_000);
    expect(await cs.tomar('lucia-m')).toBeNull();
    mas(2_000);
    const vivo = (await cs.tomar('lucia-m'))!;
    expect(vivo.conv.mensajes).toEqual([]);
    // El primero termina por fin: su cesión ya no es suya, no guarda.
    expect(await muerto.guardar()).toBe(false);
    vivo.conv.mensajes.push({ role: 'user', content: 'Del que llegó después' });
    expect(await vivo.guardar()).toBe(true);
    expect((await cs.leer('lucia-m', vivo.id))!.mensajes).toEqual([{ role: 'user', content: 'Del que llegó después' }]);
  });

  it('dos que la piden a la vez: solo uno la toma', async () => {
    await (await cs.tomar('lucia-m'))!.guardar();
    const tomados = (await Promise.all(Array.from({ length: 8 }, () => cs.tomar('lucia-m')))).filter(Boolean);
    expect(tomados).toHaveLength(1);
  });

  it('dos que la piden a la vez sin ninguna empezada: solo uno la toma, y queda una sola conversación', async () => {
    const tomados = (await Promise.all(Array.from({ length: 8 }, () => cs.tomar('lucia-m')))).filter(Boolean);
    expect(tomados).toHaveLength(1);
    await tomados[0]!.guardar(visto('¿Cómo voy?'));
    expect((await cs.lista('lucia-m')).map((c) => c.id)).toEqual([tomados[0]!.id]);
  });

  it('el turno se puede cerrar desde otra instancia (la del turno entero), y solo quien lo tomó', async () => {
    const cajon = cajonEnMemoria<ConversacionGuardada>();
    const a = new Conversaciones(cajon);
    const b = new Conversaciones(cajon);
    const t = (await a.tomar('lucia-m'))!;
    t.conv.mensajes.push({ role: 'user', content: 'Desde la transacción' });
    expect(await b.cerrar({ ...t, por: 'otro' }, {})).toBe(false);
    expect(await b.cerrar(t, visto('Desde la transacción'))).toBe(true);
    expect((await a.leer('lucia-m', t.id))!.mensajes).toHaveLength(1);
    expect(await t.guardar()).toBe(false);
  });

  it('«Nueva conversación» la pasa a la lista; se puede volver a ella y borrarla', async () => {
    const t = (await cs.tomar('lucia-m'))!;
    t.conv.mensajes.push({ role: 'user', content: '¿Cuánto vale mi cartera?' });
    await t.guardar(visto('¿Cuánto vale mi cartera?'));
    mas(60_000);
    await cs.nueva('lucia-m');
    expect(await cs.actual('lucia-m')).toBeNull();
    const t2 = (await cs.tomar('lucia-m'))!;
    expect(t2.id).not.toBe(t.id);
    expect(t2.conv.mensajes).toEqual([]);
    t2.conv.mensajes.push({ role: 'user', content: '¿Y mis impuestos?' });
    await t2.guardar(visto('¿Y mis impuestos?'));
    const lista = await cs.lista('lucia-m');
    expect(lista.map((c) => [c.titulo, c.archivada === null])).toEqual([['¿Y mis impuestos?', true], ['¿Cuánto vale mi cartera?', false]]);
    // Volver a la primera: pasa a estar en marcha, y la otra a la lista.
    expect(await cs.seguir('lucia-m', t.id)).toBe(true);
    expect((await cs.actual('lucia-m'))!.id).toBe(t.id);
    expect((await cs.tomar('lucia-m'))!.id).toBe(t.id);
    // Otra persona no la ve, ni la sigue, ni la borra.
    expect(await cs.ver('pablo-r', t.id)).toBeNull();
    expect(await cs.seguir('pablo-r', t.id)).toBe(false);
    expect(await cs.borrar('pablo-r', t.id)).toBe(false);
    expect(await cs.borrar('lucia-m', t2.id)).toBe(true);
    expect((await cs.lista('lucia-m')).map((c) => c.id)).toEqual([t.id]);
  });

  it('una conversación parada más de un día pasa sola a la lista; el mismo día, se sigue donde se dejó', async () => {
    const t = (await cs.tomar('lucia-m'))!;
    t.conv.mensajes.push({ role: 'user', content: 'Por la mañana' });
    await t.guardar(visto('Por la mañana'));
    mas(3 * 3_600_000);
    expect((await cs.actual('lucia-m'))!.id).toBe(t.id);
    const tarde = (await cs.tomar('lucia-m'))!;
    expect(tarde.id).toBe(t.id);
    await tarde.guardar(visto('Por la tarde'));
    mas(13 * 3_600_000);
    expect(await cs.actual('lucia-m')).toBeNull();
    const otro = (await cs.tomar('lucia-m'))!;
    expect(otro.id).not.toBe(t.id);
    expect((await cs.ver('lucia-m', t.id))!.archivada).toBeDefined();
  });

  it('recuerda de qué se habló, sin un solo número; busca por tema; la que está en marcha no cuenta', async () => {
    const t = (await cs.tomar('lucia-m'))!;
    t.conv.oferta = 'costes';
    await t.guardar({ visto: { cuando: reloj.toISOString(), pregunta: '¿Vendo 3.000 € del S&P 500 si sube un 4,5 %?', vista: {} }, consultas: ['simular_operacion', 'resumen_cartera'] });
    const t2 = (await cs.tomar('lucia-m'))!;
    await t2.guardar({ visto: { cuando: reloj.toISOString(), pregunta: '¿Y el oro?', vista: {} }, consultas: ['posiciones'] });
    // En marcha: no es «anterior».
    expect(await cs.anteriores('lucia-m')).toEqual([]);
    mas(60_000);
    await cs.nueva('lucia-m');
    const [r] = await cs.anteriores('lucia-m');
    expect(r).toMatchObject({ titulo: '¿Vendo … del S&P … si sube un …?', preguntas: ['¿Vendo … del S&P … si sube un …?', '¿Y el oro?'], consultas: ['simular_operacion', 'resumen_cartera', 'posiciones'], pendiente: 'costes' });
    expect(JSON.stringify(r)).not.toMatch(/3\.000|4,5|500/);
    expect((await cs.anteriores('lucia-m', { buscar: 'oro' })).length).toBe(1);
    expect((await cs.anteriores('lucia-m', { buscar: 'impuestos' })).length).toBe(0);
    expect(await cs.anteriores('pablo-r')).toEqual([]);
  });

  it('sin números: importes, porcentajes y miles, con signo o con letras', () => {
    expect(sinNumeros('Gané +1.234,56 € y un −3 %; ¿y 6 mil euros? ¿10k?')).toBe('Gané … y un …; ¿y …? ¿…?');
    expect(sinNumeros('El 18/11/2026 compré')).toBe('El …/…/… compré');
  });

  it('un retoque fuera de turno se aplica sobre lo guardado, y solo en una suya', async () => {
    const t = (await cs.tomar('lucia-m'))!;
    await t.guardar();
    await cs.retocar('pablo-r', t.id, (c) => void (c.conv.explicadas = ['tir']));
    expect((await cs.leer('lucia-m', t.id))!.explicadas).toBeUndefined();
    await cs.retocar('lucia-m', t.id, (c) => void (c.conv.explicadas = [...(c.conv.explicadas ?? []), 'tir']));
    expect((await cs.leer('lucia-m', t.id))!.explicadas).toEqual(['tir']);
  });
});
describe('una conversación guardada como JSON sigue igual que una en memoria', () => {
  let datos: DatosLocales;
  beforeEach(async () => {
    datos = await DatosLocales.crear();
  });
  const op = (llamar: Llamar) => ({ datos, cliente: 'lucia-m', llamar, hoy: '2026-12-12' });
  const pasos = () => guion(
    { herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] },
    { texto: 'Tu cartera vale {resumen.lucia.valor} y vas ganando {resumen.lucia.resultado}.' },
    // Segunda pregunta: cita una cifra del turno anterior y pide otra herramienta.
    { herramientas: [{ nombre: 'fiscalidad', entrada: {} }] },
    { texto: 'Sigue valiendo {resumen.lucia.valor}. De impuestos, este año llevas {fiscalidad.cuota}.' },
  );

  it('con el modelo: dos preguntas seguidas dan lo mismo, con sus cifras y su recibo', async () => {
    const enMemoria = nuevaConversacion();
    const g1 = pasos();
    const a1 = await responder(enMemoria, '¿Cómo voy?', op(g1));
    const a2 = await responder(enMemoria, '¿Y de impuestos?', op(g1));

    const cs = new Conversaciones();
    const g2 = pasos();
    const t1 = (await cs.tomar('lucia-m'))!;
    const b1 = await responder(t1.conv, '¿Cómo voy?', op(g2));
    await t1.guardar();
    const t2 = (await cs.tomar('lucia-m'))!;
    const b2 = await responder(t2.conv, '¿Y de impuestos?', op(g2));
    await t2.guardar();

    expect(a2.auditoria.ok).toBe(true);
    for (const [a, b] of [[a1, b1], [a2, b2]] as const) {
      expect(b.texto).toBe(a.texto);
      expect(b.marcado).toBe(a.marcado);
      expect(b.auditoria.ok).toBe(a.auditoria.ok);
      expect(b.cifrasCitadas.map((c) => [c.nombre, c.valor])).toEqual(a.cifrasCitadas.map((c) => [c.nombre, c.valor]));
      expect(b.recibo?.id).toBe(a.recibo?.id);
    }
    // Y lo guardado es lo mismo que lo que quedó en memoria, pasado a JSON.
    expect(await cs.leer('lucia-m', t1.id)).toEqual(JSON.parse(JSON.stringify(enMemoria)));
  });

  it('sin modelo: lo que una respuesta fija ofrece sigue ahí en la pregunta siguiente («sí»)', async () => {
    const seguido = nuevaConversacion();
    const a1 = await responderPlantilla(seguido, 'como_voy', op(guion()));
    const oferta = seguido.oferta;
    const a2 = await responderCliente(seguido, 'sí', op(guion()));

    const cs = new Conversaciones();
    const t1 = (await cs.tomar('lucia-m'))!;
    const b1 = await responderPlantilla(t1.conv, 'como_voy', op(guion()));
    await t1.guardar();
    const t2 = (await cs.tomar('lucia-m'))!;
    expect(t2.conv.oferta).toBe(oferta);
    const b2 = await responderCliente(t2.conv, 'sí', op(guion()));
    await t2.guardar();
    expect(b1.texto).toBe(a1.texto);
    expect(b2.texto).toBe(a2.texto);
    expect(b2.traza.via).toBe(a2.traza.via);
    const guardada = (await cs.leer('lucia-m', t1.id)) as Conversacion;
    expect(guardada.mensajes).toHaveLength(seguido.mensajes.length);
  });
});

describe('interruptores de la gestora', () => {
  it('por cliente, con la pausa general encima; la consola ve los propios', async () => {
    const c = new ControlesGestora();
    expect(await c.de('lucia-m')).toEqual({});
    await c.poner('lucia-m', { proponer: false });
    expect(await c.cambiar('lucia-m', (x) => ({ ...x, fiscalidad: false }))).toEqual({ proponer: false, fiscalidad: false });
    expect(await c.de('pablo-r')).toEqual({});
    expect(await c.alternarPausaGeneral()).toBe(true);
    expect(await c.pausaGeneral()).toBe(true);
    expect(await c.de('lucia-m')).toEqual({ proponer: false, fiscalidad: false, pausado: true });
    expect(await c.de('pablo-r')).toEqual({ pausado: true });
    // La consola enseña los de cada cliente, sin la general.
    expect(await c.propios('lucia-m')).toEqual({ proponer: false, fiscalidad: false });
    expect(await c.alternarPausaGeneral()).toBe(false);
    expect(await c.de('pablo-r')).toEqual({});
    await c.ponerPausaGeneral(true);
    expect(await c.pausaGeneral()).toBe(true);
    // La clave de la pausa general no es un cliente.
    await expect(c.poner('*', { pausado: false })).rejects.toThrow();
    expect(await c.propios('*')).toEqual({});
    expect(await c.pausaGeneral()).toBe(true);
  });

  it('dos cambios a la vez sobre el mismo cliente no se pisan', async () => {
    const c = new ControlesGestora();
    await Promise.all([c.cambiar('lucia-m', (x) => ({ ...x, proponer: false })), c.cambiar('lucia-m', (x) => ({ ...x, eventos: false }))]);
    expect(await c.propios('lucia-m')).toEqual({ proponer: false, eventos: false });
  });
});

describe('recibos y visitas', () => {
  const recibo = (id: string) => ({ id, cifras: [], llamadas: [] }) as unknown as Recibo;

  it('el recibo de cada respuesta, con su pregunta, por su huella; en memoria, los últimos nada más', async () => {
    const t = new Turnos(cajonEnMemoria([], { max: 3 }));
    await t.guardar(recibo('a'), '¿Cómo voy?');
    await t.guardar(recibo('b'));
    expect(await t.recibo('a')).toMatchObject({ id: 'a' });
    expect(await t.pregunta('a')).toBe('¿Cómo voy?');
    expect(await t.pregunta('b')).toBeNull();
    expect(await t.recibo('no-existe')).toBeNull();
    expect(await t.recibo('')).toBeNull();
    // La misma respuesta otra vez, sin pregunta: conserva la que tenía.
    await t.guardar(recibo('a'));
    expect(await t.pregunta('a')).toBe('¿Cómo voy?');
    await t.guardar(recibo('c'));
    await t.guardar(recibo('d'));
    expect(await t.recibo('a')).toBeNull();
    expect(await t.recibo('d')).toMatchObject({ id: 'd' });
  });

  it('la visita anterior a la sesión se fija la primera vez; recargar no la cambia', async () => {
    let reloj = '2026-12-10T09:00:00.000Z';
    const v = new Visitas(cajonEnMemoria(), () => new Date(reloj));
    expect(await v.inicio('s1', 'lucia-m')).toBeNull();
    reloj = '2026-12-10T09:05:00.000Z';
    expect(await v.inicio('s1', 'lucia-m')).toBeNull();
    reloj = '2026-12-12T18:00:00.000Z';
    expect(await v.inicio('s2', 'lucia-m')).toBe('2026-12-10T09:00:00.000Z');
    reloj = '2026-12-12T18:30:00.000Z';
    expect(await v.inicio('s2', 'lucia-m')).toBe('2026-12-10T09:00:00.000Z');
    expect(await v.inicio('s3', 'lucia-m')).toBe('2026-12-12T18:00:00.000Z');
    // Otro cliente lleva su cuenta.
    expect(await v.inicio('s9', 'pablo-r')).toBeNull();
    // La misma sesión abierta en dos pestañas a la vez: una sola visita.
    const dos = await Promise.all([v.inicio('s4', 'lucia-m'), v.inicio('s4', 'lucia-m')]);
    expect(dos[0]).toBe(dos[1]);
  });

  it('el estado en memoria trae todas sus piezas, y las novedades guardan como mucho las últimas', async () => {
    const e = estadoEnMemoria();
    expect(await e.controles.de('lucia-m')).toEqual({});
    expect(await e.novedades.todas()).toEqual([]);
    await e.novedades.anadir(() => ({ alias: 'ana-p', nombre: 'Ana P.', fichero: 'e.csv', nuevo: false, movimientos: [], confirmados: [], carteras: ['ana'], cuando: '2026-12-14T10:00:00.000Z' }));
    expect(await e.novedades.todas()).toHaveLength(1);
  });
});

describe('la sesión: espacio, persona y caducidad, firmados', () => {
  const secreto = Buffer.from('un-secreto-de-prueba-de-treinta-y-dos-o-mas');
  const ahora = new Date('2026-12-14T10:00:00Z');

  it('lo que se firma se lee igual: en qué espacio, quién, qué conversación y hasta cuándo', () => {
    const s = leerSesionFirmada(secreto, firmarSesion(secreto, { persona: 'lucia-m' }, ahora), ahora)!;
    expect(s).toMatchObject({ espacio: ESPACIO_DEMO, persona: 'lucia-m', hasta: '2026-12-21T10:00:00.000Z' });
    expect(s.id).toMatch(/^[A-Za-z0-9_-]{16}$/);
    // Cada sesión, su conversación.
    expect(leerSesionFirmada(secreto, firmarSesion(secreto, { persona: 'lucia-m' }, ahora), ahora)!.id).not.toBe(s.id);
    expect(leerSesionFirmada(secreto, firmarSesion(secreto, { persona: 'ana-p', espacio: 'v-7f3a', dias: 2 }, ahora), ahora)).toMatchObject({ espacio: 'v-7f3a', persona: 'ana-p', hasta: '2026-12-16T10:00:00.000Z' });
  });

  it('caduca: pasado su plazo ya no vale', () => {
    const valor = firmarSesion(secreto, { persona: 'lucia-m', dias: 2 }, ahora);
    expect(leerSesionFirmada(secreto, valor, new Date('2026-12-16T09:59:59Z'))).not.toBeNull();
    expect(leerSesionFirmada(secreto, valor, new Date('2026-12-16T10:00:00Z'))).toBeNull();
  });

  it('una cookie tocada, de otro secreto o con otra forma no vale', () => {
    const valor = firmarSesion(secreto, { persona: 'lucia-m' }, ahora);
    const [cuerpo, firma] = valor.split('.') as [string, string];
    // Cambiar de persona o de espacio sin volver a firmar.
    const otro = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(cuerpo, 'base64url').toString()), u: 'marta-r' })).toString('base64url');
    expect(leerSesionFirmada(secreto, `${otro}.${firma}`, ahora)).toBeNull();
    const espacio = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(cuerpo, 'base64url').toString()), e: 'otro' })).toString('base64url');
    expect(leerSesionFirmada(secreto, `${espacio}.${firma}`, ahora)).toBeNull();
    expect(leerSesionFirmada(Buffer.from('otro-secreto-de-prueba-de-treinta-y-dos-o-mas'), valor, ahora)).toBeNull();
    for (const malo of [undefined, null, '', 'x', 'a.b.c', `${cuerpo}.`, `.${firma}`, `${cuerpo}.${firma}x`, 'a'.repeat(2000)]) expect(leerSesionFirmada(secreto, malo, ahora)).toBeNull();
    // Lo que no es un nombre (una ruta, mayúsculas, espacios) no se firma.
    expect(() => firmarSesion(secreto, { persona: '../otro' }, ahora)).toThrow();
    expect(() => firmarSesion(secreto, { persona: 'lucia-m', espacio: 'Con Mayúsculas' }, ahora)).toThrow();
  });

  it('el secreto: fijo y largo en producción; en local, uno por proceso', () => {
    const azar = () => Buffer.from('al-azar');
    expect(secretoDeSesion({ FARO_SESION_SECRETO: 'x'.repeat(32) }, azar).toString()).toBe('x'.repeat(32));
    expect(() => secretoDeSesion({ FARO_SESION_SECRETO: 'corto' }, azar)).toThrow(/32/);
    expect(() => secretoDeSesion({ NODE_ENV: 'production' }, azar)).toThrow(/FARO_SESION_SECRETO/);
    expect(secretoDeSesion({ NODE_ENV: 'development' }, azar).toString()).toBe('al-azar');
  });
});

describe('quién es quién en un espacio', () => {
  const marta: Persona = { rol: 'gestor', nombre: 'Marta R.', iniciales: 'MR', detalle: 'Gestora' };
  const lucia: Persona = { rol: 'cliente', nombre: 'Lucía M.', iniciales: 'LM', detalle: 'Asesorada', gestor: 'marta-r' };
  const diego: Persona = { rol: 'cliente', nombre: 'Diego S.', iniciales: 'DS', detalle: 'Por su cuenta' };
  const demo = () => estadoEnMemoria({ personas: [['lucia-m', lucia], ['diego-s', diego], ['marta-r', marta]] }).personas;

  it('el directorio dice el papel de cada uno y de quién es cada cliente', async () => {
    const dir = await demo().directorio();
    expect(dir.usuario('lucia-m')).toEqual(lucia);
    expect(dir.usuario('nadie')).toBeUndefined();
    expect(dir.clientes()).toEqual(['lucia-m', 'diego-s']);
    // Quien invierte por su cuenta no es de ninguna gestora.
    expect(dir.clientesDe('marta-r')).toEqual(['lucia-m']);
    expect(dir.clientesDe('diego-s')).toEqual([]);
    expect(dir.nombre('lucia-m')).toBe('Lucía M.');
    expect(dir.nombre('nadie')).toBe('nadie');
    expect(dir.todas().map(([a]) => a)).toEqual(['lucia-m', 'diego-s', 'marta-r']);
  });

  it('un alta entra en el siguiente directorio, no en el que ya se pidió', async () => {
    const personas = demo();
    const antes = await personas.directorio();
    expect(await personas.alta('ana-p', { rol: 'cliente', nombre: 'Ana P.', iniciales: inicialesDe('Ana P.'), detalle: 'Datos de la entidad', gestor: 'marta-r' })).toBe(true);
    expect(antes.usuario('ana-p')).toBeUndefined();
    const despues = await personas.directorio();
    expect(despues.usuario('ana-p')).toMatchObject({ rol: 'cliente', iniciales: 'AP' });
    expect(despues.clientesDe('marta-r')).toEqual(['lucia-m', 'ana-p']);
  });

  it('un alta no pisa a quien ya está: nadie cambia de papel porque llegue un fichero con su alias', async () => {
    const personas = demo();
    expect(await personas.alta('marta-r', { rol: 'cliente', nombre: 'Otra', iniciales: 'O', detalle: '', gestor: 'marta-r' })).toBe(false);
    expect(await personas.persona('marta-r')).toEqual(marta);
    await expect(personas.alta('../fuera', lucia)).rejects.toThrow(/Alias/);
    // Lo leído es una copia: tocarlo no cambia el espacio.
    (await personas.persona('lucia-m'))!.rol = 'gestor';
    expect((await personas.persona('lucia-m'))!.rol).toBe('cliente');
    // A la vez, una sola alta gana.
    const dos = await Promise.all([personas.alta('eva-t', lucia), personas.alta('eva-t', diego)]);
    expect(dos.filter(Boolean)).toHaveLength(1);
  });

  it('las iniciales salen del nombre', () => {
    expect(inicialesDe('Lucía M.')).toBe('LM');
    expect(inicialesDe('Cliente B')).toBe('CB');
    expect(inicialesDe('óscar de la torre')).toBe('ÓD');
    expect(inicialesDe('  ')).toBe('?');
  });
});

describe('los topes de gasto', () => {
  const dia = { ahora: new Date('2026-12-14T10:00:00Z') };
  const con = (l: Partial<{ sesion: number; dia: number; usd: number }> = {}) => new Topes(undefined, {
    porSesion: { ...SIN_LIMITES.porSesion, modelo: l.sesion ?? 2 },
    porDia: { ...SIN_LIMITES.porDia, modelo: l.dia ?? 3 },
    usdDia: l.usd ?? Infinity,
  }, () => dia.ahora);

  it('cada uno tiene su ventana, y el día es de todos', async () => {
    const t = con();
    expect(await t.pedir('modelo', 'ana')).toEqual({ ok: true });
    expect(await t.pedir('modelo', 'ana')).toEqual({ ok: true });
    // Ana ha llenado la suya; Luis no.
    expect(await t.pedir('modelo', 'ana')).toEqual({ ok: false, recurso: 'modelo', ventana: 'sesion' });
    expect(await t.pedir('modelo', 'luis')).toEqual({ ok: true });
    // Entre los dos han llenado el día: a Luis le queda sitio en la suya, pero no en el día.
    expect(await t.pedir('modelo', 'luis')).toEqual({ ok: false, recurso: 'modelo', ventana: 'dia' });
    // Lo que no cupo no se apuntó: ni en la suya ni en el día.
    expect(await t.lleva('modelo', 'ana')).toBe(2);
    expect(await t.lleva('modelo', 'luis')).toBe(1);
    expect((await t.hoy()).recursos.find((r) => r.recurso === 'modelo')).toEqual({ recurso: 'modelo', hoy: 3, tope: 3 });
    // Otro recurso no se entera.
    expect(await t.pedir('subida', 'ana')).toEqual({ ok: true });
  });

  it('al día siguiente vuelve a haber sitio', async () => {
    const t = con();
    await t.pedir('modelo', 'ana');
    await t.pedir('modelo', 'ana');
    expect((await t.pedir('modelo', 'ana')).ok).toBe(false);
    dia.ahora = new Date('2026-12-15T00:00:01Z');
    expect(await t.pedir('modelo', 'ana')).toEqual({ ok: true });
    expect(await t.lleva('modelo', 'ana')).toBe(1);
    dia.ahora = new Date('2026-12-14T10:00:00Z');
  });

  it('a la vez, nadie se cuela: de veinte peticiones juntas pasan las que caben', async () => {
    const t = con({ sesion: 100, dia: 7 });
    const todas = await Promise.all(Array.from({ length: 20 }, (_, i) => t.pedir('modelo', `v${i % 4}`)));
    expect(todas.filter((p) => p.ok)).toHaveLength(7);
    expect((await t.hoy()).recursos.find((r) => r.recurso === 'modelo')!.hoy).toBe(7);
    // A quien no le cupo en el día se le devolvió la suya.
    const suyas = await Promise.all([0, 1, 2, 3].map((i) => t.lleva('modelo', `v${i}`)));
    expect(suyas.reduce((a, b) => a + b, 0)).toBe(7);
  });

  it('el presupuesto del día: con el dinero gastado, lo que cuesta ya no se pide; lo que no cuesta, sí', async () => {
    const t = con({ sesion: 100, dia: 100, usd: 0.5 });
    expect(await t.pedir('modelo', 'ana')).toEqual({ ok: true });
    await t.gastar(0.3);
    expect(await t.pedir('enrutador', 'ana')).toEqual({ ok: true });
    await t.gastar(0.2);
    for (const r of ['modelo', 'enrutador', 'escritor', 'mapeo'] as const) expect(await t.pedir(r, 'ana')).toEqual({ ok: false, recurso: r, ventana: 'presupuesto' });
    // La voz y las subidas no gastan de la clave de Claude.
    expect(await t.pedir('voz', 'ana')).toEqual({ ok: true });
    expect(await t.pedir('subida', 'ana')).toEqual({ ok: true });
    expect(await t.hoy()).toMatchObject({ dia: '2026-12-14', usd: 0.5, usdTope: 0.5 });
    // Nada, o un gasto negativo, no se apunta.
    await t.gastar(0);
    await t.gastar(-3);
    await t.gastar(Number.NaN);
    expect((await t.hoy()).usd).toBe(0.5);
  });

  it('el dinero sale de los tokens y del precio del modelo; un modelo sin precio cuenta como el más caro', async () => {
    const uso = { entrada: 100_000, salida: 10_000, cacheLeida: 1_000_000, cacheEscrita: 0 };
    expect(costeParaTope(uso, 'claude-opus-5-5')).toBeCloseTo(0.4 + 0.2 + 0.2, 10);
    expect(costeParaTope(uso, 'claude-sonnet-5-5')).toBeCloseTo(0.2 + 0.1 + 0.1, 10);
    expect(costeParaTope({ entrada: 2_000, salida: 100 }, 'claude-haiku-5-5')).toBeCloseTo(0.0002 + 0.00005, 10);
    expect(costeParaTope(uso, 'claude-uno-que-no-existe')).toBeCloseTo(costeParaTope(uso, 'claude-opus-5-5'), 10);
    const t = con({ usd: 10 });
    await t.gastarUso(uso, 'claude-opus-5-5');
    await t.gastarUso(uso, 'claude-opus-5-5');
    expect((await t.hoy()).usd).toBeCloseTo(1.6, 6);
  });

  it('los topes se leen del entorno; lo que no se entiende es un error, no «sin tope»', () => {
    expect(limitesDeEntorno({})).toEqual(LIMITES);
    const l = limitesDeEntorno({ FARO_TOPE_MODELO_SESION: '5', FARO_TOPE_MODELO_DIA: 'sin', FARO_TOPE_VOZ_DIA: '0', FARO_TOPE_USD_DIA: '2,50' });
    expect(l.porSesion.modelo).toBe(5);
    expect(l.porDia.modelo).toBe(Infinity);
    expect(l.porDia.voz).toBe(0);
    expect(l.usdDia).toBe(2.5);
    expect(l.porSesion.enrutador).toBe(LIMITES.porSesion.enrutador);
    expect(() => limitesDeEntorno({ FARO_TOPE_MODELO_SESION: 'muchas' })).toThrow(/FARO_TOPE_MODELO_SESION.*entero.*muchas/);
    expect(() => limitesDeEntorno({ FARO_TOPE_MODELO_DIA: '-1' })).toThrow(/FARO_TOPE_MODELO_DIA/);
    expect(() => limitesDeEntorno({ FARO_TOPE_SUBIDA_SESION: '2.5' })).toThrow(/entero/);
    expect(() => limitesDeEntorno({ FARO_TOPE_USD_DIA: 'gratis' })).toThrow(/dólares/);
  });

  it('con tope cero no pasa nadie, y sin tope pasan todos', async () => {
    const cero = con({ sesion: 0 });
    expect(await cero.pedir('modelo', 'ana')).toEqual({ ok: false, recurso: 'modelo', ventana: 'sesion' });
    expect(await cero.lleva('modelo', 'ana')).toBe(0);
    const sin = new Topes(undefined, SIN_LIMITES);
    for (let i = 0; i < 50; i++) expect((await sin.pedir('modelo', 'ana')).ok).toBe(true);
    expect((await sin.hoy()).recursos.find((r) => r.recurso === 'modelo')).toEqual({ recurso: 'modelo', hoy: 50, tope: null });
  });

  it('lo que se dice al llegar al tope no lleva cifras y dice qué sigue funcionando', () => {
    for (const recurso of RECURSOS) for (const ventana of ['sesion', 'dia', 'presupuesto'] as const) {
      const m = mensajeTope({ ok: false, recurso, ventana });
      expect(m, `${recurso} ${ventana}`).not.toMatch(/\d/);
      expect(m.length).toBeGreaterThan(30);
    }
    expect(mensajeTope({ ok: false, recurso: 'modelo', ventana: 'sesion' })).toMatch(/los botones y las preguntas que Hedge reconoce no gastan/);
    expect(mensajeTope({ ok: false, recurso: 'modelo', ventana: 'presupuesto' })).toMatch(/tope diario entre todos/);
  });
});

describe('cada llamada a un modelo apunta lo que cuesta', () => {
  const mensaje = (model: string, usage: Record<string, number | null>) => ({ id: 'm', type: 'message', role: 'assistant', model, content: [], stop_reason: 'end_turn', stop_sequence: null, usage }) as never;

  it('el modelo grande: los tokens de cada vuelta, al precio del modelo que contestó', async () => {
    const topes = new Topes(undefined, SIN_LIMITES);
    const g = contarGasto(topes);
    const llamar = g.llamar(async () => mensaje('claude-sonnet-5-5', { input_tokens: 100_000, output_tokens: 10_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: null }));
    // Se pidió Opus y contestó Sonnet (un fallback): cuenta lo que contestó.
    await llamar({ model: 'claude-opus-5-5' } as never, () => {});
    expect((await topes.hoy()).usd).toBeCloseTo(0.4, 6);
    await llamar({ model: 'claude-opus-5-5' } as never, () => {});
    expect((await topes.hoy()).usd).toBeCloseTo(0.8, 6);
  });

  it('una llamada que falla no apunta nada, y el fallo sigue su camino', async () => {
    const topes = new Topes(undefined, SIN_LIMITES);
    const llamar = contarGasto(topes).llamar(async () => {
      throw new Error('sin red');
    });
    await expect(llamar({ model: 'claude-opus-5-5' } as never, () => {})).rejects.toThrow('sin red');
    expect((await topes.hoy()).usd).toBe(0);
  });

  it('el enrutador: sus tokens, salvo que la elección saliera de lo ya apuntado', async () => {
    const topes = new Topes(undefined, SIN_LIMITES);
    const g = contarGasto(topes);
    const ruta = { plantilla: 'como_voy', cubre: 'toda' as const, modelo: 'claude-haiku-5-5', uso: { entrada: 2_000, salida: 100 }, ms: 5 };
    expect(await g.enrutar(async () => ruta)('¿qué tal?', [])).toBe(ruta);
    expect((await topes.hoy()).usd).toBeCloseTo(0.00025, 8);
    await g.enrutar(async () => ({ ...ruta, memoria: true }))('¿qué tal?', []);
    expect((await topes.hoy()).usd).toBeCloseTo(0.00025, 8);
  });

  it('el escritor: un coste por lo alto, antes de llamarlo', async () => {
    const topes = new Topes(undefined, SIN_LIMITES);
    const escribir = contarGasto(topes).escribir(async () => ({ texto: 'Tu cartera vale {resumen.$cartera.valor}.' }));
    expect(await escribir({} as never, 'nombra una fecha')).toEqual({ texto: 'Tu cartera vale {resumen.$cartera.valor}.' });
    expect((await topes.hoy()).usd).toBeCloseTo(0.05, 6);
  });

  it('si apuntar falla, la respuesta llega igual y queda avisado', async () => {
    const roto = { gastarUso: async () => { throw new Error('base sin conexión'); } } as unknown as Topes;
    const avisos: unknown[] = [];
    const llamar = contarGasto(roto, (e) => avisos.push(e)).llamar(async () => mensaje('claude-opus-5-5', { input_tokens: 1, output_tokens: 1 }));
    await expect(llamar({ model: 'claude-opus-5-5' } as never, () => {})).resolves.toMatchObject({ model: 'claude-opus-5-5' });
    expect(avisos).toHaveLength(1);
  });
});
