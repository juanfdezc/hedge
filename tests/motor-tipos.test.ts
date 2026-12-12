import { describe, expect, it } from 'vitest';
import {
  flujosCliente, integrarAhorro, type Movimiento, procesarMovimientos, type Producto, resumenFiscal, valorar, D,
} from '../src/motor';

/** Casos pequeños de los movimientos que no salen en el Excel de Lucía, cada uno con su artículo. */
const ACCION = 'US0378331005';
const FONDO = 'IE00BYX5NX33';
const productos: Record<string, Producto> = {
  [ACCION]: { nombre: 'Apple', tipo: 'etf', cotiza: true, clase: 'renta_variable' },
  [FONDO]: { nombre: 'Fondo MSCI World', tipo: 'fondo', cotiza: false, clase: 'renta_variable' },
};
let fila = 1;
const mov = (fecha: string, tipo: Movimiento['tipo'], o: Partial<Movimiento> = {}): Movimiento => ({
  fila: ++fila, fecha, tipo, isin: null, producto: tipo, participaciones: null, precio: null, importe: '0', comision: '0', retencion: '0', ...o,
});
const ingreso = (importe: string) => mov('2026-01-02', 'Ingreso', { importe });
const compra = (fecha: string, isin: string, q: string, precio: string) =>
  mov(fecha, 'Compra', { isin, producto: productos[isin]!.nombre, participaciones: q, precio, importe: D(q).mul(precio).toFixed(2) });

describe('Dividendos, cupones e intereses (LIRPF art. 25)', () => {
  const movs = [
    ingreso('10000'),
    compra('2026-01-05', ACCION, '10', '200'),
    mov('2026-03-01', 'Dividendo', { isin: ACCION, producto: 'Apple', importe: '100.00', retencion: '19.00' }),
    mov('2026-06-30', 'Interés', { producto: 'Intereses de la cuenta', importe: '50.00', retencion: '9.50' }),
  ];
  const st = procesarMovimientos(movs, productos);

  it('entran en el efectivo netos de retención y no cambian el precio de la acción', () => {
    expect(st.efectivo.toFixed(2)).toBe('8121.50'); // 10.000 − 2.000 + 81 + 40,50
    expect(st.ultimoPrecio.get(ACCION)!.precio.toFixed(2)).toBe('200.00');
  });

  it('suman en la base del ahorro con su retención', () => {
    const rf = resumenFiscal(st, 2026);
    expect(rf.rendimientoNeto.toFixed(2)).toBe('150.00');
    expect(rf.base.toFixed(2)).toBe('150.00');
    expect(rf.cuota.toFixed(2)).toBe('28.50');
    expect(rf.retenciones.toFixed(2)).toBe('28.50');
    expect(rf.filasRendimientos).toEqual([movs[2]!.fila, movs[3]!.fila]);
  });

  it('cuentan en la rentabilidad: el valor sube lo cobrado neto', () => {
    expect(valorar(st, productos).ganancia.toFixed(2)).toBe('121.50');
  });
});

describe('Comisiones cobradas aparte (LIRPF art. 26.1.a)', () => {
  const st = procesarMovimientos([
    ingreso('5000'),
    compra('2026-01-05', ACCION, '10', '200'),
    mov('2026-03-01', 'Dividendo', { isin: ACCION, producto: 'Apple', importe: '100.00', retencion: '19.00' }),
    mov('2026-06-30', 'Comisión', { producto: 'Comisión de custodia semestral', importe: '12.10' }),
    mov('2026-06-30', 'Comisión', { producto: 'Comisión de gestión discrecional', importe: '30.00' }),
  ], productos);

  it('salen del efectivo', () => expect(st.efectivo.toFixed(2)).toBe('3038.90'));

  it('solo la de custodia se resta de los rendimientos; la de gestión discrecional, no', () => {
    const rf = resumenFiscal(st, 2026);
    expect(rf.gastosDeducibles.toFixed(2)).toBe('12.10');
    expect(rf.gastosNoDeducibles.toFixed(2)).toBe('30.00');
    expect(rf.rendimientoNeto.toFixed(2)).toBe('87.90');
  });
});

describe('Compensación entre saldos de la base del ahorro (LIRPF art. 49)', () => {
  it('las pérdidas compensan los rendimientos hasta el 25 %, y el resto queda para otros años', () => {
    const r = integrarAhorro(D(-1000), D(400));
    expect([r.base, r.compensado, r.negativoPendiente].map((x) => x.toFixed(2))).toEqual(['300.00', '100.00', '900.00']);
  });

  it('y al revés: un rendimiento neto negativo compensa ganancias hasta su 25 %', () => {
    const r = integrarAhorro(D(1000), D(-50));
    expect([r.base, r.compensado, r.negativoPendiente].map((x) => x.toFixed(2))).toEqual(['950.00', '50.00', '0.00']);
  });

  it('con la cartera: una venta con pérdida y un dividendo', () => {
    const st = procesarMovimientos([
      ingreso('10000'),
      compra('2026-01-05', FONDO, '100', '50'),
      mov('2026-02-01', 'Venta', { isin: FONDO, producto: 'Fondo MSCI World', participaciones: '100', precio: '40', importe: '4000.00' }),
      compra('2026-01-06', ACCION, '10', '200'),
      mov('2026-03-01', 'Dividendo', { isin: ACCION, producto: 'Apple', importe: '400.00', retencion: '76.00' }),
    ], productos);
    const rf = resumenFiscal(st, 2026);
    expect([rf.saldo, rf.rendimientoNeto, rf.compensado, rf.base, rf.negativoPendiente].map((x) => x.toFixed(2)))
      .toEqual(['-1000.00', '400.00', '100.00', '300.00', '900.00']);
  });
});

describe('Desdoblamientos y ampliaciones liberadas (LIRPF art. 37.1.a)', () => {
  const movs = [
    ingreso('5000'),
    compra('2025-03-05', ACCION, '10', '200'),
    mov('2026-02-01', 'Desdoblamiento', { isin: ACCION, producto: 'Apple', participaciones: '30' }),
  ];
  const st = procesarMovimientos(movs, productos);

  it('más participaciones, mismo coste y misma antigüedad; el precio se ajusta', () => {
    const [lote] = st.lotes.get(ACCION)!;
    expect(lote!.unidades.toFixed(2)).toBe('40.00');
    expect(lote!.coste.toFixed(2)).toBe('2000.00');
    expect(lote!.fechaAdquisicion).toBe('2025-03-05');
    expect(st.ultimoPrecio.get(ACCION)!.precio.toFixed(2)).toBe('50.00');
    expect(valorar(st, productos).invertido.toFixed(2)).toBe('2000.00');
  });

  it('al vender, la ganancia sale del coste original', () => {
    const st2 = procesarMovimientos([...movs, mov('2026-05-01', 'Venta', { isin: ACCION, producto: 'Apple', participaciones: '40', precio: '60', importe: '2400.00' })], productos);
    expect(st2.ventas[0]!.resultado.toFixed(2)).toBe('400.00');
    expect(st2.ventas[0]!.tramos[0]!.fechaAdquisicion).toBe('2025-03-05');
  });
});

describe('Traspasos con otra entidad (LIRPF art. 94.1.a)', () => {
  const movs = [
    mov('2026-01-10', 'Traspaso entrada', { isin: FONDO, producto: 'Fondo MSCI World', participaciones: '100', precio: '50', importe: '5000.00' }),
    mov('2026-06-10', 'Traspaso salida', { isin: FONDO, producto: 'Fondo MSCI World', participaciones: '40', precio: '55', importe: '2200.00' }),
  ];
  const st = procesarMovimientos(movs, productos);

  it('una entrada sin salida es patrimonio que llega de fuera, sin tributar', () => {
    expect(st.traspasos).toHaveLength(0);
    expect(st.ventas).toHaveLength(0);
    expect(st.traspasosExternos.map((t) => t.sentido)).toEqual(['entrada', 'salida']);
    expect(st.aportaciones.sub(st.retiradas).toFixed(2)).toBe('2800.00');
  });

  it('queda en los flujos de la TIR como un ingreso y una retirada', () => {
    const v = valorar(st, productos);
    expect(flujosCliente(movs, st, v.total).map((f) => f.importe.toFixed(2))).toEqual(['-5000.00', '2200.00', '3300.00']);
  });
});
