import Decimal from 'decimal.js';
import { clonarLotes, consumirFIFO, NORMA_FIFO, NORMA_TRASPASO, normaRecompra, plazoRecompraMeses } from './cartera';
import type { Estado, Fuente, Producto, TramoConsumido, VentaRealizada } from './tipos';
import { CERO, D, sumarMeses } from './util';

/**
 * Escala del ahorro (estatal + autonómica) desde 2025, LIRPF arts. 66 y 76 tras la Ley 7/2024.
 * `hasta` es el límite superior del tramo; null = sin límite.
 */
export const TRAMOS_AHORRO: { hasta: number | null; tipo: number }[] = [
  { hasta: 6_000, tipo: 0.19 },
  { hasta: 50_000, tipo: 0.21 },
  { hasta: 200_000, tipo: 0.23 },
  { hasta: 300_000, tipo: 0.27 },
  { hasta: null, tipo: 0.3 },
];
export const NORMA_TRAMOS = 'LIRPF arts. 66 y 76 (escala del ahorro, Ley 7/2024)';
/** Retención a cuenta al reembolsar fondos (RIRPF art. 90). Los ETF y ETC no tienen retención. */
export const TIPO_RETENCION = D('0.19');

export function cuotaAhorro(base: Decimal.Value): Decimal {
  let resto = D(base);
  if (resto.lte(0)) return CERO;
  let desde = CERO;
  let cuota = CERO;
  for (const t of TRAMOS_AHORRO) {
    const ancho = t.hasta === null ? resto : Decimal.min(resto, D(t.hasta).sub(desde));
    cuota = cuota.add(ancho.mul(t.tipo));
    resto = resto.sub(ancho);
    if (t.hasta !== null) desde = D(t.hasta);
    if (resto.lte(0)) break;
  }
  return cuota;
}

/** Lo que cuenta este año de una venta: resultado menos la pérdida que no computa, más las pérdidas que libera. */
export const resultadoComputable = (v: VentaRealizada) => v.resultado.sub(v.perdidaNoComputable).add(v.perdidaLiberada);

export interface ResumenFiscal {
  anio: number;
  ventas: { fila: number; fecha: string; isin: string; resultado: Decimal; computable: Decimal; noComputable: Decimal; retencion: Decimal; fuente: Fuente }[];
  /** Saldo de ganancias y pérdidas patrimoniales del año (LIRPF art. 49.1.b). */
  saldo: Decimal;
  /** Dividendos, cupones e intereses del año, en bruto. */
  rendimientos: { fila: number; fecha: string; tipo: string; isin: string | null; bruto: Decimal; retencion: Decimal }[];
  /** Comisiones de administración y depósito que se restan de los rendimientos (LIRPF art. 26.1.a). */
  gastosDeducibles: Decimal;
  /** Comisiones cobradas aparte que la ley no deja restar (gestión, asesoramiento…). */
  gastosNoDeducibles: Decimal;
  /** Rendimiento neto del capital mobiliario (LIRPF art. 49.1.a): rendimientos − gastos deducibles. */
  rendimientoNeto: Decimal;
  /** Lo que un saldo negativo compensa del otro, como mucho el 25 % (LIRPF art. 49.1). */
  compensado: Decimal;
  /** Saldo negativo que queda para los cuatro años siguientes. */
  negativoPendiente: Decimal;
  /** Filas de los rendimientos y gastos que entran en la base. */
  filasRendimientos: number[];
  base: Decimal;
  cuota: Decimal;
  retenciones: Decimal;
  /** Cuota menos retenciones: positivo = a pagar, negativo = a devolver. */
  diferencial: Decimal;
  /** Pérdidas que esperan a que se vendan las participaciones recompradas. */
  perdidasPendientes: Decimal;
  norma: string;
}

export const NORMA_COMPENSACION = 'LIRPF art. 49 (integración y compensación de la base del ahorro, límite del 25 %)';

/**
 * Integra y compensa la base del ahorro (LIRPF art. 49): por un lado ganancias y pérdidas patrimoniales, por otro
 * los rendimientos del capital mobiliario. Si un saldo es negativo, compensa el positivo del otro hasta su 25 %.
 */
export function integrarAhorro(saldoPatrimonial: Decimal, rendimientoNeto: Decimal) {
  let gp = saldoPatrimonial;
  let rcm = rendimientoNeto;
  let compensado = CERO;
  if (gp.lt(0) && rcm.gt(0)) {
    compensado = Decimal.min(gp.neg(), rcm.mul('0.25'));
    gp = gp.add(compensado);
    rcm = rcm.sub(compensado);
  } else if (rcm.lt(0) && gp.gt(0)) {
    compensado = Decimal.min(rcm.neg(), gp.mul('0.25'));
    rcm = rcm.add(compensado);
    gp = gp.sub(compensado);
  }
  const base = Decimal.max(gp, 0).add(Decimal.max(rcm, 0));
  const negativoPendiente = Decimal.min(gp, 0).add(Decimal.min(rcm, 0)).neg();
  return { base, compensado, negativoPendiente };
}

export function resumenFiscal(st: Estado, anio: number): ResumenFiscal {
  const delAnio = <T extends { fecha: string }>(xs: T[]) => xs.filter((x) => x.fecha.startsWith(`${anio}-`));
  const ventas = delAnio(st.ventas).map((v) => ({
    fila: v.fila, fecha: v.fecha, isin: v.isin, resultado: v.resultado, computable: resultadoComputable(v),
    noComputable: v.perdidaNoComputable, retencion: v.retencion, fuente: v.fuente,
  }));
  const rendimientos = delAnio(st.rendimientos).map((x) => ({ fila: x.fila, fecha: x.fecha, tipo: x.tipo, isin: x.isin, bruto: x.bruto, retencion: x.retencion }));
  const gastos = delAnio(st.gastos);
  const suma = <T>(xs: T[], f: (x: T) => Decimal) => xs.reduce((s, x) => s.add(f(x)), CERO);
  const gastosDeducibles = suma(gastos.filter((g) => g.deducible), (g) => g.importe);
  const gastosNoDeducibles = suma(gastos.filter((g) => !g.deducible), (g) => g.importe);
  const rendimientoNeto = suma(rendimientos, (x) => x.bruto).sub(gastosDeducibles);
  const saldo = suma(ventas, (v) => v.computable);
  const { base, compensado, negativoPendiente } = integrarAhorro(saldo, rendimientoNeto);
  const cuota = cuotaAhorro(base);
  const retenciones = suma(ventas, (v) => v.retencion).add(suma(rendimientos, (x) => x.retencion));
  let perdidasPendientes = CERO;
  for (const ls of st.lotes.values()) for (const l of ls) perdidasPendientes = perdidasPendientes.add(l.perdidaPendiente);
  const filasRendimientos = [...rendimientos.map((x) => x.fila), ...gastos.filter((g) => g.deducible).map((g) => g.fila)];
  return {
    anio, ventas, saldo, rendimientos, gastosDeducibles, gastosNoDeducibles, rendimientoNeto, compensado, negativoPendiente, filasRendimientos,
    base, cuota, retenciones, diferencial: cuota.sub(retenciones), perdidasPendientes, norma: NORMA_TRAMOS,
  };
}

export interface SimulacionVenta {
  isin: string;
  unidades: Decimal;
  valorTransmision: Decimal;
  valorAdquisicion: Decimal;
  resultado: Decimal;
  /** Pérdida que no computaría si hay compras del mismo producto en el plazo anterior (las futuras no se conocen). */
  perdidaNoComputable: Decimal;
  perdidaLiberada: Decimal;
  retencion: Decimal;
  /** Cuánto sube (o baja) la cuota del ahorro del año con esta venta. */
  impuestoAdicional: Decimal;
  tramos: TramoConsumido[];
  aviso: string | null;
  fuente: Fuente;
}

export interface OpcionesVenta {
  /** Si no se indica, se vende todo. */
  unidades?: Decimal.Value;
  /** Si no se indica, se usa el último precio conocido. */
  precio?: Decimal.Value;
  fecha?: string;
  comision?: Decimal.Value;
}

/** Calcula una venta sin ejecutarla: no modifica el estado. */
export function simularVenta(st: Estado, productos: Record<string, Producto>, isin: string, op: OpcionesVenta = {}): SimulacionVenta {
  const prod = productos[isin];
  if (!prod) throw new Error(`Producto sin ficha: ${isin}`);
  const lotes = clonarLotes(st.lotes).get(isin) ?? [];
  const disponibles = lotes.reduce((s, l) => s.add(l.unidades), CERO);
  const unidades = op.unidades === undefined ? disponibles : D(op.unidades);
  const ref = st.ultimoPrecio.get(isin);
  const precio = op.precio === undefined ? ref?.precio : D(op.precio);
  if (!precio) throw new Error(`Sin precio para ${isin}`);
  const fecha = op.fecha ?? st.fechaUltimoMovimiento;
  const comision = op.comision === undefined ? (prod.tipo === 'fondo' ? CERO : D(2)) : D(op.comision);
  const consumo = consumirFIFO(lotes, unidades);
  const valorTransmision = unidades.mul(precio).toDecimalPlaces(2).sub(comision);
  const resultado = valorTransmision.sub(consumo.coste);

  let perdidaNoComputable = CERO;
  let aviso: string | null = null;
  if (resultado.lt(0)) {
    const desde = sumarMeses(fecha, -plazoRecompraMeses(prod));
    const recompradas = lotes.filter((l) => l.fechaAdquisicion >= desde).reduce((s, l) => s.add(l.unidades), CERO);
    const q = Decimal.min(recompradas, unidades);
    perdidaNoComputable = resultado.mul(q).div(unidades);
    aviso = `Si vuelves a comprar ${prod.nombre} antes del ${sumarMeses(fecha, plazoRecompraMeses(prod))}, la pérdida no se podrá compensar este año (${normaRecompra(prod.cotiza)}).`;
  }
  const computable = resultado.sub(perdidaNoComputable).add(consumo.perdidaLiberada);
  const retencion = prod.tipo === 'fondo' && resultado.gt(0) ? resultado.mul(TIPO_RETENCION) : CERO;
  const anio = Number(fecha.slice(0, 4));
  const antes = resumenFiscal(st, anio);
  const impuestoAdicional = cuotaAhorro(Decimal.max(antes.saldo.add(computable), 0)).sub(antes.cuota);

  return {
    isin, unidades, valorTransmision, valorAdquisicion: consumo.coste, resultado, perdidaNoComputable,
    perdidaLiberada: consumo.perdidaLiberada, retencion, impuestoAdicional, tramos: consumo.tramos, aviso,
    fuente: { filas: [...(ref ? [ref.fila] : []), ...consumo.tramos.map((t) => t.fila)], norma: `${NORMA_FIFO}; ${NORMA_TRAMOS}` },
  };
}

export interface SimulacionTraspaso {
  origen: string;
  destino: string;
  importe: Decimal;
  unidades: Decimal;
  impuestos: Decimal;
  costeHeredado: Decimal;
  /** Ganancia latente de las participaciones que salen (FIFO): no tributa hoy, pasa al fondo destino. */
  gananciaAplazada: Decimal;
  tramos: TramoConsumido[];
  fuente: Fuente;
}

/** Traspaso entre fondos por importe, valorado al último precio conocido. No modifica el estado. */
export function simularTraspaso(
  st: Estado, productos: Record<string, Producto>, origen: string, destino: string, importe: Decimal.Value,
  /** Participaciones exactas, si se conocen (traspasar «todo»): el importe va redondeado a céntimos y dividirlo por el precio puede dar unas milésimas de más. */
  participaciones?: Decimal.Value,
): SimulacionTraspaso {
  const po = productos[origen];
  const pd = productos[destino];
  if (!po || !pd) throw new Error('Producto sin ficha');
  if (po.tipo !== 'fondo' || pd.tipo !== 'fondo') throw new Error('Solo se puede traspasar entre fondos de inversión: un ETF o un ETC tributa al venderse.');
  const ref = st.ultimoPrecio.get(origen);
  if (!ref) throw new Error(`Sin precio para ${origen}`);
  const imp = D(importe);
  const unidades = participaciones !== undefined ? D(participaciones) : imp.div(ref.precio);
  const consumo = consumirFIFO(clonarLotes(st.lotes).get(origen) ?? [], unidades);
  return {
    origen, destino, importe: imp, unidades, impuestos: CERO, costeHeredado: consumo.coste,
    gananciaAplazada: imp.sub(consumo.coste), tramos: consumo.tramos,
    fuente: { filas: [ref.fila, ...consumo.tramos.map((t) => t.fila)], norma: `${NORMA_TRASPASO}; ${NORMA_FIFO}` },
  };
}
