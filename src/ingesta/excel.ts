import ExcelJS from 'exceljs';
import Decimal from 'decimal.js';
import type { Movimiento, TipoMovimiento } from '../motor';
import { CERO, D, r2 } from '../motor';
import { type Incidencia, isinValido, normalizar } from './comun';

/** Una fila del Excel tal cual: columna -> valor (fechas en ISO; una fórmula sin valor guardado, como "=..."). */
export interface FilaBruta {
  hoja: string;
  fila: number;
  datos: Record<string, string | number | boolean | null>;
}

export interface DatosCuenta {
  titular?: string;
  entidad?: string;
  perfil?: string;
  servicio?: string;
  apertura?: string;
}

export interface Extracto {
  hojaMovimientos: string;
  filas: FilaBruta[];
  cuenta: DatosCuenta;
  movimientos: Movimiento[];
  errores: Incidencia[];
  avisos: Incidencia[];
}

type Campo = 'fecha' | 'tipo' | 'isin' | 'producto' | 'participaciones' | 'precio' | 'divisa' | 'importe' | 'comision' | 'retencion' | 'saldo';

/** Nombres de columna que aceptamos para cada campo (comparados sin tildes y en minúsculas). */
const COLUMNAS: Record<Campo, string[]> = {
  fecha: ['fecha', 'fecha operacion', 'fecha de operacion', 'fecha valor'],
  tipo: ['tipo', 'tipo de operacion', 'tipo operacion', 'operacion'],
  isin: ['isin', 'codigo isin'],
  producto: ['producto', 'nombre', 'descripcion', 'instrumento', 'nombre del producto'],
  participaciones: ['participaciones', 'titulos', 'unidades', 'cantidad'],
  precio: ['precio', 'valor liquidativo', 'precio unitario', 'cotizacion'],
  divisa: ['divisa', 'moneda'],
  importe: ['importe', 'importe bruto', 'importe operacion'],
  comision: ['comision', 'comisiones'],
  retencion: ['retencion irpf', 'retencion', 'retenciones'],
  saldo: ['saldo efectivo', 'saldo', 'saldo de efectivo'],
};
const OBLIGATORIAS: Campo[] = ['fecha', 'tipo', 'producto', 'importe'];

const TIPOS: Record<string, TipoMovimiento> = {
  'ingreso': 'Ingreso', 'aportacion': 'Ingreso', 'deposito': 'Ingreso',
  'retirada': 'Retirada', 'reintegro': 'Retirada',
  'compra': 'Compra', 'suscripcion': 'Compra',
  'venta': 'Venta', 'reembolso': 'Venta',
  'traspaso salida': 'Traspaso salida', 'traspaso de salida': 'Traspaso salida',
  'traspaso entrada': 'Traspaso entrada', 'traspaso de entrada': 'Traspaso entrada',
};
const DE_EFECTIVO = new Set<TipoMovimiento>(['Ingreso', 'Retirada']);

/** Una diferencia de hasta un céntimo se trata como redondeo y solo genera aviso. */
const TOLERANCIA = D('0.01');

type Valor = string | number | boolean | Date | null;
interface Celda {
  valor: Valor;
  /** La celda es una fórmula y el fichero no guarda su resultado. */
  sinResultado: boolean;
  formula?: string;
}

function leerCelda(c: ExcelJS.Cell): Celda {
  const v = c.value as unknown;
  if (v === null || v === undefined) return { valor: null, sinResultado: false };
  if (v instanceof Date || typeof v !== 'object') return { valor: v as Valor, sinResultado: false };
  const o = v as Record<string, unknown>;
  if ('formula' in o || 'sharedFormula' in o) {
    const formula = String(o.formula ?? c.formula ?? o.sharedFormula ?? '');
    const r = o.result as unknown;
    if (r === undefined || r === null || (typeof r === 'object' && !(r instanceof Date))) return { valor: null, sinResultado: true, formula };
    return { valor: r as Valor, sinResultado: false, formula };
  }
  if ('richText' in o) return { valor: (o.richText as { text: string }[]).map((t) => t.text).join(''), sinResultado: false };
  if ('text' in o) return { valor: String(o.text), sinResultado: false };
  if ('error' in o) return { valor: String(o.error), sinResultado: false };
  return { valor: JSON.stringify(o), sinResultado: false };
}

const isoDeFecha = (d: Date) => d.toISOString().slice(0, 10);

/** Fechas como Date de Excel, número de serie, "dd/mm/aaaa" o "aaaa-mm-dd". */
function leerFecha(v: Valor): string | null {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : isoDeFecha(v);
  if (typeof v === 'number' && v > 20000 && v < 80000) return isoDeFecha(new Date(Date.UTC(1899, 11, 30) + v * 86400000));
  if (typeof v !== 'string') return null;
  const s = v.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return fechaReal(m[1]!, m[2]!, m[3]!);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return fechaReal(m[3]!, m[2]!, m[1]!);
  return null;
}

/** Solo acepta días que existen (rechaza 31/13 o 30/02). */
function fechaReal(a: string, m: string, d: string): string | null {
  const iso = `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const f = new Date(`${iso}T00:00:00Z`);
  return !isNaN(f.getTime()) && isoDeFecha(f) === iso ? iso : null;
}

/** Números como número de Excel o como texto ("1.234,56 €", "1234.56"). */
function leerNumero(v: Valor): Decimal | null {
  if (v === null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? D(v) : null;
  if (typeof v !== 'string') return null;
  let s = v.replace(/[€\s]/g, '');
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = s.replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return D(s);
}

const texto = (v: Valor) => (v === null ? '' : v instanceof Date ? isoDeFecha(v) : String(v).trim());
const bruto = (c: Celda): string | number | boolean | null =>
  c.sinResultado ? `=${c.formula ?? ''}` : c.valor instanceof Date ? isoDeFecha(c.valor) : c.valor;

/** Busca la fila de cabecera: la primera con al menos tres columnas reconocidas. */
function buscarCabecera(ws: ExcelJS.Worksheet): { fila: number; campos: Map<number, Campo>; nombres: Map<number, string> } | null {
  for (let f = 1; f <= Math.min(ws.rowCount, 15); f++) {
    const campos = new Map<number, Campo>();
    const nombres = new Map<number, string>();
    ws.getRow(f).eachCell((c, col) => {
      const t = texto(leerCelda(c).valor);
      if (!t) return;
      nombres.set(col, t);
      const n = normalizar(t);
      for (const [campo, alias] of Object.entries(COLUMNAS) as [Campo, string[]][]) {
        if (alias.includes(n) && ![...campos.values()].includes(campo)) campos.set(col, campo);
      }
    });
    if (campos.size >= 3) return { fila: f, campos, nombres };
  }
  return null;
}

function leerCuenta(ws: ExcelJS.Worksheet, filas: FilaBruta[]): DatosCuenta {
  const cuenta: DatosCuenta = {};
  ws.eachRow((row, f) => {
    const a = leerCelda(row.getCell(1));
    const b = leerCelda(row.getCell(2));
    if (a.valor === null && b.valor === null) return;
    filas.push({ hoja: ws.name, fila: f, datos: { campo: bruto(a), valor: bruto(b) } });
    const k = normalizar(texto(a.valor));
    const v = texto(b.valor);
    if (k.includes('titular') || k === 'cliente') cuenta.titular ??= v;
    else if (k.includes('entidad') || k.includes('banco')) cuenta.entidad ??= v;
    else if (k.includes('perfil')) cuenta.perfil ??= v;
    else if (k.includes('servicio')) cuenta.servicio ??= v;
    else if (k.includes('apertura')) cuenta.apertura ??= leerFecha(b.valor) ?? v;
  });
  return cuenta;
}

/**
 * Lee un Excel de movimientos: guarda cada fila tal cual (para bronze) y la convierte en movimientos
 * tipados (para silver), comprobando importes, saldo de efectivo, participaciones y traspasos.
 */
export async function leerExcel(contenido: Uint8Array): Promise<Extracto> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(contenido as unknown as ArrayBuffer);
  const errores: Incidencia[] = [];
  const avisos: Incidencia[] = [];
  const filas: FilaBruta[] = [];
  let cuenta: DatosCuenta = {};

  let hoja: ExcelJS.Worksheet | undefined;
  let cab: ReturnType<typeof buscarCabecera> = null;
  for (const ws of wb.worksheets) {
    const c = buscarCabecera(ws);
    if (c && OBLIGATORIAS.every((o) => [...c.campos.values()].includes(o))) {
      hoja = ws;
      cab = c;
      break;
    }
  }
  if (!hoja || !cab) {
    errores.push({ mensaje: `No encuentro una hoja de movimientos con las columnas ${OBLIGATORIAS.join(', ')}.` });
    return { hojaMovimientos: '', filas, cuenta, movimientos: [], errores, avisos };
  }
  for (const ws of wb.worksheets) if (ws !== hoja) cuenta = { ...leerCuenta(ws, filas), ...cuenta };

  const columna = new Map<Campo, number>();
  for (const [col, campo] of cab.campos) columna.set(campo, col);
  const H = hoja.name;
  const movimientos: Movimiento[] = [];
  const saldos = new Map<number, Decimal>();
  let sinResultado = 0;

  for (let f = cab.fila + 1; f <= hoja.rowCount; f++) {
    const row = hoja.getRow(f);
    const celdas = new Map<number, Celda>();
    row.eachCell({ includeEmpty: false }, (c, col) => celdas.set(col, leerCelda(c)));
    if (![...celdas.values()].some((c) => c.valor !== null || c.sinResultado)) continue;

    const datos: FilaBruta['datos'] = {};
    for (const [col, nombre] of cab.nombres) datos[nombre] = celdas.has(col) ? bruto(celdas.get(col)!) : null;
    filas.push({ hoja: H, fila: f, datos });

    const celda = (campo: Campo): Celda => celdas.get(columna.get(campo) ?? -1) ?? { valor: null, sinResultado: false };
    const err = (mensaje: string) => errores.push({ hoja: H, fila: f, mensaje });
    const aviso = (mensaje: string) => avisos.push({ hoja: H, fila: f, mensaje });

    const fecha = leerFecha(celda('fecha').valor);
    if (!fecha) err(`fecha no válida: "${texto(celda('fecha').valor)}"`);
    const tipoTexto = texto(celda('tipo').valor);
    const tipo = TIPOS[normalizar(tipoTexto)];
    if (!tipo) err(`tipo de movimiento desconocido: "${tipoTexto}"`);
    const divisa = texto(celda('divisa').valor).toUpperCase();
    if (divisa && divisa !== 'EUR') err(`divisa ${divisa}: por ahora Faro solo trabaja en euros`);
    if (!fecha || !tipo) continue;

    const efectivo = DE_EFECTIVO.has(tipo);
    const isinTexto = texto(celda('isin').valor).toUpperCase().replace(/\s/g, '');
    let isin: string | null = null;
    if (efectivo) {
      if (isinTexto) aviso(`un ${tipo.toLowerCase()} no lleva ISIN; se ignora "${isinTexto}"`);
    } else if (!isinTexto) err(`falta el ISIN de la ${tipo.toLowerCase()}`);
    else if (!isinValido(isinTexto)) err(`ISIN no válido: ${isinTexto}`);
    else isin = isinTexto;

    const producto = texto(celda('producto').valor) || (efectivo ? tipo : '');
    if (!producto) err('falta el nombre del producto');

    const participaciones = leerNumero(celda('participaciones').valor);
    const precio = leerNumero(celda('precio').valor);
    if (!efectivo) {
      if (!participaciones || participaciones.lte(0)) err('faltan las participaciones o no son positivas');
      if (!precio || precio.lte(0)) err('falta el precio o no es positivo');
    }

    const cImporte = celda('importe');
    const leido = leerNumero(cImporte.valor);
    let importe: Decimal | null = leido ? r2(leido) : null;
    if (!efectivo && participaciones?.gt(0) && precio?.gt(0)) {
      const calculado = r2(participaciones.mul(precio));
      if (!importe) {
        importe = calculado;
        if (cImporte.sinResultado) sinResultado++;
        else aviso(`sin importe: se calcula como participaciones × precio = ${calculado.toFixed(2)}`);
      } else if (!importe.eq(calculado)) {
        const dif = importe.sub(calculado).abs();
        const msg = `el importe ${importe.toFixed(2)} no cuadra con participaciones × precio = ${calculado.toFixed(2)}`;
        if (dif.lte(TOLERANCIA)) aviso(`${msg} (redondeo de un céntimo; se usa el del fichero)`);
        else err(msg);
      }
    }
    if (!importe) {
      err('falta el importe');
      continue;
    }
    if (importe.lt(0)) err('el importe es negativo: el tipo de movimiento ya dice el signo');

    const comision = r2(leerNumero(celda('comision').valor) ?? CERO);
    const retencion = r2(leerNumero(celda('retencion').valor) ?? CERO);
    if (comision.lt(0)) err('comisión negativa');
    if (retencion.lt(0)) err('retención negativa');
    if (retencion.gt(0) && tipo !== 'Venta') aviso(`retención en un movimiento de tipo ${tipo}`);

    const saldo = leerNumero(celda('saldo').valor);
    if (saldo) saldos.set(f, saldo);

    movimientos.push({
      fila: f, fecha, tipo, isin, producto,
      participaciones: participaciones?.toString() ?? null,
      precio: precio?.toString() ?? null,
      importe: importe.toFixed(2), comision: comision.toFixed(2), retencion: retencion.toFixed(2),
    });
  }
  if (sinResultado > 0) {
    avisos.push({ hoja: H, mensaje: `${sinResultado} importes son fórmulas sin valor guardado: Faro los calcula como REDONDEAR(participaciones × precio; 2).` });
  }
  comprobarSecuencia(H, movimientos, saldos, errores, avisos);
  return { hojaMovimientos: H, filas, cuenta, movimientos, errores, avisos };
}

/** Comprueba lo que depende del orden: saldo de efectivo, participaciones disponibles y pares de traspaso. */
function comprobarSecuencia(H: string, movs: Movimiento[], saldos: Map<number, Decimal>, errores: Incidencia[], avisos: Incidencia[]) {
  const ordenados = [...movs].sort((a, b) => (a.fecha === b.fecha ? a.fila - b.fila : a.fecha < b.fecha ? -1 : 1));
  if (ordenados.some((m, i) => m !== movs[i])) avisos.push({ hoja: H, mensaje: 'Los movimientos no están en orden de fecha: Faro los ordena antes de calcular.' });

  let efectivo = CERO;
  let saldoRoto = false;
  let negativo = false;
  const unidades = new Map<string, Decimal>();
  let salida: Movimiento | null = null;
  for (const m of ordenados) {
    const imp = D(m.importe);
    const com = D(m.comision);
    const ret = D(m.retencion);
    const q = m.participaciones ? D(m.participaciones) : CERO;
    const tengo = m.isin ? (unidades.get(m.isin) ?? CERO) : CERO;
    switch (m.tipo) {
      case 'Ingreso': efectivo = efectivo.add(imp); break;
      case 'Retirada': efectivo = efectivo.sub(imp); break;
      case 'Compra': efectivo = efectivo.sub(imp.add(com)); unidades.set(m.isin!, tengo.add(q)); break;
      case 'Venta':
      case 'Traspaso salida':
        if (q.gt(tengo.add('1e-6'))) {
          errores.push({ hoja: H, fila: m.fila, mensaje: `${m.tipo.toLowerCase()} de ${q} participaciones de ${m.isin}, pero solo hay ${tengo}` });
        }
        unidades.set(m.isin!, tengo.sub(q));
        if (m.tipo === 'Venta') efectivo = efectivo.add(imp.sub(com).sub(ret));
        else {
          if (salida) errores.push({ hoja: H, fila: salida.fila, mensaje: 'traspaso de salida sin su entrada' });
          salida = m;
        }
        break;
      case 'Traspaso entrada':
        if (!salida) errores.push({ hoja: H, fila: m.fila, mensaje: 'traspaso de entrada sin su salida previa' });
        else {
          const dif = D(salida.importe).sub(imp).abs();
          if (dif.gt(TOLERANCIA)) errores.push({ hoja: H, fila: m.fila, mensaje: `la entrada (${m.importe}) no cuadra con la salida de la fila ${salida.fila} (${salida.importe})` });
          if (salida.isin === m.isin) avisos.push({ hoja: H, fila: m.fila, mensaje: 'traspaso al mismo fondo' });
        }
        salida = null;
        unidades.set(m.isin!, tengo.add(q));
        break;
    }
    if (efectivo.lt(0) && !negativo) {
      negativo = true;
      avisos.push({ hoja: H, fila: m.fila, mensaje: `el efectivo queda en negativo (${r2(efectivo).toFixed(2)} €)` });
    }
    const s = saldos.get(m.fila);
    if (s && !saldoRoto) {
      const dif = r2(s).sub(r2(efectivo)).abs();
      if (dif.gt(TOLERANCIA)) {
        saldoRoto = true;
        errores.push({ hoja: H, fila: m.fila, mensaje: `el saldo del fichero (${r2(s).toFixed(2)}) no cuadra con el calculado (${r2(efectivo).toFixed(2)})` });
      } else if (!dif.isZero()) {
        avisos.push({ hoja: H, fila: m.fila, mensaje: `el saldo difiere un céntimo del calculado (${r2(efectivo).toFixed(2)})` });
      }
    }
  }
  if (salida) errores.push({ hoja: H, fila: salida.fila, mensaje: 'traspaso de salida sin su entrada' });
}
