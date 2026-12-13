import Decimal from 'decimal.js';
import { CERO, D } from './util';

/**
 * Rentabilidad real (decisión 67): lo que queda de una rentabilidad después de la inflación, y en euros lo que la
 * inflación se ha comido de lo aportado. Puro: el índice de precios llega como función (el IPC del INE en Hedge).
 */

export type IndicePrecios = (fecha: string) => { mes: string; valor: Decimal } | null;

/** Rentabilidad real a partir de la nominal y la inflación del mismo periodo: (1 + n) / (1 + π) − 1. */
export const deflactar = (nominal: Decimal, inflacion: Decimal) => D(1).add(nominal).div(D(1).add(inflacion)).sub(1);

/** Inflación entre dos fechas: índice del mes de `hasta` ÷ índice del mes de `desde` − 1 (con el último mes publicado). */
export function inflacionEntre(desde: string, hasta: string, ipc: IndicePrecios): { inflacion: Decimal; mesDesde: string; mesHasta: string } | null {
  const a = ipc(desde);
  const b = ipc(hasta);
  if (!a || !b || a.mes > b.mes) return null;
  return { inflacion: b.valor.div(a.valor).sub(1), mesDesde: a.mes, mesHasta: b.mes };
}

export interface Aporte {
  fecha: string;
  /** Positivo si entra dinero (aportación), negativo si sale (retirada). */
  importe: Decimal;
}

export interface CosteInflacion {
  /** Lo que tendría que haber crecido lo aportado neto solo para comprar lo mismo que el día que se aportó. */
  euros: Decimal;
  /** Lo aportado neto en euros de `hasta`. */
  aportadoEnEurosDeHoy: Decimal;
  meses: string[];
  /** Aportes cuyo mes no tiene índice (antes del primero publicado). */
  sinIndice: Aporte[];
}

/** Cada aporte en euros de la fecha final: importe × (IPC final ÷ IPC de su mes). La diferencia con lo aportado es lo que se comió la inflación. */
export function costeInflacion(aportes: Aporte[], hasta: string, ipc: IndicePrecios): CosteInflacion | null {
  const fin = ipc(hasta);
  if (!fin) return null;
  let euros = CERO;
  let hoy = CERO;
  const meses = new Set<string>([fin.mes]);
  const sinIndice: Aporte[] = [];
  for (const a of aportes) {
    const i = ipc(a.fecha);
    if (!i) {
      sinIndice.push(a);
      continue;
    }
    meses.add(i.mes);
    const factor = fin.valor.div(i.valor);
    euros = euros.add(a.importe.mul(factor.sub(1)));
    hoy = hoy.add(a.importe.mul(factor));
  }
  return { euros, aportadoEnEurosDeHoy: hoy, meses: [...meses].sort(), sinIndice };
}
