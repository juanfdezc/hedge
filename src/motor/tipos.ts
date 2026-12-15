import type Decimal from 'decimal.js';

export type TipoMovimiento =
  | 'Ingreso' | 'Retirada' | 'Compra' | 'Venta' | 'Traspaso salida' | 'Traspaso entrada'
  | 'Dividendo' | 'Cupón' | 'Interés' | 'Comisión' | 'Desdoblamiento'
  /** Lo que había en cartera al empezar (extractos que solo traen posiciones): participaciones, precio y coste. */
  | 'Posición inicial';

export const TIPOS_MOVIMIENTO: readonly TipoMovimiento[] = [
  'Ingreso', 'Retirada', 'Compra', 'Venta', 'Traspaso salida', 'Traspaso entrada', 'Dividendo', 'Cupón', 'Interés', 'Comisión', 'Desdoblamiento', 'Posición inicial',
];
/** Rendimientos del capital mobiliario (LIRPF art. 25): tributan en la base del ahorro con retención del 19 %. */
export const RENDIMIENTOS: ReadonlySet<TipoMovimiento> = new Set(['Dividendo', 'Cupón', 'Interés']);
/** Movimientos que compran, venden o traspasan participaciones: llevan ISIN, participaciones y precio. */
export const CON_UNIDADES: ReadonlySet<TipoMovimiento> = new Set(['Compra', 'Venta', 'Traspaso salida', 'Traspaso entrada', 'Posición inicial']);

/** Una fila de movimientos tal como llega del banco (importes como texto para no perder precisión). */
export interface Movimiento {
  fila: number;
  fecha: string; // AAAA-MM-DD
  tipo: TipoMovimiento;
  isin: string | null;
  producto: string;
  participaciones: string | null;
  precio: string | null;
  importe: string;
  comision: string;
  retencion: string;
}

export interface Producto {
  nombre: string;
  tipo: 'fondo' | 'etf' | 'etc';
  /** Cotiza en un mercado secundario oficial: decide el plazo de la regla de recompra. */
  cotiza: boolean;
  clase: 'renta_variable' | 'renta_fija' | 'oro' | 'alternativos' | 'liquidez';
}

/** De dónde sale una cifra: filas del extracto y, si aplica, el artículo de la ley. */
export interface Fuente {
  filas: number[];
  norma?: string;
}

export interface Lote {
  isin: string;
  unidades: Decimal;
  /** Coste de adquisición total de las unidades que quedan (incluye comisiones de compra). */
  coste: Decimal;
  /** Fecha de adquisición a efectos fiscales (en un traspaso se hereda la del fondo de origen). */
  fechaAdquisicion: string;
  /** Fila de la compra (o de la entrada del traspaso). */
  fila: number;
  /** Filas que explican el coste: la compra original y, si viene de traspaso, la salida y la entrada. */
  filasOrigen: number[];
  /** Pérdida de una venta anterior que no se pudo computar por la recompra de estas unidades. */
  perdidaPendiente: Decimal;
}

export interface TramoConsumido {
  fila: number;
  fechaAdquisicion: string;
  unidades: Decimal;
  coste: Decimal;
}

export interface VentaRealizada {
  fila: number;
  fecha: string;
  isin: string;
  unidades: Decimal;
  /** Importe de la venta menos comisión. */
  valorTransmision: Decimal;
  valorAdquisicion: Decimal;
  /** Ganancia o pérdida de la operación (valorTransmision - valorAdquisicion). */
  resultado: Decimal;
  retencion: Decimal;
  tramos: TramoConsumido[];
  /** Parte de la pérdida que no se computa este año por la regla de recompra. */
  perdidaNoComputable: Decimal;
  /** Pérdidas de ventas anteriores que se liberan con esta venta. */
  perdidaLiberada: Decimal;
  fuente: Fuente;
}

export interface Traspaso {
  filaSalida: number;
  filaEntrada: number;
  fecha: string;
  isinOrigen: string;
  isinDestino: string;
  valor: Decimal;
  costeHeredado: Decimal;
  gananciaAplazada: Decimal;
}

/** Dividendo, cupón o interés cobrado. */
export interface Rendimiento {
  fila: number;
  fecha: string;
  tipo: TipoMovimiento;
  isin: string | null;
  bruto: Decimal;
  retencion: Decimal;
}

/** Comisión cobrada aparte (custodia, administración, gestión…). */
export interface Gasto {
  fila: number;
  fecha: string;
  importe: Decimal;
  concepto: string;
  /** Gasto de administración y depósito de valores: se resta de los rendimientos (LIRPF art. 26.1.a). */
  deducible: boolean;
}

/** Traspaso o transferencia de valores desde o hacia otra entidad: no tributa, pero sí entra o sale patrimonio. */
export interface TraspasoExterno {
  fila: number;
  fecha: string;
  isin: string;
  sentido: 'entrada' | 'salida';
  valor: Decimal;
}

export interface Estado {
  efectivo: Decimal;
  lotes: Map<string, Lote[]>;
  ventas: VentaRealizada[];
  traspasos: Traspaso[];
  traspasosExternos: TraspasoExterno[];
  rendimientos: Rendimiento[];
  gastos: Gasto[];
  aportaciones: Decimal;
  retiradas: Decimal;
  comisiones: Decimal;
  /** Último precio conocido por ISIN (el de su última operación). */
  ultimoPrecio: Map<string, { precio: Decimal; fecha: string; fila: number }>;
  fechaUltimoMovimiento: string;
  /** Importe de traspasos internos cuya salida ocurrió antes de un corte de fecha y cuya entrada llega después. */
  enTransito?: Decimal;
}
