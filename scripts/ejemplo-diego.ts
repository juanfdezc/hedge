/**
 * pnpm ejemplo:diego — genera datos/ejemplos/Movimientos Diego S.csv: un inversor que va por su cuenta en un neobanco
 * (sin gestor ni asesoramiento). Fondos indexados, un ETF de emergentes y uno de energía (para «¿cómo me afecta el Brent?»),
 * una venta con ganancia y aportaciones. El formato es el de «Cuenta Digital» del corpus: CSV con comillas y fechas ISO.
 * Importes = participaciones × precio, redondeados a céntimos con decimal.js.
 */
import { writeFileSync } from 'node:fs';
import { cuentaDigital, type Mov } from '../evals/bancos';
import { D, r2 } from '../src/motor';

const P: Record<string, string> = {
  IE00B03HD191: 'Vanguard Global Stock Index Fund EUR Acc',
  IE00BKM4GZ66: 'iShares Core MSCI EM IMI UCITS ETF',
  IE00B42NKQ00: 'iShares S&P 500 Energy Sector UCITS ETF',
  IE0007472115: 'Vanguard Euro Government Bond Index Fund Investor EUR Acc',
};

// fecha, tipo, isin o concepto, participaciones, precio (o importe si es efectivo), comisión
const filas: [string, string, string, string | null, string, string][] = [
  ['2026-02-02', 'Ingreso', 'Transferencia desde mi cuenta', null, '12000', '0'],
  ['2026-02-04', 'Compra', 'IE00B03HD191', '150', '44.12', '0'],
  ['2026-02-04', 'Compra', 'IE00BKM4GZ66', '80', '35.40', '2'],
  ['2026-02-05', 'Compra', 'IE00B42NKQ00', '220', '7.85', '2'],
  ['2026-05-04', 'Ingreso', 'Aportación', null, '3000', '0'],
  ['2026-05-06', 'Compra', 'IE0007472115', '15', '112.35', '0'],
  ['2026-08-03', 'Venta', 'IE00B42NKQ00', '70', '8.62', '2'],
  ['2026-10-05', 'Compra', 'IE00B03HD191', '20', '47.05', '0'],
  ['2026-11-16', 'Compra', 'IE00B42NKQ00', '50', '8.31', '2'],
];

const movs: Mov[] = filas.map(([fecha, tipo, x, part, precio, comision], i) => {
  const efectivo = part === null;
  return {
    fila: i + 2, fecha, tipo, isin: efectivo ? null : x, producto: efectivo ? x : P[x]!,
    participaciones: part, precio: efectivo ? null : precio,
    importe: efectivo ? precio : r2(D(part).mul(precio)).toFixed(2), comision, retencion: '0',
  };
});

const ruta = new URL('../datos/ejemplos/Movimientos Diego S.csv', import.meta.url);
writeFileSync(ruta, cuentaDigital(movs));
console.log(`Escrito ${ruta.pathname} con ${movs.length} movimientos.`);
