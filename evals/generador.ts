/**
 * Clientes inventados al azar (con semilla: la misma semilla da siempre el mismo cliente) y bancos inventados con
 * formatos que Faro no ha visto nunca. Sirven para comprobar que Faro lee bien un extracto nuevo: aquí se sabe la
 * verdad de antemano, movimiento a movimiento, y se compara con lo que lee.
 */
import Decimal from 'decimal.js';
import type { Producto } from '../src/motor';
import { bytesDeLibro, efectivo, libro, type Mov, saldos, type Titular } from './bancos';

/** Generador pseudoaleatorio con semilla (mulberry32). */
export function azar(semilla: number) {
  let s = semilla >>> 0;
  const r = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const entre = (a: number, b: number) => a + r() * (b - a);
  const entero = (a: number, b: number) => Math.floor(entre(a, b + 1));
  const uno = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const mezclar = <T>(xs: readonly T[]): T[] => {
    const c = [...xs];
    for (let i = c.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [c[i], c[j]] = [c[j]!, c[i]!];
    }
    return c;
  };
  return { r, entre, entero, uno, mezclar, si: (p: number) => r() < p };
}
export type Azar = ReturnType<typeof azar>;

/** Dígito de control de un ISIN (Luhn sobre las letras convertidas a números). */
export function isinCon(cuerpo: string): string {
  const digitos = [...cuerpo.toUpperCase()].map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55))).join('');
  let suma = 0;
  for (let i = 0; i < digitos.length; i++) {
    let n = Number(digitos[digitos.length - 1 - i]);
    if (i % 2 === 0) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    suma += n;
  }
  return cuerpo + ((10 - (suma % 10)) % 10);
}

/** Productos que no están en el catálogo de Faro: llegan con un cliente nuevo y Faro no los conoce. */
const NUEVOS: { cuerpo: string; nombre: string; tipo: 'fondo' | 'etf'; clase: string }[] = [
  { cuerpo: 'LU166843004', nombre: 'Amundi MSCI Emerging Markets UCITS ETF', tipo: 'etf', clase: 'renta_variable' },
  { cuerpo: 'IE00B3F81R3', nombre: 'iShares Core Euro Corporate Bond UCITS ETF', tipo: 'etf', clase: 'renta_fija' },
  { cuerpo: 'LU093399297', nombre: 'Robeco Global Consumer Trends D EUR', tipo: 'fondo', clase: 'renta_variable' },
  { cuerpo: 'LU003425410', nombre: 'DWS Floating Rate Notes LC', tipo: 'fondo', clase: 'renta_fija' },
  { cuerpo: 'LU127962599', nombre: 'Pictet Robotics P EUR', tipo: 'fondo', clase: 'renta_variable' },
  { cuerpo: 'ES011484103', nombre: 'Bestinver Internacional FI', tipo: 'fondo', clase: 'renta_variable' },
  { cuerpo: 'ES017598100', nombre: 'Cobas Selección FI', tipo: 'fondo', clase: 'renta_variable' },
  { cuerpo: 'FR001014972', nombre: 'Groupama Trésorerie IC', tipo: 'fondo', clase: 'liquidez' },
];

const NOMBRES = ['Ana G.', 'Carlos R.', 'Elena M.', 'Javier P.', 'Marta S.', 'Diego L.', 'Sofía T.', 'Pablo V.', 'Irene C.', 'Hugo B.'];
const PERFILES = ['Conservador', 'Moderado', 'Equilibrado', 'Dinámico', 'Agresivo'];
const SERVICIOS = ['Asesoramiento', 'Gestión discrecional', 'No asesorada'];

export interface ClienteInventado {
  semilla: number;
  titular: Titular;
  movimientos: Mov[];
  /** Catálogo de Faro más los productos nuevos de este cliente (para valorar la verdad, no para leer). */
  productos: Record<string, Producto>;
}

const r2 = (x: Decimal) => x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const dia = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * Un cliente con una historia coherente: aportaciones, compras, ventas, traspasos entre fondos y retiradas, sin vender
 * nunca más de lo que tiene ni gastar más efectivo del que hay. Los importes cuadran con participaciones × precio.
 */
export function clienteInventado(semilla: number, catalogo: Record<string, Producto>): ClienteInventado {
  const z = azar(semilla);
  const productos: Record<string, Producto> = { ...catalogo };
  for (const n of z.mezclar(NUEVOS).slice(0, z.entero(1, 4))) {
    productos[isinCon(n.cuerpo)] = { nombre: n.nombre, tipo: n.tipo, cotiza: n.tipo === 'etf', clase: n.clase } as Producto;
  }
  const universo = z.mezclar(Object.keys(productos)).slice(0, z.entero(3, Math.min(8, Object.keys(productos).length)));
  const esFondo = (isin: string) => productos[isin]!.tipo === 'fondo';
  const precio = new Map(universo.map((i) => [i, new Decimal(z.entre(8, 400).toFixed(4))]));
  const mover = () => {
    for (const [i, p] of precio) precio.set(i, Decimal.max(new Decimal('1'), p.mul(1 + (z.r() - 0.48) * 0.06)).toDecimalPlaces(4));
  };

  const movs: Mov[] = [];
  let t = Date.UTC(z.entero(2023, 2025), z.entero(0, 5), z.entero(1, 28));
  const hasta = Date.UTC(2026, 10, 30);
  let caja = new Decimal(0);
  const cartera = new Map<string, { unidades: Decimal; coste: Decimal }>();
  const anadir = (m: Omit<Mov, 'fila' | 'comision' | 'retencion'> & Partial<Pick<Mov, 'comision' | 'retencion'>>) =>
    movs.push({ fila: movs.length + 1, comision: '0', retencion: '0', ...m });

  const inicial = new Decimal(z.entero(10, 150) * 1000 + (z.si(0.3) ? z.entero(1, 99999) / 100 : 0));
  anadir({ fecha: dia(t), tipo: 'Ingreso', isin: null, producto: 'Aportación inicial', participaciones: null, precio: null, importe: inicial.toFixed(2) });
  caja = caja.add(inicial);

  const objetivo = z.entero(20, 70);
  while (movs.length < objetivo) {
    t += z.entero(1, 20) * 86_400_000;
    if (t > hasta) break;
    mover();
    const fecha = dia(t);
    const tenidos = [...cartera.entries()].filter(([, p]) => p.unidades.gt(0)).map(([i]) => i);
    const accion = z.r();
    if (accion < 0.42 || !tenidos.length) {
      // Compra
      const isin = z.uno(universo);
      const p = precio.get(isin)!;
      const gasto = Decimal.min(caja.mul(z.entre(0.08, 0.45)), caja.sub(20));
      if (gasto.lt(100)) continue;
      const unidades = gasto.div(p).toDecimalPlaces(z.si(0.5) ? 6 : 3, Decimal.ROUND_DOWN);
      if (unidades.lte(0)) continue;
      const importe = r2(unidades.mul(p));
      const comision = esFondo(isin) ? new Decimal(0) : Decimal.max(new Decimal('2.5'), r2(importe.mul('0.001')));
      if (importe.add(comision).gt(caja)) continue;
      anadir({ fecha, tipo: 'Compra', isin, producto: productos[isin]!.nombre, participaciones: unidades.toString(), precio: p.toString(), importe: importe.toFixed(2), comision: comision.toFixed(2) });
      caja = caja.sub(importe).sub(comision);
      const pos = cartera.get(isin) ?? { unidades: new Decimal(0), coste: new Decimal(0) };
      cartera.set(isin, { unidades: pos.unidades.add(unidades), coste: pos.coste.add(importe) });
    } else if (accion < 0.6) {
      // Venta, parcial o total
      const isin = z.uno(tenidos);
      const pos = cartera.get(isin)!;
      const p = precio.get(isin)!;
      const unidades = z.si(0.35) ? pos.unidades : pos.unidades.mul(z.entre(0.2, 0.8)).toDecimalPlaces(3, Decimal.ROUND_DOWN);
      if (unidades.lte(0)) continue;
      const importe = r2(unidades.mul(p));
      const coste = pos.coste.mul(unidades).div(pos.unidades);
      const comision = esFondo(isin) ? new Decimal(0) : Decimal.max(new Decimal('2.5'), r2(importe.mul('0.001')));
      const retencion = esFondo(isin) ? r2(Decimal.max(0, importe.sub(coste)).mul('0.19')) : new Decimal(0);
      anadir({ fecha, tipo: 'Venta', isin, producto: productos[isin]!.nombre, participaciones: unidades.toString(), precio: p.toString(), importe: importe.toFixed(2), comision: comision.toFixed(2), retencion: retencion.toFixed(2) });
      caja = caja.add(importe).sub(comision).sub(retencion);
      cartera.set(isin, { unidades: pos.unidades.sub(unidades), coste: pos.coste.sub(coste) });
    } else if (accion < 0.72) {
      // Traspaso entre fondos: sale de uno y entra en otro el mismo día, por el mismo importe.
      const origenes = tenidos.filter(esFondo);
      const destinos = universo.filter(esFondo);
      if (!origenes.length) continue;
      const origen = z.uno(origenes);
      const destino = z.uno(destinos.filter((i) => i !== origen));
      if (!destino) continue;
      const pos = cartera.get(origen)!;
      const unidades = z.si(0.5) ? pos.unidades : pos.unidades.mul(z.entre(0.3, 0.7)).toDecimalPlaces(3, Decimal.ROUND_DOWN);
      if (unidades.lte(0)) continue;
      const importe = r2(unidades.mul(precio.get(origen)!));
      const pd = precio.get(destino)!;
      const entran = importe.div(pd).toDecimalPlaces(6);
      const coste = pos.coste.mul(unidades).div(pos.unidades);
      anadir({ fecha, tipo: 'Traspaso salida', isin: origen, producto: productos[origen]!.nombre, participaciones: unidades.toString(), precio: precio.get(origen)!.toString(), importe: importe.toFixed(2) });
      anadir({ fecha, tipo: 'Traspaso entrada', isin: destino, producto: productos[destino]!.nombre, participaciones: entran.toString(), precio: pd.toString(), importe: importe.toFixed(2) });
      cartera.set(origen, { unidades: pos.unidades.sub(unidades), coste: pos.coste.sub(coste) });
      const dst = cartera.get(destino) ?? { unidades: new Decimal(0), coste: new Decimal(0) };
      cartera.set(destino, { unidades: dst.unidades.add(entran), coste: dst.coste.add(coste) });
    } else if (accion < 0.9) {
      const importe = new Decimal(z.entero(5, 200) * 100);
      anadir({ fecha, tipo: 'Ingreso', isin: null, producto: 'Transferencia', participaciones: null, precio: null, importe: importe.toFixed(2) });
      caja = caja.add(importe);
    } else {
      const importe = r2(caja.mul(z.entre(0.1, 0.5)));
      if (importe.lt(50)) continue;
      anadir({ fecha, tipo: 'Retirada', isin: null, producto: 'Transferencia', participaciones: null, precio: null, importe: importe.toFixed(2) });
      caja = caja.sub(importe);
    }
  }
  return {
    semilla,
    titular: { nombre: z.uno(NOMBRES), perfil: z.uno(PERFILES), servicio: z.uno(SERVICIOS) },
    movimientos: movs,
    productos,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Bancos inventados: cada semilla da un formato distinto (cabeceras, orden, fechas, decimales, signos, codificación…).

type Campo = 'fecha' | 'tipo' | 'isin' | 'producto' | 'participaciones' | 'precio' | 'importe' | 'comision' | 'retencion' | 'saldo';

const CABECERAS: Record<Campo, string[]> = {
  fecha: ['Fecha', 'Fecha operación', 'F. ejecución', 'Fecha de contratación', 'Trade date', 'Booking date', 'Execution Date'],
  tipo: ['Tipo', 'Tipo de operación', 'Operación', 'Concepto', 'Clase de operación', 'Transaction type', 'Type', 'Activity'],
  isin: ['ISIN', 'Código ISIN', 'Cod. ISIN', 'ISIN code'],
  producto: ['Producto', 'Nombre', 'Descripción', 'Instrumento', 'Denominación', 'Nombre del fondo', 'Security', 'Instrument', 'Product name'],
  participaciones: ['Participaciones', 'Títulos', 'Unidades', 'Nº participaciones', 'Quantity', 'Units', 'Shares'],
  precio: ['Precio', 'Valor liquidativo', 'Precio unitario', 'Cotización', 'Precio de ejecución', 'Price', 'NAV', 'Unit price'],
  importe: ['Importe', 'Importe bruto', 'Efectivo bruto', 'Importe operación', 'Amount', 'Gross amount', 'Consideration'],
  comision: ['Comisión', 'Comisiones', 'Gastos', 'Corretaje', 'Fees', 'Commission'],
  retencion: ['Retención', 'Retención IRPF', 'Retenciones', 'Withholding tax', 'Tax withheld'],
  saldo: ['Saldo', 'Saldo efectivo', 'Cash balance', 'Balance'],
};

const TIPOS: Record<string, string>[] = [
  { Ingreso: 'Ingreso', Retirada: 'Retirada', Compra: 'Compra', Venta: 'Venta', 'Traspaso salida': 'Traspaso salida', 'Traspaso entrada': 'Traspaso entrada' },
  { Ingreso: 'Aportación', Retirada: 'Reintegro', Compra: 'Suscripción', Venta: 'Reembolso', 'Traspaso salida': 'Reembolso por traspaso', 'Traspaso entrada': 'Suscripción por traspaso' },
  { Ingreso: 'Deposit', Retirada: 'Withdrawal', Compra: 'Buy', Venta: 'Sell', 'Traspaso salida': 'Switch out', 'Traspaso entrada': 'Switch in' },
  { Ingreso: 'Cash deposit', Retirada: 'Cash withdrawal', Compra: 'Purchase', Venta: 'Redemption', 'Traspaso salida': 'Fund switch out', 'Traspaso entrada': 'Fund switch in' },
  { Ingreso: 'INGRESO EFECTIVO', Retirada: 'RETIRADA EFECTIVO', Compra: 'COMPRA DE VALORES', Venta: 'VENTA DE VALORES', 'Traspaso salida': 'TRASPASO DE SALIDA', 'Traspaso entrada': 'TRASPASO DE ENTRADA' },
];

export interface BancoInventado {
  nombre: string;
  xlsx: boolean;
  /** Fechas: d/m/a con separador, a-m-d, m/d/a o fechas de Excel de verdad. */
  fechas: 'dmy/' | 'dmy-' | 'dmy.' | 'iso' | 'mdy/' | 'excel';
  /** Números en CSV: español con miles, español sin miles, inglés con miles o plano con punto. */
  numeros: 'es' | 'es-plano' | 'en' | 'plano';
  /** Cómo se escribe un negativo, si el importe lleva signo. */
  negativo: 'menos' | 'parentesis' | 'final';
  separador: ';' | ',' | '\t';
  codificacion: 'utf8' | 'bom' | 'latin1';
  tipos: Record<string, string>;
  conSigno: boolean;
  conSaldo: boolean;
  isinEnNombre: boolean;
  titulo: string[];
  conPie: boolean;
  orden: Campo[];
  cabeceras: Record<string, string>;
}

const BANCOS = ['Banco del Duero', 'Caja Cantábrica', 'Alto Valor Bank', 'Banca Levante', 'Patrimonia Securities', 'Kestrel Wealth', 'Banco Pirineo', 'Finanzia Online'];

export function bancoInventado(semilla: number): BancoInventado {
  const z = azar(semilla * 7919 + 13);
  const xlsx = z.si(0.4);
  const tipos = z.uno(TIPOS);
  const ingles = tipos.Compra === 'Buy' || tipos.Compra === 'Purchase';
  const fechas = xlsx && z.si(0.5) ? 'excel' : z.uno(ingles ? (['mdy/', 'iso', 'dmy/'] as const) : (['dmy/', 'dmy-', 'dmy.', 'iso'] as const));
  const conSigno = z.si(0.5);
  const conSaldo = z.si(0.5);
  const isinEnNombre = z.si(0.25);
  const campos: Campo[] = ['fecha', 'tipo', ...(isinEnNombre ? [] : (['isin'] as Campo[])), 'producto', 'participaciones', 'precio', 'importe', 'comision', 'retencion', ...(conSaldo ? (['saldo'] as Campo[]) : [])];
  // La fecha suele ir primero; el resto, en cualquier orden.
  const orden: Campo[] = z.si(0.7) ? ['fecha', ...z.mezclar(campos.filter((c) => c !== 'fecha'))] : z.mezclar(campos);
  const cabeceras: Record<string, string> = {};
  for (const c of campos) cabeceras[c] = z.uno(CABECERAS[c].filter((h) => (ingles ? /^[\x20-\x7e]+$/.test(h) : true)));
  const nombre = z.uno(BANCOS);
  return {
    nombre, xlsx, fechas,
    numeros: z.uno(['es', 'es-plano', 'en', 'plano'] as const),
    negativo: z.uno(['menos', 'menos', 'parentesis', 'final'] as const),
    separador: z.uno([';', ';', ',', '\t'] as const),
    codificacion: z.uno(['utf8', 'bom', 'latin1'] as const),
    tipos, conSigno, conSaldo, isinEnNombre,
    titulo: z.si(0.6) ? [`${nombre.toUpperCase()} · ${z.uno(['Extracto de operaciones', 'Movimientos de la cuenta de valores', 'Transaction history'])}`, ...(z.si(0.5) ? ['Generado el 12/12/2026', ''] : [''])] : [],
    conPie: z.si(0.4),
    orden,
    cabeceras,
  };
}

/** Un número con el estilo del banco. */
function numero(b: BancoInventado, x: Decimal, dec: number, negativo = false): string {
  const [ent, frac = ''] = x.abs().toFixed(dec).split('.');
  const miles = (s: string, sep: string) => s.replace(/\B(?=(\d{3})+$)/g, sep);
  const cuerpo = {
    es: `${miles(ent!, '.')}${frac ? `,${frac}` : ''}`,
    'es-plano': `${ent}${frac ? `,${frac}` : ''}`,
    en: `${miles(ent!, ',')}${frac ? `.${frac}` : ''}`,
    plano: `${ent}${frac ? `.${frac}` : ''}`,
  }[b.numeros];
  if (!negativo) return cuerpo;
  return b.negativo === 'parentesis' ? `(${cuerpo})` : b.negativo === 'final' ? `${cuerpo}-` : `-${cuerpo}`;
}

function textoFecha(b: BancoInventado, f: string): string {
  const [a, m, d] = f.split('-');
  switch (b.fechas) {
    case 'dmy-': return `${d}-${m}-${a}`;
    case 'dmy.': return `${d}.${m}.${a}`;
    case 'iso': return f;
    case 'mdy/': return `${m}/${d}/${a}`;
    default: return `${d}/${m}/${a}`;
  }
}

/** Las filas (cabecera incluida) del extracto de un cliente en un banco inventado, como textos o números de Excel. */
function filasDe(b: BancoInventado, movs: Mov[]): (string | number | Date | null)[][] {
  const s = saldos(movs);
  const D = (x: string | null) => new Decimal(x ?? 0);
  const filas: (string | number | Date | null)[][] = [b.orden.map((c) => b.cabeceras[c]!)];
  const num = (x: Decimal, dec: number, neg = false) => (b.xlsx ? (neg ? x.abs().neg() : x).toNumber() : numero(b, x, dec, neg));
  movs.forEach((m, i) => {
    const negativo = b.conSigno && (m.tipo === 'Compra' || m.tipo === 'Retirada');
    const valor: Record<Campo, string | number | Date | null> = {
      fecha: b.fechas === 'excel' ? new Date(`${m.fecha}T00:00:00Z`) : textoFecha(b, m.fecha),
      tipo: b.tipos[m.tipo]!,
      isin: m.isin ?? '',
      producto: m.isin ? (b.isinEnNombre ? `${m.producto} (${m.isin})` : m.producto) : m.tipo === 'Ingreso' || m.tipo === 'Retirada' ? 'Efectivo' : m.producto,
      participaciones: m.participaciones ? num(D(m.participaciones), 6) : null,
      precio: m.precio ? num(D(m.precio), 4) : null,
      importe: num(D(m.importe), 2, negativo),
      comision: num(D(m.comision), 2),
      retencion: num(D(m.retencion), 2),
      saldo: num(s[i]!, 2, s[i]!.isNeg()),
    };
    filas.push(b.orden.map((c) => valor[c]));
  });
  return filas;
}

/** El fichero del extracto: CSV (con la codificación y el separador del banco) o Excel. */
export async function extractoInventado(b: BancoInventado, movs: Mov[]): Promise<{ fichero: string; bytes: Uint8Array }> {
  const filas = filasDe(b, movs);
  const slug = b.nombre.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\W+/g, '-');
  const pie = b.conPie ? [`Total movimientos: ${movs.length}`] : [];
  if (b.xlsx) {
    const wb = libro();
    const ws = wb.addWorksheet(b.tipos.Compra === 'Buy' ? 'Transactions' : 'Movimientos');
    for (const t of b.titulo) ws.addRow(t ? [t] : []);
    for (const f of filas) ws.addRow(f);
    for (const p of pie) ws.addRow([p]);
    return { fichero: `${slug}.xlsx`, bytes: await bytesDeLibro(wb) };
  }
  const q = (v: string | number | Date | null) => {
    const t = v === null ? '' : String(v);
    return t.includes(b.separador) || t.includes('"') ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const lineas = [...b.titulo, ...filas.map((f) => f.map(q).join(b.separador)), ...pie];
  const texto = lineas.join(b.codificacion === 'latin1' ? '\r\n' : '\n') + '\n';
  const bytes = b.codificacion === 'latin1' ? new Uint8Array(Buffer.from(texto, 'latin1')) : new TextEncoder().encode((b.codificacion === 'bom' ? '﻿' : '') + texto);
  return { fichero: `${slug}.csv`, bytes };
}

/** Lo que mueve en efectivo (para los ficheros rotos que tocan el saldo). */
export { efectivo };
