import { describe, expect, it } from 'vitest';
import movimientosJson from '../datos/lucia/movimientos.json';
import productosJson from '../datos/productos.json';
import { diasDelTrimestre, type Movimiento, n2, periodo, type Producto } from '../src/motor';

const movs = movimientosJson.movimientos as Movimiento[];
const productos = productosJson.productos as Record<string, Producto>;

const FONDO = 'ES0000000001';
const prod: Record<string, Producto> = {
  [FONDO]: { isin: FONDO, nombre: 'Fondo de prueba', clase: 'renta_variable', tipo: 'fondo', cotiza: false } as Producto,
};
const mov = (fila: number, fecha: string, tipo: Movimiento['tipo'], importe: string, extra: Partial<Movimiento> = {}): Movimiento =>
  ({ fila, fecha, tipo, isin: null, producto: '', participaciones: null, precio: null, importe, comision: '0', retencion: '0', ...extra }) as Movimiento;

describe('periodo: lo que gana la cartera entre dos fechas, sin contar lo aportado', () => {
  // Aporta 1.000 €, compra 10 a 100 €; en el trimestre siguiente aporta 500 € y compra 4 a 125 €: el fondo sube de 100 a 125.
  const caso = [
    mov(1, '2026-03-02', 'Ingreso', '1000'),
    mov(2, '2026-03-03', 'Compra', '1000', { isin: FONDO, producto: 'Fondo de prueba', participaciones: '10', precio: '100' }),
    mov(3, '2026-05-04', 'Ingreso', '500'),
    mov(4, '2026-05-05', 'Compra', '500', { isin: FONDO, producto: 'Fondo de prueba', participaciones: '4', precio: '125' }),
  ];

  it('valor inicial, aportado y resultado del segundo trimestre', () => {
    const { desde, hasta } = diasDelTrimestre(2026, 2);
    expect([desde, hasta]).toEqual(['2026-04-01', '2026-06-30']);
    const p = periodo(caso, prod, desde, hasta);
    expect(n2(p.inicial)).toBe(1000);
    expect(n2(p.final)).toBe(1750); // 14 × 125
    expect(n2(p.aportado)).toBe(500);
    expect(n2(p.resultado)).toBe(250); // 1.750 − 1.000 − 500
    // El extracto acaba el 05/05: el trimestre llega hasta ahí y se dice.
    expect(p.hasta).toBe('2026-05-05');
    expect(p.incompleto).toBe(true);
    expect(p.filasPeriodo).toEqual([3, 4]);
    expect(p.filasInicio).toEqual([1, 2]);
    expect(p.tasa!.toNumber()).toBeGreaterThan(0.2);
  });

  it('un periodo antes de la primera aportación empieza en cero', () => {
    const p = periodo(caso, prod, '2026-01-01', '2026-03-31');
    expect(n2(p.inicial)).toBe(0);
    expect(n2(p.aportado)).toBe(1000);
    expect(n2(p.resultado)).toBe(0);
  });

  it('un periodo sin datos es un error claro', () => {
    expect(() => periodo(caso, prod, '2026-07-01', '2026-09-30')).toThrow(/último movimiento/);
  });
});

describe('periodo: Lucía', () => {
  it('desde la primera aportación hasta el final es la cartera entera (cifras de referencia)', () => {
    const p = periodo(movs, productos, '2025-01-01', '2026-12-31');
    expect(n2(p.inicial)).toBe(0);
    expect(n2(p.final)).toBe(28910.04);
    expect(n2(p.aportado)).toBe(24200);
    expect(n2(p.resultado)).toBe(4710.04);
    expect(p.tirAnual!.mul(100).toDecimalPlaces(1).toNumber()).toBe(22);
    expect(p.tasa!.mul(100).toDecimalPlaces(1).toNumber()).toBe(20.8);
  });

  it('los trimestres encadenados suman el resultado total', () => {
    let suma = 0;
    for (const [a, t] of [[2025, 4], [2026, 1], [2026, 2], [2026, 3], [2026, 4]] as const) {
      const { desde, hasta } = diasDelTrimestre(a, t);
      const p = periodo(movs, productos, desde, hasta);
      suma += n2(p.resultado);
    }
    expect(Math.round(suma * 100) / 100).toBe(4710.04);
  });
});
