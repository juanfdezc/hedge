/**
 * pnpm ejemplo:carmen — genera los dos extractos de Carmen V., una clienta ficticia con dinero en dos entidades
 * (decisión 77): su cartera asesorada en Orvenza (Excel) y una cuenta en un neobanco, «Neobanco Brisa» (CSV con comillas
 * y fechas ISO, el formato «Cuenta Digital» del corpus). Tiene dos fondos repetidos en las dos, para «¿qué tengo repetido?».
 * Importes = participaciones × precio, redondeados a céntimos con decimal.js.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { cuentaDigital, type Mov } from '../evals/bancos';
import { D, r2 } from '../src/motor';

const P: Record<string, string> = {
  IE00BYX5NX33: 'Fidelity MSCI World Index Fund P-ACC-EUR',
  IE0007472115: 'Vanguard Euro Government Bond Index Fund Investor EUR Acc',
  FR0010149120: 'Carmignac Sécurité AW EUR Acc',
  IE0032620787: 'Vanguard U.S. 500 Stock Index Fund Investor EUR Acc',
  IE00BMC38736: 'VanEck Semiconductor UCITS ETF',
};

// fecha, tipo, isin o concepto, participaciones, precio (o importe si es efectivo), comisión
type Fila = [string, string, string, string | null, string, string];
const ORVENZA: Fila[] = [
  ['2026-01-12', 'Ingreso', 'Aportación inicial', null, '40000', '0'],
  ['2026-01-14', 'Compra', 'IE00BYX5NX33', '1200', '12.85', '0'],
  ['2026-01-14', 'Compra', 'IE0007472115', '120', '111.40', '0'],
  ['2026-01-15', 'Compra', 'FR0010149120', '4', '1802.50', '0'],
  ['2026-06-01', 'Ingreso', 'Aportación', null, '5000', '0'],
  ['2026-06-03', 'Compra', 'IE0032620787', '80', '58.20', '0'],
  ['2026-10-28', 'Compra', 'IE00BYX5NX33', '100', '14.40', '0'],
];
const BRISA: Fila[] = [
  ['2026-03-02', 'Ingreso', 'Transferencia desde mi cuenta', null, '12000', '0'],
  ['2026-03-04', 'Compra', 'IE00BYX5NX33', '400', '13.10', '0'],
  ['2026-03-04', 'Compra', 'IE00BMC38736', '60', '38.50', '2'],
  ['2026-07-01', 'Ingreso', 'Aportación', null, '3000', '0'],
  ['2026-07-03', 'Compra', 'IE0032620787', '50', '59.10', '0'],
  ['2026-10-29', 'Compra', 'IE00BYX5NX33', '50', '14.42', '0'],
];

const movimientos = (filas: Fila[]): Mov[] => filas.map(([fecha, tipo, x, part, precio, comision], i) => {
  const efectivo = part === null;
  return {
    fila: i + 2, fecha, tipo, isin: efectivo ? null : x, producto: efectivo ? x : P[x]!,
    participaciones: part, precio: efectivo ? null : precio,
    importe: efectivo ? precio : r2(D(part).mul(precio)).toFixed(2), comision, retencion: '0',
  };
});

mkdirSync('datos/ejemplos', { recursive: true });

// Orvenza: un Excel como el del reto, con la hoja de la cuenta.
const wb = new ExcelJS.Workbook();
wb.created = wb.modified = new Date('2026-11-02T00:00:00Z');
const ws = wb.addWorksheet('Movimientos');
ws.addRow(['Fecha', 'Tipo', 'ISIN', 'Producto', 'Participaciones', 'Precio', 'Divisa', 'Importe', 'Comisión', 'Retención IRPF']);
for (const m of movimientos(ORVENZA)) {
  ws.addRow([new Date(`${m.fecha}T00:00:00Z`), m.tipo, m.isin, m.producto, m.participaciones ? Number(m.participaciones) : null, m.precio ? Number(m.precio) : null, 'EUR', Number(m.importe), Number(m.comision), 0]);
}
ws.getColumn(1).numFmt = 'dd/mm/yyyy';
const cuenta = wb.addWorksheet('Cuenta');
for (const fila of [
  ['Titular', 'Carmen V. (clienta ficticia)'],
  ['Entidad', 'Orvenza Banca Privada'],
  ['Perfil de riesgo (test de idoneidad)', 'Moderado'],
  ['Tipo de servicio', 'Asesorada'],
  ['Fecha de apertura', new Date('2026-01-12T00:00:00Z')],
  ['Divisa de la cuenta', 'EUR'],
  ['Nota', 'Clienta ficticia generada por scripts/ejemplo-carmen.ts: tiene además una cuenta en otra entidad.'],
]) cuenta.addRow(fila);
await wb.xlsx.writeFile('datos/ejemplos/Movimientos Carmen V.xlsx');

// El neobanco: su CSV.
writeFileSync('datos/ejemplos/Neobanco Brisa Carmen V.csv', cuentaDigital(movimientos(BRISA)));
console.log(`Escritos los dos extractos de Carmen V.: ${ORVENZA.length} movimientos en Orvenza y ${BRISA.length} en Neobanco Brisa.`);
