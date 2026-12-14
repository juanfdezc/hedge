import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { beforeEach, describe, expect, it } from 'vitest';
import { type Conversacion, type Llamar, MODELO, nuevaConversacion, type Recibo, responder, responderCliente, responderPlantilla } from '../src/agente';
import { cajonEnMemoria } from '../src/almacen';
import { DatosLocales } from '../src/herramientas';
import { type ConversacionGuardada, Conversaciones, ControlesGestora, ESPACIO_DEMO, estadoEnMemoria, firmarSesion, inicialesDe, leerSesionFirmada, type Persona, secretoDeSesion, Turnos, Visitas } from '../src/plataforma';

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

  it('mientras un turno tiene la conversación, otro no la toma; al guardar o soltar, sí', async () => {
    const t = (await cs.tomar('s1'))!;
    expect(t.conv.mensajes).toEqual([]);
    expect(await cs.tomar('s1')).toBeNull();
    // Otra sesión no tiene nada que ver.
    const otra = await cs.tomar('s2');
    expect(otra).not.toBeNull();
    await otra!.soltar();
    t.conv.mensajes.push({ role: 'user', content: 'Hola' });
    expect(await t.guardar()).toBe(true);
    const t2 = (await cs.tomar('s1'))!;
    expect(t2.conv.mensajes).toEqual([{ role: 'user', content: 'Hola' }]);
    await t2.soltar();
    expect(await cs.tomar('s1')).not.toBeNull();
  });

  it('un turno que falla suelta la conversación como estaba: lo que le hizo no queda', async () => {
    const t = (await cs.tomar('s1'))!;
    t.conv.mensajes.push({ role: 'user', content: 'Primera' });
    await t.guardar();
    const malo = (await cs.tomar('s1'))!;
    malo.conv.mensajes.push({ role: 'user', content: 'Se queda sin respuesta' });
    malo.conv.oferta = 'costes';
    await malo.soltar();
    expect(await cs.leer('s1')).toMatchObject({ mensajes: [{ content: 'Primera' }] });
    expect((await cs.leer('s1'))!.oferta).toBeUndefined();
    // Cerrar dos veces no hace nada la segunda.
    expect(await malo.guardar()).toBe(false);
    expect((await cs.leer('s1'))!.mensajes).toHaveLength(1);
  });

  it('«ya intentó abrirla» queda guardado aunque el turno no llegue a nada', async () => {
    const t = (await cs.tomar('s1'))!;
    expect(t.abierta).toBe(false);
    t.abierta = true;
    await t.soltar();
    const t2 = (await cs.tomar('s1'))!;
    expect(t2.abierta).toBe(true);
    await t2.guardar();
    expect((await cs.tomar('s1'))!.abierta).toBe(true);
  });

  it('si el proceso muere a mitad, la cesión caduca; y el que llega tarde no pisa al que la tomó después', async () => {
    const muerto = (await cs.tomar('s1'))!;
    muerto.conv.mensajes.push({ role: 'user', content: 'Del que tardó' });
    mas(59_000);
    expect(await cs.tomar('s1')).toBeNull();
    mas(2_000);
    const vivo = (await cs.tomar('s1'))!;
    expect(vivo.conv.mensajes).toEqual([]);
    // El primero termina por fin: su cesión ya no es suya, no guarda.
    expect(await muerto.guardar()).toBe(false);
    vivo.conv.mensajes.push({ role: 'user', content: 'Del que llegó después' });
    expect(await vivo.guardar()).toBe(true);
    expect((await cs.leer('s1'))!.mensajes).toEqual([{ role: 'user', content: 'Del que llegó después' }]);
  });

  it('dos que la piden a la vez: solo uno la toma', async () => {
    const tomados = (await Promise.all(Array.from({ length: 8 }, () => cs.tomar('s1')))).filter(Boolean);
    expect(tomados).toHaveLength(1);
  });

  it('borrar empieza de cero, y un turno en marcha ya no puede guardar la de antes', async () => {
    const t = (await cs.tomar('s1'))!;
    t.conv.mensajes.push({ role: 'user', content: 'Vieja' });
    await cs.borrar('s1');
    expect(await t.guardar()).toBe(false);
    expect(await cs.leer('s1')).toBeNull();
    expect((await cs.tomar('s1'))!.conv.mensajes).toEqual([]);
  });

  it('un retoque fuera de turno se aplica sobre lo guardado; sin conversación, no crea nada', async () => {
    await cs.retocar('s1', (c) => void (c.explicadas = ['tir']));
    expect(await cs.leer('s1')).toBeNull();
    await (await cs.tomar('s1'))!.guardar();
    await cs.retocar('s1', (c) => void (c.explicadas = [...(c.explicadas ?? []), 'tir']));
    expect((await cs.leer('s1'))!.explicadas).toEqual(['tir']);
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
    const t1 = (await cs.tomar('s'))!;
    const b1 = await responder(t1.conv, '¿Cómo voy?', op(g2));
    await t1.guardar();
    const t2 = (await cs.tomar('s'))!;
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
    expect(await cs.leer('s')).toEqual(JSON.parse(JSON.stringify(enMemoria)));
  });

  it('sin modelo: lo que una respuesta fija ofrece sigue ahí en la pregunta siguiente («sí»)', async () => {
    const seguido = nuevaConversacion();
    const a1 = await responderPlantilla(seguido, 'como_voy', op(guion()));
    const oferta = seguido.oferta;
    const a2 = await responderCliente(seguido, 'sí', op(guion()));

    const cs = new Conversaciones();
    const t1 = (await cs.tomar('s'))!;
    const b1 = await responderPlantilla(t1.conv, 'como_voy', op(guion()));
    await t1.guardar();
    const t2 = (await cs.tomar('s'))!;
    expect(t2.conv.oferta).toBe(oferta);
    const b2 = await responderCliente(t2.conv, 'sí', op(guion()));
    await t2.guardar();
    expect(b1.texto).toBe(a1.texto);
    expect(b2.texto).toBe(a2.texto);
    expect(b2.traza.via).toBe(a2.traza.via);
    const guardada = (await cs.leer('s')) as Conversacion;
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
