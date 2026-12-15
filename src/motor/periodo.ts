import type Decimal from 'decimal.js';
import { emparejarTraspasos, procesarMovimientos } from './cartera';
import { flujosCliente, tasaDelPeriodo, tirAnual, type Flujo } from './rentabilidad';
import type { Movimiento, Producto } from './tipos';
import { CERO } from './util';
import { valorar } from './valoracion';

export interface ResultadoPeriodo {
  /** Primer día del periodo (AAAA-MM-DD). */
  desde: string;
  /** Último día con datos dentro del periodo: el extracto puede acabar antes que el periodo. */
  hasta: string;
  /** El periodo pedido acaba después del último dato. */
  incompleto: boolean;
  /** Valor al cierre del día anterior a `desde` (cero si aún no había nada). */
  inicial: Decimal;
  /** Valor el día `hasta`. */
  final: Decimal;
  /** Lo que entró (ingresos, posiciones iniciales, traspasos de otra entidad) menos lo que salió, dentro del periodo. */
  aportado: Decimal;
  /** final − inicial − aportado: lo que ganó o perdió la cartera en el periodo. */
  resultado: Decimal;
  /** TIR anual del periodo (valor inicial como aportación, flujos y valor final), o null si no hay periodo que medir. */
  tirAnual: Decimal | null;
  /** La TIR pasada a los días del periodo, sin anualizar. */
  tasa: Decimal | null;
  /** Filas de todo lo que hay hasta el inicio (el valor inicial) y hasta el final. */
  filasInicio: number[];
  filasFinal: number[];
  /** Filas de los movimientos dentro del periodo. */
  filasPeriodo: number[];
}

/** Día anterior a una fecha AAAA-MM-DD. */
export const diaAnterior = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Primer y último día de un trimestre natural («2026-T3» → 2026-07-01 y 2026-09-30). */
export function diasDelTrimestre(anio: number, t: 1 | 2 | 3 | 4): { desde: string; hasta: string } {
  const mes = (t - 1) * 3;
  return {
    desde: new Date(Date.UTC(anio, mes, 1)).toISOString().slice(0, 10),
    hasta: new Date(Date.UTC(anio, mes + 3, 0)).toISOString().slice(0, 10),
  };
}

/**
 * Cómo le ha ido a la cartera entre dos fechas, con lo que se sabía cada día (el mismo motor que la cartera entera).
 * El resultado no cuenta como ganancia lo que el cliente aportó: final − inicial − aportado. La TIR del periodo trata el
 * valor inicial como si se aportase el primer día, igual que hace XIRR con una cartera que ya existía.
 * Igual que `evolucion`, el valor usa el precio de la última operación de cada producto: no es la cotización del día.
 */
export function periodo(movs: Movimiento[], productos: Record<string, Producto>, desde: string, hasta: string): ResultadoPeriodo {
  if (!movs.length) throw new Error('No hay movimientos.');
  if (desde > hasta) throw new Error(`El periodo empieza (${desde}) después de acabar (${hasta}).`);
  const ultimo = movs.reduce((u, m) => (m.fecha > u ? m.fecha : u), movs[0]!.fecha);
  const primero = movs.reduce((u, m) => (m.fecha < u ? m.fecha : u), movs[0]!.fecha);
  if (desde > ultimo) throw new Error(`No hay datos desde el ${desde}: el último movimiento es del ${ultimo}.`);
  if (hasta < primero) throw new Error(`No hay datos hasta el ${hasta}: el primer movimiento es del ${primero}.`);
  const fin = hasta < ultimo ? hasta : ultimo;
  const inicio = diaAnterior(desde);

  const orden = [...movs].sort((a, b) => (a.fecha === b.fecha ? a.fila - b.fila : a.fecha < b.fecha ? -1 : 1));
  const pares = emparejarTraspasos(orden);
  const antes = orden.filter((m) => m.fecha <= inicio);
  const hastaFin = orden.filter((m) => m.fecha <= fin);
  const vIni = antes.length ? valorar(procesarMovimientos(antes, productos, { pares }), productos) : null;
  const stFin = procesarMovimientos(hastaFin, productos, { pares });
  const vFin = valorar(stFin, productos);

  const inicial = vIni?.total ?? CERO;
  const aportado = vFin.aportadoNeto.sub(vIni?.aportadoNeto ?? CERO);
  const resultado = vFin.total.sub(inicial).sub(aportado);

  // Flujos del cliente dentro del periodo; el último de flujosCliente es el valor final, que se pone en `fin`.
  const dentro = flujosCliente(hastaFin, stFin, vFin.total).slice(0, -1).filter((f) => f.fecha > inicio);
  const flujos: Flujo[] = [...(inicial.gt(0) ? [{ fecha: inicio, importe: inicial.neg() }] : []), ...dentro, { fecha: fin, importe: vFin.total }];
  const tir = tirAnual(flujos);
  const arranque = flujos[0]!.fecha;

  return {
    desde, hasta: fin, incompleto: hasta > ultimo,
    inicial, final: vFin.total, aportado, resultado,
    tirAnual: tir, tasa: tir ? tasaDelPeriodo(tir, arranque, fin) : null,
    filasInicio: antes.map((m) => m.fila).sort((a, b) => a - b),
    filasFinal: hastaFin.map((m) => m.fila).sort((a, b) => a - b),
    filasPeriodo: hastaFin.filter((m) => m.fecha > inicio).map((m) => m.fila).sort((a, b) => a - b),
  };
}
