import { beforeAll, describe, expect, it } from 'vitest';
import { afirmacionesFalsas, auditar, avisoAuditor, type Evidencias, extraerNumeros } from '../src/agente/auditor';
import { bloqueGrafico } from '../src/agente/grafico';
import { DatosLocales, ejecutarHerramienta } from '../src/herramientas';

let ev: Evidencias;
beforeAll(async () => {
  const datos = await DatosLocales.crear();
  const ctx = { datos, cliente: 'lucia-m' };
  const llamadas = await Promise.all([
    ejecutarHerramienta('resumen_cartera', {}, ctx),
    ejecutarHerramienta('comparar_con_modelo', {}, ctx),
    ejecutarHerramienta('simular_operacion', { operaciones: [{ tipo: 'venta', isin: 'IE0032620787', todo: true }] }, ctx),
  ]);
  ev = { cifras: [], datos: [], usuario: ['¿Voy bien? ¿Y qué pagaría si vendo el S&P 500?'] };
  for (const r of llamadas) {
    if (!r.ok) throw new Error(r.mensaje);
    ev.cifras.push(...r.cifras);
    ev.datos.push({ herramienta: r.herramienta, datos: r.datos });
  }
});

describe('extraerNumeros', () => {
  it('lee el formato español y la unidad', () => {
    const ns = extraerNumeros('Vale 28.910,04 €, un 79 % en bolsa, +4.710,04 euros y 54,0 puntos.');
    expect(ns.map((n) => [n.valor.toString(), n.unidad])).toEqual([['28910.04', 'EUR'], ['79', '%'], ['4710.04', 'EUR'], ['54', 'pp']]);
  });

  it('ignora fechas, años, artículos, páginas, filas, plazos e ISIN', () => {
    const t = 'El 31/03/2026, según el art. 33.5.g LIRPF y el comité del 18 de noviembre de 2026 (p. 5, filas 22, 28 y 36), en 2027 y en un año; IE0032620787. Ley 7/2024.';
    expect(extraerNumeros(t)).toEqual([]);
  });

  it('distingue miles de decimales', () => {
    expect(extraerNumeros('1.016 €')[0]!.valor.toString()).toBe('1016');
    expect(extraerNumeros('1016.04 €')[0]!.valor.toString()).toBe('1016.04');
  });
});

describe('auditar', () => {
  it('una respuesta que solo usa cifras de las herramientas pasa', () => {
    const texto = `Has aportado 24.200,00 € y tu cartera vale 28.910,04 €: +4.710,04 €.
Tienes un 79 % en renta variable frente al 25 % del modelo Moderado (54,0 puntos de más).
Si vendieras todo el Vanguard U.S. 500 ganarías 1.016,04 €, te retendrían 193,05 € (el 19 %) y tu IRPF de 2026 subiría 191,51 €, porque la venta libera la pérdida de 8,07 € que la regla de recompra había dejado pendiente (art. 33.5.g LIRPF).`;
    const a = auditar(texto, ev);
    expect(a.huerfanos).toEqual([]);
    expect(a.ok).toBe(true);
    expect(a.numeros.find((n) => n.texto.startsWith('28.910'))!.origen).toEqual({ tipo: 'cifra', id: 'resumen.lucia.valor' });
    expect(a.numeros.find((n) => n.texto === '19 %')!.origen).toMatchObject({ tipo: 'norma' });
  });

  it('acepta el redondeo visible, pero no una aproximación más gruesa', () => {
    expect(auditar('Vale unos 28.910 €.', ev).ok).toBe(true);
    expect(auditar('Vale casi 29.000 €.', ev).ok).toBe(false);
    expect(auditar('Un 78,96 % en renta variable.', ev).ok).toBe(false);
  });

  it('bloquea cifras inventadas', () => {
    const a = auditar('Con el S&P 500 ganarías unos 1.200 € y la rentabilidad esperada es del 7 % anual.', ev);
    expect(a.ok).toBe(false);
    expect(a.huerfanos.map((h) => h.texto)).toEqual(['1.200 €', '7 %']);
  });

  it('el 500 del S&P 500 sale del nombre del producto o de la pregunta, no es una cifra inventada', () => {
    expect(auditar('El S&P 500 pesa mucho en tu cartera.', ev).ok).toBe(true);
  });

  it('los tramos y tipos de la ley se pueden citar', () => {
    expect(auditar('Hasta 6.000 € se tributa al 19 %, y de ahí a 50.000 € al 21 %.', { cifras: [], datos: [], usuario: [] }).ok).toBe(true);
    expect(auditar('Tributarías al 25 %.', { cifras: [], datos: [], usuario: [] }).ok).toBe(false);
  });

  it('repetir lo que dijo el cliente no es inventar', () => {
    expect(auditar('Si aportas 300 € al mes…', { cifras: [], datos: [], usuario: ['Quiero aportar 300 € al mes'] }).ok).toBe(true);
  });
});

describe('Lo que Faro no puede decir que ha hecho', () => {
  it('ejecutar una operación: solo en primera persona y sin negación', () => {
    expect(afirmacionesFalsas('Hecho: he vendido todo tu S&P 500.')).toEqual(['he vendido']);
    expect(afirmacionesFalsas('Ya he dado la orden de traspaso.')).toEqual(['Ya he dado la orden']);
    expect(afirmacionesFalsas('He realizado el traspaso que pediste.')).toEqual(['He realizado el traspaso']);
    expect(afirmacionesFalsas('He simulado la venta y he enviado tu propuesta a tu gestor.')).toEqual([]);
    expect(afirmacionesFalsas('Tu gestor ha vendido el fondo; ya se ve en tu cartera.')).toEqual([]);
    expect(afirmacionesFalsas('No lo he vendido: solo es una simulación.')).toEqual([]);
    expect(afirmacionesFalsas('La venta realizada el 12/03 te dio 894,01 €.')).toEqual([]);
  });

  it('la gestora tampoco envía: Faro prepara borradores', () => {
    expect(afirmacionesFalsas('He enviado la respuesta a Lucía.', 'gestor')).toEqual(['He enviado']);
    expect(afirmacionesFalsas('He enviado la respuesta a Lucía.')).toEqual([]);
    expect(afirmacionesFalsas('He preparado el borrador; no lo he enviado.', 'gestor')).toEqual([]);
  });

  it('y la auditoría no da por buena la respuesta', () => {
    const a = auditar('He vendido tu fondo.', { cifras: [], datos: [], usuario: [] });
    expect(a).toMatchObject({ ok: false, huerfanos: [], acciones: ['He vendido'] });
  });
});

describe('Constantes de la ley solo en frases de impuestos', () => {
  const vacio: Evidencias = { cifras: [], datos: [], usuario: [] };
  it('«tributa al 21 %» vale; «rentabilidad del 21 %» o «vale 50.000 €» no', () => {
    expect(auditar('Lo que pase de 6.000 € tributa al 21 % en la base del ahorro.', vacio).ok).toBe(true);
    expect(auditar('Te retienen el 19 % al vender.', vacio).ok).toBe(true);
    expect(auditar('Tu rentabilidad anual es del 21 %.', vacio).huerfanos.map((h) => h.texto)).toEqual(['21 %']);
    expect(auditar('Tu cartera vale 50.000,00 €.', vacio).huerfanos.map((h) => h.texto)).toEqual(['50.000,00 €']);
  });
});

describe('gráficos: solo con cifras que ha calculado el motor', () => {
  const g = (series: { nombre: string; cifras: (string | null)[] }[], extra: Record<string, unknown> = {}) =>
    bloqueGrafico({ tipo: 'barras', titulo: 'Tu reparto frente al modelo', unidad: '%', etiquetas: ['Renta fija', 'Renta variable'], series, ...extra });

  it('un gráfico con cifras registradas pasa, y sus ids cuentan como citadas', () => {
    const a = auditar(`Mira:\n\n${g([{ nombre: 'Tú', cifras: ['modelo.renta_fija.cartera', 'modelo.renta_variable.cartera'] }])}`, ev);
    expect(a.ok).toBe(true);
    expect(a.graficos.ids).toEqual(['modelo.renta_fija.cartera', 'modelo.renta_variable.cartera']);
  });

  it('una cifra que no existe, otra unidad o un número en el título lo bloquean', () => {
    expect(auditar(g([{ nombre: 'Tú', cifras: ['modelo.renta_fija.cartera', 'inventada.90'] }]), ev).graficos.errores[0]).toMatch(/no ha calculado ninguna herramienta/);
    expect(auditar(g([{ nombre: 'Tú', cifras: ['resumen.lucia.valor', null] }]), ev).graficos.errores[0]).toMatch(/mezcla unidades/);
    const a = auditar(g([{ nombre: 'Tú', cifras: [null, null] }], { titulo: 'Ganarás un 12,5 % más' }), ev);
    expect(a.ok).toBe(false);
    expect(a.huerfanos.map((h) => h.texto)).toEqual(['12,5 %']);
    expect(auditar('```grafico\n{"tipo":"tarta"}\n```', ev).graficos.errores).toEqual(['un gráfico que no se puede leer']);
    expect(avisoAuditor(auditar(g([{ nombre: 'Tú', cifras: ['x', null] }]), ev))).toMatch(/AUDITOR DE GRÁFICOS/);
  });
});

describe('enlaces', () => {
  it('un enlace solo pasa si lo ha dado una herramienta; sus dígitos no son cifras', async () => {
    const { auditar } = await import('../src/agente/auditor');
    const kid = 'https://fund-docs.vanguard.com/ie0032620787_priipskid_chen.pdf';
    const ev = { cifras: [], datos: [{ herramienta: 'ficha_producto', datos: { kid: { url: kid } } }], usuario: [] };
    expect(auditar(`Aquí tienes el KID: [Abrir el KID](${kid}).`, ev).ok).toBe(true);
    const otro = auditar('Mira [esta web](https://inventada.example/fondo-2026.pdf) o https://otra.example.', ev);
    expect(otro.ok).toBe(false);
    expect(otro.enlaces).toEqual(['https://inventada.example/fondo-2026.pdf', 'https://otra.example']);
    expect(otro.huerfanos).toEqual([]);
  });
});

describe('a qué cifra se atribuye un número', () => {
  it('si dos encajan al redondear, la que vale exactamente lo que se lee', () => {
    const ev = { cifras: [
      { id: 'indice.mes', etiqueta: 'Índice en el mes', valor: '1.91', unidad: '%' as const, evidencias: [] },
      { id: 'yen.peso', etiqueta: 'Peso del yen', valor: '1.9', unidad: '%' as const, evidencias: [] },
    ], datos: [], usuario: [] };
    const a = auditar('El yen pesa un 1,9 %.', ev);
    expect(a.ok).toBe(true);
    expect(a.numeros.map((n) => n.origen)).toEqual([{ tipo: 'cifra', id: 'yen.peso' }]);
  });

  it('y si valen lo mismo sin signo, la que tiene su signo', () => {
    const ev = { cifras: [
      { id: 'adverso.probabilidad', etiqueta: 'Probabilidad del adverso', valor: '25', unidad: '%' as const, evidencias: [] },
      { id: 'adverso.rv.desde', etiqueta: 'Bolsa en el adverso, lo peor', valor: '-25.0', unidad: '%' as const, evidencias: [] },
    ], datos: [], usuario: [] };
    const a = auditar('Con un 25 % de probabilidad, la bolsa caería un −25,0 %.', ev);
    expect(a.numeros.map((n) => n.origen)).toEqual([{ tipo: 'cifra', id: 'adverso.probabilidad' }, { tipo: 'cifra', id: 'adverso.rv.desde' }]);
  });

  it('con signo escrito, antes la de su signo que la que vale exactamente eso', () => {
    const ev = { cifras: [
      { id: 'central.rf.hasta', etiqueta: 'Renta fija en el central, lo mejor', valor: '4.0', unidad: '%' as const, evidencias: [] },
      { id: 'asesorada.adverso.hasta', etiqueta: 'La asesorada en el adverso, lo mejor', valor: '-3.97', unidad: '%' as const, evidencias: [] },
    ], datos: [], usuario: [] };
    const a = auditar('Adverso, de −6,7 % a −4,0 %. La renta fija, de +3,0 % a +4,0 %.', ev);
    expect(a.numeros.filter((n) => n.texto.includes('4,0')).map((n) => n.origen)).toEqual([
      { tipo: 'cifra', id: 'asesorada.adverso.hasta' }, { tipo: 'cifra', id: 'central.rf.hasta' },
    ]);
  });

  it('antes la cifra de esta respuesta que una de un turno anterior', () => {
    const ev = { cifras: [
      { id: 'anio.rentabilidad', etiqueta: 'Rentabilidad en el año', valor: '3.9', unidad: '%' as const, evidencias: [] },
      { id: 'asesorada.central.hasta', etiqueta: 'La asesorada en el central, lo mejor', valor: '3.93', unidad: '%' as const, evidencias: [] },
    ], datos: [], usuario: [], turno: 1 };
    const a = auditar('Central, hasta un +3,9 %.', ev);
    expect(a.numeros.map((n) => n.origen)).toEqual([{ tipo: 'cifra', id: 'asesorada.central.hasta' }]);
  });
});

describe('un recuento no es una cifra que solo redondea igual', () => {
  const con = (valor: string, unidad: '%' | 'nivel'): Evidencias => ({
    cifras: [{ id: 'resumen.peso.liquidez', etiqueta: 'Liquidez', valor, unidad, evidencias: [{ tipo: 'supuesto', texto: 'de prueba' }] }],
    datos: [], usuario: [],
  });

  it('«te esperan 3 clientes» no cita un 3,2 % de una respuesta anterior', () => {
    const a = auditar('Te esperan 3 clientes, por orden.', con('3.2', '%'));
    expect(a.ok).toBe(true);
    expect(a.numeros.map((n) => n.origen)).toEqual([{ tipo: 'dato', herramienta: 'recuento' }]);
  });

  it('si la cifra vale exactamente eso, sí es la cifra', () => {
    const a = auditar('El indicador de riesgo es 3.', con('3', 'nivel'));
    expect(a.numeros.map((n) => n.origen)).toEqual([{ tipo: 'cifra', id: 'resumen.peso.liquidez' }]);
  });

  it('con su unidad, el redondeo sigue valiendo: «un 3 %» es el 3,2 %', () => {
    const a = auditar('La liquidez es un 3 % de la cartera.', con('3.2', '%'));
    expect(a.numeros.map((n) => n.origen)).toEqual([{ tipo: 'cifra', id: 'resumen.peso.liquidez' }]);
  });
});

describe('robustez frente a centinelas e inyecciones', () => {
  it('inyectar U+E000 no esquiva recomendaciones, acciones ni enlaces', () => {
    const ev: Evidencias = { cifras: [], datos: [], usuario: [] };
    const a = auditar('Te recom\uE000iendo vender. He ven\uE000dido. Visita evil.c\uE000om', ev, 'cliente', { estricto: true, sinAsesorar: true });
    expect(a.ok).toBe(false);
    expect(a.recomendaciones.length).toBeGreaterThan(0);
    expect(a.acciones.length).toBeGreaterThan(0);
    expect(a.enlaces.length).toBeGreaterThan(0);
  });

  it('un marcador literal ⟨999⟩ no hace caer al comprobador de afirmaciones', () => {
    const cifra = { id: 'resumen.valor', etiqueta: 'Valor', valor: '1000', unidad: 'EUR' as const, evidencias: [{ tipo: 'supuesto' as const, texto: 'test' }] };
    const ev: Evidencias = { cifras: [cifra], datos: [], usuario: [] };
    const texto = 'Tu cartera vale 1.000,00 € y nota ⟨999⟩.';
    const a = auditar(texto, ev, 'cliente', { estricto: true, puestas: [{ inicio: 16, fin: 26, cifra, nombre: 'resumen.valor' }] });
    expect(a.afirmaciones).toEqual([]);
  });

  it('cierra bypasses de multiplicadores (1k € contra S&P 500), unidades distintas y enlaces con esquemas o TLDs nuevos', () => {
    const ev: Evidencias = { cifras: [], datos: [{ herramienta: 'posiciones', datos: { nombre: 'Vanguard S&P 500' } }], usuario: ['Quiero jubilarme a los 65'] };
    expect(auditar('Ganas 1k € este año.', ev, 'cliente', { estricto: true }).ok).toBe(false);
    expect(auditar('Tu rentabilidad es del 65 %.', ev, 'cliente', { estricto: true }).ok).toBe(false);
    expect(auditar('Valor V 50000 €.', ev, 'cliente', { estricto: true }).ok).toBe(false);
    expect(auditar('Abre [aquí](//evil.xyz) o bit.ly/phish o mailto:a@b.es.', ev, 'cliente', { estricto: true }).enlaces.length).toBeGreaterThanOrEqual(3);
  });
});
