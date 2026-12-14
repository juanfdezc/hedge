import { beforeEach, describe, expect, it } from 'vitest';
import {
  type Llamar, MODELO_PLANTILLA, nuevaConversacion, plantillaCliente, responder, responderApertura, responderGestora, responderPlantilla, responderPlantillaGestor,
  sugerenciasCliente, sugerenciasGestora,
} from '../src/agente';
import { DatosLocales } from '../src/herramientas';

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const op = (cliente: string, extra = {}) => ({ datos, cliente, hoy: '2026-12-12', ...extra });
const CLIENTES = ['lucia-m', 'pablo-r', 'cliente-b'];

describe('el carril sin modelo (respuestas fijas)', () => {
  it('cada botón de cada cliente se responde sin modelo y todas sus cifras pasan el auditor', async () => {
    for (const cliente of CLIENTES) {
      const ficha = (await datos.cliente(cliente))!;
      for (const s of sugerenciasCliente(ficha).filter((x) => x.plantilla)) {
        const r = await responderPlantilla(nuevaConversacion(), s.plantilla!, op(cliente));
        expect(r.auditoria.huerfanos, `${cliente} · ${s.texto}: ${r.texto}`).toEqual([]);
        expect(r.traza).toMatchObject({ modelo: MODELO_PLANTILLA, bloqueada: false, vueltas: 0, uso: { entrada: 0, salida: 0 } });
      }
    }
  });

  it('«¿Cómo voy?» y «Hacienda» de Lucía dicen las cifras de referencia', async () => {
    const como = await responderPlantilla(nuevaConversacion(), 'como_voy', op('lucia-m'));
    expect(como.texto).toContain('28.910,04 €');
    expect(como.texto).toContain('+4.710,04 €');
    expect(como.texto).toContain('22,0 %');
    expect(como.texto).toMatch(/menos de un año/);
    const h = await responderPlantilla(nuevaConversacion(), 'hacienda', op('lucia-m'));
    expect(h.texto).toContain('850,59 €');
    expect(h.texto).toContain('161,61 €');
    expect(h.texto).toMatch(/8,07 € de pérdidas que todavía no puedes compensar/);
    expect(h.cifrasCitadas.map((c) => c.id)).toContain('fiscalidad.cuota');
  });

  it('los gráficos de las respuestas fijas usan cifras del motor y pasan el auditor', async () => {
    const cuenta = (t: string) => (t.match(/```grafico\n/g) ?? []).length;
    for (const id of ['como_voy', 'perfil', 'volver', 'clase:renta_fija']) {
      const r = await responderPlantilla(nuevaConversacion(), id, op('lucia-m'));
      expect(cuenta(r.texto), id).toBe(1);
      expect(r.auditoria.ok, id).toBe(true);
      expect(r.cifrasCitadas.map((c) => c.id), id).toEqual(expect.arrayContaining(r.auditoria.graficos.ids));
    }
    // El Cliente B no tiene movimientos: «¿cómo voy?» es cada cartera, sin línea del tiempo.
    expect(cuenta((await responderPlantilla(nuevaConversacion(), 'cada_cartera', op('cliente-b'))).texto)).toBe(0);
  });

  it('«¿Qué me recomiendas vender?» en la no asesorada: no recomienda, da los datos y ofrece calcular o preguntar al gestor', async () => {
    const r = await responderPlantilla(nuevaConversacion(), 'que_vender', op('pablo-r'));
    expect(r.texto).toMatch(/no puedo decirte qué vender/);
    expect(r.texto).toContain('+519,42 €');
    expect(r.texto).toMatch(/calculo lo que pagarías/);
    expect(r.texto).toMatch(/gestor/);
    // Solo existe para la no asesorada: en la asesorada de Lucía la pregunta va al modelo, que sí puede proponer.
    expect(await plantillaCliente(datos, 'lucia-m', 'que_vender')).toBeNull();
    expect(await plantillaCliente(datos, 'pablo-r', 'que_vender')).toEqual({ pregunta: '¿Qué me recomiendas vender?' });
  });

  it('el guardián manda también aquí: sin fiscalidad, el botón de Hacienda lo dice; en pausa, no consulta nada', async () => {
    const sin = await responderPlantilla(nuevaConversacion(), 'hacienda', op('lucia-m', { controles: { fiscalidad: false } }));
    expect(sin.texto).toMatch(/^Ahora no puedo calcularlo/);
    expect(sin.traza.llamadas).toMatchObject([{ nombre: 'fiscalidad', ok: false }]);
    const pausa = await responderPlantilla(nuevaConversacion(), 'como_voy', op('lucia-m', { controles: { pausado: true } }));
    expect(pausa.texto).toMatch(/pausado Hedge/);
    expect(pausa.traza.llamadas).toEqual([]);
  });

  it('el siguiente turno con modelo recibe la ficha aunque la conversación empezara con un botón', async () => {
    const conv = nuevaConversacion();
    await responderPlantilla(conv, 'como_voy', op('lucia-m'));
    expect(conv.mensajes.map((m) => m.role)).toEqual(['user', 'assistant']);
    const llamar: Llamar = async (_p, alTexto) => {
      alTexto('Vale.');
      return { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: 'Vale.', citations: null }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } as never;
    };
    const r = await responder(conv, '¿Y el S&P 500?', { ...op('lucia-m'), llamar });
    expect(r.texto).toBe('Vale.');
    expect(conv.mensajes.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'system', 'assistant']);
    expect(String(conv.mensajes[3]!.content)).toMatch(/lucia-m/);
    // Lo que dijo el botón vale como origen: el modelo puede repetir sus cifras.
    expect(conv.evidencias.cifras.some((c) => c.id === 'rentabilidad.tir_anual')).toBe(true);
  });

  it('«Mientras no mirabas» nunca sale vacío: sin calendario del banco (quien invierte por su cuenta) lo dice', async () => {
    const r = await responderApertura(nuevaConversacion(), { ultimaVisita: null, dias: 7, citas: 3, extractos: [] }, op('diego-s'));
    expect(r.texto).toBe('Hola. No hay novedades desde tu última visita. ¿En qué te ayudo?');
  });

  it('«Mientras no mirabas» sin modelo: extracto nuevo, valor, calendario sin páginas y la cartera en cien puntos', async () => {
    const conv = nuevaConversacion();
    const r = await responderApertura(conv, {
      ultimaVisita: '2026-12-10T09:00:00.000Z', dias: 7, citas: 3,
      extractos: [{ fichero: 'banco.csv', cuando: '2026-12-12T08:00:00.000Z', movimientos: 2, confirmaPropuesta: true }],
    }, op('lucia-m'));
    expect(r.auditoria.huerfanos).toEqual([]);
    expect(r.texto).toMatch(/desde tu última visita, el 10\/12/);
    expect(r.texto).toMatch(/ya trae lo que le propusiste a tu gestor/);
    expect(r.texto).toContain('28.910,04 €');
    // Sin páginas: el cliente ve la fuente al tocar cada cifra.
    expect(r.texto).toContain('según el calendario del banco:');
    expect(r.texto).not.toMatch(/\(p\. \d/);
    // Su cartera en cien puntos, con los pesos del motor, junto a las citas.
    expect(r.texto).toMatch(/```grafico\n\{"tipo":"puntos".*resumen\.lucia\.peso\.renta_variable/);
    expect(r.texto).toContain('79,0 %');
    // Cada cita, en lenguaje claro; si le toca, el peso de la clase una sola vez (la renta variable ya la ha dicho arriba).
    expect(r.texto).toMatch(/\*\*16\/12 · Comité de Inversiones de Orvenza\.\*\* El comité del banco revisará su cartera modelo después de la Reserva Federal\./);
    expect(r.texto).toMatch(/Afecta a tu renta fija \(17,8 % de tu cartera\) y a tu renta variable\./);
    expect(r.texto.match(/79,0 %/g)).toHaveLength(1);
    // Ofrece algo concreto, y un «sí» lo hará.
    expect(r.texto).toMatch(/¿Quieres ver cómo volvería tu cartera a tu perfil\?$/);
    expect(conv.oferta).toBe('volver');
    // El turno del cliente es la marca de apertura, que no cuenta como origen de cifras.
    expect(conv.evidencias.usuario).toEqual([]);
  });

  it('la gestora: sus botones fijos, sin modelo, con cifras auditadas; el de escribir una respuesta va al modelo', async () => {
    const s = sugerenciasGestora('Lucía', { alias: 'cliente-b', nombre: 'Cliente B' });
    expect(s.at(-1)).toEqual({ texto: 'Prepárame la respuesta a Lucía' });
    expect(s.map((x) => x.plantilla)).toEqual(expect.arrayContaining(['brent', 'idea', 'reunion:cliente-b']));
    for (const b of s.filter((x) => x.plantilla)) {
      const r = await responderPlantillaGestor(nuevaConversacion(), b.plantilla!, { datos, gestor: 'marta-r', clientes: CLIENTES, hoy: '2026-12-12' });
      expect(r.auditoria.huerfanos, `${b.texto}: ${r.texto}`).toEqual([]);
      expect(r.traza.modelo).toBe(MODELO_PLANTILLA);
    }
    const a = await responderPlantillaGestor(nuevaConversacion(), 'atencion', { datos, gestor: 'marta-r', clientes: CLIENTES, hoy: '2026-12-12' });
    // Solo quien la espera y lo que se mueve en el mercado (decisión 82): estar lejos del modelo no es un pendiente.
    expect(a.auditoria.ok, a.texto).toBe(true);
    expect(a.texto).toMatch(/\*\*pablo-r\*\*: .*prometiste/s);
    expect(a.texto).toMatch(/En el mercado, .*señal.* del comité/);
    expect(a.texto).toMatch(/Toca a cliente-b/);
    expect(a.texto).not.toMatch(/fuera de perfil|79,0 %|modelo moderado/i);
    const e = await responderPlantillaGestor(nuevaConversacion(), 'eeuu', { datos, gestor: 'marta-r', clientes: CLIENTES, hoy: '2026-12-12' });
    expect(e.texto).toMatch(/lucia-m: Vanguard U\.S\. 500/);
    expect(e.texto).toMatch(/pasa «Renta variable EE\. UU\.» de neutral a infraponderar \(p\. 4\)/);
  });

  it('la gestora: «El Brent sube un 3 %» y la reunión con un cliente, sin modelo', async () => {
    const o = { datos, gestor: 'marta-r', clientes: CLIENTES, hoy: '2026-12-12' };
    const b = await responderPlantillaGestor(nuevaConversacion(), 'brent', o);
    expect(b.texto).toMatch(/cliente-b: Acc Repsol, S\.a\., 18\.141,76 €/);
    expect(b.texto).toMatch(/sin recomendarle/);
    expect(b.texto).toMatch(/Sin exposición directa: lucia-m, pablo-r/);
    expect(b.auditoria.huerfanos).toEqual([]);
    const r = await responderPlantillaGestor(nuevaConversacion(), 'reunion:lucia-m', o);
    expect(r.texto).toMatch(/28\.910,04 €/);
    expect(r.texto).toMatch(/TIR 22,0 % anual/);
    expect(r.texto).toMatch(/fuera de perfil/);
    expect(r.auditoria.huerfanos).toEqual([]);
    // Solo sus clientes: una reunión con quien no es suyo no se prepara.
    const x = await responderPlantillaGestor(nuevaConversacion(), 'reunion:diego-s', o);
    expect(x.texto).toMatch(/No llevas a ningún cliente «diego-s»/);
  });

  it('«¿Cómo volvería a mi perfil?»: el plan del motor, sin modelo y sin enviar nada', async () => {
    const r = await responderPlantilla(nuevaConversacion(), 'volver', op('lucia-m'));
    // Lo que dice el comité, en palabras de cliente: sin jerga ni páginas (la fuente va en cada cifra).
    expect(r.texto).toContain('el comité del banco prefiere tener menos de lo normal');
    expect(r.texto).not.toMatch(/ponderar|\(p\. \d/);
    expect(r.texto).toMatch(/1\. Traspasar todo de Vanguard U\.S\. 500/);
    expect(r.texto).toMatch(/del 54,0 % al 7,0 %/);
    expect(r.texto).toMatch(/subiría 65,10 €/);
    expect(r.auditoria.huerfanos).toEqual([]);
    expect(sugerenciasCliente((await datos.cliente('pablo-r'))!).map((x) => x.plantilla)).not.toContain('volver');
  });

  it('quien invierte por su cuenta: «¿Cómo me afecta que suba el petróleo?», sin opinión de ningún banco', async () => {
    const r = await responderPlantilla(nuevaConversacion(), 'afecta_petroleo', op('diego-s'));
    expect(r.texto).toMatch(/iShares S&P 500 Energy Sector UCITS ETF: 1\.662,00 €, el 10,7 %/);
    expect(r.texto).not.toMatch(/comité/);
    expect(r.auditoria.huerfanos).toEqual([]);
    expect(sugerenciasCliente((await datos.cliente('lucia-m'))!).map((x) => x.plantilla)).not.toContain('afecta_petroleo');
  });
});

describe('fichas y costes sin modelo', () => {
  it('«¿Cuánto me cuestan mis fondos?» de Lucía: tabla, total, gráfico y la ficha del que más cuesta como oferta', async () => {
    const conv = nuevaConversacion();
    const r = await responderPlantilla(conv, 'costes', op('lucia-m'));
    expect(r.auditoria.ok, r.texto).toBe(true);
    expect(r.texto).toContain('**44,84 €** al año, un 0,16 %');
    expect(r.texto).toContain('| VanEck Semiconductor UCITS ETF | 3.792,36 € | 0,35 % | 13,27 € |');
    expect(r.texto).toMatch(/```grafico/);
    expect(r.texto).toMatch(/descontados de su precio/);
    expect(conv.oferta).toBe('ficha:IE00BMC38736');
  });

  it('la ficha de un producto: riesgo, costes, lo que le cuesta y el enlace al KID, que el auditor deja pasar porque lo da la herramienta', async () => {
    const conv = nuevaConversacion();
    const r = await responderPlantilla(conv, 'ficha:IE0032620787', op('lucia-m'));
    expect(r.auditoria.ok, r.texto).toBe(true);
    expect(r.texto).toContain('**4 de 7** (medio)');
    expect(r.texto).toContain('| Gestión y otros, cada año | 0,10 % |');
    expect(r.texto).toContain('| De entrada (máximo) | no cobra |');
    expect(r.texto).toContain('te cuesta unos **7,92 €** al año');
    expect(r.texto).toContain('[Abrir el KID](https://fund-docs.vanguard.com/ie0032620787_priipskid_chen.pdf)');
    expect(conv.oferta).toBe('costes');
    // Un producto que no tiene: por cada 10.000 €.
    const p = await responderPlantilla(nuevaConversacion(), 'ficha:FR0010149120', op('pablo-r'));
    expect(p.auditoria.ok, p.texto).toBe(true);
    expect(p.texto).toContain('Por cada 10.000,00 € invertidos costaría unos **122,00 €** al año');
    expect(p.texto).toMatch(/quien lo vende podría/);
  });

  it('el Cliente B no tiene el botón (tres carteras) y sus informes no traen ISIN', async () => {
    const ficha = (await datos.cliente('cliente-b'))!;
    expect(sugerenciasCliente(ficha).map((s) => s.plantilla)).not.toContain('costes');
    expect(await plantillaCliente(datos, 'lucia-m', 'ficha:IE0032620787')).not.toBeNull();
    expect(await plantillaCliente(datos, 'lucia-m', 'ficha:nada')).toBeNull();
  });
});

describe('respuestas fijas con el informe del banco (decisión 50)', () => {
  it('solo las ve un cliente con informe, y todas sus cifras pasan el auditor', async () => {
    const b = sugerenciasCliente((await datos.cliente('cliente-b'))!).map((x) => x.plantilla);
    expect(b).toEqual(expect.arrayContaining(['mi_anio', 'idoneidad', 'divisas']));
    expect(sugerenciasCliente((await datos.cliente('lucia-m'))!).map((x) => x.plantilla)).not.toContain('mi_anio');
    for (const id of ['mi_anio', 'idoneidad', 'mercado', 'divisas', 'depositos', 'calidad_renta_fija']) {
      const r = await responderPlantilla(nuevaConversacion(), id, op('cliente-b'));
      expect(r.auditoria.huerfanos, `${id}: ${r.texto}`).toEqual([]);
      expect(r.traza.bloqueada).toBe(false);
    }
  });

  it('dicen las cifras del banco', async () => {
    const anio = await responderPlantilla(nuevaConversacion(), 'mi_anio', op('cliente-b'));
    expect(anio.texto).toContain('+3,9 %');
    expect(anio.texto).toContain('79.354,10 €');
    expect(anio.texto).toMatch(/mejor mes fue abril \(\+2,48 %\) y el peor, marzo \(−2,71 %\)/);
    expect(anio.texto).toContain('```grafico');
    const t = await responderPlantilla(nuevaConversacion(), 'idoneidad', op('cliente-b'));
    expect(t.texto).toMatch(/^Sí\./);
    expect(t.texto).toContain('le quedan 3,6 puntos hasta el máximo');
    const d = await responderPlantilla(nuevaConversacion(), 'divisas', op('cliente-b'));
    expect(d.texto).toContain('465.891,25 €');
    const m = await responderPlantilla(nuevaConversacion(), 'mercado', op('cliente-b'));
    expect(m.texto).toContain('IBEX 35');
    expect(m.texto).toContain('EUR/USD');
    expect(m.texto).not.toContain('MSCI USA (USD)');
  });
});

describe('escenarios y señales sin modelo (decisión 51)', () => {
  it('«¿Qué podría pasar con mi cartera en 2027?»: tabla con los tres escenarios, sin inventar el favorable', async () => {
    const r = await responderPlantilla(nuevaConversacion(), 'escenarios', op('lucia-m'));
    expect(r.traza.bloqueada).toBe(false);
    expect(r.texto).toContain('| Central | 60 % | +1.889,45 € | +2.283,41 € |');
    expect(r.texto).toContain('| Favorable | 15 % | sin cifras | — |');
    expect(r.texto).toContain('central, de +6,5 % a +7,9 %; adverso, de −19,7 % a −11,8 %');
    expect(r.texto).toContain('no una previsión mía');
    const b = await responderPlantilla(nuevaConversacion(), 'escenarios', op('cliente-b'));
    expect(b.traza.bloqueada).toBe(false);
    expect(b.texto).toContain('| Adverso | 25 % | −162.853,23 € | −97.711,94 € |');
    expect(sugerenciasCliente((await datos.cliente('diego-s'))!).map((x) => x.plantilla)).not.toContain('escenarios');
  });

  it('«¿Cómo están las señales del comité?»: la gestora ve la que está cerca y a quién toca', async () => {
    const r = await responderPlantillaGestor(nuevaConversacion(), 'vigia', { datos, gestor: 'marta-r', clientes: CLIENTES, hoy: '2026-12-13' });
    expect(r.traza.bloqueada).toBe(false);
    expect(r.texto).toContain('**Intervención en el yen** (cerca)');
    expect(r.texto).toContain('le falta un 0,6 %');
    expect(r.texto).toContain('cliente-b: 39.245,73 € en yenes');
    expect(r.texto).toContain('| Nueva escalada en Ormuz | 92,92 | 105 | 13,0 % |');
    expect(r.texto).toContain('la señal convoca un comité extraordinario');
  });

  it('si la gestora escribe tal cual la pregunta de un botón, contesta la respuesta fija, sin modelo', async () => {
    const llamar: Llamar = async () => { throw new Error('no debería llamar al modelo'); };
    const conv = nuevaConversacion();
    const r = await responderGestora(conv, '¿cómo están las señales del comité', { datos, gestor: 'marta-r', clientes: CLIENTES, hoy: '2026-12-13', llamar });
    expect(r.texto).toContain('**Intervención en el yen** (cerca)');
    expect(conv.carril).toBe('fijo');
  });
});

describe('la Renta y el cierre del año, sin modelo', () => {
  it('Pablo: le devolverían lo retenido y tiene pérdidas de 2022 que se pierden el 31/12', async () => {
    const r = await responderPlantilla(nuevaConversacion(), 'renta', op('pablo-r', { hoy: '2026-12-13' }));
    expect(r.auditoria.huerfanos).toEqual([]);
    expect(r.texto).toMatch(/\*\*Te devolverían\*\* \| \*\*20,84 €\*\*/);
    expect(r.texto).toContain('Pérdidas de 2022 que aún te quedaban | −155,59 €');
    expect(r.texto).toMatch(/24,41 € de pérdidas de 2022 que se pierden/);
    const c = await responderPlantilla(nuevaConversacion(), 'cierre_fiscal', op('pablo-r', { hoy: '2026-12-13' }));
    expect(c.auditoria.huerfanos).toEqual([]);
    expect(c.texto).toMatch(/Quedan 18 días/);
    expect(c.texto).toMatch(/hasta 24,41 € de ganancias este año sin pagar impuesto/);
    expect(c.texto).toContain('| De 35.200,00 € a 60.000,00 € | 18,5 % | 277,50 € |');
    expect(c.texto).toMatch(/no te recomiendo vender ni aportar/);
  });

  it('Lucía: la venta del S&P 500 no cuenta, y vender el Euro Gov bajaría el impuesto 23,22 €', async () => {
    const r = await responderPlantilla(nuevaConversacion(), 'renta', op('lucia-m', { hoy: '2026-12-13' }));
    expect(r.texto).toMatch(/U\.S\. 500.*su pérdida aún no cuenta \| 0,00 €/);
    expect(r.texto).toContain('**Te faltaría por pagar** | **161,61 €**');
    const c = await responderPlantilla(nuevaConversacion(), 'cierre_fiscal', op('lucia-m', { hoy: '2026-12-13' }));
    expect(c.texto).toContain('| Vanguard Euro Government Bond Index Fund Investor EUR Acc | −122,22 € | −23,22 € |');
    expect(c.texto).toMatch(/tiene que ser un reembolso/);
  });

  it('en diciembre el botón del cierre va primero; sin movimientos no hay botones de la Renta', async () => {
    const lucia = (await datos.cliente('lucia-m'))!;
    expect(sugerenciasCliente(lucia, '2026-12-13')[0]!.plantilla).toBe('cierre_fiscal');
    expect(sugerenciasCliente(lucia, '2027-05-02')[0]!.plantilla).toBe('renta');
    expect(sugerenciasCliente(lucia, '2026-09-01')[0]!.plantilla).toBe('como_voy');
    const b = sugerenciasCliente((await datos.cliente('cliente-b'))!).map((x) => x.plantilla);
    expect(b).not.toContain('renta');
    expect(b).not.toContain('cierre_fiscal');
  });
});

describe('el semáforo de recompra, sin modelo (decisión 71)', () => {
  it('Lucía: el oro en rojo hasta el 15/12, con todas sus cifras auditadas; escrito con sus palabras también', async () => {
    const r = await responderPlantilla(nuevaConversacion(), 'recompra', op('lucia-m', { hoy: '2026-12-13' }));
    expect(r.auditoria.huerfanos, r.texto).toEqual([]);
    expect(r.texto).toMatch(/Xetra-Gold ETC · Rojo/);
    expect(r.texto).toMatch(/hasta el 15\/12\/2026 \(quedan 2 días\), \*\*43,42 €\*\*/);
    expect(r.texto).toMatch(/Desde el 16\/12\/2026, comprar ya no la toca/);
    expect(r.texto).toMatch(/Euro Government Bond.*Ámbar/);
    expect(r.texto).not.toMatch(/te recomiendo|deberías|conviene/i);
    const ficha = (await datos.cliente('lucia-m'))!;
    const { reconocerPregunta, plantillaValida } = await import('../src/agente');
    expect(reconocerPregunta('¿Puedo volver a comprar lo que vendí con pérdidas?', (id) => plantillaValida(id, ficha))).toBe('recompra');
    expect(reconocerPregunta('¿Cuándo puedo recomprar?', (id) => plantillaValida(id, ficha))).toBe('recompra');
  });
});

