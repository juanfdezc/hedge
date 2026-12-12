import Decimal from 'decimal.js';
import { TRAMOS_AHORRO } from '../motor';
import type { Cifra } from '../herramientas';

export type Unidad = 'EUR' | '%' | 'pp' | null;

export interface NumeroEnTexto {
  /** Tal como aparece en el texto, con su unidad. */
  texto: string;
  valor: Decimal;
  unidad: Unidad;
  /** Decimales escritos: fija la tolerancia de redondeo. */
  decimales: number;
}

export type Origen =
  | { tipo: 'cifra'; id: string }
  | { tipo: 'dato'; herramienta: string }
  | { tipo: 'usuario' }
  | { tipo: 'gestor' }
  | { tipo: 'norma'; texto: string };

export interface Comprobacion extends NumeroEnTexto {
  origen: Origen | null;
}

export interface Auditoria {
  ok: boolean;
  numeros: Comprobacion[];
  huerfanos: Comprobacion[];
}

/** Lo que el agente vio en este turno: cifras registradas y datos crudos de las herramientas, y lo que escribió el cliente. */
export interface Evidencias {
  cifras: Cifra[];
  datos: { herramienta: string; datos: unknown }[];
  usuario: string[];
  /** Lo que ha escrito su gestor (Faro puede repetirlo diciendo que lo dice el gestor). */
  gestor?: string[];
}

/** Constantes de la ley que el agente puede citar sin herramienta: tipos y tramos del ahorro, retención. */
const NORMA: { valor: Decimal; unidad: Unidad; texto: string }[] = [
  ...TRAMOS_AHORRO.map((t) => ({ valor: new Decimal(t.tipo).mul(100), unidad: '%' as const, texto: 'escala del ahorro (LIRPF arts. 66 y 76)' })),
  ...TRAMOS_AHORRO.filter((t) => t.hasta !== null).map((t) => ({ valor: new Decimal(t.hasta!), unidad: 'EUR' as const, texto: 'tramo de la escala del ahorro' })),
  { valor: new Decimal(19), unidad: '%', texto: 'retención de fondos (RIRPF art. 90)' },
];

const MESES = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sep|sept|oct|nov|dic';

/** Lo que tiene dígitos pero no es una cifra: fechas, artículos, páginas, filas, plazos de la ley, ISIN. */
const NO_CIFRAS: RegExp[] = [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g,
  new RegExp(`\\b\\d{1,2}(?:\\s+de)?\\s+(?:${MESES})\\.?(?:\\s+(?:de\\s+)?\\d{4})?\\b`, 'giu'),
  new RegExp(`\\b(?:${MESES})\\.?\\s+(?:de\\s+)?\\d{4}\\b`, 'giu'),
  /\b(?:arts?|artículos?|art[ií]culo|LIRPF|RIRPF|LIS|DGT|V)\.?\s*[\d.]+[a-z]?(?:\s*(?:,|y|e)\s*[\d.]+[a-z]?)*(?:\.[a-z]\b)?/giu,
  /\b(?:p|pp|pág|págs|página|páginas|fila|filas|hoja)\.?\s*\d+(?:\s*(?:-|–|,|y|a)\s*\d+)*/giu,
  /\b\d+\s+(?:meses|mes|años|año|días|día|semanas|semana)\b/giu,
  /\b[A-Z]{2}[A-Z0-9]{9}\d\b/g,
  /\bLey\s+\d+\/\d{4}\b/giu,
  /^\s*\d+[.)]\s/gmu,
];

const NUMERO = /(?<![\p{L}\d.,])([-−+]?)(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+\.\d{1,2}(?!\d)|\d+(?:,\d+)?)(?![\p{L}\d])(?:\s*(€|euros?|EUR|%|por\s+ciento|pp|puntos(?:\s+porcentuales)?))?/gu;

function aDecimal(s: string): { valor: Decimal; decimales: number } {
  // 28.910,04 (español) · 28910,04 · 1.016 (miles) · 28910.04 (punto decimal, solo con 1-2 decimales)
  if (/^\d+\.\d{1,2}$/.test(s)) return { valor: new Decimal(s), decimales: s.split('.')[1]!.length };
  const limpio = s.replace(/\./g, '').replace(',', '.');
  return { valor: new Decimal(limpio), decimales: limpio.includes('.') ? limpio.split('.')[1]!.length : 0 };
}

const unidadDe = (u: string | undefined): Unidad => {
  if (!u) return null;
  if (/^(€|euros?|EUR)$/i.test(u)) return 'EUR';
  if (/^(%|por\s+ciento)$/i.test(u)) return '%';
  return 'pp';
};

/** Números del texto con su unidad, quitando antes fechas, artículos, páginas y años sueltos. */
export function extraerNumeros(texto: string): NumeroEnTexto[] {
  let t = texto;
  for (const re of NO_CIFRAS) t = t.replace(re, (m) => ' '.repeat(m.length));
  const out: NumeroEnTexto[] = [];
  for (const m of t.matchAll(NUMERO)) {
    const [entero, signo, num, u] = m;
    const unidad = unidadDe(u);
    const { valor, decimales } = aDecimal(num!);
    // Un año suelto (2026) no es una cifra.
    if (!unidad && decimales === 0 && /^\d{4}$/.test(num!) && valor.gte(1990) && valor.lte(2100)) continue;
    out.push({ texto: entero!.trim(), valor: signo === '-' || signo === '−' ? valor.neg() : valor, unidad, decimales });
  }
  return out;
}

const numeroDe = (v: unknown): Decimal | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return new Decimal(v);
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return new Decimal(v.trim());
  return null;
};

/** Números que aparecen en los datos de una herramienta, incluidos los de los nombres (S&P 500, Euro Stoxx 50). */
function numerosDeDatos(datos: unknown, acc: Decimal[] = []): Decimal[] {
  if (Array.isArray(datos)) for (const x of datos) numerosDeDatos(x, acc);
  else if (datos && typeof datos === 'object') for (const x of Object.values(datos)) numerosDeDatos(x, acc);
  else {
    const n = numeroDe(datos);
    if (n) acc.push(n);
    else if (typeof datos === 'string') {
      for (const m of datos.matchAll(/\d+(?:[.,]\d+)?/g)) acc.push(new Decimal(m[0].replace(',', '.')));
      // Y en formato español (2.500, 1.016,04), por si es un texto escrito por una persona.
      for (const m of extraerNumeros(datos)) acc.push(m.valor.abs());
    }
  }
  return acc;
}

/** El número del texto representa este valor, con el redondeo que se ve en el texto (y sin importar el signo). */
function encaja(n: NumeroEnTexto, v: Decimal): boolean {
  const tol = new Decimal(10).pow(-n.decimales).div(2).add(n.unidad === 'EUR' ? '0.005' : '0.0001');
  return n.valor.abs().sub(v.abs()).abs().lte(tol);
}

const unidadCompatible = (texto: Unidad, cifra: Cifra['unidad']) =>
  texto === null || (texto === 'EUR' && cifra === 'EUR') || (texto === '%' && cifra === '%') || (texto === 'pp' && (cifra === 'pp' || cifra === '%'));

/**
 * Cruza cada número del texto con lo que dieron las herramientas en el turno.
 * Un número sin origen es una cifra inventada: la respuesta no se envía así.
 */
export function auditar(texto: string, ev: Evidencias): Auditoria {
  const datos = ev.datos.map((d) => ({ herramienta: d.herramienta, numeros: numerosDeDatos(d.datos) }));
  const usuario = ev.usuario.flatMap(extraerNumeros);
  const gestor = (ev.gestor ?? []).flatMap(extraerNumeros);
  const numeros = extraerNumeros(texto).map((n): Comprobacion => {
    const cifra = ev.cifras.find((c) => unidadCompatible(n.unidad, c.unidad) && encaja(n, new Decimal(c.valor)));
    if (cifra) return { ...n, origen: { tipo: 'cifra', id: cifra.id } };
    const norma = NORMA.find((x) => (n.unidad === null || n.unidad === x.unidad) && n.valor.abs().eq(x.valor));
    if (norma) return { ...n, origen: { tipo: 'norma', texto: norma.texto } };
    if (usuario.some((u) => encaja(n, u.valor))) return { ...n, origen: { tipo: 'usuario' } };
    if (gestor.some((u) => encaja(n, u.valor))) return { ...n, origen: { tipo: 'gestor' } };
    // Los datos crudos (filas del extracto, nombres de producto) solo valen para números sin unidad o en euros.
    if (n.unidad !== '%' && n.unidad !== 'pp') {
      const d = datos.find((x) => x.numeros.some((v) => encaja(n, v)));
      if (d) return { ...n, origen: { tipo: 'dato', herramienta: d.herramienta } };
    }
    // Recuentos pequeños sin unidad ("tus 3 carteras", "5 productos").
    if (n.unidad === null && n.decimales === 0 && n.valor.abs().lte(12)) return { ...n, origen: { tipo: 'dato', herramienta: 'recuento' } };
    return { ...n, origen: null };
  });
  const huerfanos = numeros.filter((n) => n.origen === null);
  return { ok: huerfanos.length === 0, numeros, huerfanos };
}

/** Mensaje para que el modelo reescriba sin las cifras huérfanas. */
export const avisoAuditor = (a: Auditoria) =>
  `AUDITOR DE CIFRAS: tu borrador no se ha enviado al cliente. Estas cifras no salen de ninguna herramienta de este turno: ${a.huerfanos.map((h) => `"${h.texto}"`).join(', ')}. ` +
  'Reescribe la respuesta completa: o llamas a la herramienta que las calcula, o las quitas. No estimes ni redondees por tu cuenta.';
