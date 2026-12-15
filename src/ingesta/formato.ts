import Decimal from 'decimal.js';
import type { TipoMovimiento } from '../motor';
import { D } from '../motor';
import { normalizar } from './comun';
import type { Celda, Hoja, Valor } from './tabla';

/**
 * Cómo está escrito un extracto: qué columna es cada campo y con qué convenciones (orden de la fecha,
 * separador decimal, signo de los importes). Todo determinista: diccionario y reglas, sin modelo.
 * Si el diccionario no basta, `mapeo-asistido.ts` pide ayuda a un modelo, se valida y se guarda como formato conocido.
 */

export type Campo =
  | 'fecha' | 'tipo' | 'isin' | 'ticker' | 'producto' | 'participaciones' | 'precio' | 'divisa'
  | 'importe' | 'cargo' | 'abono' | 'importe_eur' | 'tipo_cambio' | 'comision' | 'retencion' | 'saldo'
  /** Solo en extractos de posiciones: valor de mercado y coste de adquisición (total o por participación). */
  | 'valor' | 'coste' | 'coste_unitario';

/**
 * Nombres de columna por campo, ya normalizados (minúsculas, sin tildes ni signos).
 * Español e inglés, que es como exportan los bancos y brokers que trabajan en España.
 */
export const COLUMNAS: Record<Campo, string[]> = {
  fecha: ['fecha', 'fecha operacion', 'fecha de operacion', 'f operacion', 'f ejecucion', 'f contratacion', 'f liquidacion', 'f orden', 'fecha ejecucion', 'fecha de ejecucion', 'fecha contratacion',
    'fecha de contratacion', 'fecha orden', 'fecha liquidacion', 'fecha valor', 'date', 'trade date', 'transaction date', 'execution date',
    'booking date', 'settlement date', 'value date', 'operation date'],
  tipo: ['tipo', 'tipo de operacion', 'tipo operacion', 'operacion', 'concepto', 'clase de operacion', 'tipo de movimiento', 'movimiento',
    'type', 'transaction type', 'operation', 'activity', 'action', 'transaction', 'operation type'],
  isin: ['isin', 'codigo isin', 'cod isin', 'isin code', 'codigo'],
  ticker: ['ticker', 'simbolo', 'symbol'],
  producto: ['producto', 'nombre', 'descripcion', 'instrumento', 'nombre del producto', 'valor', 'fondo', 'activo', 'nombre del valor',
    'denominacion', 'nombre del fondo', 'product', 'security', 'instrument', 'name', 'description', 'asset', 'security name', 'fund', 'product name'],
  participaciones: ['participaciones', 'titulos', 'unidades', 'cantidad', 'n titulos', 'numero de titulos', 'num titulos', 'acciones',
    'n participaciones', 'numero de participaciones', 'quantity', 'units', 'shares', 'qty', 'number of shares'],
  precio: ['precio', 'valor liquidativo', 'precio unitario', 'cotizacion', 'precio ejecucion', 'precio de ejecucion', 'vl',
    'precio neto', 'price', 'unit price', 'nav', 'execution price', 'trade price', 'precio actual', 'ultimo precio', 'last price',
    'current price', 'precio de mercado', 'market price', 'cotizacion actual'],
  divisa: ['divisa', 'moneda', 'divisa operacion', 'currency', 'ccy'],
  importe: ['importe', 'importe bruto', 'importe operacion', 'importe neto', 'efectivo', 'efectivo bruto', 'importe total', 'total',
    'amount', 'gross amount', 'net amount', 'value', 'consideration', 'total amount'],
  cargo: ['cargo', 'cargos', 'debe', 'debito', 'debit', 'money out', 'paid out'],
  abono: ['abono', 'abonos', 'haber', 'credito', 'credit', 'money in', 'paid in'],
  importe_eur: ['importe eur', 'importe en euros', 'importe en eur', 'contravalor', 'contravalor eur', 'contravalor en euros', 'importe euros',
    'amount eur', 'amount in eur', 'eur amount', 'value eur', 'amount in base currency', 'base currency amount'],
  tipo_cambio: ['tipo de cambio', 'cambio', 'tc', 'fx', 'fx rate', 'exchange rate', 'cambio divisa'],
  comision: ['comision', 'comisiones', 'gastos', 'corretaje', 'comisiones y gastos', 'fee', 'fees', 'commission', 'commissions', 'charges'],
  retencion: ['retencion irpf', 'retencion', 'retenciones', 'retencion fiscal', 'withholding', 'withholding tax', 'tax withheld'],
  valor: ['valor de mercado', 'valoracion', 'valor efectivo', 'valor actual', 'importe valorado', 'saldo valorado', 'valor de la posicion',
    'valor en euros', 'market value', 'current value', 'position value', 'valuation', 'mkt value'],
  coste: ['coste', 'coste total', 'coste de adquisicion', 'importe invertido', 'inversion', 'coste fiscal', 'cost basis', 'book cost',
    'book value', 'purchase cost', 'cost', 'total cost', 'invested'],
  coste_unitario: ['precio medio', 'coste medio', 'precio medio de compra', 'precio de compra', 'cambio medio', 'average cost', 'avg cost',
    'average price', 'avg price', 'unit cost', 'purchase price'],
  saldo: ['saldo efectivo', 'saldo', 'saldo de efectivo', 'saldo cuenta', 'balance', 'cash balance', 'running balance'],
};

/** Columnas que se reconocen pero no se usan (para no confundirlas con otro campo). */
const IGNORADAS = ['movimiento efectivo', 'fecha valor'];

export const normalizarCabecera = (s: string) => normalizar(s).replace(/[()[\]{}.:,;€$%#º°*/\\_-]+/g, ' ').replace(/\s+/g, ' ').trim();

export interface Mapeo {
  /** Fila de la cabecera (desde 1). */
  fila: number;
  /** campo → columna. */
  columnas: Partial<Record<Campo, number>>;
  /** columna → nombre tal cual en el fichero. */
  nombres: Map<number, string>;
  /** Columnas con nombre que no se han reconocido. */
  sinReconocer: string[];
  /** Huella de la cabecera: identifica el formato de un banco para reutilizar su mapeo. */
  huella: string;
  idioma: 'es' | 'en';
}

const texto = (v: Valor) => (v === null ? '' : v instanceof Date ? (Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10)) : String(v).trim());

/** Encaja un nombre de columna con un campo: 2 si es exacto, 1 si contiene el alias como palabras. */
function encaje(n: string): [Campo, number][] {
  if (IGNORADAS.includes(n)) return [];
  const r: [Campo, number][] = [];
  for (const [campo, alias] of Object.entries(COLUMNAS) as [Campo, string[]][]) {
    if (alias.includes(n)) r.push([campo, 3]);
    else {
      const mejor = alias.filter((a) => a.length >= 4 && new RegExp(`(^| )${a}( |$)`).test(n)).sort((a, b) => b.length - a.length)[0];
      if (mejor) r.push([campo, 1 + mejor.length / 100]);
    }
  }
  return r;
}

const INGLES = new Set(['date', 'type', 'quantity', 'price', 'amount', 'currency', 'fees', 'balance', 'units', 'shares', 'description', 'name', 'security', 'product', 'trade date', 'transaction type']);

/** Huella de una fila de cabecera: sus textos normalizados. Identifica el formato de un banco. */
export const huellaDeFila = (celdas: Map<number, Celda>) =>
  [...celdas.entries()].sort((a, b) => a[0] - b[0]).filter(([, c]) => typeof c.valor === 'string').map(([, c]) => normalizarCabecera(String(c.valor))).join('|');

/**
 * Mapeo dado desde fuera (un formato guardado o propuesto por un modelo): la fila de la cabecera y, por campo,
 * el nombre de la columna tal cual. Las columnas que no existan en el fichero se ignoran.
 */
export function mapeoDeFila(hoja: Hoja, fila: number, columnas: Partial<Record<Campo, string>>): Mapeo | null {
  const celdas = hoja.filas.get(fila);
  if (!celdas) return null;
  const nombres = new Map<number, string>();
  for (const [col, c] of celdas) if (typeof c.valor === 'string') nombres.set(col, texto(c.valor));
  const porNombre = new Map([...nombres].map(([c, n]) => [normalizarCabecera(n), c]));
  const cols: Partial<Record<Campo, number>> = {};
  for (const [campo, nombre] of Object.entries(columnas) as [Campo, string | undefined][]) {
    const c = nombre ? porNombre.get(normalizarCabecera(nombre)) : undefined;
    if (c !== undefined) cols[campo] = c;
  }
  const usadas = new Set(Object.values(cols));
  return {
    fila, columnas: cols, nombres, huella: huellaDeFila(celdas), idioma: 'es',
    sinReconocer: [...nombres].filter(([c]) => !usadas.has(c)).map(([, n]) => n),
  };
}

/** Busca la cabecera en las primeras 40 filas: la que reconoce más campos (mínimo tres). */
export function buscarMapeo(hoja: Hoja): Mapeo | null {
  let mejor: { fila: number; puntos: number; columnas: Partial<Record<Campo, number>>; nombres: Map<number, string> } | null = null;
  for (const [f, celdas] of hoja.filas) {
    if (f > 40) break;
    const nombres = new Map<number, string>();
    const candidatos: { col: number; campo: Campo; peso: number }[] = [];
    for (const [col, c] of celdas) {
      if (typeof c.valor !== 'string') continue;
      const t = texto(c.valor);
      nombres.set(col, t);
      for (const [campo, peso] of encaje(normalizarCabecera(t))) candidatos.push({ col, campo, peso });
    }
    // Asignación voraz: primero los encajes más claros; cada campo y cada columna, una vez.
    candidatos.sort((a, b) => b.peso - a.peso || a.col - b.col);
    const columnas: Partial<Record<Campo, number>> = {};
    const usadas = new Set<number>();
    let puntos = 0;
    for (const c of candidatos) {
      if (columnas[c.campo] !== undefined || usadas.has(c.col)) continue;
      columnas[c.campo] = c.col;
      usadas.add(c.col);
      puntos += c.peso;
    }
    if (Object.keys(columnas).length >= 3 && (!mejor || puntos > mejor.puntos)) mejor = { fila: f, puntos, columnas, nombres };
  }
  if (!mejor) return null;
  const usadas = new Set(Object.values(mejor.columnas));
  const normalizados = [...mejor.nombres.values()].map(normalizarCabecera);
  const huella = huellaDeFila(hoja.filas.get(mejor.fila)!);
  return {
    fila: mejor.fila,
    columnas: mejor.columnas,
    nombres: mejor.nombres,
    sinReconocer: [...mejor.nombres].filter(([c, n]) => !usadas.has(c) && !IGNORADAS.includes(normalizarCabecera(n))).map(([, n]) => n),
    huella,
    idioma: normalizados.filter((n) => INGLES.has(n)).length >= 2 ? 'en' : 'es',
  };
}

// ── Valores ────────────────────────────────────────────────────────────

export type OrdenFecha = 'dmy' | 'mdy';

const MESES: Record<string, number> = {
  ene: 1, enero: 1, jan: 1, january: 1, feb: 2, febrero: 2, february: 2, mar: 3, marzo: 3, march: 3, abr: 4, abril: 4, apr: 4, april: 4,
  may: 5, mayo: 5, jun: 6, junio: 6, june: 6, jul: 7, julio: 7, july: 7, ago: 8, agosto: 8, aug: 8, august: 8,
  sep: 9, sept: 9, septiembre: 9, september: 9, oct: 10, octubre: 10, october: 10, nov: 11, noviembre: 11, november: 11,
  dic: 12, diciembre: 12, dec: 12, december: 12,
};

/** Mira todas las fechas "xx/xx/aaaa" de la columna: si alguna tiene el primer número > 12, es día/mes; si es el segundo, mes/día. */
export function detectarOrdenFecha(valores: Valor[], idioma: 'es' | 'en'): { orden: OrdenFecha; seguro: boolean } {
  let dmy = false;
  let mdy = false;
  for (const v of valores) {
    if (typeof v !== 'string') continue;
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(v.trim());
    if (!m) continue;
    if (Number(m[1]) > 12) dmy = true;
    if (Number(m[2]) > 12) mdy = true;
  }
  if (dmy && !mdy) return { orden: 'dmy', seguro: true };
  if (mdy && !dmy) return { orden: 'mdy', seguro: true };
  // Sin pistas: día/mes en español; en inglés tampoco se puede saber, y se avisa.
  return { orden: 'dmy', seguro: idioma === 'es' || !valores.some((v) => typeof v === 'string' && /^\d{1,2}[/.-]\d{1,2}/.test(v)) };
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Solo acepta días que existen (rechaza 31/13 o 30/02). */
function fechaReal(a: number, m: number, d: number): string | null {
  if (a < 100) a += 2000;
  const s = `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const f = new Date(`${s}T00:00:00Z`);
  return !isNaN(f.getTime()) && iso(f) === s ? s : null;
}

/** Fechas como Date de Excel, número de serie, "dd/mm/aaaa", "aaaa-mm-dd", "18-nov-2025" o "18 noviembre 2025". */
export function leerFecha(v: Valor, orden: OrdenFecha = 'dmy'): string | null {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : iso(v);
  if (typeof v === 'number' && v > 20000 && v < 80000) return iso(new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000));
  if (typeof v !== 'string') return null;
  const s = normalizar(v);
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return fechaReal(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:\s|$)/.exec(s);
  if (m) return orden === 'dmy' ? fechaReal(+m[3]!, +m[2]!, +m[1]!) : fechaReal(+m[3]!, +m[1]!, +m[2]!);
  m = /^(\d{1,2})[\s/.-]+(?:de\s+)?([a-z]+)[\s/.-]+(?:de\s+)?(\d{2,4})$/.exec(s);
  if (m && MESES[m[2]!]) return fechaReal(+m[3]!, MESES[m[2]!]!, +m[1]!);
  m = /^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (m && MESES[m[1]!]) return fechaReal(+m[3]!, MESES[m[1]!]!, +m[2]!);
  return null;
}

export type Decimales = ',' | '.';

/**
 * Un número con un solo tipo de separador: "1,5" o "88,288137" lo usan como decimal; "1,234,567" como miles;
 * "0,123" como decimal; "1,234" (tres cifras detrás, una vez) puede ser cualquiera y no vota.
 */
function votar(s: string, sep: string, decimal: () => void, miles: () => void) {
  const veces = s.split(sep).length - 1;
  const tras = s.length - s.lastIndexOf(sep) - 1;
  if (veces > 1) miles();
  else if (tras !== 3 || new RegExp(`^-?0\\${sep}`).test(s)) decimal();
}

/** Qué separa los decimales en una columna de números escritos como texto. */
export function detectarDecimales(valores: Valor[]): Decimales | null {
  let coma = 0;
  let punto = 0;
  for (const v of valores) {
    if (typeof v !== 'string') continue;
    const s = v.replace(/[^\d.,-]/g, '');
    const ultComa = s.lastIndexOf(',');
    const ultPunto = s.lastIndexOf('.');
    if (ultComa >= 0 && ultPunto >= 0) ultComa > ultPunto ? coma++ : punto++;
    else if (ultComa >= 0) votar(s, ',', () => coma++, () => punto++);
    else if (ultPunto >= 0) votar(s, '.', () => punto++, () => coma++);
  }
  if (coma === punto) return null;
  return coma > punto ? ',' : '.';
}

/** Número de una celda con el separador decimal de su columna ("1.234,56 €", "(1,234.56)", "-12,5"). */
export function leerNumero(v: Valor, decimales: Decimales = ','): Decimal | null {
  if (v === null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? D(v) : null;
  if (typeof v !== 'string') return null;
  let s = v.trim();
  // Contabilidad: (123,45) es negativo. También "123,45-".
  let negativo = false;
  if (/^\(.*\)$/.test(s)) {
    negativo = true;
    s = s.slice(1, -1);
  }
  if (/-$/.test(s)) {
    negativo = true;
    s = s.slice(0, -1);
  }
  s = s.replace(/[^\d.,+-]/g, '');
  const miles = decimales === ',' ? '.' : ',';
  s = s.split(miles).join('');
  if (decimales === ',') s = s.replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
  const n = D(s);
  return negativo ? n.neg() : n;
}

export const textoDe = (c: Celda | undefined) => (c ? texto(c.valor) : '');

// ── Tipos de movimiento ────────────────────────────────────────────────

/** Nombres exactos (normalizados) de cada tipo, en español e inglés. */
const TIPOS: Record<string, TipoMovimiento> = {
  'ingreso': 'Ingreso', 'aportacion': 'Ingreso', 'deposito': 'Ingreso', 'ingreso efectivo': 'Ingreso', 'transferencia recibida': 'Ingreso',
  'deposit': 'Ingreso', 'cash deposit': 'Ingreso', 'contribution': 'Ingreso', 'cash in': 'Ingreso',
  'retirada': 'Retirada', 'reintegro': 'Retirada', 'transferencia emitida': 'Retirada', 'retirada efectivo': 'Retirada',
  'withdrawal': 'Retirada', 'cash withdrawal': 'Retirada', 'cash out': 'Retirada',
  'compra': 'Compra', 'suscripcion': 'Compra', 'compra de valores': 'Compra', 'compra rv': 'Compra',
  'buy': 'Compra', 'purchase': 'Compra', 'subscription': 'Compra', 'bought': 'Compra', 'buy order': 'Compra',
  'venta': 'Venta', 'reembolso': 'Venta', 'venta de valores': 'Venta', 'venta rv': 'Venta',
  'sell': 'Venta', 'sale': 'Venta', 'redemption': 'Venta', 'sold': 'Venta', 'sell order': 'Venta',
  'traspaso salida': 'Traspaso salida', 'traspaso de salida': 'Traspaso salida', 'traspaso origen': 'Traspaso salida',
  'reembolso por traspaso': 'Traspaso salida', 'switch out': 'Traspaso salida', 'fund switch out': 'Traspaso salida',
  'traspaso entrada': 'Traspaso entrada', 'traspaso de entrada': 'Traspaso entrada', 'traspaso destino': 'Traspaso entrada',
  'suscripcion por traspaso': 'Traspaso entrada', 'switch in': 'Traspaso entrada', 'fund switch in': 'Traspaso entrada',
  // Valores que llegan o se van a otra entidad: fiscalmente como un traspaso (no hay venta).
  'transferencia de valores entrada': 'Traspaso entrada', 'entrada de valores': 'Traspaso entrada', 'recepcion de valores': 'Traspaso entrada',
  'transfer in': 'Traspaso entrada', 'securities transfer in': 'Traspaso entrada', 'traspaso externo entrada': 'Traspaso entrada',
  'transferencia de valores salida': 'Traspaso salida', 'salida de valores': 'Traspaso salida', 'entrega de valores': 'Traspaso salida',
  'transfer out': 'Traspaso salida', 'securities transfer out': 'Traspaso salida', 'traspaso externo salida': 'Traspaso salida',
  'dividendo': 'Dividendo', 'dividendos': 'Dividendo', 'pago de dividendo': 'Dividendo', 'cobro de dividendo': 'Dividendo', 'abono dividendo': 'Dividendo',
  'dividend': 'Dividendo', 'dividends': 'Dividendo', 'cash dividend': 'Dividendo', 'dividend payment': 'Dividendo', 'distribution': 'Dividendo',
  'cupon': 'Cupón', 'pago de cupon': 'Cupón', 'cobro de cupon': 'Cupón', 'coupon': 'Cupón', 'coupon payment': 'Cupón', 'bond interest': 'Cupón',
  'interes': 'Interés', 'intereses': 'Interés', 'liquidacion de intereses': 'Interés', 'abono de intereses': 'Interés', 'intereses cuenta': 'Interés',
  'interest': 'Interés', 'credit interest': 'Interés', 'interest payment': 'Interés',
  'comision': 'Comisión', 'comisiones': 'Comisión', 'comision de custodia': 'Comisión', 'comision custodia': 'Comisión', 'comision de administracion': 'Comisión',
  'comision de mantenimiento': 'Comisión', 'comision de gestion': 'Comisión', 'comision de asesoramiento': 'Comisión', 'gastos de custodia': 'Comisión',
  'fee': 'Comisión', 'fees': 'Comisión', 'custody fee': 'Comisión', 'safekeeping fee': 'Comisión', 'management fee': 'Comisión', 'advisory fee': 'Comisión',
  'desdoblamiento': 'Desdoblamiento', 'split': 'Desdoblamiento', 'stock split': 'Desdoblamiento', 'ampliacion liberada': 'Desdoblamiento',
  'ampliacion de capital liberada': 'Desdoblamiento', 'bonus shares': 'Desdoblamiento', 'bonus issue': 'Desdoblamiento',
};

/** El tipo de un texto libre: primero exacto; si no, por palabras clave ("Suscripción fondo X" → Compra). */
export function tipoDe(t: string): TipoMovimiento | null {
  const n = normalizarCabecera(t);
  if (TIPOS[n]) return TIPOS[n];
  const tiene = (re: RegExp) => re.test(n);
  if (tiene(/\b(traspaso|switch|transferencia de valores|securities transfer)\b/)) {
    if (tiene(/\b(salida|origen|out|reembolso|saliente|emitido)\b/)) return 'Traspaso salida';
    if (tiene(/\b(entrada|destino|in|suscripcion|entrante|recibido)\b/)) return 'Traspaso entrada';
    return null;
  }
  if (tiene(/\b(desdoblamiento|split|liberada|bonus)\b/)) return 'Desdoblamiento';
  if (tiene(/\b(dividendo|dividendos|dividend|dividends)\b/)) return 'Dividendo';
  if (tiene(/\b(cupon|coupon)\b/)) return 'Cupón';
  if (tiene(/\b(interes|intereses|interest)\b/)) return 'Interés';
  // Antes que compra o venta: "Comisión de compra" es una comisión, no una compra.
  if (tiene(/\b(comision|comisiones|custodia|fee|fees)\b/)) return 'Comisión';
  if (tiene(/\b(compra|suscripcion|buy|purchase|subscription)\b/)) return 'Compra';
  if (tiene(/\b(venta|reembolso|sell|sale|redemption)\b/)) return 'Venta';
  if (tiene(/\b(ingreso|aportacion|deposito|deposit|contribution)\b/)) return 'Ingreso';
  if (tiene(/\b(retirada|reintegro|withdrawal)\b/)) return 'Retirada';
  return null;
}

const ISIN_EN_TEXTO = /\b([A-Z]{2}[A-Z0-9]{9}\d)\b/;
/** Muchos bancos ponen el ISIN dentro del nombre: "Vanguard U.S. 500 (IE0032620787)". */
export const isinEnTexto = (t: string) => ISIN_EN_TEXTO.exec(t.toUpperCase())?.[1] ?? null;
