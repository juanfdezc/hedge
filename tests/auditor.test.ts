import { beforeAll, describe, expect, it } from 'vitest';
import { auditar, type Evidencias, extraerNumeros } from '../src/agente/auditor';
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
