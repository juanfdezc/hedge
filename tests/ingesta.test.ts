import { readFileSync } from 'node:fs';
import Decimal from 'decimal.js';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import movimientosJson from '../datos/lucia/movimientos.json';
import { isinValido, leerExcel } from '../src/ingesta';

const excelLucia = readFileSync(new URL('../datos/lucia/Movimientos de la cartera.xlsx', import.meta.url));
const iguales = (a: string | null, b: string | null) => (a === null || b === null ? a === b : new Decimal(a).eq(b));

/** Excel mínimo en memoria, como lo generaría otro banco o un script. */
async function excel(filas: (string | number | Date | null | { formula: string })[][], cabecera?: string[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Movimientos');
  ws.addRow(cabecera ?? ['Fecha', 'Tipo', 'ISIN', 'Producto', 'Participaciones', 'Precio', 'Divisa', 'Importe', 'Comisión', 'Retención IRPF']);
  for (const f of filas) ws.addRow(f);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
const MSCI = 'IE00BYX5NX33';
const SEMIS = 'IE00BMC38736';

describe('ISIN', () => {
  it('comprueba el dígito de control', () => {
    expect(isinValido('IE00BYX5NX33')).toBe(true);
    expect(isinValido('DE000A0S9GB0')).toBe(true);
    expect(isinValido('US0378331005')).toBe(true);
    expect(isinValido('IE00BYX5NX34')).toBe(false);
    expect(isinValido('ie00byx5nx33')).toBe(false);
  });
});

describe('Excel del reto', () => {
  it('lee los 77 movimientos igual que el fixture del motor y sin errores', async () => {
    const ex = await leerExcel(excelLucia);
    expect(ex.errores).toEqual([]);
    expect(ex.hojaMovimientos).toBe('Movimientos');
    expect(ex.movimientos).toHaveLength(77);
    const ref = movimientosJson.movimientos;
    ex.movimientos.forEach((m, i) => {
      const r = ref[i]!;
      expect([m.fila, m.fecha, m.tipo, m.isin, m.producto]).toEqual([r.fila, r.fecha, r.tipo, r.isin, r.producto]);
      for (const k of ['participaciones', 'precio', 'importe', 'comision', 'retencion'] as const) {
        expect(iguales(m[k], r[k]), `fila ${m.fila} ${k}`).toBe(true);
      }
    });
  });

  it('guarda las filas en bruto y los datos de la hoja Cuenta', async () => {
    const ex = await leerExcel(excelLucia);
    expect(ex.filas).toHaveLength(88);
    expect(ex.cuenta).toMatchObject({ titular: 'Lucía M. (cliente ficticia)', entidad: 'Orvenza Banca Privada', perfil: 'Moderado', apertura: '2025-11-17' });
    const fila7 = ex.filas.find((f) => f.hoja === 'Movimientos' && f.fila === 7)!;
    expect(fila7.datos.Importe).toBe(2419.87); // valor guardado por Excel para =ROUND(E7*F7,2)
  });
});

describe('Ficheros nuevos', () => {
  const ingreso = [new Date(Date.UTC(2026, 0, 2)), 'Ingreso', null, 'Aportación', null, null, 'EUR', 1000, 0, 0];

  it('acepta otras cabeceras, fechas en texto y números con coma', async () => {
    const ex = await leerExcel(await excel(
      [['02/01/2026', 'aportación', '', 'Ingreso inicial', '', '', 'EUR', '1.000,00', '', ''],
       ['05/01/2026', 'Suscripción', MSCI, 'Fidelity MSCI World', '10,5', '12,5', 'EUR', '131,25', '0', '0']],
      ['Fecha operación', 'Tipo de operación', 'Código ISIN', 'Descripción', 'Títulos', 'Valor liquidativo', 'Moneda', 'Importe', 'Comisiones', 'Retención'],
    ));
    expect(ex.errores).toEqual([]);
    expect(ex.movimientos.map((m) => [m.fecha, m.tipo, m.importe])).toEqual([['2026-01-02', 'Ingreso', '1000.00'], ['2026-01-05', 'Compra', '131.25']]);
  });

  it('calcula el importe cuando la fórmula no trae valor guardado', async () => {
    const ex = await leerExcel(await excel([ingreso, [new Date(Date.UTC(2026, 0, 5)), 'Compra', MSCI, 'MSCI', 49, 49.385, 'EUR', { formula: 'ROUND(E3*F3,2)' }, 0, 0]]));
    expect(ex.errores).toEqual([]);
    expect(ex.movimientos[1]!.importe).toBe('2419.87'); // redondeo de la mitad hacia arriba, como Excel
    expect(ex.avisos.some((a) => a.mensaje.includes('fórmulas sin valor guardado'))).toBe(true);
  });

  it('marca como error un importe que no cuadra y como aviso un céntimo de redondeo', async () => {
    const ex = await leerExcel(await excel([
      ingreso,
      [new Date(Date.UTC(2026, 0, 5)), 'Compra', MSCI, 'MSCI', 10, 12.5, 'EUR', 130, 0, 0],
      [new Date(Date.UTC(2026, 0, 6)), 'Compra', MSCI, 'MSCI', 49, 49.385, 'EUR', 2419.86, 0, 0],
    ]));
    expect(ex.errores).toEqual([{ hoja: 'Movimientos', fila: 3, mensaje: 'el importe 130.00 no cuadra con participaciones × precio = 125.00' }]);
    expect(ex.avisos.some((a) => a.fila === 4 && a.mensaje.includes('redondeo'))).toBe(true);
  });

  it('detecta tipos, ISIN y fechas que no valen', async () => {
    const ex = await leerExcel(await excel([
      ingreso,
      [new Date(Date.UTC(2026, 0, 5)), 'Permuta', MSCI, 'MSCI', 1, 1, 'EUR', 1, 0, 0],
      [new Date(Date.UTC(2026, 0, 5)), 'Compra', 'IE00BYX5NX34', 'MSCI', 1, 1, 'EUR', 1, 0, 0],
      ['31/13/2026', 'Compra', MSCI, 'MSCI', 1, 1, 'EUR', 1, 0, 0],
      [new Date(Date.UTC(2026, 0, 5)), 'Compra', MSCI, 'MSCI', 1, 1, 'USD', 1, 0, 0],
    ]));
    expect(ex.errores.map((e) => [e.fila, e.mensaje])).toEqual([
      [3, 'tipo de movimiento desconocido: "Permuta"'],
      [4, 'ISIN no válido: IE00BYX5NX34'],
      [5, 'fecha no válida: "31/13/2026"'],
      [6, 'importe en USD sin contravalor en euros ni tipo de cambio: Hedge necesita uno de los dos'],
    ]);
  });

  it('no deja vender más participaciones de las que hay', async () => {
    const ex = await leerExcel(await excel([
      ingreso,
      [new Date(Date.UTC(2026, 0, 5)), 'Compra', SEMIS, 'VanEck Semiconductor UCITS ETF', 5, 50, 'EUR', 250, 2, 0],
      [new Date(Date.UTC(2026, 1, 5)), 'Venta', SEMIS, 'VanEck Semiconductor UCITS ETF', 6, 60, 'EUR', 360, 2, 0],
    ]));
    expect(ex.errores).toEqual([{ hoja: 'Movimientos', fila: 4, mensaje: `venta de 6 participaciones de ${SEMIS}, pero solo hay 5` }]);
  });

  it('exige que cada traspaso de salida tenga su entrada por el mismo importe', async () => {
    const ex = await leerExcel(await excel([
      ingreso,
      [new Date(Date.UTC(2026, 0, 5)), 'Compra', MSCI, 'MSCI', 10, 50, 'EUR', 500, 0, 0],
      [new Date(Date.UTC(2026, 1, 5)), 'Traspaso salida', MSCI, 'MSCI', 10, 52, 'EUR', 520, 0, 0],
      [new Date(Date.UTC(2026, 1, 7)), 'Traspaso entrada', 'IE0007472115', 'Euro Gov Bond', 2, 200, 'EUR', 400, 0, 0],
    ]));
    expect(ex.errores).toEqual([{ hoja: 'Movimientos', fila: 5, mensaje: 'la entrada (400.00) no cuadra con la salida de la fila 4 (520.00)' }]);
  });

  it('cuadra el saldo de efectivo si el fichero lo trae', async () => {
    const ex = await leerExcel(await excel(
      [[...ingreso, 1000], [new Date(Date.UTC(2026, 0, 5)), 'Compra', MSCI, 'MSCI', 10, 50, 'EUR', 500, 0, 0, 400]],
      ['Fecha', 'Tipo', 'ISIN', 'Producto', 'Participaciones', 'Precio', 'Divisa', 'Importe', 'Comisión', 'Retención IRPF', 'Saldo efectivo'],
    ));
    expect(ex.errores).toEqual([{ hoja: 'Movimientos', fila: 3, mensaje: 'el saldo del fichero (400.00) no cuadra con el calculado (500.00)' }]);
  });

  it('rechaza un Excel sin hoja de movimientos', async () => {
    const ex = await leerExcel(await excel([['a', 'b']], ['Nombre', 'Apellidos']));
    expect(ex.errores[0]!.mensaje).toMatch(/No encuentro una tabla de movimientos/);
  });

  it('no importa en silencio un precio en USD como si fuera EUR cuando solo viene Importe EUR sin tipo de cambio', async () => {
    const ex = await leerExcel(await excel(
      [[new Date(Date.UTC(2026, 0, 5)), 'Compra', MSCI, 'MSCI', 10, 108, 'USD', 1000]],
      ['Fecha', 'Tipo', 'ISIN', 'Producto', 'Participaciones', 'Precio', 'Divisa', 'Importe EUR'],
    ));
    expect(ex.errores).toHaveLength(1);
    expect(ex.errores[0]!.mensaje).toMatch(/USD/);
  });
});
