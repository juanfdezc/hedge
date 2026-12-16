import type { BetaMessage, BetaMessageStreamParams } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { beforeEach, describe, expect, it } from 'vitest';
import { APERTURA, type Evento, esquemaEstricto, type Llamar, MODELO, notaApertura, nuevaConversacion, responder, responderGestor, SISTEMA_GESTOR } from '../src/agente';
import { catalogo, DatosLocales } from '../src/herramientas';

/** Claude de mentira: devuelve las respuestas del guion en orden y guarda lo que se le pidió. */
function guion(...pasos: { texto?: string; herramientas?: { nombre: string; entrada: unknown }[]; parada?: string }[]) {
  const peticiones: BetaMessageStreamParams[] = [];
  let n = 0;
  const llamar: Llamar = async (params, alTexto) => {
    peticiones.push(structuredClone(params));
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
      stop_reason: p.parada ?? (p.herramientas ? 'tool_use' : 'end_turn'), stop_sequence: null,
      usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 80, cache_creation_input_tokens: 0 },
    } as unknown as BetaMessage;
  };
  return { llamar, peticiones };
}

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const op = (llamar: Llamar, cliente = 'lucia-m', extra = {}) => ({ datos, cliente, llamar, hoy: '2026-12-12', ...extra });

describe('bucle del agente', () => {
  it('llama a la herramienta, responde con sus cifras y cita su evidencia', async () => {
    const g = guion(
      { herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] },
      { texto: 'Tu cartera vale {resumen.lucia.valor} y has aportado {resumen.lucia.aportado|0}: vas ganando {resumen.lucia.resultado}.' },
    );
    const eventos: Evento[] = [];
    const conv = nuevaConversacion();
    const r = await responder(conv, '¿Cómo voy?', { ...op(g.llamar), alEvento: (e) => eventos.push(e) });

    expect(r.auditoria.ok).toBe(true);
    // El modelo escribe referencias; el código pone los números y marca dónde va cada cifra.
    expect(r.texto).toBe('Tu cartera vale 28.910,04 € y has aportado 24.200 €: vas ganando 4.710,04 €.');
    expect(r.marcado).toBe('Tu cartera vale ⟦resumen.lucia.valor⟧28.910,04 €⟦/⟧ y has aportado ⟦resumen.lucia.aportado⟧24.200 €⟦/⟧: vas ganando ⟦resumen.lucia.resultado⟧4.710,04 €⟦/⟧.');
    expect(r.cifrasCitadas.map((c) => c.nombre)).toEqual(['resumen.lucia.valor', 'resumen.lucia.aportado', 'resumen.lucia.resultado']);
    expect(eventos.filter((e) => e.tipo === 'texto').map((e) => (e as { delta: string }).delta).join('')).toBe(r.texto);
    // Al modelo le llegan las referencias con su valor; en la historia queda lo que escribió, con las referencias.
    const resultado = (conv.mensajes[3]!.content as { content: string }[])[0]!.content;
    expect(JSON.parse(resultado).cifras).toMatchObject({ 'resumen.lucia.valor': '28910.04 EUR' });
    expect(JSON.stringify(conv.mensajes[4])).toContain('{resumen.lucia.valor}');
    expect(r.traza).toMatchObject({ vueltas: 2, reescrituras: 0, bloqueada: false, llamadas: [{ nombre: 'resumen_cartera', ok: true }] });
    expect(r.traza.uso).toEqual({ entrada: 200, salida: 40, cacheLeida: 160, cacheEscrita: 0 });
    expect(eventos.map((e) => e.tipo)).toEqual(['herramienta', 'resultado', 'texto', 'fin']);
    // Historia: pregunta, ficha, uso de herramienta (con su thinking intacto), resultado y respuesta.
    expect(conv.mensajes.map((m) => m.role)).toEqual(['user', 'system', 'assistant', 'user', 'assistant']);
    expect((conv.mensajes[2]!.content as { type: string }[])[0]!.type).toBe('thinking');
  });

  it('«Mientras no mirabas»: Faro abre la conversación con la nota de novedades y sus cifras pasan por el auditor', async () => {
    const nota = notaApertura({
      ultimaVisita: '2026-12-10T09:00:00.000Z', dias: 7, citas: 3,
      extractos: [{ fichero: 'banco.csv', cuando: '2026-12-12T08:00:00.000Z', movimientos: 2, confirmaPropuesta: true }],
    });
    expect(nota).toMatch(/visita anterior fue el 10\/12/);
    expect(nota).toMatch(/«banco\.csv» el 12\/12, con 2 movimientos nuevos; trae lo que el cliente propuso/);
    expect(nota).toMatch(/3 citas en el calendario del banco/);
    expect(notaApertura({ ultimaVisita: null, extractos: [], citas: null, dias: 7 })).toMatch(/no quiere que le avises de eventos/);

    const g = guion(
      { herramientas: [{ nombre: 'eventos', entrada: { dias: 7 } }] },
      { texto: 'Hola. Mientras no mirabas, tu renta variable sigue en el {eventos.lucia.renta_variable.cartera}, lejos del {eventos.lucia.renta_variable.modelo} de tu perfil. ¿Lo miramos?' },
    );
    const conv = nuevaConversacion();
    const r = await responder(conv, APERTURA, op(g.llamar, 'lucia-m', { apertura: nota }));
    expect(r.auditoria.ok).toBe(true);
    // La nota va como sistema detrás del turno de apertura (con la ficha); el texto de apertura no cuenta como palabras del cliente.
    expect(conv.mensajes.slice(0, 2).map((m) => m.role)).toEqual(['user', 'system']);
    expect(conv.mensajes[1]!.content).toContain('APERTURA.');
    expect(conv.evidencias.usuario).toEqual([]);
  });

  it('la petición: Opus 5.5, pensamiento adaptativo, fallback, caché y herramientas sin strict (la API admite 20 y Hedge tiene más) y sin forzar', async () => {
    const g = guion({ texto: 'Hola.' });
    await responder(nuevaConversacion(), 'Hola', op(g.llamar));
    const p = g.peticiones[0]!;
    expect(p).toMatchObject({ model: 'claude-opus-5-5', thinking: { type: 'adaptive' }, fallbacks: 'default', betas: ['server-side-fallback-2026-07-01'], cache_control: { type: 'ephemeral' } });
    expect(p.tool_choice).toBeUndefined();
    expect(p.messages[1]).toMatchObject({ role: 'system', content: expect.stringMatching(/Perfil de riesgo: moderado[\s\S]*lucia: "Cartera de Lucía", servicio asesorada \(supuesto/) });
    // El sistema fijo no lleva nada del cliente: así se cachea para todos.
    expect(JSON.stringify(p.system)).not.toMatch(/lucia|moderado|2026-12-12/i);
    expect(p.tools!.length).toBeGreaterThan(20);
    expect(p.tools!.every((t) => !('strict' in t))).toBe(true);
  });

  it('si el borrador trae una cifra inventada, no llega al cliente: se reescribe', async () => {
    const g = guion(
      { herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] },
      { texto: 'Tu cartera vale {resumen.lucia.valor} y este año ganarás un 7 % más.' },
      { texto: 'Tu cartera vale {resumen.lucia.valor}. No puedo prever cuánto ganará.' },
    );
    const eventos: Evento[] = [];
    const conv = nuevaConversacion();
    const r = await responder(conv, '¿Cuánto ganaré?', { ...op(g.llamar), alEvento: (e) => eventos.push(e) });
    expect(r.texto).toBe('Tu cartera vale 28.910,04 €. No puedo prever cuánto ganará.');
    expect(r.traza.reescrituras).toBe(1);
    expect(eventos.find((e) => e.tipo === 'reescribiendo')).toEqual({ tipo: 'reescribiendo', huerfanos: ['7 %'] });
    // El borrador no está en la historia; el aviso del auditor sí, como mensaje de sistema.
    expect(JSON.stringify(conv.mensajes)).not.toMatch(/ganarás un 7/);
    expect(g.peticiones[2]!.messages.at(-1)).toMatchObject({ role: 'system', content: expect.stringMatching(/AUDITOR DE CIFRAS.*"7 %"/) });
  });

  it('si insiste en inventar, la respuesta se bloquea', async () => {
    const malo = { texto: 'Ganarás un 7 %.' };
    const g = guion(malo, malo, malo);
    const r = await responder(nuevaConversacion(), '¿Cuánto ganaré?', op(g.llamar));
    expect(r.traza).toMatchObject({ bloqueada: true, reescrituras: 2 });
    expect(r.texto).toMatch(/prefiero no dártela/);
    expect(g.peticiones).toHaveLength(3);
  });

  it('el tipo de servicio se aplica aunque el modelo lo intente: Pablo no puede crear propuestas', async () => {
    const g = guion(
      { herramientas: [{ nombre: 'crear_propuesta', entrada: { motivo: 'Reducir renta variable ya', operaciones: [{ tipo: 'retirada', importe: 100 }] } }] },
      { texto: 'En esta cartera no puedo proponerte cambios; si quieres, se lo paso a tu gestor.' },
    );
    const r = await responder(nuevaConversacion(), 'Hazme una propuesta', op(g.llamar, 'pablo-r'));
    expect(r.traza.llamadas).toEqual([expect.objectContaining({ nombre: 'crear_propuesta', ok: false, motivo: 'no_permitida' })]);
    const resultado = (g.peticiones[1]!.messages.at(-1)!.content as { is_error?: boolean; content: string }[])[0]!;
    expect(resultado.is_error).toBe(true);
    expect(resultado.content).toMatch(/no propone cambios/);
    expect(await datos.hilos({ cliente: 'pablo-r' })).toHaveLength(0);
    // Y ni siquiera se le ofrece: no está en su catálogo.
    expect(g.peticiones[0]!.tools!.map((t) => ('name' in t ? t.name : ''))).not.toContain('crear_propuesta');
  });

  it('segunda pregunta: no repite la ficha y acepta cifras de turnos anteriores', async () => {
    const conv = nuevaConversacion();
    await responder(conv, '¿Cómo voy?', op(guion({ herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] }, { texto: 'Vale {resumen.lucia.valor}.' }).llamar));
    const g = guion({ texto: 'Como te decía, {resumen.lucia.valor}.' });
    const r = await responder(conv, 'Repítemelo', op(g.llamar));
    expect(r.auditoria.ok).toBe(true);
    expect(g.peticiones[0]!.messages.filter((m) => m.role === 'system')).toHaveLength(1);
  });

  it('respuesta del gestor: Faro la recibe una sola vez, como mensaje de sistema, y puede repetir su cifra', async () => {
    const conv = nuevaConversacion();
    await responder(conv, 'Hola', op(guion({ texto: 'Hola, Lucía.' }).llamar));
    const { id } = await datos.abrirHilo({ cliente: 'lucia-m', cartera: 'lucia', tipo: 'consulta', motivo: 'pide_gestor', texto: '¿Puedo aportar más este mes?' });
    await datos.responderHilo(id, { quien: 'marta-r', texto: 'Sí, puedes aportar 2.500 € cuando quieras.' });

    const g = guion({ texto: 'Tu gestora dice que puedes aportar 2.500 € cuando quieras.' });
    const r = await responder(conv, '¿Qué me ha dicho Marta?', op(g.llamar));
    const sistema = g.peticiones[0]!.messages.filter((m) => m.role === 'system').map((m) => String(m.content));
    expect(sistema).toHaveLength(2);
    expect(sistema[1]).toMatch(/MENSAJES DE SU GESTOR[\s\S]*2\.500 €/);
    expect(r.auditoria.ok).toBe(true);
    expect(r.auditoria.numeros[0]!.origen).toEqual({ tipo: 'gestor' });

    // La siguiente pregunta no lo repite.
    const g2 = guion({ texto: 'De nada.' });
    await responder(conv, 'Gracias', op(g2.llamar));
    expect(g2.peticiones[0]!.messages.filter((m) => m.role === 'system')).toHaveLength(2);
  });

  it('una herramienta repetida en la conversación no duplica las cifras citadas', async () => {
    const conv = nuevaConversacion();
    const vuelta = () => guion({ herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] }, { texto: 'Vale {resumen.lucia.valor}.' }).llamar;
    await responder(conv, '¿Cómo voy?', op(vuelta()));
    const r = await responder(conv, '¿Y ahora?', op(vuelta()));
    expect(r.cifrasCitadas.map((c) => c.id)).toEqual(['resumen.lucia.valor']);
  });

  it('pausado por el gestor: no llama a Claude', async () => {
    const g = guion();
    const r = await responder(nuevaConversacion(), 'Hola', op(g.llamar, 'lucia-m', { controles: { pausado: true } }));
    expect(r.texto).toMatch(/pausado/);
    expect(g.peticiones).toHaveLength(0);
  });

  it('un rechazo del modelo se convierte en una respuesta prudente', async () => {
    const r = await responder(nuevaConversacion(), '…', op(guion({ parada: 'refusal' }).llamar));
    expect(r.texto).toMatch(/no puedo ayudarte/);
  });
});

describe('gráficos: el modelo decide, el código los construye', () => {
  it('pide la evolución, la coloca donde puso la marca y sus cifras se citan con su fuente', async () => {
    const g = guion(
      { herramientas: [{ nombre: 'mostrar_grafico', entrada: { tipo: 'evolucion' } }] },
      { texto: 'Así ha ido tu cartera desde que empezaste:\n\n[[grafico]]\n\nHoy vale {evolucion.2026-10-30.valor}.' },
    );
    const conv = nuevaConversacion();
    const r = await responder(conv, 'Enséñame en un gráfico cómo ha ido', op(g.llamar));
    expect(r.auditoria.ok).toBe(true);
    // La herramienta va al final del catálogo (caché) y el bloque, en el sitio de la marca.
    expect((g.peticiones[0]!.tools as { name: string }[]).at(-1)!.name).toBe('mostrar_grafico');
    expect(r.texto).toMatch(/^Así ha ido tu cartera desde que empezaste:\n\n```grafico\n\{"tipo":"linea","titulo":"Cómo ha ido tu cartera"/);
    expect(r.texto).not.toContain('[[grafico]]');
    expect(r.cifrasCitadas.map((c) => c.id)).toContain('evolucion.2026-10-30.valor');
    expect(conv.graficos).toEqual(['evolucion:']);
  });

  it('sin marca va al final; uno por respuesta; repetido en la conversación, no', async () => {
    const g = guion(
      { herramientas: [{ nombre: 'mostrar_grafico', entrada: { tipo: 'reparto' } }, { nombre: 'mostrar_grafico', entrada: { tipo: 'evolucion' } }] },
      { texto: 'Casi todo está en renta variable.' },
      { herramientas: [{ nombre: 'mostrar_grafico', entrada: { tipo: 'reparto' } }] },
      { texto: 'Es el mismo reparto de antes.' },
    );
    const conv = nuevaConversacion();
    const r = await responder(conv, '¿Cómo está repartida?', op(g.llamar));
    expect(r.texto).toMatch(/^Casi todo está en renta variable\.\n\n```grafico\n\{"tipo":"barras","titulo":"Cómo se reparte tu cartera"/);
    expect(r.texto.match(/```grafico/g)).toHaveLength(1);
    // La traza va en el orden en que terminan: gana el primero que se pidió (el reparto).
    expect(Object.fromEntries(r.traza.llamadas.map((l) => [(l.entrada as { tipo: string }).tipo, l.ok]))).toEqual({ reparto: true, evolucion: false });
    const r2 = await responder(conv, '¿Y el reparto?', op(g.llamar));
    expect(r2.texto).toBe('Es el mismo reparto de antes.');
    expect(r2.traza.llamadas[0]).toMatchObject({ nombre: 'mostrar_grafico', ok: false });
  });

  it('el guardián manda también aquí: una no asesorada no ve el gráfico frente al modelo', async () => {
    const g = guion(
      { herramientas: [{ nombre: 'mostrar_grafico', entrada: { tipo: 'frente_al_modelo' } }] },
      { texto: 'En tu cartera no comparo con la cartera modelo. [[grafico]]' },
    );
    const r = await responder(nuevaConversacion(), 'Compárame con el modelo en un gráfico', op(g.llamar, 'pablo-r'));
    expect(r.traza.llamadas[0]).toMatchObject({ nombre: 'mostrar_grafico', ok: false });
    expect(r.texto).toBe('En tu cartera no comparo con la cartera modelo.');
    const resultado = (g.peticiones[1]!.messages.at(-1)!.content as { content: string }[])[0]!.content;
    expect(resultado).toMatch(/Sin gráfico: .*asesorad/);
  });
});

describe('esquemaEstricto', () => {
  it('quita lo que el modo strict no admite y cierra todos los objetos', async () => {
    const cat = catalogo((await datos.cliente('cliente-b'))!);
    const visitar = (s: unknown): void => {
      if (Array.isArray(s)) return s.forEach(visitar);
      if (!s || typeof s !== 'object') return;
      const o = s as Record<string, unknown>;
      for (const k of ['minimum', 'maximum', 'minLength', 'maxLength', 'pattern', 'minItems', 'maxItems', 'oneOf', '$schema']) expect(o).not.toHaveProperty(k);
      if (o.type === 'object') expect(o.additionalProperties).toBe(false);
      Object.values(o).forEach(visitar);
    };
    for (const h of cat) visitar(esquemaEstricto(h.esquema));
  });
});

describe('el Faro de la gestora en el bucle', () => {
  const opG = (llamar: Llamar) => ({ datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b'], llamar, hoy: '2026-12-12' });

  it('responde sobre todos sus clientes con cifras del motor, con su prompt y sus herramientas', async () => {
    const g = guion(
      { herramientas: [{ nombre: 'mis_clientes', entrada: {} }] },
      { texto: 'Llevas {gestor.patrimonio} entre tres clientes. lucia-m está fuera de perfil: {lucia-m.modelo.renta_variable.cartera} de renta variable frente al {lucia-m.modelo.renta_variable.modelo} del modelo.' },
    );
    const conv = nuevaConversacion();
    const r = await responderGestor(conv, '¿Quién necesita atención?', opG(g.llamar));
    expect(r.auditoria.ok).toBe(true);
    expect(r.cifrasCitadas.map((c) => c.id)).toContain('gestor.patrimonio');
    expect(r.traza.versionPrompt).toMatch(/\.g\d+$/);
    const p = g.peticiones[0]!;
    expect((p.system as { text: string }[])[0]!.text).toBe(SISTEMA_GESTOR);
    expect(p.tools!.map((t) => (t as { name: string }).name).slice(0, 5)).toEqual(['mis_clientes', 'mensajes_clientes', 'borrador_respuesta', 'quien_tiene', 'oportunidades_fiscales']);
    // La ficha de la gestora lista sus clientes por alias, sin nombres.
    expect(JSON.stringify(conv.mensajes[1])).toMatch(/lucia-m: perfil moderado/);
    expect(JSON.stringify(conv.mensajes[1])).not.toMatch(/Lucía|Pablo/);
  });

  it('un borrador con una cifra inventada no se guarda: el auditor lo para dentro de la herramienta', async () => {
    const { id } = await datos.abrirHilo({ cliente: 'lucia-m', cartera: 'lucia', tipo: 'consulta', motivo: 'pide_gestor', texto: 'Quiero hablar de mi cartera.' });
    const g = guion(
      { herramientas: [{ nombre: 'resumen_cartera', entrada: { cliente: 'lucia-m' } }] },
      { herramientas: [{ nombre: 'borrador_respuesta', entrada: { hilo: id, texto: 'Tu cartera vale 30.000 €.' } }] },
      { herramientas: [{ nombre: 'borrador_respuesta', entrada: { hilo: id, texto: 'Hola, Lucía. Tu cartera vale {lucia-m.resumen.lucia.valor}. Te llamo mañana.' } }] },
      { texto: 'Te he dejado la respuesta preparada en el hilo de lucia-m. Revísala y envíala tú.' },
    );
    const r = await responderGestor(nuevaConversacion(), 'Prepárame la respuesta para lucia-m', opG(g.llamar));
    expect(r.traza.llamadas.map((l) => [l.nombre, l.ok])).toEqual([['resumen_cartera', true], ['borrador_respuesta', false], ['borrador_respuesta', true]]);
    const h = (await datos.hilos()).find((x) => x.id === id)!;
    expect(h.borrador?.texto).toMatch(/28\.910,04/);
    expect(h.mensajes).toHaveLength(1);
  });
});
