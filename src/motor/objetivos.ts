import Decimal from 'decimal.js';
import type { Movimiento } from './tipos';
import { CERO } from './util';

/**
 * Objetivos vigilados (decisión 60). El motor no predice: compara lo que hay con lo que se quería, con las filas del
 * extracto. «Al mes» es lo que faltaría aportar si la cartera no ganara ni perdiera nada; «al día» es ir por delante de una
 * línea recta entre el punto de partida y la meta. Nada de rentabilidades esperadas.
 */

/** Cuántos puntos (sobre 100) por detrás de la línea recta cuentan como ir por detrás. */
export const MARGEN_META = new Decimal('0.10');

const dia = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

/** Meses de calendario que quedan entre dos fechas (de octubre de 2026 a diciembre de 2028, 26); como poco 1. */
export function mesesEntre(desde: string, hasta: string): number {
  const n = (Number(hasta.slice(0, 4)) - Number(desde.slice(0, 4))) * 12 + Number(hasta.slice(5, 7)) - Number(desde.slice(5, 7));
  return Math.max(1, n);
}

export type EstadoMeta = 'conseguido' | 'al_dia' | 'por_detras' | 'vencido' | 'en_curso';

export interface PasoMeta {
  estado: EstadoMeta;
  /** Lo que falta para la meta (cero si ya se ha llegado). */
  falta: Decimal;
  /** Valor entre meta (0,72 = el 72 % de la meta). */
  llevas: Decimal;
  /** Parte del camino recorrida desde el punto de partida (null sin punto de partida). */
  progreso: Decimal | null;
  /** Parte del plazo pasada hasta la fecha de los datos (null sin punto de partida). */
  tiempo: Decimal | null;
  /** Meses que quedan desde la fecha de los datos hasta la meta. */
  meses: number;
  /** Lo que habría que aportar cada mes si la cartera no ganara ni perdiera nada (null si ya se ha llegado o ha vencido). */
  alMes: Decimal | null;
}

/**
 * Cómo va una meta («40.000 € para el 31/12/2028»). `base` es el valor de la cartera el día que empezó a contar: sin él
 * (una cartera de la que solo hay un informe) se dice cuánto falta, pero no si va al día.
 */
export function pasoMeta(e: { objetivo: Decimal; valor: Decimal; fechaDatos: string; fecha: string; hoy: string; base?: { valor: Decimal; fecha: string } | null }): PasoMeta {
  const falta = Decimal.max(CERO, e.objetivo.sub(e.valor));
  const llevas = e.valor.div(e.objetivo);
  const meses = mesesEntre(e.fechaDatos, e.fecha);
  let progreso: Decimal | null = null;
  let tiempo: Decimal | null = null;
  if (e.base && e.objetivo.gt(e.base.valor) && e.fecha > e.base.fecha) {
    progreso = e.valor.sub(e.base.valor).div(e.objetivo.sub(e.base.valor));
    tiempo = Decimal.min(1, Decimal.max(0, new Decimal(dia(e.fechaDatos) - dia(e.base.fecha)).div(dia(e.fecha) - dia(e.base.fecha))));
  }
  let estado: EstadoMeta;
  if (falta.isZero()) estado = 'conseguido';
  else if (e.hoy > e.fecha) estado = 'vencido';
  else if (progreso && tiempo) estado = progreso.lt(tiempo.sub(MARGEN_META)) ? 'por_detras' : 'al_dia';
  else estado = 'en_curso';
  const alMes = estado === 'conseguido' || estado === 'vencido' ? null : falta.div(meses);
  return { estado, falta, llevas, progreso, tiempo, meses, alMes };
}

export type Cada = 'mes' | 'trimestre' | 'una_vez';
export type EstadoPeriodo = 'cumple' | 'no_cumple' | 'en_curso' | 'sin_datos';

export interface PeriodoAportacion {
  desde: string;
  hasta: string;
  /** Lo ingresado en el periodo (filas de tipo Ingreso). */
  aportado: Decimal;
  filas: number[];
  /**
   * cumple: se ingresó lo acordado. no_cumple: el periodo ha acabado dentro de los datos y no llega.
   * en_curso: el extracto acaba dentro del periodo y aún no llega. sin_datos: el periodo empieza después del último dato.
   */
  estado: EstadoPeriodo;
}

const finDeMes = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
const ymd = (a: number, m: number, d = 1) => new Date(Date.UTC(a, m - 1, d)).toISOString().slice(0, 10);

/** Los periodos de una aportación, del primero (desde `desde`) al que contiene `limite`. */
export function periodosAportacion(desde: string, cada: Cada, limite: string, fin?: string): { desde: string; hasta: string }[] {
  if (cada === 'una_vez') return [{ desde, hasta: fin ?? limite }];
  const paso = cada === 'mes' ? 1 : 3;
  let a = Number(desde.slice(0, 4));
  let m = Number(desde.slice(5, 7));
  if (cada === 'trimestre') m = Math.floor((m - 1) / 3) * 3 + 1;
  const out: { desde: string; hasta: string }[] = [];
  const tope = fin && fin < limite ? fin : limite;
  while (true) {
    const ini = out.length ? ymd(a, m) : desde;
    if (ini > tope) break;
    const mFin = m + paso - 1;
    const hasta = finDeMes(a + Math.floor((mFin - 1) / 12), ((mFin - 1) % 12) + 1);
    out.push({ desde: ini, hasta: fin && fin < hasta ? fin : hasta });
    m += paso;
    if (m > 12) {
      m -= 12;
      a += 1;
    }
  }
  return out;
}

/**
 * Si se ha aportado lo acordado en cada periodo: los ingresos del extracto, periodo a periodo, hasta hoy. Lo que pasa
 * después del último dato no se juzga: el extracto aún no lo puede traer.
 */
export function aportaciones(movs: Movimiento[], e: { desde: string; cada: Cada; importe: Decimal; fechaDatos: string; hoy: string; fin?: string }): PeriodoAportacion[] {
  return periodosAportacion(e.desde, e.cada, e.hoy, e.fin).map((p) => {
    const ingresos = movs.filter((x) => x.tipo === 'Ingreso' && x.fecha >= p.desde && x.fecha <= p.hasta);
    const aportado = ingresos.reduce((s, x) => s.add(new Decimal(x.importe).abs()), CERO);
    const estado: EstadoPeriodo = aportado.gte(e.importe) ? 'cumple' : p.hasta <= e.fechaDatos ? 'no_cumple' : p.desde <= e.fechaDatos ? 'en_curso' : 'sin_datos';
    return { ...p, aportado, filas: ingresos.map((x) => x.fila), estado };
  });
}

export interface Cobertura {
  cubre: boolean;
  /** Lo que falta para cubrirlo (cero si cubre). */
  falta: Decimal;
}

/** ¿Cubre la liquidez una retirada prevista o un colchón? Solo el efectivo: vender algo sería una operación (con sus impuestos). */
export function cubre(liquidez: Decimal, importe: Decimal): Cobertura {
  const falta = Decimal.max(CERO, importe.sub(liquidez));
  return { cubre: falta.isZero(), falta };
}
