/**
 * Cómo exportaría unos movimientos cada «banco». Lo usan el corpus (los movimientos de Lucía en 7 formatos, `pnpm corpus`)
 * y el eval de ingesta (clientes inventados al azar en esos formatos y en bancos que se inventa él mismo).
 * Los bancos son inventados; los formatos imitan lo que se ve en extractos reales.
 */
import Decimal from 'decimal.js';
import ExcelJS from 'exceljs';
import { type Movimiento, procesarMovimientos, type Producto, valorar } from '../src/motor';

export interface Mov {
  fila: number; fecha: string; tipo: string; isin: string | null; producto: string;
  participaciones: string | null; precio: string | null; importe: string; comision: string; retencion: string;
}

export interface Titular {
  nombre: string;
  perfil: string;
  servicio: string;
}

const D = (s: string | null) => new Decimal(s ?? 0);

/** Libro con fechas fijas: el mismo contenido da siempre los mismos bytes. */
export function libro() {
  const wb = new ExcelJS.Workbook();
  wb.created = wb.modified = new Date(Date.UTC(2026, 11, 12));
  wb.creator = wb.lastModifiedBy = 'Faro';
  return wb;
}

/**
 * Los bytes del libro con las fechas internas del zip fijas (00:00 del 12/12/2026). ExcelJS pone la hora de generación
 * en cada entrada del zip: sin esto, el mismo contenido daría otros bytes cada minuto.
 */
export async function bytesDeLibro(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  const b = new Uint8Array(await wb.xlsx.writeBuffer());
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const fecha = ((2026 - 1980) << 9) | (12 << 5) | 12;
  // Se recorre el directorio central (al final del zip) y desde él cada cabecera local: así nunca se toca el contenido comprimido.
  let fin = b.length - 22;
  while (fin >= 0 && v.getUint32(fin, true) !== 0x06054b50) fin--;
  if (fin < 0) throw new Error('El libro no es un zip válido');
  const entradas = v.getUint16(fin + 10, true);
  let i = v.getUint32(fin + 16, true);
  for (let n = 0; n < entradas; n++) {
    if (v.getUint32(i, true) !== 0x02014b50) throw new Error('Directorio del zip inesperado');
    v.setUint16(i + 12, 0, true);
    v.setUint16(i + 14, fecha, true);
    const local = v.getUint32(i + 42, true);
    v.setUint16(local + 10, 0, true);
    v.setUint16(local + 12, fecha, true);
    i += 46 + v.getUint16(i + 28, true) + v.getUint16(i + 30, true) + v.getUint16(i + 32, true);
  }
  return b;
}

/** Lo que mueve en efectivo cada movimiento (con signo), como la columna "Movimiento efectivo" del banco. */
export function efectivo(m: Mov): Decimal {
  switch (m.tipo) {
    case 'Ingreso': return D(m.importe);
    case 'Retirada': return D(m.importe).neg();
    case 'Compra': return D(m.importe).add(D(m.comision)).neg();
    case 'Venta': return D(m.importe).sub(D(m.comision)).sub(D(m.retencion));
    default: return new Decimal(0);
  }
}

export function saldos(movs: Mov[]): Decimal[] {
  const out: Decimal[] = [];
  movs.reduce((s, m) => (out.push(s.add(efectivo(m))), s.add(efectivo(m))), new Decimal(0));
  return out;
}

export const [a, mes, d] = [(m: Mov) => m.fecha.slice(0, 4), (m: Mov) => m.fecha.slice(5, 7), (m: Mov) => m.fecha.slice(8, 10)];

/** "1.234,56" con puntos de miles solo en la parte entera. */
export function es(n: Decimal, dec = 2) {
  const [ent, frac] = n.toFixed(dec).split('.');
  return `${ent!.replace(/\B(?=(\d{3})+$)/g, '.')}${frac ? `,${frac}` : ''}`;
}

const ETF = /ETF|ETC|Physical/i;

/** Banco Atlántico: CSV en Windows-1252, punto y coma, coma decimal con puntos de miles, importes netos con signo,
 *  conceptos en mayúsculas, columna de saldo y líneas de título y de pie alrededor de la tabla. */
export function bancoAtlantico(movs: Mov[], t: Titular): Uint8Array {
  const concepto = (m: Mov) => ({
    Ingreso: 'TRANSFERENCIA RECIBIDA', Retirada: 'TRANSFERENCIA EMITIDA',
    Compra: ETF.test(m.producto) ? 'COMPRA RV CONTADO' : 'SUSCRIPCION FONDOS', Venta: ETF.test(m.producto) ? 'VENTA RV CONTADO' : 'REEMBOLSO FONDOS',
    'Traspaso salida': 'TRASPASO SALIDA FONDOS', 'Traspaso entrada': 'TRASPASO ENTRADA FONDOS',
  })[m.tipo]!;
  const s = saldos(movs);
  const lineas = [
    'BANCO ATLÁNTICO · Extracto de movimientos de valores', `Titular;${t.nombre}`, 'Entidad;Banco Atlántico', '',
    'F. Operación;F. Valor;Concepto;Cód. ISIN;Valor;Títulos;Precio unitario;Importe neto;Comisiones;Retención;Saldo',
    ...movs.map((m, i) => {
      const neto = m.tipo.startsWith('Traspaso') ? D(m.importe) : efectivo(m);
      return [`${d(m)}/${mes(m)}/${a(m)}`, `${d(m)}/${mes(m)}/${a(m)}`, concepto(m), m.isin ?? '', m.isin ? m.producto : '',
        m.participaciones ? es(D(m.participaciones), 6) : '', m.precio ? es(D(m.precio), 4) : '', es(neto),
        es(D(m.comision)), es(D(m.retencion)), es(s[i]!)].join(';');
    }),
    `Saldo final;;;;;;;;;;${es(s.at(-1) ?? new Decimal(0))}`,
  ];
  return new Uint8Array(Buffer.from(lineas.join('\r\n') + '\r\n', 'latin1'));
}

/** NorthBridge Securities: Excel en inglés, fechas como texto mes/día, importe bruto y neto, tipos en inglés. */
export async function northbridge(movs: Mov[]): Promise<Uint8Array> {
  const wb = libro();
  const ws = wb.addWorksheet('Transactions');
  ws.addRow(['Trade Date', 'Transaction Type', 'Security Name', 'ISIN', 'Quantity', 'Price', 'Currency', 'Gross Amount', 'Commission', 'Withholding Tax', 'Net Amount']);
  const tipo: Record<string, string> = { Ingreso: 'Deposit', Retirada: 'Withdrawal', Compra: 'Buy', Venta: 'Sell', 'Traspaso salida': 'Switch Out', 'Traspaso entrada': 'Switch In' };
  for (const m of movs) {
    ws.addRow([`${mes(m)}/${d(m)}/${a(m)}`, tipo[m.tipo], m.isin ? m.producto : 'Cash', m.isin, m.participaciones ? Number(m.participaciones) : null,
      m.precio ? Number(m.precio) : null, 'EUR', Number(m.importe), Number(m.comision), Number(m.retencion), efectivo(m).toNumber()]);
  }
  return bytesDeLibro(wb);
}

/** Banca Mediterránea: Excel con hoja de datos del cliente y hoja de operaciones con título encima, el ISIN dentro
 *  del nombre, columnas de cargo y abono, y fechas escritas como "18-nov-2025". */
export async function bancaMediterranea(movs: Mov[], t: Titular): Promise<Uint8Array> {
  const wb = libro();
  const r = wb.addWorksheet('Resumen');
  r.addRows([['Titular', t.nombre], ['Entidad', 'Banca Mediterránea'], ['Perfil de riesgo', t.perfil], ['Servicio', t.servicio]]);
  const ws = wb.addWorksheet('Operaciones');
  const desde = movs[0] ? Number(mes(movs[0])) : 1;
  const hasta = movs.at(-1) ? Number(mes(movs.at(-1)!)) : 12;
  const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const periodo = movs.length ? `Periodo: ${MESES_LARGOS[desde - 1]} ${a(movs[0]!)} a ${MESES_LARGOS[hasta - 1]} ${a(movs.at(-1)!)}` : 'Periodo:';
  ws.addRows([['Banca Mediterránea'], ['Detalle de operaciones de la cuenta de valores'], [], [periodo], []]);
  ws.addRow(['Fecha', 'Operación', 'Producto', 'Nº títulos', 'Cotización', 'Cargo', 'Abono', 'Gastos', 'Retención IRPF']);
  const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const op: Record<string, string> = { Ingreso: 'Aportación', Retirada: 'Reintegro', Compra: 'Compra', Venta: 'Venta', 'Traspaso salida': 'Traspaso de salida', 'Traspaso entrada': 'Traspaso de entrada' };
  for (const m of movs) {
    const imp = Number(m.importe);
    const cargo = m.tipo === 'Compra' || m.tipo === 'Retirada' || m.tipo === 'Traspaso entrada' ? imp : null;
    ws.addRow([`${d(m)}-${meses[Number(mes(m)) - 1]}-${a(m)}`, op[m.tipo], m.isin ? `${m.producto} (${m.isin})` : m.producto,
      m.participaciones ? Number(m.participaciones) : null, m.precio ? Number(m.precio) : null, cargo, cargo === null ? imp : null,
      Number(m.comision), Number(m.retencion)]);
  }
  return bytesDeLibro(wb);
}

/** Cuenta Digital: CSV UTF-8 separado por comas, con comillas porque los números llevan coma decimal y punto de miles. */
export function cuentaDigital(movs: Mov[]): Uint8Array {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lineas = ['Fecha,Tipo de operación,Producto,ISIN,Participaciones,Valor liquidativo,Importe,Comisión,Retención IRPF,Divisa'];
  for (const m of movs) {
    lineas.push([`${a(m)}-${mes(m)}-${d(m)}`, m.tipo, q(m.producto), m.isin ?? '', m.participaciones ? q(es(D(m.participaciones), 6)) : '',
      m.precio ? q(es(D(m.precio), 4)) : '', q(es(D(m.importe))), q(es(D(m.comision))), q(es(D(m.retencion))), 'EUR'].join(','));
  }
  return new TextEncoder().encode('﻿' + lineas.join('\n') + '\n');
}

/** Bróker Neo: sin ISIN (solo el nombre del producto), tipos en inglés, importes con signo y punto decimal. */
export function brokerNeo(movs: Mov[]): Uint8Array {
  const tipo: Record<string, string> = { Ingreso: 'Deposit', Retirada: 'Withdrawal', Compra: 'Buy', Venta: 'Sell', 'Traspaso salida': 'Switch out', 'Traspaso entrada': 'Switch in' };
  const lineas = ['Date,Type,Instrument,Units,Unit price,Amount,Fees,Tax withheld'];
  for (const m of movs) {
    const signo = m.tipo === 'Compra' || m.tipo === 'Retirada' ? '-' : '';
    lineas.push([m.fecha, tipo[m.tipo], `"${m.isin ? m.producto : 'Cash'}"`, m.participaciones ?? '', m.precio ?? '', `${signo}${m.importe}`, m.comision, m.retencion].join(','));
  }
  return new TextEncoder().encode(lineas.join('\n') + '\n');
}

/** Banca Privada Íbera: solo la foto de posiciones (sin movimientos), con coste medio y la línea de efectivo. */
export async function iberaPosiciones(movs: Mov[], productos: Record<string, Producto>): Promise<Uint8Array> {
  const v = valorar(procesarMovimientos(movs as unknown as Movimiento[], productos), productos);
  const ultima = movs.at(-1)!;
  const wb = libro();
  const ws = wb.addWorksheet('Posición');
  ws.addRows([['Banca Privada Íbera'], ['Posición global de la cartera'], [`Fecha de valoración: ${d(ultima)}/${mes(ultima)}/${a(ultima)}`], []]);
  ws.addRow(['Código ISIN', 'Denominación', 'Títulos', 'Precio de mercado', 'Coste medio', 'Valor de mercado', 'Divisa', 'Peso']);
  for (const p of v.posiciones) {
    ws.addRow([p.isin, p.nombre, p.unidades.toDecimalPlaces(6).toNumber(), p.precio.toNumber(), p.coste.div(p.unidades).toDecimalPlaces(4).toNumber(),
      p.valor.toNumber(), 'EUR', p.peso.toDecimalPlaces(4).toNumber()]);
  }
  ws.addRow(['', 'Efectivo en cuenta', null, null, null, v.efectivo.toNumber(), 'EUR', null]);
  ws.addRow(['', 'Total cartera', null, null, null, v.total.toNumber(), 'EUR', 1]);
  return bytesDeLibro(wb);
}

/** Banque Lumière: en francés, que el diccionario no entiende. Es el caso del mapeo asistido por modelo. */
export function banqueLumiere(movs: Mov[]): Uint8Array {
  const op: Record<string, string> = { Ingreso: 'Versement', Retirada: 'Retrait', Compra: 'Achat', Venta: 'Vente', 'Traspaso salida': 'Transfert sortant OPC', 'Traspaso entrada': 'Transfert entrant OPC' };
  const fr = (n: Decimal, dec = 2) => n.toFixed(dec).replace('.', ',');
  const lineas = ['Banque Lumière - Relevé des opérations', '', "Date d'opération;Libellé opération;Code ISIN;Désignation;Quantité;Cours;Montant;Frais;Impôt retenu"];
  for (const m of movs) {
    lineas.push([`${d(m)}/${mes(m)}/${a(m)}`, op[m.tipo], m.isin ?? '', m.isin ? m.producto : 'Espèces', m.participaciones ? fr(D(m.participaciones), 6) : '',
      m.precio ? fr(D(m.precio), 4) : '', fr(D(m.importe)), fr(D(m.comision)), fr(D(m.retencion))].join(';'));
  }
  return new TextEncoder().encode(lineas.join('\n') + '\n');
}
