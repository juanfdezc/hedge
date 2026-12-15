import type Decimal from 'decimal.js';
import { emparejarTraspasos, procesarMovimientos } from './cartera';
import type { Movimiento, Producto } from './tipos';
import { valorar } from './valoracion';

export interface PuntoEvolucion {
  fecha: string;
  /** Valor de la cartera ese día: posiciones al último precio conocido hasta entonces, más el efectivo. */
  valor: Decimal;
  /** Aportado neto hasta ese día (ingresos − retiradas). */
  aportado: Decimal;
  /** Filas del extracto que entran en el cálculo (todas las de hasta ese día). */
  filas: number[];
}

/** Último día de cada mes entre `desde` y `hasta` (AAAA-MM-DD), y `hasta` al final si no es fin de mes. */
export function fechasDeCierre(desde: string, hasta: string): string[] {
  const out: string[] = [];
  let [a, m] = [Number(desde.slice(0, 4)), Number(desde.slice(5, 7))];
  while (true) {
    const fin = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
    if (fin >= hasta) break;
    out.push(fin);
    [a, m] = m === 12 ? [a + 1, 1] : [a, m + 1];
  }
  out.push(hasta);
  return out;
}

/**
 * Cómo ha ido la cartera: valor y aportado en cada fecha, con lo que se sabía ese día (los movimientos hasta entonces,
 * pasados por el mismo motor). El extracto solo trae el precio de cada operación, así que entre operaciones el valor
 * no se mueve: no es la cotización de cada día, y quien lo enseñe tiene que decirlo.
 */
export function evolucion(movs: Movimiento[], productos: Record<string, Producto>, fechas: string[]): PuntoEvolucion[] {
  const orden = [...movs].sort((a, b) => (a.fecha === b.fecha ? a.fila - b.fila : a.fecha < b.fecha ? -1 : 1));
  const pares = emparejarTraspasos(orden);
  const out: PuntoEvolucion[] = [];
  for (const fecha of fechas) {
    const hasta = orden.filter((x) => x.fecha <= fecha);
    if (!hasta.length) continue;
    const v = valorar(procesarMovimientos(hasta, productos, { pares }), productos);
    if (v.total.isZero()) continue;
    out.push({ fecha, valor: v.total, aportado: v.aportadoNeto, filas: hasta.map((x) => x.fila).sort((a, b) => a - b) });
  }
  return out;
}
