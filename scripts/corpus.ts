/**
 * Genera el corpus de extractos de bancos inventados (datos/corpus/): los 77 movimientos de Lucía escritos como
 * los exportarían entidades distintas. Todos tienen que dar exactamente los mismos movimientos (tests/corpus.test.ts).
 *
 *   pnpm corpus
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import Decimal from 'decimal.js';
import ExcelJS from 'exceljs';
import { type Movimiento, procesarMovimientos, type Producto, valorar } from '../src/motor';

interface Mov {
  fila: number; fecha: string; tipo: string; isin: string | null; producto: string;
  participaciones: string | null; precio: string | null; importe: string; comision: string; retencion: string;
}
const raiz = new URL('../', import.meta.url);
const { movimientos } = JSON.parse(readFileSync(new URL('datos/lucia/movimientos.json', raiz), 'utf8')) as { movimientos: Mov[] };
const dir = new URL('datos/corpus/', raiz);
mkdirSync(dir, { recursive: true });

const D = (s: string | null) => new Decimal(s ?? 0);
/** Libro con fechas fijas: el mismo corpus da siempre los mismos bytes. */
function libro() {
  const wb = new ExcelJS.Workbook();
  wb.created = wb.modified = new Date(Date.UTC(2026, 11, 12));
  wb.creator = wb.lastModifiedBy = 'Faro';
  return wb;
}
/** Lo que mueve en efectivo cada movimiento (con signo), como la columna "Movimiento efectivo" del banco. */
function efectivo(m: Mov): Decimal {
  switch (m.tipo) {
    case 'Ingreso': return D(m.importe);
    case 'Retirada': return D(m.importe).neg();
    case 'Compra': return D(m.importe).add(D(m.comision)).neg();
    case 'Venta': return D(m.importe).sub(D(m.comision)).sub(D(m.retencion));
    default: return new Decimal(0);
  }
}
const saldos: Decimal[] = [];
movimientos.reduce((s, m) => (saldos.push(s.add(efectivo(m))), s.add(efectivo(m))), new Decimal(0));

const [a, mes, d] = [(m: Mov) => m.fecha.slice(0, 4), (m: Mov) => m.fecha.slice(5, 7), (m: Mov) => m.fecha.slice(8, 10)];
/** "1.234,56" con puntos de miles solo en la parte entera. */
function es(n: Decimal, dec = 2) {
  const [ent, frac] = n.toFixed(dec).split('.');
  return `${ent!.replace(/\B(?=(\d{3})+$)/g, '.')}${frac ? `,${frac}` : ''}`;
}
const ETF = /ETF|ETC|Physical/i;

// 1 · Banco Atlántico: CSV en Windows-1252, punto y coma, coma decimal con puntos de miles, importes netos con signo,
//     conceptos en mayúsculas y líneas de título y de pie alrededor de la tabla.
{
  const concepto = (m: Mov) => ({
    Ingreso: 'TRANSFERENCIA RECIBIDA', Retirada: 'TRANSFERENCIA EMITIDA',
    Compra: ETF.test(m.producto) ? 'COMPRA RV CONTADO' : 'SUSCRIPCION FONDOS', Venta: ETF.test(m.producto) ? 'VENTA RV CONTADO' : 'REEMBOLSO FONDOS',
    'Traspaso salida': 'TRASPASO SALIDA FONDOS', 'Traspaso entrada': 'TRASPASO ENTRADA FONDOS',
  })[m.tipo]!;
  const lineas = [
    'BANCO ATLÁNTICO · Extracto de movimientos de valores', 'Titular;Lucía M. (cliente ficticia)', 'Entidad;Banco Atlántico', '',
    'F. Operación;F. Valor;Concepto;Cód. ISIN;Valor;Títulos;Precio unitario;Importe neto;Comisiones;Retención;Saldo',
    ...movimientos.map((m, i) => {
      const neto = m.tipo.startsWith('Traspaso') ? D(m.importe) : efectivo(m);
      return [`${d(m)}/${mes(m)}/${a(m)}`, `${d(m)}/${mes(m)}/${a(m)}`, concepto(m), m.isin ?? '', m.isin ? m.producto : '',
        m.participaciones ? es(D(m.participaciones), 6) : '', m.precio ? es(D(m.precio), 4) : '', es(neto),
        es(D(m.comision)), es(D(m.retencion)), es(saldos[i]!)].join(';');
    }),
    `Saldo final;;;;;;;;;;${es(saldos.at(-1)!)}`,
  ];
  writeFileSync(new URL('banco-atlantico.csv', dir), Buffer.from(lineas.join('\r\n') + '\r\n', 'latin1'));
}

// 2 · NorthBridge Securities: Excel en inglés, fechas como texto mes/día, importe bruto y neto, tipos en inglés.
{
  const wb = libro();
  const ws = wb.addWorksheet('Transactions');
  ws.addRow(['Trade Date', 'Transaction Type', 'Security Name', 'ISIN', 'Quantity', 'Price', 'Currency', 'Gross Amount', 'Commission', 'Withholding Tax', 'Net Amount']);
  const tipo: Record<string, string> = { Ingreso: 'Deposit', Retirada: 'Withdrawal', Compra: 'Buy', Venta: 'Sell', 'Traspaso salida': 'Switch Out', 'Traspaso entrada': 'Switch In' };
  for (const m of movimientos) {
    ws.addRow([`${mes(m)}/${d(m)}/${a(m)}`, tipo[m.tipo], m.isin ? m.producto : 'Cash', m.isin, m.participaciones ? Number(m.participaciones) : null,
      m.precio ? Number(m.precio) : null, 'EUR', Number(m.importe), Number(m.comision), Number(m.retencion), efectivo(m).toNumber()]);
  }
  writeFileSync(new URL('northbridge-securities.xlsx', dir), new Uint8Array(await wb.xlsx.writeBuffer()));
}

// 3 · Banca Mediterránea: Excel con hoja de datos del cliente y hoja de operaciones con título encima, el ISIN dentro
//     del nombre, columnas de cargo y abono, y fechas escritas como "18-nov-2025".
{
  const wb = libro();
  const r = wb.addWorksheet('Resumen');
  r.addRows([['Titular', 'Lucía M. (cliente ficticia)'], ['Entidad', 'Banca Mediterránea'], ['Perfil de riesgo', 'Moderado'], ['Servicio', 'Asesoramiento']]);
  const ws = wb.addWorksheet('Operaciones');
  ws.addRows([['Banca Mediterránea'], ['Detalle de operaciones de la cuenta de valores'], [], ['Periodo: noviembre 2025 a octubre 2026'], []]);
  ws.addRow(['Fecha', 'Operación', 'Producto', 'Nº títulos', 'Cotización', 'Cargo', 'Abono', 'Gastos', 'Retención IRPF']);
  const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const op: Record<string, string> = { Ingreso: 'Aportación', Retirada: 'Reintegro', Compra: 'Compra', Venta: 'Venta', 'Traspaso salida': 'Traspaso de salida', 'Traspaso entrada': 'Traspaso de entrada' };
  for (const m of movimientos) {
    const imp = Number(m.importe);
    const cargo = m.tipo === 'Compra' || m.tipo === 'Retirada' || m.tipo === 'Traspaso entrada' ? imp : null;
    ws.addRow([`${d(m)}-${meses[Number(mes(m)) - 1]}-${a(m)}`, op[m.tipo], m.isin ? `${m.producto} (${m.isin})` : m.producto,
      m.participaciones ? Number(m.participaciones) : null, m.precio ? Number(m.precio) : null, cargo, cargo === null ? imp : null,
      Number(m.comision), Number(m.retencion)]);
  }
  writeFileSync(new URL('banca-mediterranea.xlsx', dir), new Uint8Array(await wb.xlsx.writeBuffer()));
}

// 4 · Cuenta Digital: CSV UTF-8 separado por comas, con comillas porque los números llevan coma decimal y punto de miles.
{
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lineas = ['Fecha,Tipo de operación,Producto,ISIN,Participaciones,Valor liquidativo,Importe,Comisión,Retención IRPF,Divisa'];
  for (const m of movimientos) {
    lineas.push([`${a(m)}-${mes(m)}-${d(m)}`, m.tipo, q(m.producto), m.isin ?? '', m.participaciones ? q(es(D(m.participaciones), 6)) : '',
      m.precio ? q(es(D(m.precio), 4)) : '', q(es(D(m.importe))), q(es(D(m.comision))), q(es(D(m.retencion))), 'EUR'].join(','));
  }
  writeFileSync(new URL('cuenta-digital.csv', dir), '﻿' + lineas.join('\n') + '\n');
}

// 5 · Bróker Neo: sin ISIN (solo el nombre del producto), tipos en inglés, importes con signo y punto decimal.
{
  const tipo: Record<string, string> = { Ingreso: 'Deposit', Retirada: 'Withdrawal', Compra: 'Buy', Venta: 'Sell', 'Traspaso salida': 'Switch out', 'Traspaso entrada': 'Switch in' };
  const lineas = ['Date,Type,Instrument,Units,Unit price,Amount,Fees,Tax withheld'];
  for (const m of movimientos) {
    const signo = m.tipo === 'Compra' || m.tipo === 'Retirada' ? '-' : '';
    lineas.push([m.fecha, tipo[m.tipo], `"${m.isin ? m.producto : 'Cash'}"`, m.participaciones ?? '', m.precio ?? '', `${signo}${m.importe}`, m.comision, m.retencion].join(','));
  }
  writeFileSync(new URL('broker-neo-sin-isin.csv', dir), lineas.join('\n') + '\n');
}

// 6 · Banca Privada Íbera: solo la foto de posiciones a 30/10/2026 (sin movimientos), con coste medio y la línea de efectivo.
{
  const productos = (JSON.parse(readFileSync(new URL('datos/productos.json', raiz), 'utf8')) as { productos: Record<string, Producto> }).productos;
  const st = procesarMovimientos(movimientos as unknown as Movimiento[], productos);
  const v = valorar(st, productos);
  const wb = libro();
  const ws = wb.addWorksheet('Posición');
  ws.addRows([['Banca Privada Íbera'], ['Posición global de la cartera'], ['Fecha de valoración: 30/10/2026'], []]);
  ws.addRow(['Código ISIN', 'Denominación', 'Títulos', 'Precio de mercado', 'Coste medio', 'Valor de mercado', 'Divisa', 'Peso']);
  for (const p of v.posiciones) {
    ws.addRow([p.isin, p.nombre, p.unidades.toDecimalPlaces(6).toNumber(), p.precio.toNumber(), p.coste.div(p.unidades).toDecimalPlaces(4).toNumber(),
      p.valor.toNumber(), 'EUR', p.peso.toDecimalPlaces(4).toNumber()]);
  }
  ws.addRow(['', 'Efectivo en cuenta', null, null, null, v.efectivo.toNumber(), 'EUR', null]);
  ws.addRow(['', 'Total cartera', null, null, null, v.total.toNumber(), 'EUR', 1]);
  writeFileSync(new URL('ibera-posiciones.xlsx', dir), new Uint8Array(await wb.xlsx.writeBuffer()));
}

// 7 · Banque Lumière: en francés, que el diccionario no entiende. Es el caso del mapeo asistido por modelo.
{
  const op: Record<string, string> = { Ingreso: 'Versement', Retirada: 'Retrait', Compra: 'Achat', Venta: 'Vente', 'Traspaso salida': 'Transfert sortant OPC', 'Traspaso entrada': 'Transfert entrant OPC' };
  const fr = (n: Decimal, dec = 2) => n.toFixed(dec).replace('.', ',');
  const lineas = ['Banque Lumière - Relevé des opérations', '', "Date d'opération;Libellé opération;Code ISIN;Désignation;Quantité;Cours;Montant;Frais;Impôt retenu"];
  for (const m of movimientos) {
    lineas.push([`${d(m)}/${mes(m)}/${a(m)}`, op[m.tipo], m.isin ?? '', m.isin ? m.producto : 'Espèces', m.participaciones ? fr(D(m.participaciones), 6) : '',
      m.precio ? fr(D(m.precio), 4) : '', fr(D(m.importe)), fr(D(m.comision)), fr(D(m.retencion))].join(';'));
  }
  writeFileSync(new URL('banque-lumiere-fr.csv', dir), lineas.join('\n') + '\n');
}

console.log('Corpus generado en datos/corpus/');
