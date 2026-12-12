/**
 * pnpm ejemplo — genera datos/ejemplos/Movimientos Pablo R.xlsx, un cliente ficticio distinto de Lucía
 * para probar el importador con un "ejemplo nuevo": productos fuera del catálogo, un ETF, una venta de
 * fondo con retención, un traspaso, una retirada y el saldo de efectivo con fórmulas, como en el Excel del reto.
 */
import { mkdirSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { D, r2, TIPO_RETENCION } from '../src/motor';

const GLOBAL = 'IE00B03HD191';
const BONOS = 'IE00B18GC888';
const EMERGENTES = 'IE00BKM4GZ66';
const NOMBRES: Record<string, string> = {
  [GLOBAL]: 'Vanguard Global Stock Index Fund EUR Acc',
  [BONOS]: 'Vanguard Global Bond Index Fund EUR Hedged Acc',
  [EMERGENTES]: 'iShares Core MSCI EM IMI UCITS ETF (Xetra: EIMI)',
};

type Fila = [string, string, string | null, number | null, number | null, number, number?];
const compraGlobal = { unidades: D('180.5'), importe: r2(D('180.5').mul('41.5523')) };
const ventaImporte = r2(D(30).mul('45.2077'));
const ganancia = ventaImporte.sub(compraGlobal.importe.div(compraGlobal.unidades).mul(30));
const salida = r2(D(50).mul('46.1'));
const precioEntrada = D('117.02');
const unidadesEntrada = salida.div(precioEntrada).toDecimalPlaces(6);

// fecha, tipo, isin, participaciones, precio, comisión, retención (el importe de efectivo va en participaciones si es ingreso/retirada)
const filas: Fila[] = [
  ['2026-01-12', 'Ingreso', null, null, null, 0],
  ['2026-01-14', 'Compra', GLOBAL, 180.5, 41.5523, 0],
  ['2026-01-14', 'Compra', BONOS, 25.8, 116.284, 0],
  ['2026-01-15', 'Compra', EMERGENTES, 60, 36.12, 2],
  ['2026-03-02', 'Ingreso', null, null, null, 0],
  ['2026-03-04', 'Compra', GLOBAL, 20, 42.9811, 0],
  ['2026-06-10', 'Venta', GLOBAL, 30, 45.2077, 0, r2(ganancia.mul(TIPO_RETENCION)).toNumber()],
  ['2026-09-15', 'Traspaso salida', GLOBAL, 50, 46.1, 0],
  ['2026-09-17', 'Traspaso entrada', BONOS, unidadesEntrada.toNumber(), precioEntrada.toNumber(), 0],
  ['2026-10-20', 'Venta', EMERGENTES, 20, 38.55, 2],
  ['2026-11-05', 'Retirada', null, null, null, 0],
];
const EFECTIVO: Record<number, [string, number]> = { 0: ['Aportación inicial', 15000], 4: ['Aportación extraordinaria', 1000], 10: ['Retirada a cuenta corriente', 2000] };

const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Movimientos');
ws.addRow(['Fecha', 'Tipo', 'ISIN', 'Producto', 'Participaciones', 'Precio', 'Divisa', 'Importe', 'Comisión', 'Retención IRPF', 'Movimiento efectivo', 'Saldo efectivo']);
let saldo = D(0);
filas.forEach(([fecha, tipo, isin, q, precio, comision, retencion = 0], i) => {
  const f = i + 2;
  const efectivo = EFECTIVO[i];
  const importe = efectivo ? D(efectivo[1]) : tipo === 'Traspaso entrada' ? r2(D(q!).mul(precio!)) : r2(D(q!).mul(precio!));
  const mov = tipo === 'Ingreso' ? importe : tipo === 'Retirada' ? importe.neg() : tipo === 'Compra' ? importe.add(comision).neg()
    : tipo === 'Venta' ? importe.sub(comision).sub(retencion) : D(0);
  saldo = saldo.add(mov);
  ws.addRow([
    new Date(`${fecha}T00:00:00Z`), tipo, isin, efectivo ? efectivo[0] : NOMBRES[isin!], q, precio, 'EUR',
    efectivo ? importe.toNumber() : { formula: `ROUND(E${f}*F${f},2)`, result: importe.toNumber() },
    comision, retencion,
    { formula: `IF(B${f}="Compra",-(H${f}+I${f}),IF(B${f}="Venta",H${f}-I${f}-J${f},IF(B${f}="Ingreso",H${f},IF(B${f}="Retirada",-H${f},0))))`, result: mov.toNumber() },
    { formula: f === 2 ? 'K2' : `L${f - 1}+K${f}`, result: saldo.toNumber() },
  ]);
});
ws.getColumn(1).numFmt = 'dd/mm/yyyy';

const cuenta = wb.addWorksheet('Cuenta');
for (const fila of [
  ['Titular', 'Pablo R. (cliente ficticio)'],
  ['Entidad', 'Orvenza Banca Privada'],
  ['Perfil de riesgo (test de idoneidad)', 'Dinámico'],
  ['Tipo de servicio', 'No asesorada (solo ejecución)'],
  ['Fecha de apertura', new Date('2026-01-12T00:00:00Z')],
  ['Divisa de la cuenta', 'EUR'],
  ['Nota', 'Cliente ficticio generado por scripts/ejemplo.ts para probar el importador.'],
]) cuenta.addRow(fila);

mkdirSync('datos/ejemplos', { recursive: true });
await wb.xlsx.writeFile('datos/ejemplos/Movimientos Pablo R.xlsx');
console.log(`datos/ejemplos/Movimientos Pablo R.xlsx · ${filas.length} movimientos · saldo final ${r2(saldo).toFixed(2)} €`);
