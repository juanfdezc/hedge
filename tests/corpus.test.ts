import { readFileSync } from 'node:fs';
import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import movimientosJson from '../datos/lucia/movimientos.json';
import productosJson from '../datos/productos.json';
import { leerExtracto } from '../src/ingesta';
import { type Producto, procesarMovimientos, resumenFiscal, valorar } from '../src/motor';

const productos = productosJson.productos as Record<string, Producto>;

/**
 * Los mismos 77 movimientos de Lucía exportados por cuatro "bancos" con formatos distintos (pnpm corpus).
 * Faro tiene que leer exactamente lo mismo de todos: si no, una cifra cambiaría según el banco.
 */
const CORPUS = ['banco-atlantico.csv', 'northbridge-securities.xlsx', 'banca-mediterranea.xlsx', 'cuenta-digital.csv'];
const esperado = movimientosJson.movimientos;
const igual = (a: string | null, b: string | null) => (a === null || b === null ? a === b : new Decimal(a).eq(b));

describe.each(CORPUS)('Extracto de %s', (fichero) => {
  it('se lee sin errores y da los mismos movimientos que el Excel original', async () => {
    const ex = await leerExtracto(new Uint8Array(readFileSync(new URL(`../datos/corpus/${fichero}`, import.meta.url))));
    expect(ex.errores).toEqual([]);
    expect(ex.movimientos).toHaveLength(esperado.length);
    ex.movimientos.forEach((m, i) => {
      const e = esperado[i]!;
      // El nombre de una fila de efectivo depende del banco ("Aportación inicial", "Cash"…): solo se compara el de los productos.
      const textos: ('fecha' | 'tipo' | 'isin' | 'producto')[] = ['fecha', 'tipo', 'isin', ...(e.isin ? (['producto'] as const) : [])];
      const numeros = ['participaciones', 'precio', 'importe', 'comision', 'retencion'] as const;
      const dif: string[] = [...textos.filter((k) => m[k] !== e[k]), ...numeros.filter((k) => !igual(m[k], e[k]))];
      expect(dif, `fila ${m.fila} (${e.tipo} ${e.fecha})`).toEqual([]);
    });
  });

  it('y por tanto la misma cartera: 28.910,04 € con 927,00 € de efectivo', async () => {
    const ex = await leerExtracto(new Uint8Array(readFileSync(new URL(`../datos/corpus/${fichero}`, import.meta.url))));
    const v = valorar(procesarMovimientos(ex.movimientos, productos), productos);
    expect(v.total.toFixed(2)).toBe('28910.04');
    expect(v.efectivo.toFixed(2)).toBe('927.00');
  });
});

describe('Cómo se ha entendido cada formato', () => {
  it('lo dice: CSV, separador, fechas, decimales y signo', async () => {
    const leer = (f: string) => leerExtracto(new Uint8Array(readFileSync(new URL(`../datos/corpus/${f}`, import.meta.url))));
    const atl = (await leer('banco-atlantico.csv')).formato!;
    expect(atl).toMatchObject({ tabla: 'csv', filaCabecera: 5, fechas: 'dmy', decimales: ',', conSigno: true });
    expect(atl.notas[0]).toMatch(/Windows-1252, separado por punto y coma/);
    expect(atl.columnas).toMatchObject({ fecha: 'F. Operación', tipo: 'Concepto', producto: 'Valor', importe: 'Importe neto' });
    const nb = (await leer('northbridge-securities.xlsx')).formato!;
    expect(nb).toMatchObject({ tabla: 'xlsx', fechas: 'mdy', conSigno: false });
    expect(nb.columnas.importe).toBe('Gross Amount');
    const med = await leer('banca-mediterranea.xlsx');
    expect(med.formato).toMatchObject({ hoja: 'Operaciones', filaCabecera: 6, conSigno: true });
    expect(med.cuenta).toMatchObject({ entidad: 'Banca Mediterránea', perfil: 'Moderado', servicio: 'Asesoramiento' });
    expect((await leer('cuenta-digital.csv')).formato!.notas[0]).toMatch(/UTF-8, separado por coma/);
  });
});

describe('Casos sueltos de otros bancos', () => {
  const csv = (t: string) => leerExtracto(new TextEncoder().encode(t));

  it('otra divisa: convierte con el contravalor en euros o con el tipo de cambio (convenio BCE)', async () => {
    const ex = await csv([
      'Fecha;Tipo;ISIN;Producto;Títulos;Precio;Divisa;Importe;Contravalor EUR',
      '02/01/2026;Ingreso;;Aportación;;;EUR;10.000,00;10.000,00',
      '05/01/2026;Compra;US0378331005;Apple Inc.;10;200,00;USD;2.000,00;1.850,00',
    ].join('\n'));
    expect(ex.errores).toEqual([]);
    expect(ex.movimientos[1]).toMatchObject({ importe: '1850.00', precio: '185' });
    const conTc = await csv(['Fecha;Tipo;ISIN;Producto;Títulos;Precio;Divisa;Importe;Tipo de cambio', '02/01/2026;Ingreso;;Aportación;;;EUR;5000;', '05/01/2026;Compra;US0378331005;Apple;10;216;USD;2160;1,08'].join('\n'));
    expect(conTc.movimientos[1]!.importe).toBe('2000.00');
    const sin = await csv(['Fecha;Tipo;ISIN;Producto;Títulos;Precio;Divisa;Importe', '05/01/2026;Compra;US0378331005;Apple;10;216;USD;2160'].join('\n'));
    expect(sin.errores[0]!.mensaje).toMatch(/sin contravalor en euros ni tipo de cambio/);
  });

  it('sin columna de tipo: lo deduce del signo y de si hay producto, y lo avisa', async () => {
    const ex = await csv(['Date,ISIN,Description,Quantity,Price,Amount', '2026-01-02,,Cash deposit,,,1000.00', '2026-01-05,IE00BYX5NX33,MSCI World,10,50.00,-500.00', '2026-02-05,IE00BYX5NX33,MSCI World,4,55.00,220.00'].join('\n'));
    expect(ex.errores).toEqual([]);
    expect(ex.movimientos.map((m) => m.tipo)).toEqual(['Ingreso', 'Compra', 'Venta']);
    expect(ex.avisos.some((a) => /no dice el tipo/.test(a.mensaje))).toBe(true);
  });

  it('negativos entre paréntesis, filas de total y el signo contrario al tipo', async () => {
    const ex = await csv(['Fecha;Concepto;ISIN;Valor;Títulos;Precio;Importe', '02/01/2026;Ingreso;;;;;1.000,00', '05/01/2026;Compra;IE00BYX5NX33;MSCI;10;50;(500,00)', ';TOTAL;;;;;500,00'].join('\n'));
    expect(ex.errores).toEqual([]);
    expect(ex.movimientos).toHaveLength(2);
    const mal = await csv(['Fecha;Concepto;ISIN;Valor;Títulos;Precio;Importe', '02/01/2026;Ingreso;;;;;1.000,00', '05/01/2026;Compra;IE00BYX5NX33;MSCI;10;50;500,00', '06/01/2026;Retirada;;;;;-100,00'].join('\n'));
    expect(mal.errores.map((e) => e.mensaje)).toEqual(['una compra con importe positivo: el signo no cuadra con el tipo']);
  });

  it('fechas que no se pueden saber si son día/mes o mes/día: se avisa', async () => {
    const ex = await csv(['Date,Type,ISIN,Security,Quantity,Price,Amount', '01/02/2026,Deposit,,Cash,,,1000', '03/04/2026,Buy,IE00BYX5NX33,MSCI,10,50,500'].join('\n'));
    expect(ex.avisos.some((a) => /día\/mes o mes\/día/.test(a.mensaje))).toBe(true);
  });

  it('un .xls antiguo o un PDF: dice qué hacer', async () => {
    const xls = await leerExtracto(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]));
    expect(xls.errores[0]!.mensaje).toMatch(/guárdalo como \.xlsx o como CSV/);
    const pdf = await leerExtracto(new TextEncoder().encode('%PDF-1.7 ...'));
    expect(pdf.errores[0]!.mensaje).toMatch(/Es un PDF/);
  });
});

describe('Movimientos que no son compras ni ventas', () => {
  const csv = (t: string) => leerExtracto(new TextEncoder().encode(t));
  const extracto = [
    'Fecha;Concepto;ISIN;Valor;Títulos;Precio;Importe neto;Retención;Comisión',
    '02/01/2026;TRANSFERENCIA RECIBIDA;;;;;10.000,00;;',
    '05/01/2026;COMPRA RV CONTADO;US0378331005;Apple Inc.;10;200,00;-2.000,00;;',
    '10/01/2026;TRASPASO ENTRADA FONDOS;IE00BYX5NX33;Fidelity MSCI World;100;50,00;5.000,00;;',
    '01/03/2026;DIVIDENDO;US0378331005;Apple Inc.;;;81,00;19,00;',
    '15/03/2026;DESDOBLAMIENTO;US0378331005;Apple Inc.;30;;;;',
    '30/06/2026;COMISION CUSTODIA SEMESTRAL;;;;;-12,10;;',
    '30/06/2026;LIQUIDACION DE INTERESES;;Cuenta;;;40,50;9,50;',
  ].join('\n');

  it('dividendos netos, desdoblamientos, custodia, intereses y un traspaso desde otro banco', async () => {
    const ex = await csv(extracto);
    expect(ex.errores).toEqual([]);
    expect(ex.movimientos.map((m) => [m.tipo, m.importe])).toEqual([
      ['Ingreso', '10000.00'], ['Compra', '2000.00'], ['Traspaso entrada', '5000.00'], ['Dividendo', '100.00'],
      ['Desdoblamiento', '0.00'], ['Comisión', '12.10'], ['Interés', '50.00'],
    ]);
    expect(ex.avisos.map((a) => a.mensaje).join(' · ')).toMatch(/traspaso desde otra entidad.*coste fiscal/);
  });

  it('y el motor saca la base del ahorro con ellos', async () => {
    const ex = await csv(extracto);
    const st = procesarMovimientos(ex.movimientos, { ...productos, US0378331005: { nombre: 'Apple', tipo: 'etf', cotiza: true, clase: 'renta_variable' } });
    const rf = resumenFiscal(st, 2026);
    expect(rf.rendimientoNeto.toFixed(2)).toBe('137.90'); // 100 + 50 − 12,10 de custodia
    expect(rf.retenciones.toFixed(2)).toBe('28.50');
    expect(st.lotes.get('US0378331005')![0]!.unidades.toFixed(0)).toBe('40');
  });

  it('"Transfer in" sin valores es dinero, e intereses en negativo son un gasto', async () => {
    const ex = await csv(['Date,Type,ISIN,Description,Amount', '2026-01-02,Transfer In,,Wire from bank,1000.00', '2026-01-31,Interest,,Debit interest,-3.20'].join('\n'));
    expect(ex.errores).toEqual([]);
    expect(ex.movimientos.map((m) => [m.tipo, m.producto])).toEqual([['Ingreso', 'Wire from bank'], ['Comisión', 'Intereses deudores (Debit interest)']]);
  });
});
