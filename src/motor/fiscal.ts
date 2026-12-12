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
  /** Saldo de ganancias y pérdidas patrimoniales del año (LIRPF art. 49.1.b). Si es negativo no hay base. */
  saldo: Decimal;
  base: Decimal;
  cuota: Decimal;
  retenciones: Decimal;
  /** Cuota menos retenciones: positivo = a pagar, negativo = a devolver. */
  diferencial: Decimal;
  /** Pérdidas que esperan a que se vendan las participaciones recompradas. */
  perdidasPendientes: Decimal;
  norma: string;
}

export function resumenFiscal(st: Estado, anio: number): ResumenFiscal {
  const delAnio = st.ventas.filter((v) => v.fecha.startsWith(`${anio}-`));
  const ventas = delAnio.map((v) => ({
    fila: v.fila, fecha: v.fecha, isin: v.isin, resultado: v.resultado, computable: resultadoComputable(v),
    noComputable: v.perdidaNoComputable, retencion: v.retencion, fuente: v.fuente,
  }));
  const saldo = ventas.reduce((s, v) => s.add(v.computable), CERO);
  const base = Decimal.max(saldo, 0);
  const cuota = cuotaAhorro(base);
  const retenciones = ventas.reduce((s, v) => s.add(v.retencion), CERO);
  let perdidasPendientes = CERO;
  for (const ls of st.lotes.values()) for (const l of ls) perdidasPendientes = perdidasPendientes.add(l.perdidaPendiente);
  return { anio, ventas, saldo, base, cuota, retenciones, diferencial: cuota.sub(retenciones), perdidasPendientes, norma: NORMA_TRAMOS };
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
): SimulacionTraspaso {
  const po = productos[origen];
  const pd = productos[destino];
  if (!po || !pd) throw new Error('Producto sin ficha');
  if (po.tipo !== 'fondo' || pd.tipo !== 'fondo') throw new Error('Solo se puede traspasar entre fondos de inversión: un ETF o un ETC tributa al venderse.');
  const ref = st.ultimoPrecio.get(origen);
  if (!ref) throw new Error(`Sin precio para ${origen}`);
  const imp = D(importe);
  const unidades = imp.div(ref.precio);
  const consumo = consumirFIFO(clonarLotes(st.lotes).get(origen) ?? [], unidades);
  return {
    origen, destino, importe: imp, unidades, impuestos: CERO, costeHeredado: consumo.coste,
    gananciaAplazada: imp.sub(consumo.coste), tramos: consumo.tramos,
    fuente: { filas: [ref.fila, ...consumo.tramos.map((t) => t.fila)], norma: `${NORMA_TRASPASO}; ${NORMA_FIFO}` },
  };
}
