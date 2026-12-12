import { describe, expect, it } from 'vitest';
import { type Movimiento, type Producto, cuotaAhorro, n2, procesarMovimientos, resumenFiscal, sumarMeses } from '../src/motor';

const productos: Record<string, Producto> = {
  ETF: { nombre: 'ETF de prueba', tipo: 'etf', cotiza: true, clase: 'renta_variable' },
  FON: { nombre: 'Fondo de prueba', tipo: 'fondo', cotiza: false, clase: 'renta_variable' },
};

let fila = 1;
const mov = (fecha: string, tipo: Movimiento['tipo'], isin: string | null, u?: number, p?: number): Movimiento => ({
  fila: ++fila, fecha, tipo, isin, producto: isin ?? 'efectivo',
  participaciones: u === undefined ? null : String(u), precio: p === undefined ? null : String(p),
  importe: u === undefined ? '100000' : String(Math.round(u * p! * 100) / 100), comision: '0', retencion: '0',
});

describe('Fechas', () => {
  it('suma meses respetando el fin de mes', () => {
    expect(sumarMeses('2026-03-31', -1)).toBe('2026-02-28');
    expect(sumarMeses('2026-03-31', -2)).toBe('2026-01-31');
    expect(sumarMeses('2026-03-31', 2)).toBe('2026-05-31');
    expect(sumarMeses('2026-03-31', 12)).toBe('2027-03-31');
  });
});

describe('Escala del ahorro', () => {
  it('aplica los tramos 19 / 21 / 23 / 27 / 30 %', () => {
    expect(n2(cuotaAhorro(6000))).toBe(1140);
    expect(n2(cuotaAhorro(10000))).toBe(1980);
    expect(n2(cuotaAhorro(50000))).toBe(10380);
    expect(n2(cuotaAhorro(350000))).toBe(10380 + 34500 + 27000 + 15000);
    expect(n2(cuotaAhorro(-500))).toBe(0);
  });
});

describe('Regla de recompra (LIRPF art. 33.5 f y g)', () => {
  it('ETF: recompra parcial en 2 meses → solo se aplaza la parte proporcional', () => {
    const st = procesarMovimientos([
      mov('2026-01-01', 'Ingreso', null),
      mov('2026-01-10', 'Compra', 'ETF', 10, 10),
      mov('2026-03-15', 'Venta', 'ETF', 10, 8), // -20 €
      mov('2026-05-15', 'Compra', 'ETF', 4, 8), // dentro de los 2 meses posteriores
    ], productos);
    const v = st.ventas[0]!;
    expect(n2(v.resultado)).toBe(-20);
    expect(n2(v.perdidaNoComputable)).toBe(-8);
    expect(n2(resumenFiscal(st, 2026).saldo)).toBe(-12);
  });

  it('ETF: recompra fuera de plazo → la pérdida computa entera', () => {
    const st = procesarMovimientos([
      mov('2026-01-01', 'Ingreso', null),
      mov('2026-01-10', 'Compra', 'ETF', 10, 10),
      mov('2026-03-15', 'Venta', 'ETF', 10, 8),
      mov('2026-05-16', 'Compra', 'ETF', 4, 8),
    ], productos);
    expect(n2(st.ventas[0]!.perdidaNoComputable)).toBe(0);
  });

  it('fondo: el plazo es de un año', () => {
    const st = procesarMovimientos([
      mov('2026-01-01', 'Ingreso', null),
      mov('2026-01-10', 'Compra', 'FON', 10, 10),
      mov('2026-03-15', 'Venta', 'FON', 10, 8),
      mov('2026-11-30', 'Compra', 'FON', 10, 8),
    ], productos);
    expect(n2(st.ventas[0]!.perdidaNoComputable)).toBe(-20);
    expect(n2(resumenFiscal(st, 2026).base)).toBe(0);
  });

  it('la pérdida aplazada se integra al vender las participaciones recompradas', () => {
    const st = procesarMovimientos([
      mov('2026-01-01', 'Ingreso', null),
      mov('2026-01-10', 'Compra', 'ETF', 10, 10),
      mov('2026-03-15', 'Venta', 'ETF', 10, 8), // -20 €, aplazada entera
      mov('2026-04-01', 'Compra', 'ETF', 10, 8),
      mov('2026-09-01', 'Venta', 'ETF', 10, 9), // +10 € y libera los -20 €
    ], productos);
    const [primera, segunda] = st.ventas;
    expect(n2(primera!.perdidaNoComputable)).toBe(-20);
    expect(n2(segunda!.resultado)).toBe(10);
    expect(n2(segunda!.perdidaLiberada)).toBe(-20);
    expect(n2(resumenFiscal(st, 2026).saldo)).toBe(-10);
  });
});
