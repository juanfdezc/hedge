import Decimal from 'decimal.js';

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const D = (v: Decimal.Value) => new Decimal(v);
export const CERO = new Decimal(0);

/** Redondeo a céntimos, como en el extracto del banco. */
export const r2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Para tests y para mostrar: número con 2 decimales. */
export const n2 = (v: Decimal) => r2(v).toNumber();

/**
 * Suma meses a una fecha AAAA-MM-DD. Si el día no existe en el mes de destino,
 * se usa el último día de ese mes (31/03 - 1 mes = 28/02 o 29/02).
 */
export function sumarMeses(fecha: string, meses: number): string {
  const [a, m, d] = fecha.split('-').map(Number) as [number, number, number];
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = total - anio * 12; // 0-11
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  const dia = Math.min(d, ultimo);
  return `${anio}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}
