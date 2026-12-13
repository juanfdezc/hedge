import { describe, expect, it } from 'vitest';
import { auditar, comprobarAfirmaciones, type Evidencias, nombrarCifras, ponerCifras } from '../src/agente';
import type { Cifra } from '../src/herramientas';

const c = (id: string, valor: string, unidad: Cifra['unidad'], etiqueta = id): Cifra => ({ id, etiqueta, valor, unidad, evidencias: [] });

/** Las cifras de Lucía que usan los casos: las de verdad del motor. */
function lucia(): Evidencias {
  const ev: Evidencias = { cifras: [], datos: [], usuario: [] };
  ev.cifras.push(
    c('resumen.lucia.valor', '28910.04', 'EUR', 'Valor de la cartera'),
    c('resumen.lucia.aportado', '24200.00', 'EUR', 'Aportado neto'),
    c('resumen.lucia.resultado', '4710.04', 'EUR', 'Resultado'),
    c('resumen.lucia.peso.liquidez', '3.2', '%', 'Peso en liquidez'),
    c('resumen.lucia.peso.renta_fija', '17.8', '%', 'Peso en renta fija'),
    c('resumen.lucia.peso.renta_variable', '79.0', '%', 'Peso en renta variable'),
    c('modelo.renta_variable.modelo', '25', '%', 'Peso de la cartera modelo en renta variable'),
    c('fiscalidad.oro', '-43.42', 'EUR', 'Ganancia o pérdida del oro'),
    c('fiscalidad.oro.resultado', '-43.42', 'EUR', 'Resultado de la venta del oro'),
    c('fiscalidad.pendientes', '8.07', 'EUR', 'Pérdidas diferidas que esperan a futuras ventas'),
    c('sim.fuera.antes', '54.0', '%', 'Parte fuera del modelo antes'),
    c('sim.fuera.despues', '18.7', '%', 'Parte fuera del modelo después'),
    c('cierre.euro_gov.ahorro', '23.22', 'EUR', 'Cuánto bajaría el impuesto si se vendiera el Euro Gov'),
    c('rentabilidad.tir', '-4.0', '%', 'Rentabilidad anual'),
    c('fiscalidad.cuota', '161.61', 'EUR', 'Cuota estimada del ahorro'),
  );
  nombrarCifras(ev, 0);
  return ev;
}

/** El texto con referencias, como lo escribe el modelo: devuelve las afirmaciones falsas. */
const falsas = (texto: string, ev = lucia()) => {
  const p = ponerCifras(texto, ev);
  expect(p.desconocidas).toEqual([]);
  return comprobarAfirmaciones(p.texto, p.puestas, ev);
};

describe('el auditor comprueba lo que se afirma de las cifras', () => {
  it('signo: «has ganado» con una pérdida, o «pierdes» con una ganancia', () => {
    expect(falsas('Con el oro has ganado {fiscalidad.oro.resultado|abs}.')).toMatchObject([{ tipo: 'signo', frase: 'Con el oro has ganado 43,42 €.' }]);
    expect(falsas('Con el oro pierdes {fiscalidad.oro.resultado|abs}.')).toEqual([]);
    expect(falsas('Desde que empezaste has perdido {resumen.lucia.resultado}.')).toMatchObject([{ tipo: 'signo' }]);
    expect(falsas('Desde que empezaste has ganado {resumen.lucia.resultado}.')).toEqual([]);
    // Una etiqueta de pérdida guarda la pérdida en positivo: «una pérdida de 8,07 €» es verdad.
    expect(falsas('Te queda una pérdida diferida de {fiscalidad.pendientes} por la regla de recompra.')).toEqual([]);
    expect(falsas('Ganas {fiscalidad.pendientes} con la recompra.')).toMatchObject([{ tipo: 'signo' }]);
    // Impuestos y ahorros no tienen sentido de ganancia o pérdida.
    expect(falsas('Si vendes con pérdidas el Euro Gov, el impuesto bajaría {cierre.euro_gov.ahorro}.')).toEqual([]);
    // Un porcentaje de rentabilidad, también.
    expect(falsas('Este año has ganado un {rentabilidad.tir|abs}.')).toMatchObject([{ tipo: 'signo' }]);
  });

  it('comparación: «A, más que B» y «más en A que en B»', () => {
    expect(falsas('Tienes un {resumen.lucia.peso.renta_variable} en renta variable, por encima del {modelo.renta_variable.modelo} del modelo.')).toEqual([]);
    expect(falsas('Tienes un {resumen.lucia.peso.renta_fija} en renta fija, más que el {modelo.renta_variable.modelo} del modelo.')).toMatchObject([{ tipo: 'comparacion', porque: '17,8 % no es más que 25 %' }]);
    expect(falsas('Tienes más en renta fija ({resumen.lucia.peso.renta_fija}) que en renta variable ({resumen.lucia.peso.renta_variable}).')).toMatchObject([{ tipo: 'comparacion' }]);
    expect(falsas('Tienes menos en renta fija ({resumen.lucia.peso.renta_fija}) que en renta variable ({resumen.lucia.peso.renta_variable}).')).toEqual([]);
    expect(falsas('Tu cartera vale {resumen.lucia.valor}, más de lo que aportaste ({resumen.lucia.aportado}).')).toEqual([]);
    expect(falsas('Tu cartera vale {resumen.lucia.valor}, menos de lo que aportaste ({resumen.lucia.aportado}).')).toMatchObject([{ tipo: 'comparacion' }]);
    // «frente a» no compara: solo pone una al lado de la otra.
    expect(falsas('Tienes un {resumen.lucia.peso.renta_fija}, frente al {modelo.renta_variable.modelo} del modelo.')).toEqual([]);
    // Unidades distintas no se comparan.
    expect(falsas('Tienes {resumen.lucia.valor}, más que el {modelo.renta_variable.modelo}.')).toEqual([]);
  });

  it('proporción: el doble, el triple, la mitad', () => {
    expect(falsas('Tu renta variable, un {resumen.lucia.peso.renta_variable}, es más del triple del {modelo.renta_variable.modelo} del modelo.')).toEqual([]);
    expect(falsas('Tu renta variable, un {resumen.lucia.peso.renta_variable}, es más del cuádruple del {modelo.renta_variable.modelo} del modelo.')).toMatchObject([{ tipo: 'proporcion' }]);
    expect(falsas('La renta fija, {resumen.lucia.peso.renta_fija}, es la mitad que el {modelo.renta_variable.modelo} del modelo.')).toMatchObject([{ tipo: 'proporcion' }]);
  });

  it('aproximación: «más de», «menos de», «casi», frente al valor exacto', () => {
    expect(falsas('Tu cartera vale más de {resumen.lucia.valor|0}.')).toEqual([]); // 28.910,04 > 28.910
    expect(falsas('Tu cartera vale menos de {resumen.lucia.valor|0}.')).toMatchObject([{ tipo: 'aproximacion' }]);
    expect(falsas('Tu cartera vale más de {resumen.lucia.valor}.')).toMatchObject([{ tipo: 'aproximacion' }]); // es exactamente eso
    expect(falsas('Pagarías casi {fiscalidad.cuota|0} a Hacienda.')).toEqual([]); // 161,61 € es casi 162 €
    // «Casi el 79 %» cuando es exactamente un 79,0 %: no es casi, es eso.
    expect(falsas('Casi el {resumen.lucia.peso.renta_variable|0} está en renta variable.')).toMatchObject([{ tipo: 'aproximacion' }]);
  });

  it('dirección: «bajaría del A al B»', () => {
    expect(falsas('Con el plan, la parte fuera del modelo bajaría del {sim.fuera.antes} al {sim.fuera.despues}.')).toEqual([]);
    expect(falsas('Con el plan, la parte fuera del modelo subiría del {sim.fuera.antes} al {sim.fuera.despues}.')).toMatchObject([{ tipo: 'direccion' }]);
    // Sin verbo, no se afirma nada: «va del A al B».
    expect(falsas('La parte fuera del modelo va del {sim.fuera.antes} al {sim.fuera.despues}.')).toEqual([]);
  });

  it('extremo: «lo que más pesa» tiene que ser lo que más pesa', () => {
    expect(falsas('Lo que más pesa es la renta variable, con un {resumen.lucia.peso.renta_variable}.')).toEqual([]);
    expect(falsas('Lo que más pesa es la renta fija, con un {resumen.lucia.peso.renta_fija}.')).toMatchObject([{ tipo: 'extremo', porque: expect.stringMatching(/renta variable es 79,0 %/) }]);
    expect(falsas('La liquidez, {resumen.lucia.peso.liquidez}, es lo que menos pesa.')).toEqual([]);
    // «lo más importante» no dice que nada sea lo mayor.
    expect(falsas('Lo más importante es que has ganado {resumen.lucia.resultado}.')).toEqual([]);
  });

  it('dentro del auditor: bloquea la respuesta y lo dice en el aviso', () => {
    const ev = lucia();
    const p = ponerCifras('Tienes más en renta fija ({resumen.lucia.peso.renta_fija}) que en renta variable ({resumen.lucia.peso.renta_variable}).', ev);
    const a = auditar(p.texto, ev, 'cliente', { puestas: p.puestas, estricto: true });
    expect(a.ok).toBe(false);
    expect(a.huerfanos).toEqual([]);
    expect(a.afirmaciones).toHaveLength(1);
    // Las respuestas fijas (sin modo estricto) no pasan por aquí: las escribe el código.
    expect(auditar(p.texto, ev, 'cliente', { puestas: p.puestas }).afirmaciones).toEqual([]);
  });
});
