import Decimal from 'decimal.js';
import { D } from '../motor';
import { eur } from '../formato';
import { isinValido, normalizar, servicioDe } from './comun';
import type { InformeCartera, PosicionInforme, SubcarteraInforme } from './informe-pdf';
import type { DocumentoPdf, TrozoPdf } from './pdf';

/**
 * Lee el informe de cartera en PDF de cualquier banco (decisión 94): no busca un formato, lee tablas.
 *
 * Una tabla empieza en su cabecera: una línea (o dos) cuyas celdas se reconocen como columnas, en español, inglés o
 * francés (producto, ISIN, títulos, precio, divisa, valor, peso…). Cada trozo de texto de las filas de abajo va a la
 * columna que tiene encima, por su posición en la página, así un nombre con números («S&P 500») no se confunde con una
 * cifra. Los números se leen con el formato que usa el documento (1.234,56, 1,234.56 o 1 234,56).
 *
 * Y nada se da por bueno sin cuadrar: cada grupo suma su subtotal, cada cartera su total y las carteras el total del
 * informe; en cada fila, los títulos por el precio dan su valor. Si algo no cuadra, dice qué tabla, en qué página y por
 * qué, y el informe no se usa. Si no encuentra una tabla que entienda, lo dice con lo que ha visto, para que se pueda
 * pedir ayuda (`informe-asistido.ts`) o avisar a quien lo sube.
 */

export type TipoColumna =
  | 'nombre' | 'isin' | 'titulos' | 'precio' | 'divisa' | 'importe' | 'importeDivisa' | 'peso'
  | 'coste' | 'plusvalia' | 'rentabilidad' | 'fecha' | 'clase' | 'cambio' | 'otra';

/** Lo que se ha aprendido de una cabecera que el lector no entendía solo (lo propone un modelo y lo comprueba el código). */
export interface CabeceraAprendida {
  /** Las celdas de la cabecera, normalizadas y unidas: así se reconoce la próxima vez. */
  huella: string;
  /** Qué es cada celda, en su orden. */
  tipos: TipoColumna[];
}

export interface OpcionesGeneral {
  aprendidas?: CabeceraAprendida[];
}

/** Una línea que parece la cabecera de una tabla, aunque no se haya entendido: lo que se le enseñaría a un modelo. */
export interface CabeceraCandidata {
  pagina: number;
  celdas: string[];
  /** Unas filas de debajo, celda a celda (los números se quedan: el modelo no los devuelve, solo dice qué es cada columna). */
  filas: string[][];
  huella: string;
}

export interface InformeGeneral extends InformeCartera {
  lector: 'general';
  /** Las cabeceras que no se conocían y se han reconocido por sus cifras: lo aprendido, si el informe cuadra. */
  inferidas: CabeceraAprendida[];
  /** Las cabeceras que no se han entendido, para pedir ayuda. Vacío si se ha leído alguna tabla. */
  candidatas: CabeceraCandidata[];
}

interface Linea {
  y: number;
  alto: number;
  trozos: TrozoPdf[];
}

interface Columna {
  tipo: TipoColumna;
  texto: string;
  x0: number;
  x1: number;
}

interface Tabla {
  pagina: number;
  columnas: Columna[];
  /** Dónde acaba cada columna y empieza la siguiente. */
  cortes: number[];
  divisaDeLaTabla: string | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Líneas y celdas.

function lineasDe(trozos: TrozoPdf[]): Linea[] {
  const lineas: Linea[] = [];
  for (const t of [...trozos].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const l = lineas.find((x) => Math.abs(x.y - t.y) <= Math.max(2, Math.min(x.alto, t.alto) * 0.35));
    if (l) {
      l.trozos.push(t);
      l.alto = Math.max(l.alto, t.alto);
    } else lineas.push({ y: t.y, alto: t.alto, trozos: [t] });
  }
  for (const l of lineas) l.trozos.sort((a, b) => a.x - b.x);
  return lineas.sort((a, b) => b.y - a.y);
}

/** El texto de unos trozos seguidos: con espacio solo si hay hueco. */
function unir(trozos: TrozoPdf[]): string {
  let out = '';
  let fin = -Infinity;
  for (const t of trozos) {
    out += out && t.x - fin > t.alto * 0.12 && !/\s$/.test(out) && !/^\s/.test(t.texto) ? ` ${t.texto}` : t.texto;
    fin = t.x + t.ancho;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Los trozos de una línea en celdas: un hueco de más de un espacio separa dos celdas. */
function celdasDe(trozos: TrozoPdf[]): { texto: string; x0: number; x1: number; trozos: TrozoPdf[] }[] {
  const celdas: { texto: string; x0: number; x1: number; trozos: TrozoPdf[] }[] = [];
  for (const t of trozos) {
    const u = celdas.at(-1);
    if (u && t.x - u.x1 <= t.alto * 0.45) {
      u.trozos.push(t);
      u.x1 = Math.max(u.x1, t.x + t.ancho);
    } else celdas.push({ texto: '', x0: t.x, x1: t.x + t.ancho, trozos: [t] });
  }
  for (const c of celdas) c.texto = unir(c.trozos);
  return celdas;
}

const textoDe = (l: Linea) => unir(l.trozos);

// ---------------------------------------------------------------------------------------------------------------------
// Qué es cada columna.

const sinAcentos = (s: string) => normalizar(s).replace(/\s+/g, ' ').trim();

/** Por orden: lo más específico primero («valor liquidativo» es un precio, no un valor). */
const COLUMNAS: [TipoColumna, RegExp][] = [
  ['isin', /\bisin\b/],
  ['coste', /coste|costo|precio medio|precio de compra|prix de revient|\bpru\b|cost\b|average price|book cost|adquisicion/],
  ['plusvalia', /plusval|minusval|resultado|\bg\/p\b|\bp&l\b|\bp\/l\b|\+\/-|gain|plus-value|plus value|latente|unrealised|unrealized/],
  ['rentabilidad', /rentab|\breturn\b|\bperf|rdto|rendimiento/],
  ['cambio', /tipo de cambio|cambio divisa|\bfx\b|exchange rate|taux de change|\bcambio\b/],
  ['precio', /precio|cotizacion|valor liquidativo|\bliquidativo\b|\bvl\b|\bnav\b|price|\bcours\b|\bprix\b|valeur liquidative|cierre/],
  ['peso', /^%|peso|% ?s\/|% (cartera|total)|weight|poids|\bpct\b|% del/],
  ['divisa', /^(divisa|moneda|currency|ccy|devise|div\.?|mon\.?|cur\.?)$/],
  ['titulos', /titulos|participaciones|cantidad|unidades|nominal|\bacciones\b|n\.? ?de (titulos|acciones|participaciones)|quantity|\bunits\b|shares|\bqty\b|quantite|nombre de parts|\bparts\b|holding$/],
  ['importeDivisa', /\((local|divisa|moneda|devise)\)|en divisa|local currency|in currency|en devise/],
  ['importe', /valoracion|valor de mercado|valor efectivo|efectivo|importe|saldo|valor actual|contravalor|market value|valuation|\bvalue\b|valorisation|montant|valeur|posicion|patrimonio|total/],
  ['fecha', /^fecha|\bdate\b/],
  ['clase', /clase|tipo de activo|asset class|classe|categoria|tipologia|\btipo\b|\btype\b/],
  ['nombre', /producto|descripcion|denominacion|instrumento|activo|fondo|security|description|instrument|holding|libelle|designation|nombre|\bname\b|emisor|titre|^valor$|^valores$/],
];

function tipoDeCelda(texto: string): TipoColumna {
  const t = sinAcentos(texto);
  if (!t) return 'otra';
  for (const [tipo, re] of COLUMNAS) if (re.test(t)) return tipo;
  return 'otra';
}

/** Lo que se reconoce de las celdas de una cabecera, con lo aprendido primero. */
function tiposDeCabecera(textos: string[], aprendidas: CabeceraAprendida[]): TipoColumna[] {
  const huella = huellaDe(textos);
  const aprendida = aprendidas.find((a) => a.huella === huella && a.tipos.length === textos.length);
  if (aprendida) return [...aprendida.tipos];
  const tipos = textos.map(tipoDeCelda);
  // «Valor» suelto: el nombre si no hay otra columna de nombre, y si no, el valor.
  textos.forEach((x, i) => {
    if (/^valor(es)?$/.test(sinAcentos(x)) && tipos.some((t, j) => t === 'nombre' && j !== i)) tipos[i] = 'importe';
  });
  // Dos columnas de valor: la que dice euros es la de euros; si ninguna lo dice y hay divisa, la primera es la de la divisa.
  const importes = tipos.flatMap((t, i) => (t === 'importe' ? [i] : []));
  if (importes.length > 1) {
    const enEuros = importes.find((i) => /\beur\b|€|euros?/i.test(textos[i]!));
    const elegido = enEuros ?? importes.at(-1)!;
    for (const i of importes) if (i !== elegido) tipos[i] = tipos.includes('divisa') && i < elegido ? 'importeDivisa' : 'otra';
  }
  for (const t of ['nombre', 'isin', 'titulos', 'precio', 'divisa', 'peso', 'importeDivisa'] as const) {
    const de = tipos.flatMap((x, i) => (x === t ? [i] : []));
    for (const i of de.slice(1)) tipos[i] = 'otra';
  }
  return tipos;
}

export const huellaDe = (textos: string[]) => textos.map(sinAcentos).join('|');

const NOMBRE_TIPO: Record<TipoColumna, string> = {
  nombre: 'el nombre', isin: 'el ISIN', titulos: 'los títulos', precio: 'el precio', divisa: 'la divisa', importe: 'el valor (suma su total)',
  importeDivisa: 'el valor en su divisa', peso: 'el peso', coste: 'el coste', plusvalia: 'la plusvalía', rentabilidad: 'la rentabilidad',
  fecha: 'la fecha', clase: 'la clase de activo', cambio: 'el tipo de cambio', otra: 'otra cosa',
};

const esCabecera = (tipos: TipoColumna[]) =>
  tipos.includes('importe') && (tipos.includes('nombre') || tipos.includes('isin')) && tipos.filter((t) => t !== 'otra').length >= 3;

// ---------------------------------------------------------------------------------------------------------------------
// Números.

type Decimales = ',' | '.';

/** El separador decimal del documento: el que va delante de dos cifras en la mayoría de sus números. */
function separadorDecimal(doc: DocumentoPdf): Decimales {
  let coma = 0;
  let punto = 0;
  for (const p of doc.paginas) {
    for (const m of p.texto.matchAll(/\d([.,])\d{2}(?![\d.,])/g)) m[1] === ',' ? coma++ : punto++;
  }
  return punto > coma ? '.' : ',';
}

/** Un número tal como lo escribe el documento, o null si no es solo un número (un ISIN, una fecha, un nombre). */
/** Un número como lo escribe Hedge (1.234,56), con los decimales que traía el documento. */
const enEspanol = (n: Decimal, decimales: number) => {
  const [ent, dec] = n.abs().toFixed(decimales).split('.');
  return `${n.isNegative() ? '−' : ''}${ent!.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${dec ? `,${dec}` : ''}`;
};

export function numeroDelInforme(texto: string, dec: Decimales): Decimal | null {
  let t = texto.replace(/[€$£%]|\b(EUR|USD|GBP|CHF|JPY)\b/g, '').replace(/[\s  ']/g, '');
  if (!t) return null;
  let negativo = false;
  if (/^\(.*\)$/.test(t)) {
    negativo = true;
    t = t.slice(1, -1);
  }
  if (/^[-−–]/.test(t)) {
    negativo = true;
    t = t.slice(1);
  } else if (/[-−–]$/.test(t)) {
    negativo = true;
    t = t.slice(0, -1);
  } else if (t.startsWith('+')) t = t.slice(1);
  const miles = dec === ',' ? '.' : ',';
  if (!new RegExp(`^\\d{1,3}(\\${miles}\\d{3})*(\\${dec}\\d+)?$|^\\d+(\\${dec}\\d+)?$`).test(t)) return null;
  const n = D(t.split(miles).join('').replace(dec, '.'));
  return negativo ? n.neg() : n;
}

const decimalesDe = (texto: string, dec: Decimales) => {
  const t = texto.replace(/[^\d.,]/g, '');
  const i = t.lastIndexOf(dec);
  return i < 0 ? 0 : t.length - i - 1;
};

// ---------------------------------------------------------------------------------------------------------------------
// Fechas.

const MESES: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12,
};
const dos = (n: number) => String(n).padStart(2, '0');

function fechasEn(texto: string): string[] {
  const t = sinAcentos(texto);
  const out: string[] = [];
  for (const m of t.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)) out.push(`${m[3]}-${dos(+m[2]!)}-${dos(+m[1]!)}`);
  for (const m of t.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) out.push(`${m[1]}-${m[2]}-${m[3]}`);
  for (const m of t.matchAll(/\b(\d{1,2})(?: de)? ([a-z]+)(?: de)? (\d{4})\b/g)) if (MESES[m[2]!]) out.push(`${m[3]}-${dos(MESES[m[2]!]!)}-${dos(+m[1]!)}`);
  for (const m of t.matchAll(/\b([a-z]+) (\d{1,2}),? (\d{4})\b/g)) if (MESES[m[1]!]) out.push(`${m[3]}-${dos(MESES[m[1]!]!)}-${dos(+m[2]!)}`);
  return out.filter((f) => !Number.isNaN(Date.parse(f)));
}

/** La fecha del informe: la que va con «fecha de valoración», «a fecha», «as of», «au»…; si no, la que más se repite. */
function fechaDelInforme(doc: DocumentoPdf): string | null {
  const veces = new Map<string, number>();
  for (const p of doc.paginas) {
    for (const l of p.texto.split('\n')) {
      const fs = fechasEn(l);
      if (fs.length && /fecha|valoraci|a fecha|datos a|situaci|as of|as at|valuation|statement date|\bau\b|\ble\b|date/i.test(l)) return fs[0]!;
      for (const f of fs) veces.set(f, (veces.get(f) ?? 0) + 1);
    }
  }
  return [...veces].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Qué es cada línea de una tabla.

const TOTAL = /^(sub)?total\b|^suma\b|^patrimonio\b|^valor total|^grand total|^total$|^importe total|^somme|^montant total|^summe\b|^gesamt|^totale\b|^totaal\b/i;
const GLOBAL = /patrimonio|general|global|grand|cartera\b|portfolio|portefeuille|todas|gesamt/i;
const SECCION = /^(cartera|contrato|cuenta de valores|cuenta de inversi[oó]n|portfolio\b|account|mandato|portefeuille|compte|dep[oó]sito de valores|subcartera)/i;
const GRUPO = /^(renta (variable|fija)|acciones|fondos|fondos de inversi[oó]n|etfs?|bonos|obligaciones|liquidez|efectivo|tesorer[ií]a|monetari|dep[oó]sitos|planes de pensiones|seguros|equit|fixed income|bonds|cash|funds|money market|actions|obligations|mon[eé]taire|liquidit[eé]s|alternativ|materias primas|commodities|otros|others|autres|productos estructurados|structured)/i;
const PIE = /\b(p[aá]gina|page|p[aá]g\.?|seite)\s*\d+|^\d+\s*(\/|de|of|sur)\s*\d+$|·\s*\d+$/i;
const LIQUIDEZ = /cuenta corriente|cuenta de efectivo|efectivo|liquidez|cash|saldo|compte courant|liquidit/i;

const tolerancia = new Decimal('0.015');
const cuadran = (a: Decimal, b: Decimal) => a.minus(b).abs().lte(tolerancia);

interface Fila {
  pos: PosicionInforme;
  /** El grupo, por su columna (clase de activo): no lo cambia un subtotal. */
  porColumna: boolean;
}

interface Seccion {
  nombre: string;
  filas: Fila[];
  grupo: { nombre: string | null; filas: Fila[] };
  valor: Decimal | null;
  paginaTotal: number | null;
  paginas: Set<number>;
  pesos: Decimal[];
}

function tablaDe(pagina: number, celdas: { texto: string; x0: number; x1: number }[], tipos: TipoColumna[]): Tabla {
  const columnas = celdas.map((c, i) => ({ tipo: tipos[i]!, texto: c.texto, x0: c.x0, x1: c.x1 }));
  const cortes = columnas.slice(1).map((c, i) => (columnas[i]!.x1 + c.x0) / 2);
  const imp = columnas.find((c) => c.tipo === 'importe');
  const divisaDeLaTabla = imp && /\beur\b|€|euros?/i.test(imp.texto) ? 'EUR' : null;
  return { pagina, columnas, cortes, divisaDeLaTabla };
}

/** Los textos de una línea, uno por columna de la tabla. */
function enColumnas(l: Linea, t: Tabla): string[] {
  const porColumna: TrozoPdf[][] = t.columnas.map(() => []);
  for (const tr of l.trozos) {
    const centro = tr.x + tr.ancho / 2;
    let i = t.cortes.findIndex((c) => centro < c);
    if (i < 0) i = t.columnas.length - 1;
    porColumna[i]!.push(tr);
  }
  return porColumna.map(unir);
}

/** La cabecera que empieza en la línea i (con la siguiente, si es su segunda línea), o null. */
function cabeceraEn(lineas: Linea[], i: number, aprendidas: CabeceraAprendida[]): { celdas: { texto: string; x0: number; x1: number }[]; tipos: TipoColumna[]; usa: number; candidata: boolean } | null {
  const l = lineas[i]!;
  const primera = celdasDe(l.trozos);
  if (primera.length < 3 || primera.filter((c) => /\d/.test(c.texto)).length > 1) return null;
  const celdas = primera.map((c) => ({ ...c }));
  let usa = 1;
  // La segunda línea de la cabecera: justo debajo, sin cifras, y cada trozo bajo una celda de la primera.
  const sig = lineas[i + 1];
  if (sig && l.y - sig.y <= l.alto * 1.3 && !/\d/.test(textoDe(sig)) && !GRUPO.test(textoDe(sig)) && !SECCION.test(textoDe(sig))) {
    const encajan = sig.trozos.every((tr) => celdas.some((c) => tr.x < c.x1 + 2 && tr.x + tr.ancho > c.x0 - 2));
    if (encajan) {
      for (const tr of sig.trozos) {
        const c = celdas.find((x) => tr.x < x.x1 + 2 && tr.x + tr.ancho > x.x0 - 2)!;
        c.texto = `${c.texto} ${tr.texto}`.trim();
        c.x0 = Math.min(c.x0, tr.x);
        c.x1 = Math.max(c.x1, tr.x + tr.ancho);
      }
      usa = 2;
    }
  }
  const tipos = tiposDeCabecera(celdas.map((c) => c.texto), aprendidas);
  if (esCabecera(tipos)) return { celdas, tipos, usa, candidata: false };
  // No se entiende, pero lo parece: varias celdas de solo letras y, debajo, líneas con cifras.
  const deLetras = celdas.filter((c) => /^[^\d]{2,40}$/.test(c.texto)).length;
  const debajo = lineas.slice(i + usa, i + usa + 4).filter((x) => /\d[.,]\d{2}\b/.test(textoDe(x))).length;
  return deLetras >= 3 && debajo >= 2 ? { celdas, tipos, usa, candidata: true } : null;
}

/**
 * Una cabecera con palabras que el lector no conoce: qué es cada columna, por sus cifras. La que suma su total es el
 * valor; dos que multiplicadas dan el valor en cada fila son los títulos y el precio; la que suma 100 es el peso; la de
 * códigos que pasan el dígito de control, el ISIN; la de tres letras, la divisa; y la primera de texto, el nombre. Si no
 * sale una lectura así, null: el lector no supone nada. Lo que salga se comprueba después como todo lo demás.
 */
function inferirTipos(lineas: Linea[], i: number, celdas: { texto: string; x0: number; x1: number }[], usa: number, dec: Decimales, pagina: number): { tipos: TipoColumna[] } | { motivo: string | null } {
  const t = tablaDe(pagina, celdas, celdas.map(() => 'otra'));
  // Las filas hasta el primer total (para saber cuál es el valor) y todas las de la página (para lo demás).
  const filas: string[][] = [];
  const todas: string[][] = [];
  let total: string[] | null = null;
  for (let k = i + usa; k < Math.min(lineas.length, i + usa + 200); k++) {
    const cs = enColumnas(lineas[k]!, t);
    if (TOTAL.test(cs.find((c) => c) ?? '')) {
      total ??= cs;
      continue;
    }
    if (cs.some((c) => numeroDelInforme(c, dec))) {
      if (!total) filas.push(cs);
      todas.push(cs);
    }
  }
  if (!total || !filas.length) return { motivo: null };
  const n = celdas.length;
  const tipos: TipoColumna[] = Array.from({ length: n }, () => 'otra');
  const col = (j: number) => filas.map((f) => f[j] ?? '');
  const muchas = (xs: unknown[]) => xs.length >= Math.max(1, Math.ceil(filas.length * 0.6));
  for (let j = 0; j < n; j++) {
    if (muchas(col(j).filter((c) => /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(c) && isinValido(c)))) tipos[j] = 'isin';
    else if (muchas(col(j).filter((c) => /^[A-Z]{3}$/.test(c)))) tipos[j] = 'divisa';
  }
  const nums = (j: number) => col(j).map((c) => numeroDelInforme(c, dec));
  const numericas = [...Array(n).keys()].filter((j) => tipos[j] === 'otra' && muchas(nums(j).filter(Boolean)));
  const importes = numericas.filter((j) => {
    const tv = numeroDelInforme(total![j] ?? '', dec);
    return tv && nums(j).every((x) => x) && cuadran(nums(j).reduce((s: Decimal, x) => s.add(x!), new Decimal(0)), tv);
  });
  if (importes.length !== 1) {
    // Si solo una columna tiene total, es la del valor: se dice que no suma, con sus cifras.
    const conTotal = numericas.filter((j) => numeroDelInforme(total![j] ?? '', dec));
    if (importes.length === 0 && conTotal.length === 1) {
      const j = conTotal[0]!;
      const suma = nums(j).reduce((s: Decimal, x) => s.add(x ?? 0), new Decimal(0));
      const linea = total.find((c) => c) ?? 'Total';
      return { motivo: `en la p. ${pagina}, «${linea}» dice ${eur(numeroDelInforme(total[j]!, dec)!.toFixed(2))} en la columna «${celdas[j]!.texto}» y sus filas suman ${eur(suma.toFixed(2))}: no cuadra` };
    }
    return { motivo: null };
  }
  const imp = importes[0]!;
  tipos[imp] = 'importe';
  // Títulos y precio: el par que da el valor en la mayoría de las filas que tienen los dos (las demás, el lector las
  // dará después por malas: así una fila rota no esconde la comprobación de todas).
  const deTodas = (j: number) => todas.map((f) => numeroDelInforme(f[j] ?? '', dec));
  const valores = deTodas(imp);
  for (const a of numericas) for (const b of numericas) {
    if (a >= b || a === imp || b === imp || tipos[a] !== 'otra' || tipos[b] !== 'otra') continue;
    const xa = deTodas(a);
    const xb = deTodas(b);
    const con = valores.map((v, k) => [xa[k], xb[k], v] as const).filter(([x, y, v]) => x && y && v);
    const dan = con.filter(([x, y, v]) => {
      const c = x!.mul(y!);
      const m = Decimal.max(x!.abs(), y!.abs()).mul('0.00005').add('0.011');
      return c.minus(v!).abs().lte(m) || c.div(100).minus(v!).abs().lte(m);
    });
    if (dan.length && dan.length * 2 >= con.length) {
      tipos[a] = 'titulos';
      tipos[b] = 'precio';
    }
  }
  for (const j of numericas) {
    if (tipos[j] !== 'otra') continue;
    const xs = nums(j).filter(Boolean) as Decimal[];
    if (xs.every((x) => x.gte(0) && x.lte(100)) && xs.reduce((s, x) => s.add(x), new Decimal(0)).lte('100.2')) tipos[j] = 'peso';
  }
  const nombre = [...Array(n).keys()].find((j) => tipos[j] === 'otra' && muchas(col(j).filter((c) => /[A-Za-zÀ-ÿ]{3}/.test(c) && !numeroDelInforme(c, dec))));
  if (nombre === undefined) return { motivo: null };
  tipos[nombre] = 'nombre';
  return esCabecera(tipos) ? { tipos } : { motivo: null };
}

// ---------------------------------------------------------------------------------------------------------------------

export function leerInformeGeneral(doc: DocumentoPdf, op: OpcionesGeneral = {}): InformeGeneral {
  const aprendidas = [...(op.aprendidas ?? [])];
  const inferidas: CabeceraAprendida[] = [];
  const errores: InformeCartera['errores'] = [];
  const avisos: InformeCartera['avisos'] = [];
  const candidatas: CabeceraCandidata[] = [];
  const motivos: string[] = [];
  const dec = separadorDecimal(doc);
  const fecha = fechaDelInforme(doc);
  const secciones: Seccion[] = [];
  let seccion: Seccion | null = null;
  let pendiente: string | null = null;
  let tabla: Tabla | null = null;
  let totalInforme: { valor: Decimal; pagina: number } | null = null;
  let sinComprobarCambio = 0;
  let tablas = 0;

  const nuevaSeccion = (nombre: string) => {
    seccion = { nombre, filas: [], grupo: { nombre: null, filas: [] }, valor: null, paginaTotal: null, paginas: new Set(), pesos: [] };
    secciones.push(seccion);
    return seccion;
  };

  for (const p of doc.paginas) {
    if (!p.trozos?.length) continue;
    const lineas = lineasDe(p.trozos);
    let anterior: { tipo: 'fila' | 'total' | 'otra'; y: number; fila?: Fila } = { tipo: 'otra', y: Infinity };
    for (let i = 0; i < lineas.length; i++) {
      const l = lineas[i]!;
      const texto = textoDe(l);
      if (!texto || l.y < 30 || PIE.test(texto)) continue;

      const cab = cabeceraEn(lineas, i, aprendidas);
      if (cab && !cab.candidata) {
        tabla = tablaDe(p.pagina, cab.celdas, cab.tipos);
        tablas++;
        i += cab.usa - 1;
        anterior = { tipo: 'otra', y: lineas[i]!.y };
        // Un título de cartera justo encima de la cabecera abre otra cartera (la de antes, si no tenía total, ya lo dirá).
        if (pendiente && (!seccion || (seccion as Seccion).nombre !== pendiente)) {
          if (seccion && (seccion as Seccion).filas.length === 0 && (seccion as Seccion).valor === null) (seccion as Seccion).nombre = pendiente;
          else nuevaSeccion(pendiente);
          pendiente = null;
        }
        continue;
      }
      if (cab?.candidata) {
        const inferido = inferirTipos(lineas, i, cab.celdas, cab.usa, dec, p.pagina);
        if ('motivo' in inferido && inferido.motivo && !motivos.includes(inferido.motivo)) motivos.push(inferido.motivo);
        if ('tipos' in inferido) {
          const { tipos } = inferido;
          const textos = cab.celdas.map((x) => x.texto);
          const aprendida = { huella: huellaDe(textos), tipos };
          aprendidas.unshift(aprendida);
          inferidas.push(aprendida);
          avisos.push({ pagina: p.pagina, mensaje: `Las columnas de la tabla de la p. ${p.pagina} tienen nombres que no conozco (${textos.join(' · ')}). Las he reconocido por sus cifras: ${textos.flatMap((x, k) => (tipos[k] !== 'otra' ? [`«${x}» es ${NOMBRE_TIPO[tipos[k]!]}`] : [])).join(', ')}. Cada cifra se comprueba igual que en cualquier otro informe.` });
          i--;
          continue;
        }
      }
      if (cab?.candidata && !tabla) {
        const filas = lineas.slice(i + cab.usa, i + cab.usa + 3).map((x) => {
          const t = tablaDe(p.pagina, cab.celdas, cab.tipos);
          return enColumnas(x, t);
        });
        const c: CabeceraCandidata = { pagina: p.pagina, celdas: cab.celdas.map((x) => x.texto), filas, huella: huellaDe(cab.celdas.map((x) => x.texto)) };
        if (!candidatas.some((x) => x.huella === c.huella)) candidatas.push(c);
        i += cab.usa - 1;
        continue;
      }

      if (!tabla) {
        if (SECCION.test(texto) && !/\d[.,]\d{2}/.test(texto) && texto.length <= 80) pendiente = texto;
        else if (!/^\s*$/.test(texto)) pendiente = null;
        continue;
      }

      const celdas = enColumnas(l, tabla);
      const de = (t: TipoColumna) => {
        const k = tabla!.columnas.findIndex((c) => c.tipo === t);
        return k < 0 ? '' : celdas[k]!;
      };
      const primera = celdas.find((c) => c) ?? '';
      const importe = numeroDelInforme(de('importe'), dec);
      const cerca = anterior.y - l.y <= l.alto * 1.3;

      // Un total: «Total…», «Subtotal…», «Patrimonio total»…
      if (TOTAL.test(primera)) {
        const valor = importe ?? celdas.map((c) => numeroDelInforme(c, dec)).filter((x): x is Decimal => !!x).at(-1) ?? null;
        anterior = { tipo: 'total', y: l.y };
        if (!valor) continue;
        const s: Seccion = seccion ?? nuevaSeccion(pendiente ?? 'Cartera');
        s.paginas.add(p.pagina);
        const abiertas = s.grupo.filas;
        const sumaAbiertas = abiertas.reduce((x, f) => x.add(f.pos.valor), new Decimal(0));
        const sumaSeccion = s.filas.reduce((x, f) => x.add(f.pos.valor), new Decimal(0));
        const etiqueta = primera.replace(/^(sub)?total(es)?\s*/i, '').trim();
        const esDeGrupo = abiertas.length > 0 && cuadran(sumaAbiertas, valor) && (s.grupo.nombre !== null || !cuadran(sumaSeccion, valor));
        if (esDeGrupo) {
          const nombre = s.grupo.nombre ?? (etiqueta || null);
          for (const f of abiertas) if (!f.porColumna) f.pos.grupo = nombre;
          s.grupo = { nombre: null, filas: [] };
        } else if (s.filas.length && s.valor === null && cuadran(sumaSeccion, valor)) {
          s.valor = valor;
          s.paginaTotal = p.pagina;
          s.grupo = { nombre: null, filas: [] };
        } else if (secciones.length && secciones.every((x) => x.valor !== null) && cuadran(secciones.reduce((x, k) => x.add(k.valor!), new Decimal(0)), valor)) {
          totalInforme = { valor, pagina: p.pagina };
        } else if (abiertas.length && !(GLOBAL.test(etiqueta) && s.grupo.nombre === null)) {
          errores.push({ pagina: p.pagina, mensaje: `«${primera}» (p. ${p.pagina}) dice ${eur(valor.toFixed(2))} y sus líneas suman ${eur(sumaAbiertas.toFixed(2))}: no cuadra, y la tabla no se usa.` });
          s.grupo = { nombre: null, filas: [] };
        } else if (s.filas.length && s.valor === null) {
          errores.push({ pagina: p.pagina, mensaje: `«${primera}» (p. ${p.pagina}) dice ${eur(valor.toFixed(2))} y las líneas de «${s.nombre}» suman ${eur(sumaSeccion.toFixed(2))}: no cuadra, y la cartera no se usa.` });
          s.valor = valor;
          s.paginaTotal = p.pagina;
        } else {
          const suma = secciones.reduce((x, k) => x.add(k.valor ?? 0), new Decimal(0));
          errores.push({ pagina: p.pagina, mensaje: `«${primera}» (p. ${p.pagina}) dice ${eur(valor.toFixed(2))} y las carteras del informe suman ${eur(suma.toFixed(2))}: no cuadra.` });
        }
        continue;
      }

      // Una fila: tiene su valor y su nombre (o su ISIN).
      const nombreCelda = de('nombre');
      let isin = (de('isin').match(/\b[A-Z]{2}[A-Z0-9]{9}\d\b/) ?? [])[0] ?? null;
      let nombre = nombreCelda;
      if (!isin) {
        const dentro = nombre.match(/\b[A-Z]{2}[A-Z0-9]{9}\d\b/)?.[0];
        if (dentro && isinValido(dentro)) {
          isin = dentro;
          nombre = nombre.replace(dentro, '').replace(/[()\s·-]+$/, '').replace(/\(\s*\)/, '').trim();
        }
      }
      if (isin && !isinValido(isin)) {
        avisos.push({ pagina: p.pagina, mensaje: `«${nombre || isin}»: «${isin}» no es un ISIN válido (su dígito de control no cuadra); se lee sin él.` });
        isin = null;
      }
      if (importe && (nombre || isin)) {
        const s: Seccion = seccion && (seccion as Seccion).valor === null ? seccion : nuevaSeccion(pendiente ?? (secciones.length ? `Cartera ${secciones.length + 1}` : 'Cartera'));
        if (pendiente && s.nombre === pendiente) pendiente = null;
        s.paginas.add(p.pagina);
        const divisaCelda = [de('divisa'), de('precio'), de('importeDivisa')].map((c) => c.match(/\b(EUR|USD|GBP|CHF|JPY|SEK|NOK|DKK|CAD|AUD|[A-Z]{3}(?=\s*$))\b/)?.[0]).find(Boolean);
        const divisa = divisaCelda ?? tabla.divisaDeLaTabla ?? 'EUR';
        const enDivisa = numeroDelInforme(de('importeDivisa'), dec);
        const titulos = numeroDelInforme(de('titulos'), dec);
        const precio = numeroDelInforme(de('precio'), dec);
        const peso = numeroDelInforme(de('peso'), dec);
        const clase = de('clase');
        const pos: PosicionInforme = {
          producto: nombre || isin!, grupo: clase || s.grupo.nombre, fecha: fecha ?? '', divisa,
          valorDivisa: (enDivisa ?? importe).toFixed(2), valor: importe.toFixed(2), pesoPct: peso ? peso.toFixed(2) : '',
          rentabilidades: {}, pagina: p.pagina,
          ...(isin ? { isin } : {}), ...(titulos ? { titulos: titulos.toString() } : {}), ...(precio ? { precio: precio.toString() } : {}),
        };
        if (peso) s.pesos.push(peso);
        // Los títulos por el precio tienen que dar su valor (en la divisa del producto). Un bono cotiza en %: entre 100.
        if (titulos && precio) {
          const base = enDivisa ?? (divisa === 'EUR' ? importe : null);
          if (base) {
            const margen = titulos.abs().mul(new Decimal(10).pow(-decimalesDe(de('precio'), dec)).div(2)).add('0.006');
            const calc = titulos.mul(precio);
            const ok = calc.minus(base).abs().lte(margen) || calc.div(100).minus(base).abs().lte(margen.div(100).add('0.006'));
            if (!ok) errores.push({ pagina: p.pagina, mensaje: `«${pos.producto}» (p. ${p.pagina}): ${enEspanol(titulos, decimalesDe(de('titulos'), dec))} títulos a ${enEspanol(precio, decimalesDe(de('precio'), dec))}${divisa !== 'EUR' ? ` ${divisa}` : ''} son ${eur(calc.toDecimalPlaces(2).toFixed(2))}, pero el informe dice ${eur(base.toFixed(2))}. No cuadra, y el informe no se usa.` });
          } else sinComprobarCambio++;
        }
        const fila: Fila = { pos, porColumna: !!clase };
        s.filas.push(fila);
        s.grupo.filas.push(fila);
        anterior = { tipo: 'fila', y: l.y, fila };
        continue;
      }

      // Una línea sin cifras.
      if (!/\d/.test(celdas.filter((_, k) => tabla!.columnas[k]!.tipo !== 'nombre').join(' '))) {
        const soloNombre = celdas.every((c, k) => !c || tabla!.columnas[k]!.tipo === 'nombre' || k === 0);
        if (anterior.tipo === 'fila' && cerca && soloNombre && !GRUPO.test(texto) && !SECCION.test(texto)) {
          // La segunda línea del nombre de la fila de arriba.
          anterior.fila!.pos.producto = `${anterior.fila!.pos.producto} ${texto}`.replace(/\s+/g, ' ').trim();
          anterior = { ...anterior, y: l.y };
          continue;
        }
        if (anterior.tipo === 'total' && cerca) {
          anterior = { ...anterior, y: l.y };
          continue;
        }
        anterior = { tipo: 'otra', y: l.y };
        if (SECCION.test(texto) && texto.length <= 80) {
          pendiente = texto;
          continue;
        }
        if (texto.length <= 60 && !/[.:]$/.test(texto)) {
          const s: Seccion = seccion && (seccion as Seccion).valor === null ? seccion : nuevaSeccion(pendiente ?? (secciones.length ? `Cartera ${secciones.length + 1}` : 'Cartera'));
          if (pendiente && s.nombre === pendiente) pendiente = null;
          s.grupo = { nombre: texto, filas: [] };
        }
        continue;
      }

      // Cifras sin su valor: no se usan, y se dice.
      if (celdas.filter((c) => numeroDelInforme(c, dec)).length >= 2 && (nombreCelda || isin)) {
        avisos.push({ pagina: p.pagina, mensaje: `p. ${p.pagina}: la línea «${texto.slice(0, 80)}» tiene cifras pero no su valor en la columna «${tabla.columnas.find((c) => c.tipo === 'importe')!.texto}»: no se usa.` });
      }
      anterior = { tipo: 'otra', y: l.y };
    }
  }

  const leidas = secciones.filter((s) => s.filas.length);
  if (!tablas) {
    errores.push({
      mensaje: candidatas.length
        ? `He encontrado ${candidatas.length === 1 ? 'una tabla' : `${candidatas.length} tablas`} con cifras, pero no entiendo sus columnas (${candidatas.map((c) => `p. ${c.pagina}: ${c.celdas.join(' · ')}`).join('; ')}). ${motivos.length ? `Tampoco por sus cifras: ${motivos.join('; ')}.` : 'Necesito saber cuál es el nombre del producto y cuál su valor, y una línea de total para comprobarlo.'}`
        : 'No encuentro ninguna tabla de posiciones: una cabecera con el producto (o su ISIN) y su valor.',
    });
  } else if (!leidas.length) {
    errores.push({ mensaje: 'He encontrado la cabecera de la tabla de posiciones, pero ninguna fila con su valor debajo.' });
  }
  for (const s of leidas) {
    if (s.valor === null) {
      if (leidas.length === 1 && totalInforme) {
        const suma = s.filas.reduce((x, f) => x.add(f.pos.valor), new Decimal(0));
        if (cuadran(suma, totalInforme.valor)) {
          s.valor = totalInforme.valor;
          s.paginaTotal = totalInforme.pagina;
          continue;
        }
      }
      errores.push({ mensaje: `«${s.nombre}» no tiene línea de total en el informe: no se puede comprobar que se ha leído entera, y no se usa.` });
    }
    if (s.pesos.length === s.filas.length && s.pesos.length) {
      const suma = s.pesos.reduce((x, y) => x.add(y), new Decimal(0));
      if (suma.minus(100).abs().gt('0.2')) avisos.push({ mensaje: `«${s.nombre}»: los pesos del informe suman ${suma.toFixed(2)} %, no el 100 %.` });
    }
  }
  if (sinComprobarCambio) avisos.push({ mensaje: `${sinComprobarCambio === 1 ? 'Una posición en otra divisa' : `${sinComprobarCambio} posiciones en otra divisa`}: el informe no trae su valor en esa divisa, así que sus títulos por su precio no se pueden comprobar con el valor en euros. Su valor en euros cuadra con los totales.` });

  const subcarteras: SubcarteraInforme[] = leidas.map((s) => {
    const valor = s.valor ?? s.filas.reduce((x, f) => x.add(f.pos.valor), new Decimal(0));
    for (const f of s.filas) if (!f.pos.pesoPct) f.pos.pesoPct = valor.isZero() ? '0.00' : D(f.pos.valor).div(valor).mul(100).toFixed(2);
    return {
      nombre: s.nombre, servicio: servicioDe(s.nombre) ?? null, valor: valor.toFixed(2), pesoPct: null, rentabilidades: {},
      posiciones: s.filas.map((f) => f.pos), paginas: [...new Set([...s.paginas, ...(s.paginaTotal ? [s.paginaTotal] : [])])].sort((a, b) => a - b),
      cuadra: s.valor !== null && !errores.some((e) => e.pagina !== undefined && s.paginas.has(e.pagina)),
    };
  });
  const tInf = totalInforme as { valor: Decimal; pagina: number } | null;
  const total = tInf
    ? { valor: tInf.valor.toFixed(2), pagina: tInf.pagina }
    : subcarteras.length === 1 && leidas[0]!.paginaTotal ? { valor: subcarteras[0]!.valor, pagina: leidas[0]!.paginaTotal } : null;
  if (!fecha && subcarteras.length) avisos.push({ mensaje: 'El informe no dice a qué fecha son sus valores.' });
  for (const s of subcarteras) for (const x of s.posiciones) if (!x.grupo && LIQUIDEZ.test(x.producto) && !x.isin) x.grupo = 'Liquidez';
  return {
    lector: 'general', fecha, subcarteras, total, errores, avisos, candidatas: tablas ? [] : candidatas, inferidas,
    cuadra: !errores.length && subcarteras.length > 0 && subcarteras.every((s) => s.cuadra),
  };
}
