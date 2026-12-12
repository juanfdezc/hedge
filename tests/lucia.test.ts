import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import movimientosJson from '../datos/lucia/movimientos.json';
import productosJson from '../datos/productos.json';
import {
  type Movimiento, type Producto, n2, procesarMovimientos, resumenFiscal, simularTraspaso, simularVenta, valorar,
} from '../src/motor';

const movs = movimientosJson.movimientos as Movimiento[];
const productos = productosJson.productos as Record<string, Producto>;
const st = procesarMovimientos(movs, productos);
const venta = (fila: number) => st.ventas.find((v) => v.fila === fila)!;

const US500 = 'IE0032620787';
const SEMIS = 'IE00BMC38736';
const EURO_BOND = 'IE0007472115';
const MSCI = 'IE00BYX5NX33';

describe('Cartera de Lucía (Excel de movimientos)', () => {
  it('cuadra el efectivo y lo aportado', () => {
    expect(n2(st.efectivo)).toBe(927); // saldo final del Excel (celda L78)
    expect(n2(st.aportaciones.sub(st.retiradas))).toBe(24200);
    expect(n2(st.comisiones)).toBe(28); // 14 operaciones con ETF y ETC a 2 €
  });

  it('valora la cartera al último precio de cada producto', () => {
    const v = valorar(st, productos);
    expect(n2(v.invertido)).toBe(27983.04); // suma de posiciones redondeadas
    expect(n2(v.total)).toBe(28910.04);
    expect(n2(v.ganancia)).toBe(4710.04);
    expect(Math.round(v.porClase.renta_variable.toNumber() * 100)).toBe(79);
    expect(Math.round(v.porClase.renta_fija.toNumber() * 100)).toBe(18);
    expect(Math.round(v.porClase.liquidez.toNumber() * 100)).toBe(3);
    // En euros, sumando posiciones (no peso × total): renta fija 5.157,78 €, y las clases suman el total.
    expect(n2(v.importePorClase.renta_fija)).toBe(5157.78);
    expect(n2(v.importePorClase.renta_variable)).toBe(22825.26);
    expect(n2(v.importePorClase.liquidez)).toBe(927);
    expect(n2(Object.values(v.importePorClase).reduce((a, b) => a.add(b)))).toBe(28910.04);
  });

  it('venta del ETF de semiconductores (30/06): +894,01 € sin retención', () => {
    const v = venta(49);
    expect(n2(v.resultado)).toBe(894.01);
    expect(n2(v.retencion)).toBe(0);
    expect(v.tramos.map((t) => t.fila)).toEqual([7]); // FIFO: las 15 salen del lote del 18/11/2025
  });

  it('venta del oro (15/10): -43,42 € y se computa entera', () => {
    const v = venta(72);
    expect(n2(v.resultado)).toBe(-43.42);
    expect(n2(v.perdidaNoComputable)).toBe(0);
  });

  it('venta del S&P 500 (31/03): -8,07 € que no computa por la recompra en un año (fondo no cotizado)', () => {
    const v = venta(28);
    expect(n2(v.resultado)).toBe(-8.07);
    expect(n2(v.perdidaNoComputable)).toBe(-8.07);
    expect(v.fuente.norma).toContain('33.5.g');
  });

  it('traspaso Carmignac → Vanguard Euro Gov Bond: no tributa, hereda coste y antigüedad', () => {
    const t = st.traspasos[0]!;
    expect(n2(t.valor)).toBe(4459.01);
    expect(n2(t.costeHeredado)).toBe(4460);
    expect(n2(t.gananciaAplazada)).toBe(-0.99);
    const lotes = st.lotes.get(EURO_BOND)!;
    expect(lotes[0]!.fechaAdquisicion).toBe('2025-11-18');
    expect(lotes[0]!.filasOrigen).toEqual([6, 33, 34]);
  });

  it('resumen fiscal 2026: base del ahorro 850,59 € y cuota 161,61 €', () => {
    const r = resumenFiscal(st, 2026);
    expect(n2(r.base)).toBe(850.59);
    expect(n2(r.cuota)).toBe(161.61);
    expect(n2(r.retenciones)).toBe(0);
    expect(n2(r.perdidasPendientes)).toBe(-8.07);
  });

  it('simula vender todo el ETF de semiconductores al último precio', () => {
    const s = simularVenta(st, productos, SEMIS);
    expect(n2(s.unidades)).toBe(44);
    expect(n2(s.valorTransmision)).toBe(3790.36); // 3.792,36 - 2 € de comisión
    expect(n2(s.valorAdquisicion)).toBe(2488.59);
    expect(n2(s.resultado)).toBe(1301.77);
    expect(n2(s.retencion)).toBe(0);
    expect(n2(s.impuestoAdicional)).toBe(247.34);
  });

  it('simula traspasar 4.000 € del S&P 500 a renta fija: 0 € de impuestos', () => {
    const s = simularTraspaso(st, productos, US500, EURO_BOND, 4000);
    expect(n2(s.impuestos)).toBe(0);
    expect(s.tramos.map((t) => t.fila)).toEqual([3]); // salen las participaciones más antiguas
    expect(n2(s.gananciaAplazada)).toBe(656.92);
  });

  it('traspasa «todo» un fondo aunque el importe, redondeado a céntimos, dé unas milésimas de participación de más', () => {
    const hay = (st.lotes.get(MSCI) ?? []).reduce((t, l) => t.add(l.unidades), new Decimal(0));
    const importe = hay.mul(st.ultimoPrecio.get(MSCI)!.precio).toDecimalPlaces(2);
    // Con el importe solo, salen más participaciones de las que hay y el FIFO se queda corto.
    expect(() => simularTraspaso(st, productos, MSCI, EURO_BOND, importe)).toThrow(/participaciones suficientes/);
    const s = simularTraspaso(st, productos, MSCI, EURO_BOND, importe, hay);
    expect(n2(s.impuestos)).toBe(0);
    expect(s.unidades.toString()).toBe(hay.toString());
  });

  it('no deja traspasar un ETF', () => {
    expect(() => simularTraspaso(st, productos, SEMIS, EURO_BOND, 1000)).toThrow(/ETF/);
  });
});
