import Decimal from 'decimal.js';
import type { Estado, Movimiento } from './tipos';
import { CERO, D } from './util';

export interface Flujo {
  fecha: string;
  /** Desde el punto de vista del cliente: lo que aporta es negativo, lo que retira o le queda, positivo. */
  importe: Decimal;
}

const dias = (desde: string, hasta: string) => (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000;

/** Valor actual de los flujos a la tasa anual r (base 365). */
function van(flujos: Flujo[], r: Decimal): Decimal {
  const base = D(1).add(r);
  const t0 = flujos[0]!.fecha;
  return flujos.reduce((s, f) => s.add(f.importe.div(base.pow(D(dias(t0, f.fecha)).div(365)))), CERO);
}

/**
 * TIR anual (rentabilidad ponderada por dinero, como XIRR de Excel), por bisección.
 * Devuelve null si los flujos no cambian de signo o no hay solución entre -99 % y +1.000 %.
 */
export function tirAnual(flujos: Flujo[]): Decimal | null {
  if (flujos.length < 2) return null;
  const orden = [...flujos].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
  // Todo en el mismo día (un extracto de posiciones): no hay periodo que medir.
  if (orden[0]!.fecha === orden.at(-1)!.fecha) return null;
  if (!orden.some((f) => f.importe.lt(0)) || !orden.some((f) => f.importe.gt(0))) return null;
  let bajo = D('-0.99');
  let alto = D(10);
  let fBajo = van(orden, bajo);
  if (fBajo.mul(van(orden, alto)).gt(0)) return null;
  for (let i = 0; i < 200; i++) {
    const medio = bajo.add(alto).div(2);
    const fMedio = van(orden, medio);
    if (fMedio.abs().lt('1e-9') || alto.sub(bajo).lt('1e-12')) return medio;
    if (fBajo.mul(fMedio).lt(0)) alto = medio;
    else {
      bajo = medio;
      fBajo = fMedio;
    }
  }
  return bajo.add(alto).div(2);
}

/** Flujos del cliente: ingresos (−), retiradas (+), traspasos con otra entidad y el valor final (+) en la fecha de los datos. */
export function flujosCliente(movs: Movimiento[], st: Estado, valorFinal: Decimal): Flujo[] {
  const flujos: Flujo[] = [];
  for (const m of movs) {
    if (m.tipo === 'Ingreso' || m.tipo === 'Posición inicial') flujos.push({ fecha: m.fecha, importe: D(m.importe).neg() });
    if (m.tipo === 'Retirada') flujos.push({ fecha: m.fecha, importe: D(m.importe) });
  }
  // Traspasos con otra entidad: patrimonio que entra (como un ingreso) o sale (como una retirada).
  for (const t of st.traspasosExternos) flujos.push({ fecha: t.fecha, importe: t.sentido === 'entrada' ? t.valor.neg() : t.valor });
  flujos.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
  flujos.push({ fecha: st.fechaUltimoMovimiento, importe: valorFinal });
  return flujos;
}

/** Pasa una tasa anual al periodo real (p. ej. 11 meses). */
export const tasaDelPeriodo = (anual: Decimal, desde: string, hasta: string) =>
  D(1).add(anual).pow(D(dias(desde, hasta)).div(365)).sub(1);

export const diasEntre = dias;
