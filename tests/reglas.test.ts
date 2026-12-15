import { describe, expect, it } from 'vitest';
import {
  type Movimiento, type Producto, ahorroEstatalPlan, cuotaAhorro, D, integrarConAnteriores, lotesRecientes, n2, perdidaQueAplaza, periodo, procesarMovimientos, resumenFiscal, simularVenta, sumarMeses,
  valorar, ventanasRecompra,
} from '../src/motor';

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

describe('Semáforo de recompra: hasta cuándo una compra aplaza una pérdida (LIRPF art. 33.5 f y g)', () => {
  const base = [
    mov('2026-01-01', 'Ingreso', null),
    mov('2026-01-10', 'Compra', 'ETF', 10, 10),
    mov('2026-03-15', 'Venta', 'ETF', 10, 8), // −20 €, cotiza: 2 meses
  ];

  it('valor cotizado: en rojo hasta dos meses después de la venta, el último día incluido', () => {
    const st = procesarMovimientos(base, productos);
    const [v] = ventanasRecompra(st, productos, '2026-05-15');
    expect(v).toMatchObject({ isin: 'ETF', fechaVenta: '2026-03-15', meses: 2, hasta: '2026-05-15', libreDesde: '2026-05-16', abierta: true });
    expect(n2(v!.enJuego)).toBe(-20);
    expect(n2(v!.unidadesEnJuego)).toBe(10);
    // Comprar 4 de las 10 aplaza 8 €: lo mismo que calcula el motor cuando la compra existe (el test de arriba).
    expect(n2(perdidaQueAplaza(v!, 4))).toBe(-8);
    expect(n2(perdidaQueAplaza(v!, 50))).toBe(-20);
    // Al día siguiente del plazo, verde.
    const [despues] = ventanasRecompra(st, productos, '2026-05-16');
    expect(despues!.abierta).toBe(false);
    expect(n2(perdidaQueAplaza(despues!, 4))).toBe(0);
  });

  it('lo que ya se recompró no vuelve a estar en juego', () => {
    const st = procesarMovimientos([...base, mov('2026-04-01', 'Compra', 'ETF', 4, 8)], productos);
    const [v] = ventanasRecompra(st, productos, '2026-04-02');
    expect(n2(v!.yaAplazada)).toBe(-8);
    expect(n2(v!.enJuego)).toBe(-12);
    expect(n2(v!.unidadesEnJuego)).toBe(6);
    expect(v!.abierta).toBe(true);
  });

  it('fondo (no cotiza): el plazo es de un año; una ganancia no abre ninguna ventana', () => {
    const st = procesarMovimientos([
      mov('2026-01-01', 'Ingreso', null),
      mov('2026-01-10', 'Compra', 'FON', 10, 10),
      mov('2026-03-15', 'Venta', 'FON', 10, 8),
      mov('2026-01-11', 'Compra', 'ETF', 10, 10),
      mov('2026-03-16', 'Venta', 'ETF', 10, 12),
    ], productos);
    const vs = ventanasRecompra(st, productos, '2026-12-01');
    expect(vs.map((v) => [v.isin, v.meses, v.hasta, v.abierta])).toEqual([['FON', 12, '2027-03-15', true]]);
  });

  it('lo comprado dentro del plazo: si se vende una parte con pérdidas, las recientes que quedan la aplazan', () => {
    const st = procesarMovimientos([
      mov('2026-01-01', 'Ingreso', null),
      mov('2025-11-01', 'Compra', 'ETF', 10, 10),
      mov('2026-02-20', 'Compra', 'ETF', 5, 9),
    ], productos);
    const [l] = lotesRecientes(st, productos, '2026-03-15');
    expect(l).toMatchObject({ isin: 'ETF', meses: 2, hasta: '2026-04-20', libreDesde: '2026-04-21' });
    expect(n2(l!.recientes)).toBe(5);
    expect(n2(l!.unidades)).toBe(15);
    // Pasados los dos meses de la última compra, ya no hay nada reciente.
    expect(lotesRecientes(st, productos, '2026-04-21')).toEqual([]);
  });
});

describe('saldos negativos de años anteriores (LIRPF art. 49.1.a y b, orden del manual de la Agencia Tributaria)', () => {
  const p = (ejercicio: number, bloque: 'ganancias' | 'rendimientos', importe: number) => ({ ejercicio, bloque, importe: D(importe) });

  it('cada saldo anterior compensa primero su mismo bloque', () => {
    const r = integrarConAnteriores(D(1000), D(200), [p(2022, 'ganancias', 300), p(2024, 'rendimientos', 100)], 2026);
    expect(r.aplicados.map((a) => [a.ejercicio, a.contra, n2(a.importe)])).toEqual([[2024, 'rendimientos', 100], [2022, 'ganancias', 300]]);
    expect(n2(r.base)).toBe(800);
    expect(r.quedan).toEqual([]);
  });

  it('el resto compensa el otro bloque hasta el 25 % de su saldo', () => {
    const r = integrarConAnteriores(D(1000), D(0), [p(2023, 'rendimientos', 400)], 2026);
    expect(n2(r.aplicados[0]!.importe)).toBe(250);
    expect(n2(r.base)).toBe(750);
    expect(r.quedan.map((q) => [q.ejercicio, n2(q.importe), q.ultimoAnio])).toEqual([[2023, 150, 2027]]);
  });

  it('ese 25 % se comparte con la compensación del propio año', () => {
    // Pérdidas de 200 € y rendimientos de 400 €: el año ya usa los 100 € del 25 %; no queda sitio para las de 2023.
    const r = integrarConAnteriores(D(-200), D(400), [p(2023, 'ganancias', 500)], 2026);
    expect(n2(r.compensadoAnio)).toBe(100);
    expect(r.aplicados).toEqual([]);
    expect(n2(r.base)).toBe(300);
    expect(r.quedan.map((q) => [q.ejercicio, q.bloque, n2(q.importe), q.ultimoAnio])).toEqual([[2023, 'ganancias', 500, 2027], [2026, 'ganancias', 100, 2030]]);
  });

  it('del más antiguo al más reciente, y los de hace más de cuatro años ya no valen', () => {
    const r = integrarConAnteriores(D(500), D(0), [p(2024, 'ganancias', 400), p(2022, 'ganancias', 300), p(2021, 'ganancias', 999)], 2026);
    expect(r.aplicados.map((a) => [a.ejercicio, n2(a.importe)])).toEqual([[2022, 300], [2024, 200]]);
    expect(r.caducados.map((c) => c.ejercicio)).toEqual([2021]);
    expect(r.quedan.map((q) => [q.ejercicio, n2(q.importe)])).toEqual([[2024, 200]]);
    expect(n2(r.cuota)).toBe(0);
  });
});

describe('plan de pensiones (LIRPF arts. 52.1 y 63.1)', () => {
  it('1.500 € ahorran en la parte estatal el tipo de cada tramo', () => {
    expect(ahorroEstatalPlan().map((t) => n2(t.ahorro))).toEqual([142.5, 180, 225, 277.5, 337.5, 367.5]);
    // Más de 1.500 € no reduce más.
    expect(n2(ahorroEstatalPlan(3000)[0]!.ahorro)).toBe(142.5);
  });
});

describe('simularVenta y valorar en casos borde (LIRPF art. 49)', () => {
  it('simularVenta integra los rendimientos del capital mobiliario al calcular el impuesto adicional', () => {
    const movs: Movimiento[] = [
      { fila: 1, fecha: '2026-01-05', tipo: 'Ingreso', isin: null, producto: 'efectivo', participaciones: null, precio: null, importe: '10000', comision: '0', retencion: '0' },
      { fila: 2, fecha: '2026-01-10', tipo: 'Compra', isin: 'FON', producto: 'FON', participaciones: '100', precio: '100', importe: '10000', comision: '0', retencion: '0' },
      { fila: 3, fecha: '2026-03-10', tipo: 'Dividendo', isin: 'FON', producto: 'FON', participaciones: null, precio: null, importe: '5000', comision: '0', retencion: '950' },
    ];
    const st = procesarMovimientos(movs, productos);
    // 5.000 € de dividendos ya están al 19 % (950 €). Una ganancia adicional de 2.000 € pasa 1.000 € al 19 % (190 €) y 1.000 € al 21 % (210 €) → +400 €.
    const gana = simularVenta(st, productos, 'FON', { precio: 120, fecha: '2026-06-01', comision: 0 });
    expect(n2(gana.impuestoAdicional)).toBe(400);
    // Una pérdida de 2.000 € compensa hasta el 25 % de los 5.000 € de dividendos (1.250 €) → ahorra 237,50 €.
    const pierde = simularVenta(st, productos, 'FON', { precio: 80, fecha: '2026-06-01', comision: 0 });
    expect(n2(pierde.impuestoAdicional)).toBe(-237.5);
  });

  it('valorar no produce NaN cuando la cartera queda a 0 €', () => {
    const movs: Movimiento[] = [
      { fila: 1, fecha: '2026-01-05', tipo: 'Ingreso', isin: null, producto: 'efectivo', participaciones: null, precio: null, importe: '1000', comision: '0', retencion: '0' },
      { fila: 2, fecha: '2026-01-10', tipo: 'Retirada', isin: null, producto: 'efectivo', participaciones: null, precio: null, importe: '1000', comision: '0', retencion: '0' },
    ];
    const v = valorar(procesarMovimientos(movs, productos), productos);
    expect(v.total.isZero()).toBe(true);
    expect(v.porClase.liquidez.isNaN()).toBe(false);
    expect(v.porClase.liquidez.isZero()).toBe(true);
  });

  it('simularVenta aplica la ventana de recompra de dos meses antes y dos después, y excluye compras posteriores (LIRPF art. 33.5.f)', () => {
    const movs: Movimiento[] = [
      { fila: 1, fecha: '2026-01-01', tipo: 'Ingreso', isin: null, producto: 'efectivo', participaciones: null, precio: null, importe: '30000', comision: '0', retencion: '0' },
      { fila: 2, fecha: '2026-01-10', tipo: 'Compra', isin: 'ETF', producto: 'ETF', participaciones: '10', precio: '100', importe: '1000', comision: '0', retencion: '0' },
      // Compra dentro de los 2 meses posteriores a la fecha simulada (2026-04-01 → hasta 2026-06-01).
      { fila: 3, fecha: '2026-05-15', tipo: 'Compra', isin: 'ETF', producto: 'ETF', participaciones: '4', precio: '90', importe: '360', comision: '0', retencion: '0' },
      // Compra fuera de los 2 meses posteriores (> 2026-06-01): no debe contar.
      { fila: 4, fecha: '2026-07-10', tipo: 'Compra', isin: 'ETF', producto: 'ETF', participaciones: '6', precio: '90', importe: '540', comision: '0', retencion: '0' },
    ];
    const st = procesarMovimientos(movs, productos);
    // Vende el primer lote (10 uds. compradas a 100 €) el 2026-04-01 a 80 € → pérdida de −200 €.
    // Solo cuentan las 4 uds. compradas en ventana (2026-05-15) → 4/10 × (−200 €) = −80 € no computables.
    const sim = simularVenta(st, productos, 'ETF', { unidades: 10, precio: 80, fecha: '2026-04-01', comision: 0 });
    expect(n2(sim.resultado)).toBe(-200);
    expect(n2(sim.perdidaNoComputable)).toBe(-80);
  });

  it('recompra el mismo día y sin doble asignación de lotes (LIRPF art. 33.5.f)', () => {
    // Mismo día: venta con pérdidas seguida de compra del mismo ISIN → la pérdida se aplaza.
    const mismoDia: Movimiento[] = [
      { fila: 1, fecha: '2026-01-05', tipo: 'Ingreso', isin: null, producto: 'efectivo', participaciones: null, precio: null, importe: '20000', comision: '0', retencion: '0' },
      { fila: 2, fecha: '2026-01-10', tipo: 'Compra', isin: 'ETF', producto: 'ETF', participaciones: '10', precio: '100', importe: '1000', comision: '0', retencion: '0' },
      { fila: 3, fecha: '2026-03-10', tipo: 'Venta', isin: 'ETF', producto: 'ETF', participaciones: '10', precio: '80', importe: '800', comision: '0', retencion: '0' },
      { fila: 4, fecha: '2026-03-10', tipo: 'Compra', isin: 'ETF', producto: 'ETF', participaciones: '10', precio: '80', importe: '800', comision: '0', retencion: '0' },
    ];
    const st1 = procesarMovimientos(mismoDia, productos);
    expect(n2(st1.ventas[0]!.perdidaNoComputable)).toBe(-200);
    expect(n2(resumenFiscal(st1, 2026).saldo)).toBe(0);

    // Dos ventas con pérdidas de 10 uds. antes de una única compra de 10 uds.: solo se aplaza la primera, no ambas.
    const doble: Movimiento[] = [
      { fila: 1, fecha: '2026-01-05', tipo: 'Ingreso', isin: null, producto: 'efectivo', participaciones: null, precio: null, importe: '30000', comision: '0', retencion: '0' },
      { fila: 2, fecha: '2026-01-10', tipo: 'Compra', isin: 'ETF', producto: 'ETF', participaciones: '20', precio: '100', importe: '2000', comision: '0', retencion: '0' },
      { fila: 3, fecha: '2026-04-01', tipo: 'Venta', isin: 'ETF', producto: 'ETF', participaciones: '10', precio: '80', importe: '800', comision: '0', retencion: '0' },
      { fila: 4, fecha: '2026-04-05', tipo: 'Venta', isin: 'ETF', producto: 'ETF', participaciones: '10', precio: '80', importe: '800', comision: '0', retencion: '0' },
      { fila: 5, fecha: '2026-04-10', tipo: 'Compra', isin: 'ETF', producto: 'ETF', participaciones: '10', precio: '80', importe: '800', comision: '0', retencion: '0' },
    ];
    const st2 = procesarMovimientos(doble, productos);
    expect(n2(st2.ventas[0]!.perdidaNoComputable)).toBe(-200);
    expect(n2(st2.ventas[1]!.perdidaNoComputable)).toBe(0);
    expect(n2(resumenFiscal(st2, 2026).saldo)).toBe(-200);
  });

  it('traspasos simultáneos y traspaso entre trimestres no fabrican aportaciones ni rentabilidades (LIRPF art. 94.1.a)', () => {
    const prods: Record<string, Producto> = {
      ...productos,
      FON2: { nombre: 'Fondo 2', tipo: 'fondo', cotiza: false, clase: 'renta_fija' },
      FON3: { nombre: 'Fondo 3', tipo: 'fondo', cotiza: false, clase: 'renta_fija' },
      FON4: { nombre: 'Fondo 4', tipo: 'fondo', cotiza: false, clase: 'oro' },
    };
    // Dos salidas el mismo día y luego sus dos entradas: cada una hereda su propio coste y no hay traspasos externos.
    const sim: Movimiento[] = [
      { fila: 1, fecha: '2026-01-05', tipo: 'Ingreso', isin: null, producto: 'efectivo', participaciones: null, precio: null, importe: '8000', comision: '0', retencion: '0' },
      { fila: 2, fecha: '2026-01-10', tipo: 'Compra', isin: 'FON', producto: 'FON', participaciones: '50', precio: '100', importe: '5000', comision: '0', retencion: '0' },
      { fila: 3, fecha: '2026-01-10', tipo: 'Compra', isin: 'FON2', producto: 'FON2', participaciones: '30', precio: '100', importe: '3000', comision: '0', retencion: '0' },
      { fila: 4, fecha: '2026-03-30', tipo: 'Traspaso salida', isin: 'FON', producto: 'FON', participaciones: '50', precio: '100', importe: '5000', comision: '0', retencion: '0' },
      { fila: 5, fecha: '2026-03-30', tipo: 'Traspaso salida', isin: 'FON2', producto: 'FON2', participaciones: '30', precio: '100', importe: '3000', comision: '0', retencion: '0' },
      { fila: 6, fecha: '2026-04-02', tipo: 'Traspaso entrada', isin: 'FON3', producto: 'FON3', participaciones: '50', precio: '100', importe: '5000', comision: '0', retencion: '0' },
      { fila: 7, fecha: '2026-04-02', tipo: 'Traspaso entrada', isin: 'FON4', producto: 'FON4', participaciones: '30', precio: '100', importe: '3000', comision: '0', retencion: '0' },
    ];
    const st = procesarMovimientos(sim, prods);
    expect(st.traspasosExternos).toEqual([]);
    expect(st.traspasos).toHaveLength(2);
    expect(st.traspasos.map((t) => [t.isinOrigen, t.isinDestino, n2(t.costeHeredado)])).toEqual([
      ['FON', 'FON3', 5000],
      ['FON2', 'FON4', 3000],
    ]);
    // Al pedir Q2 (2026-04-01..2026-06-30), los traspasos salidos el 30/03 están en tránsito: ni aportado fantasma ni TIR falsa.
    const q2 = periodo(sim, prods, '2026-04-01', '2026-06-30');
    expect(n2(q2.inicial)).toBe(8000);
    expect(n2(q2.final)).toBe(8000);
    expect(n2(q2.aportado)).toBe(0);
    expect(n2(q2.resultado)).toBe(0);
  });
});

