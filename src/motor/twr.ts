import Decimal from 'decimal.js';
import { emparejarTraspasos, procesarMovimientos } from './cartera';
import { diasEntre, flujosCliente, tasaDelPeriodo, tirAnual } from './rentabilidad';
import type { Movimiento, Producto } from './tipos';
import { CERO, D } from './util';
import { valorar } from './valoracion';

/**
 * Lo que hicieron los productos frente a lo que hizo el dinero del cliente (decisión 62).
 * - **TWR** (rentabilidad ponderada por tiempo): la cartera se parte en tramos en cada aportación, retirada o traspaso con
 *   otra entidad, y se encadena lo que rindió cada tramo. No depende de cuándo entró o salió el dinero: es la que se compara
 *   con un fondo, un índice o el modelo del banco.
 * - **TIR** (ponderada por dinero, como XIRR): cuenta cuándo entró y salió cada euro.
 * - **El momento**: lo que tiene menos lo que tendría si cada euro, con sus mismas fechas, hubiera rendido lo que rindieron sus
 *   productos (la TWR anual). Si la TIR y la TWR anual coinciden, es cero; si entró más justo antes de subir, positivo.
 * El extracto solo trae el precio de cada operación: el valor al empezar cada tramo usa el último precio conocido ese día
 * (también el de una operación de ese mismo día), así que lo que se reparte entre tramos es aproximado; el valor final, no.
 */

export interface TramoTwr {
  /** Desde el día de la aportación (o el 1 de enero) hasta el día antes de la siguiente. */
  desde: string;
  hasta: string;
  /** Valor al empezar, con lo que entra o sale ese día. */
  inicial: Decimal;
  /** Valor al acabar, antes de lo que entra o sale al empezar el siguiente. */
  final: Decimal;
  rendimiento: Decimal;
  /** Filas de las aportaciones, retiradas o traspasos que abren el tramo (vacío si es el 1 de enero). */
  filas: number[];
}

export interface ResultadoTwr {
  desde: string;
  hasta: string;
  dias: number;
  /** Encadenada en todo el periodo, sin anualizar. */
  twr: Decimal;
  /** Anualizada (base 365): extrapola si el periodo es menor de un año. */
  twrAnual: Decimal;
  tirAnual: Decimal | null;
  /** La TIR pasada a los días del periodo. */
  tirPeriodo: Decimal | null;
  tramos: TramoTwr[];
  /** Por año natural: cada uno desde su primer día con datos hasta el último. */
  porAnio: { anio: number; desde: string; hasta: string; twr: Decimal }[];
  valorFinal: Decimal;
  /** Lo que tendría si cada euro, con sus fechas, hubiera rendido la TWR anual. */
  conLaDeSusProductos: Decimal;
  /** valorFinal − conLaDeSusProductos: lo que le dio (o le quitó) el momento de entrar y salir. */
  momento: Decimal;
  /** Filas de las aportaciones, retiradas y traspasos con otra entidad. */
  filasFlujos: number[];
}

const dia = (iso: string, mas: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + mas * 86_400_000).toISOString().slice(0, 10);

/** Lo que entra (+) o sale (−) de la cartera cada día, con sus filas: ingresos, posiciones iniciales, retiradas y traspasos con otra entidad. */
function flujosPorDia(movs: Movimiento[], productos: Record<string, Producto>): Map<string, { importe: Decimal; filas: number[] }> {
  const out = new Map<string, { importe: Decimal; filas: number[] }>();
  const sumar = (fecha: string, importe: Decimal, fila: number) => {
    const x = out.get(fecha) ?? { importe: CERO, filas: [] };
    out.set(fecha, { importe: x.importe.add(importe), filas: [...x.filas, fila] });
  };
  for (const m of movs) {
    if (m.tipo === 'Ingreso' || m.tipo === 'Posición inicial') sumar(m.fecha, D(m.importe), m.fila);
    if (m.tipo === 'Retirada') sumar(m.fecha, D(m.importe).neg(), m.fila);
  }
  for (const t of procesarMovimientos(movs, productos).traspasosExternos) sumar(t.fecha, t.sentido === 'entrada' ? t.valor : t.valor.neg(), t.fila);
  return out;
}

export interface OpcionesTwr {
  /** Primer día (AAAA-MM-DD): lo que valía la cartera la víspera cuenta como si entrase ese día. Por defecto, la primera aportación. */
  desde?: string;
  /** Último día: los movimientos de después no cuentan. Por defecto, el último movimiento. */
  hasta?: string;
}

/**
 * TWR, TIR y el momento de entrar, de todos los movimientos o de un periodo. Null si no hay un periodo que medir (sin
 * aportaciones, o todo el mismo día, como un extracto de solo posiciones).
 */
export function rentabilidadTiempo(todos: Movimiento[], productos: Record<string, Producto>, op: OpcionesTwr = {}): ResultadoTwr | null {
  const ordenTodos = [...todos].sort((a, b) => (a.fecha === b.fecha ? a.fila - b.fila : a.fecha < b.fecha ? -1 : 1));
  const pares = emparejarTraspasos(ordenTodos);
  const movs = op.hasta ? ordenTodos.filter((m) => m.fecha <= op.hasta!) : ordenTodos;
  if (!movs.length) return null;
  const st = procesarMovimientos(movs, productos, { pares });
  const fin = st.fechaUltimoMovimiento;
  // Lo que había al empezar el día, al precio que se conoce ese día: si ese día hay una operación, su precio es el mejor dato
  // de lo que valía. Salvo desdoblamientos del mismo día: no mezclar participaciones pre-split con precio post-split.
  const valorAntes = (fecha: string) => {
    const antes = movs.filter((m) => m.fecha < fecha);
    if (!antes.length) return CERO;
    const stAntes = procesarMovimientos(antes, productos, { pares });
    const precios = new Map(procesarMovimientos(movs.filter((m) => m.fecha <= fecha), productos, { pares }).ultimoPrecio);
    for (const m of movs) {
      if (m.fecha === fecha && m.tipo === 'Desdoblamiento' && m.isin) {
        const previo = stAntes.ultimoPrecio.get(m.isin);
        if (previo) precios.set(m.isin, previo);
      }
    }
    return valorar({ ...stAntes, ultimoPrecio: precios }, productos).total;
  };

  const flujos = flujosPorDia(movs, productos);
  // Lo que había la víspera del periodo entra como una aportación el primer día (sin fila: es la cartera de antes).
  const previo = op.desde ? valorAntes(op.desde) : CERO;
  if (op.desde) {
    for (const f of [...flujos.keys()]) if (f < op.desde) flujos.delete(f);
    if (previo.gt(0)) {
      const x = flujos.get(op.desde);
      flujos.set(op.desde, { importe: previo.add(x?.importe ?? CERO), filas: x?.filas ?? [] });
    }
  }
  const fechas = [...flujos.keys()].sort();
  if (!fechas.length || fechas[0]! >= fin) return null;
  const inicio = fechas[0]!;

  // Los cortes: cada día con aportaciones o retiradas y cada 1 de enero (para tener cada año por separado).
  const cortes = new Set(fechas);
  for (let a = Number(inicio.slice(0, 4)) + 1; `${a}-01-01` <= fin; a++) cortes.add(`${a}-01-01`);
  const orden = [...cortes].sort();

  const valorFinal = valorar(st, productos).total;
  const tramos: TramoTwr[] = [];
  let abierto: { desde: string; inicial: Decimal; filas: number[] } | null = null;
  for (const c of orden) {
    const antes = valorAntes(c);
    if (abierto && abierto.inicial.gt(0)) {
      tramos.push({ desde: abierto.desde, hasta: dia(c, -1), inicial: abierto.inicial, final: antes, rendimiento: antes.div(abierto.inicial).sub(1), filas: abierto.filas });
    }
    const f = flujos.get(c);
    // El primer día del periodo, la cartera de antes ya va dentro del flujo; los demás, se suma lo que entra o sale.
    abierto = { desde: c, inicial: (c === op.desde ? CERO : antes).add(f?.importe ?? CERO), filas: f?.filas ?? [] };
  }
  if (abierto && abierto.inicial.gt(0)) {
    tramos.push({ desde: abierto.desde, hasta: fin, inicial: abierto.inicial, final: valorFinal, rendimiento: valorFinal.div(abierto.inicial).sub(1), filas: abierto.filas });
  }
  if (!tramos.length) return null;

  const encadenar = (ts: TramoTwr[]) => ts.reduce((p, t) => p.mul(t.rendimiento.add(1)), D(1)).sub(1);
  const twr = encadenar(tramos);
  const dias = diasEntre(inicio, fin);
  const basePeriodo = D(1).add(twr);
  const twrAnual = basePeriodo.gt(0) ? basePeriodo.pow(D(365).div(dias)).sub(1) : D(-1);

  const anios = [...new Set(tramos.map((t) => Number(t.desde.slice(0, 4))))];
  const porAnio = anios.map((anio) => {
    const ts = tramos.filter((t) => Number(t.desde.slice(0, 4)) === anio);
    return { anio, desde: ts[0]!.desde, hasta: ts.at(-1)!.hasta, twr: encadenar(ts) };
  });

  // Los mismos flujos que la TIR (lo que sale del bolsillo del cliente, en negativo), crecidos a la TWR anual hasta el final.
  const delCliente = [
    ...(previo.gt(0) ? [{ fecha: op.desde!, importe: previo.neg() }] : []),
    ...flujosCliente(movs, st, valorFinal).slice(0, -1).filter((f) => !op.desde || f.fecha >= op.desde),
    { fecha: fin, importe: valorFinal },
  ];
  const tir = tirAnual(delCliente);
  const base = D(1).add(twrAnual);
  const conLaDeSusProductos = delCliente.slice(0, -1).reduce((s, f) => s.sub(f.importe.mul(base.pow(D(diasEntre(f.fecha, fin)).div(365)))), CERO);

  return {
    desde: inicio, hasta: fin, dias, twr, twrAnual,
    tirAnual: tir, tirPeriodo: tir ? tasaDelPeriodo(tir, inicio, fin) : null,
    tramos, porAnio, valorFinal, conLaDeSusProductos, momento: valorFinal.sub(conLaDeSusProductos),
    filasFlujos: [...flujos.values()].flatMap((x) => x.filas).sort((a, b) => a - b),
  };
}
