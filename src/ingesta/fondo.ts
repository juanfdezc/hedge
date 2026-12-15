import { cortar } from '../almacen';
import { createHash } from 'node:crypto';
import Decimal from 'decimal.js';
import { isinValido } from './comun';
import { type DetalleFondo, leerDetalle } from './fondo-detalle';
import { type DocumentoPdf, leerPdf, type PaginaPdf } from './pdf';

/**
 * Lee el documento de un fondo que sube alguien (decisión 65): el documento de datos fundamentales (KID de PRIIPs), el
 * antiguo KIID de UCITS o la ficha comercial de la gestora. El código busca cada dato con las frases que esos documentos
 * usan por ley (en español y en inglés) y guarda, con cada uno, la página y la frase de donde sale: así cada cifra cita su
 * página y el estilo (value, growth, quality) cita lo que dice la gestora. Lo que no encuentra, lo dice; nunca lo supone.
 * No hay modelo aquí: un documento que no se entiende se queda sin leer, no se adivina.
 */

export type Estilo = 'value' | 'growth' | 'quality' | 'dividendo' | 'indexado';
export type ClaseFondo = 'renta_variable' | 'renta_fija' | 'mixto' | 'monetario';
export type TipoDocumentoFondo = 'kid' | 'kiid' | 'ficha' | 'desconocido';

/** Un dato del documento con su página y la frase de donde sale, recortada. */
export interface Dato<T> {
  valor: T;
  pagina: number;
  frase: string;
}

export interface CostesFondo {
  /** Gestión y otros costes administrativos o de funcionamiento (gastos corrientes), al año, en % con dos decimales. */
  corrientes: Dato<string> | null;
  operacion: Dato<string> | null;
  entrada: Dato<string> | null;
  salida: Dato<string> | null;
  rendimiento: Dato<string> | null;
}

export interface EstiloLeido {
  /** El principal; si el documento habla de dos con la misma fuerza (quality y growth), los dos en orden. */
  estilos: Estilo[];
  pagina: number;
  frase: string;
  /** Las expresiones que lo delatan, tal cual. */
  senales: string[];
}

export interface DocumentoFondo {
  fichero: string;
  /** SHA-256 de los bytes: el mismo documento subido dos veces es el mismo. */
  huella: string;
  tipo: TipoDocumentoFondo;
  idioma: 'es' | 'en';
  paginas: number;
  isin: Dato<string> | null;
  /** Otros ISIN válidos del documento (un KID de varias clases). */
  otrosIsin: string[];
  nombre: Dato<string> | null;
  gestora: Dato<string> | null;
  /** AAAA-MM-DD. */
  fecha: Dato<string> | null;
  /** Indicador resumido de riesgo, de 1 a 7. */
  riesgo: Dato<number> | null;
  /** Años, como texto decimal ("5", "2.5"). */
  plazoAnios: Dato<string> | null;
  costes: CostesFondo;
  divisa: Dato<string> | null;
  indice: Dato<string> | null;
  objetivo: Dato<string> | null;
  clase: Dato<ClaseFondo> | null;
  indexado: Dato<true> | null;
  estilo: EstiloLeido | null;
  /** Escenarios, rentabilidades, posiciones, repartos y datos sueltos (decisión 66). */
  detalle: DetalleFondo;
  /** El texto de cada página, para buscar en él (`buscar_en_fondo`). */
  textos: string[];
  /** Lo que no está en el documento (o no se ha sabido leer), en palabras. */
  faltan: string[];
  avisos: string[];
}

export interface LecturaFondo {
  ok: boolean;
  doc?: DocumentoFondo;
  errores: string[];
}

/** Lo más grande que se acepta: un folleto entero cabe; un PDF de 50 MB no es la ficha de un fondo. */
export const MAX_BYTES_FONDO = 15 * 1024 * 1024;
const MAX_PAGINAS = 60;
const MAX_FRASE = 240;

const plano = (t: string) => t.replace(/\s+/g, ' ').trim();
const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '');

/** Recorta alrededor de una posición hasta los límites de frase más cercanos, sin pasar de MAX_FRASE. */
function fraseEn(texto: string, desde: number, hasta: number): string {
  let a = desde;
  let b = hasta;
  while (a > 0 && desde - a < 120 && !/[.!?\n]/.test(texto[a - 1]!)) a--;
  while (b < texto.length && b - hasta < 160 && !/[.!?\n]/.test(texto[b]!)) b++;
  const f = plano(texto.slice(a, Math.min(b + 1, texto.length)));
  return f.length > MAX_FRASE ? `${f.slice(0, MAX_FRASE - 1).trimEnd()}…` : f;
}

/** Un porcentaje escrito en el documento ("0,10 %", "1.50%") → "0.10". */
function porcentaje(t: string): string | null {
  const m = /^(\d{1,2})(?:[.,](\d{1,4}))?$/.exec(t.trim());
  if (!m) return null;
  const d = new Decimal(`${m[1]}.${m[2] ?? '0'}`);
  return d.gte(20) ? null : d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

interface Hallazgo {
  pagina: number;
  texto: string;
  inicio: number;
  fin: number;
  m: RegExpExecArray;
}

/** La primera vez que aparece algo, página a página. */
function buscar(paginas: PaginaPdf[], re: RegExp): Hallazgo | null {
  const g = new RegExp(re.source, re.flags.replace('g', ''));
  for (const p of paginas) {
    const m = g.exec(p.texto);
    if (m) return { pagina: p.pagina, texto: p.texto, inicio: m.index, fin: m.index + m[0].length, m };
  }
  return null;
}

// ——— Etiquetas de los costes (las del Reglamento Delegado 2017/653 de PRIIPs, las del KIID y las de las fichas) ———

const ETIQUETAS_COSTE: Record<keyof CostesFondo, RegExp> = {
  corrientes: /comisi[oó]n(?:es)? de gesti[oó]n y otros costes administrativos o de funcionamiento|(?<!otros )gastos corrientes|(?<!otros )costes corrientes|management fees and other administrative or operating costs|ongoing charges?(?: figure)?|ongoing costs/i,
  operacion: /costes de operaci[oó]n|costes de transacci[oó]n|transaction costs/i,
  entrada: /costes de entrada|gastos de entrada|comisi[oó]n de suscripci[oó]n|entry costs?|entry charges?/i,
  salida: /costes de salida|gastos de salida|comisi[oó]n de reembolso|exit costs?|exit charges?/i,
  rendimiento: /comisi[oó]n(?:es)? de (?:rendimiento|rentabilidad|[eé]xito)|comisi[oó]n(?:es)? sobre (?:resultados|rendimientos)|performance fees?/i,
};

/** «No cobramos…», «No hay comisión…», «There is no…»: cero. */
const NINGUNO = /\b(no (?:cobramos|cobra|hay|se (?:cobra|aplica)|aplica|existe)|ninguna?|sin comisi[oó]n|we do not charge|there (?:is|are) no|does not charge|none|no (?:entry|exit|performance) fee)\b/i;
const OTRA_ETIQUETA = new RegExp(Object.values(ETIQUETAS_COSTE).map((r) => r.source).join('|') + '|costes? totales|total costs|incidencia anual|annual cost impact|costes accesorios|incidental costs|costes [uú]nicos|one-off costs', 'i');

/** Si no están los costes corrientes del KID, los de una ficha comercial: la comisión de gestión o el TER. */
const CORRIENTES_FICHA = /comisi[oó]n (?:de )?gesti[oó]n(?! (?:sobre|de) (?:resultados|rendimiento))|\bTER\b|total expense ratio|management fee/i;

function coste(paginas: PaginaPdf[], clave: keyof CostesFondo, etiqueta = ETIQUETAS_COSTE[clave]): Dato<string> | null {
  const g = new RegExp(etiqueta.source, 'gi');
  for (const p of paginas) {
    g.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = g.exec(p.texto))) {
      const desde = m.index + m[0].length;
      // La ventana llega hasta la siguiente etiqueta de coste (o 260 caracteres): el % de otra fila no cuenta.
      let ventana = p.texto.slice(desde, desde + 260);
      const otra = OTRA_ETIQUETA.exec(ventana);
      if (otra && otra.index > 0) ventana = ventana.slice(0, otra.index);
      const pct = /(\d{1,2}(?:[.,]\d{1,4})?)\s?%/.exec(ventana);
      const nada = NINGUNO.exec(ventana);
      if (nada && (!pct || nada.index < pct.index)) return { valor: '0.00', pagina: p.pagina, frase: fraseEn(p.texto, m.index, desde + nada.index + nada[0].length) };
      if (pct) {
        const v = porcentaje(pct[1]!);
        if (v) return { valor: v, pagina: p.pagina, frase: fraseEn(p.texto, m.index, desde + pct.index + pct[0].length) };
      }
    }
  }
  return null;
}

/**
 * En una ficha comercial el nombre no lleva etiqueta: es el título de la primera página («Cobas Internacional FI · Ficha
 * mensual»). Se toma la primera línea con forma de nombre de fondo (FI, SICAV, Fund, ETF…), sin lo que dice qué documento es.
 */
function nombreDelTitulo(paginas: { pagina: number; texto: string }[]): Dato<string> | null {
  const p = paginas[0];
  if (!p) return null;
  for (const linea of p.texto.split('\n').slice(0, 6)) {
    const x = linea.replace(/^#\s*/, '').split(/\s+[·|–—-]\s+|\s+(?:ficha (?:mensual|comercial|trimestral)|factsheet|monthly report|informe mensual)\b/i)[0]!.trim();
    if (x.length >= 6 && x.length <= 90 && /\b(FI|FIL|FIM|FIAMM|SICAV|ICAV|Fund|Fondo|ETF|UCITS|OEIC|Clase|Class)\b/.test(x) && !/[%€$]|\d{2}[.,]\d/.test(x)) {
      const i = p.texto.indexOf(x);
      return { valor: x, pagina: p.pagina, frase: fraseEn(p.texto, i, i + x.length) };
    }
  }
  return null;
}

// ——— Riesgo, plazo, fecha, nombre y gestora ———

const RIESGO = [
  /clase de riesgo\s*(\d)\s*(?:en una escala|de|sobre)\s*(?:de\s*)?(?:7|siete)/i,
  /clasificado (?:este|el) (?:producto|fondo) (?:en la clase|como)\s*(\d)\s*(?:en una escala de|de|sobre)\s*(?:7|siete)/i,
  /(?:indicador|nivel) (?:resumido )?de riesgo(?: es)?(?: de)?\s*:?\s*(\d)\s*(?:\/|de|sobre)\s*7/i,
  /(?:classified|rated) (?:this|the) (?:product|fund) as\s*(\d)\s*out of\s*7/i,
  /risk (?:class|category|indicator)(?: of)?\s*:?\s*(\d)\s*(?:out of|\/|of)\s*7/i,
  // KIID de UCITS (escala de 1 a 7 sin decirlo en la misma frase).
  /(?:pertenece a la|est[aá] en la|se sit[uú]a en la) categor[ií]a\s*(\d)/i,
  /(?:is|in) (?:risk )?category\s*(\d)/i,
];

const PLAZO = [
  /per[ií]odo de mantenimiento recomendado(?: es)?(?: de)?\s*:?\s*(\d{1,2}(?:[.,]\d)?)\s*a[ñn]os?/i,
  /mantendr[aá] el producto durante\s*(\d{1,2}(?:[.,]\d)?)\s*a[ñn]os?/i,
  /recommended holding period(?: is)?\s*:?\s*(\d{1,2}(?:[.,]\d)?)\s*years?/i,
  /(?:keep|hold) the product for\s*(\d{1,2}(?:[.,]\d)?)\s*years?/i,
  /retirar su dinero en un plazo (?:inferior|de menos) (?:a|de)\s*(\d{1,2})\s*a[ñn]os?/i,
  /withdraw their money within\s*(\d{1,2})\s*years?/i,
];

const MESES: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};
const FECHA_NUM = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/;
const FECHA_LETRA = /(\d{1,2})(?:st|nd|rd|th)?\s*(?:de\s+)?([a-záéíóú]+)\s*(?:de\s+)?(\d{4})/i;
const FECHA_ISO = /(\d{4})-(\d{2})-(\d{2})/;

function aIso(t: string, ingles: boolean): string | null {
  let d: number, mes: number, a: number;
  const iso = FECHA_ISO.exec(t);
  const n = FECHA_NUM.exec(t);
  const l = FECHA_LETRA.exec(t);
  if (iso) [a, mes, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (n) {
    // En un documento en inglés, «03/04/2026» puede ser mes/día: solo vale si no es ambigua.
    [d, mes, a] = [Number(n[1]), Number(n[2]), Number(n[3])];
    if (ingles && d <= 12 && mes <= 12 && d !== mes) return null;
    if (ingles && mes > 12) [d, mes] = [mes, d];
  } else if (l && MESES[sinTildes(l[2]!.toLowerCase())]) [d, mes, a] = [Number(l[1]), MESES[sinTildes(l[2]!.toLowerCase())]!, Number(l[3])];
  else return null;
  if (mes < 1 || mes > 12 || d < 1 || d > 31 || a < 1990 || a > 2100) return null;
  return `${a}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const FECHA = /(?:fecha de (?:elaboraci[oó]n|producci[oó]n|actualizaci[oó]n|revisi[oó]n)[^:\d]{0,60}:?|(?:es )?(?:v[aá]lid[oa]|exact[oa]s?|correct[oa]s?) (?:a|al|a fecha de)|date of production[^:\d]{0,40}:?|(?:accurate|valid|correct) as (?:at|of)|datos a|a fecha)\s*([^\n]{6,32})/i;

/** Lo que sigue a «Nombre del producto:», hasta el final de la línea o de la frase. */
function trasEtiqueta(paginas: PaginaPdf[], re: RegExp, max = 140): Dato<string> | null {
  const h = buscar(paginas.slice(0, 3), re);
  if (!h) return null;
  const resto = h.texto.slice(h.fin, h.fin + 400).replace(/^[\s:.\-–]+/, '');
  const linea = resto.split(/\n|(?<=[a-záéíóú)])\.\s|\s{3,}|\s(?=(?:ISIN|C[oó]digo ISIN|Productor|Sociedad gestora|Gestora|Manufacturer|Management company|Sitio web|Website|Para m[aá]s informaci[oó]n|For more information|Autoridad|Competent authority|Fecha|Date)\b)/)[0]!;
  const v = plano(linea).replace(/[,;:]$/, '');
  if (v.length < 3 || v.length > max) return null;
  return { valor: v, pagina: h.pagina, frase: fraseEn(h.texto, h.inicio, h.fin + linea.length) };
}

// ——— Lo que dice de su política: objetivo, clase de activo, índice y estilo ———

const INICIO_OBJETIVO = /objetivos?(?: y pol[ií]tica)?(?: de inversi[oó]n)?\s*:|objetivos?\s*\n|pol[ií]tica de inversi[oó]n\s*:|objectives?(?: and investment policy)?\s*:|objectives?\s*\n|investment objective\s*:?/i;
const FIN_OBJETIVO = /inversor minorista|inversor al que va dirigido|inversores? a los? que va dirigido|plazo\s*:|¿qu[eé] riesgos|perfil de riesgo|intended retail investor|what are the risks|risk and reward profile|prestaciones de seguro|insurance benefits|term\s*:/i;

function objetivo(paginas: PaginaPdf[]): Dato<string> | null {
  const h = buscar(paginas.slice(0, 4), INICIO_OBJETIVO);
  if (!h) return null;
  let resto = h.texto.slice(h.fin, h.fin + 1600);
  const fin = FIN_OBJETIVO.exec(resto);
  if (fin) resto = resto.slice(0, fin.index);
  const v = plano(resto);
  if (v.length < 40) return null;
  const corto = v.length > 900 ? `${cortar(v, 899).trimEnd()}…` : v;
  return { valor: corto, pagina: h.pagina, frase: corto.length > MAX_FRASE ? `${corto.slice(0, MAX_FRASE - 1).trimEnd()}…` : corto };
}

const INDEXADO = /\b(replic(?:ar|a|ará)|r[eé]plica (?:f[ií]sica|sint[eé]tica)?|seguir (?:la (?:rentabilidad|evoluci[oó]n) de|al) (?:su )?[ií]ndice|reproducir (?:la (?:rentabilidad|evoluci[oó]n) de)? ?(?:su |el )?[ií]ndice|gesti[oó]n pasiva|fondo indexado|track(?:s|ing)? the (?:performance of the )?(?:index|benchmark)|index tracking|passively managed|replicat(?:e|es|ing) the (?:performance of the )?index)/i;

const ESTILOS: Record<Exclude<Estilo, 'indexado'>, RegExp> = {
  value: /\b(value(?: investing| style)?|valor intr[ií]nseco|inversi[oó]n en valor|filosof[ií]a (?:de )?valor|infravalorad\w*|por debajo de su valor|inferior a su valor|descuento (?:sobre|respecto a|frente a) su valor|deep value|undervalued|intrinsic value|margen de seguridad|margin of safety)\b/gi,
  growth: /\b(growth(?: companies| stocks| style| investing)?|compa[ñn][ií]as? (?:de|con) (?:alto |elevado )?crecimiento|empresas? (?:de|con) (?:alto |elevado )?crecimiento|crecimiento (?:de|en) (?:los )?beneficios|crecimiento estructural|alto potencial de crecimiento|high[- ]growth|above[- ]average (?:earnings )?growth|secular growth|long[- ]term growth companies)\b/gi,
  quality: /\b(quality(?: companies| stocks| style| investing)?|alta calidad|(?:empresas?|compa[ñn][ií]as?|negocios?) de (?:alta )?calidad|ventajas? competitivas?(?: sostenibles| duraderas)?|competitive advantages?|altos? retornos? sobre (?:el )?capital|high returns? on (?:invested )?capital|rentabilidad sobre (?:el )?capital (?:empleado|invertido)|balances? s[oó]lidos?|strong balance sheets?)\b/gi,
  dividendo: /\b(dividendos? (?:elevados?|altos?|sostenibles?|crecientes?)|alta rentabilidad por dividendo|high dividend|dividend yield|dividend growth|equity income)\b/gi,
};

const CLASES: [ClaseFondo, RegExp][] = [
  ['monetario', /\b(monetari[oa]|mercado monetario|money market)\b/gi],
  ['mixto', /\b(mixt[oa]|multi-?activo|multi-?asset|mixed asset|balanced)\b/gi],
  ['renta_variable', /\b(renta variable|acciones|equities|equity securities|shares|stocks)\b/gi],
  ['renta_fija', /\b(renta fija|bonos|deuda (?:p[uú]blica|corporativa|soberana)|bonds|fixed income|debt securities)\b/gi],
];

function contar(t: string, re: RegExp): string[] {
  return [...t.matchAll(new RegExp(re.source, 'gi'))].map((m) => m[0]);
}

function clase(paginas: PaginaPdf[], obj: Dato<string> | null): Dato<ClaseFondo> | null {
  const fuente = obj ? [{ pagina: obj.pagina, texto: obj.valor }] : paginas.slice(0, 2);
  let mejor: { c: ClaseFondo; n: number; pagina: number; texto: string; m: string } | null = null;
  for (const p of fuente) {
    for (const [c, re] of CLASES) {
      const ms = contar(p.texto, re);
      if (!ms.length) continue;
      // Monetario y mixto mandan aunque salgan una vez: un mixto habla de acciones y de bonos.
      const n = c === 'monetario' || c === 'mixto' ? ms.length + 100 : ms.length;
      if (!mejor || n > mejor.n) mejor = { c, n, pagina: p.pagina, texto: p.texto, m: ms[0]! };
    }
  }
  if (!mejor) return null;
  // Si habla de acciones y de bonos casi lo mismo, es mixto aunque no lo diga.
  if (mejor.c === 'renta_variable' || mejor.c === 'renta_fija') {
    const otra = mejor.c === 'renta_variable' ? 'renta_fija' : 'renta_variable';
    const n2 = contar(mejor.texto, CLASES.find(([c]) => c === otra)![1]).length;
    if (n2 && n2 >= mejor.n) return { valor: 'mixto', pagina: mejor.pagina, frase: fraseEn(mejor.texto, Math.max(0, mejor.texto.indexOf(mejor.m)), mejor.texto.indexOf(mejor.m) + mejor.m.length) };
  }
  const i = mejor.texto.indexOf(mejor.m);
  return { valor: mejor.c, pagina: mejor.pagina, frase: fraseEn(mejor.texto, i, i + mejor.m.length) };
}

/**
 * El estilo según lo que dice la gestora. Primero el objetivo y la política; si no dice nada, el resto del documento (un
 * folleto o una ficha comercial lo dicen en su presentación). «Crecimiento del capital» es el objetivo de casi todos: no cuenta.
 */
function estilo(paginas: PaginaPdf[], obj: Dato<string> | null, indexado: Dato<true> | null): EstiloLeido | null {
  if (indexado) return { estilos: ['indexado'], pagina: indexado.pagina, frase: indexado.frase, senales: [indexado.frase] };
  const fuentes = [...(obj ? [{ pagina: obj.pagina, texto: obj.valor }] : []), ...paginas];
  for (const p of fuentes) {
    const cuenta = (Object.keys(ESTILOS) as Exclude<Estilo, 'indexado'>[]).map((e) => ({ e, ms: contar(p.texto, ESTILOS[e]) })).filter((x) => x.ms.length);
    if (!cuenta.length) continue;
    cuenta.sort((a, b) => b.ms.length - a.ms.length);
    const [a, b] = cuenta;
    const estilos: Estilo[] = [a!.e];
    // Dos estilos con la misma fuerza (quality y growth, value y quality): los dos.
    if (b && b.ms.length === a!.ms.length) estilos.push(b.e);
    const primera = a!.ms[0]!;
    const i = p.texto.search(new RegExp(primera.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    return { estilos, pagina: p.pagina, frase: fraseEn(p.texto, Math.max(0, i), Math.max(0, i) + primera.length), senales: [...new Set(cuenta.flatMap((x) => x.ms.map((m) => m.toLowerCase())))].slice(0, 6) };
  }
  return null;
}

// ——— El documento entero ———

function tipoDe(t: string): TipoDocumentoFondo {
  if (/documento de datos fundamentales|key information document/i.test(t) && /escala de (?:7|siete)|out of 7|mantenimiento recomendado|recommended holding period|PRIIP/i.test(t)) return 'kid';
  if (/datos fundamentales para el inversor|key investor information/i.test(t)) return 'kiid';
  if (/ficha (?:mensual|comercial|del fondo|t[eé]cnica)|fact ?sheet|informe mensual|monthly report|comentario del gestor|fund manager'?s? commentary/i.test(t)) return 'ficha';
  return 'desconocido';
}

export async function leerDocumentoFondo(fichero: string, bytes: Uint8Array, pdfYaLeido?: DocumentoPdf): Promise<LecturaFondo> {
  if (bytes.length > MAX_BYTES_FONDO) return { ok: false, errores: ['Ocupa demasiado: como mucho 15 MB.'] };
  if (bytes.length < 5 || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') return { ok: false, errores: ['No es un PDF. Sube la ficha del fondo en PDF (el KID o la ficha de la gestora).'] };
  const pdf = pdfYaLeido ?? await leerPdf(bytes, { maxPaginas: MAX_PAGINAS, conTrozos: false });
  if (pdf.errores.length) return { ok: false, errores: pdf.errores.map((e) => e.mensaje) };
  const paginas = pdf.paginas.slice(0, MAX_PAGINAS);
  const todo = paginas.map((p) => p.texto).join('\n');
  const ingles = (todo.match(/\b(the|and|of|fund|investment|costs)\b/gi)?.length ?? 0) > (todo.match(/\b(el|la|los|de|del|fondo|inversi[oó]n|costes)\b/gi)?.length ?? 0);

  const isins = [...new Set([...todo.matchAll(/\b[A-Z]{2}[A-Z0-9]{9}\d\b/g)].map((m) => m[0]).filter(isinValido))];
  const conEtiqueta = buscar(paginas, /\b(?:ISIN|C[oó]digo ISIN)\b[\s:]*([A-Z]{2}[A-Z0-9]{9}\d)\b/);
  const isinElegido = conEtiqueta && isinValido(conEtiqueta.m[1]!) ? conEtiqueta.m[1]! : isins[0];
  let isin: Dato<string> | null = null;
  if (isinElegido) {
    const h = conEtiqueta?.m[1] === isinElegido ? conEtiqueta : buscar(paginas, new RegExp(`\\b${isinElegido}\\b`));
    isin = { valor: isinElegido, pagina: h!.pagina, frase: fraseEn(h!.texto, h!.inicio, h!.fin) };
  }

  const nombre = trasEtiqueta(paginas, /nombre del (?:producto|fondo)|denominaci[oó]n del (?:producto|fondo)|name of (?:the )?product|product name|fund name|^\s*producto\s*:|\bproduct\s*:/im)
    ?? trasEtiqueta(paginas, /\bfondo\s*:/i)
    ?? nombreDelTitulo(paginas);
  const gestora = trasEtiqueta(paginas, /productor(?: del (?:PRIIP|producto))?|sociedad gestora|entidad gestora|\bgestora\s*:|manufacturer(?: of the product)?|management company|fund manager\s*:/i);

  let riesgo: Dato<number> | null = null;
  for (const re of RIESGO) {
    const h = buscar(paginas, re);
    const n = h ? Number(h.m[1]) : NaN;
    if (h && n >= 1 && n <= 7) {
      riesgo = { valor: n, pagina: h.pagina, frase: fraseEn(h.texto, h.inicio, h.fin) };
      break;
    }
  }
  let plazoAnios: Dato<string> | null = null;
  for (const re of PLAZO) {
    const h = buscar(paginas, re);
    if (h) {
      const v = new Decimal(h.m[1]!.replace(',', '.'));
      if (v.gt(0) && v.lte(30)) {
        plazoAnios = { valor: v.toString(), pagina: h.pagina, frase: fraseEn(h.texto, h.inicio, h.fin) };
        break;
      }
    }
  }
  let fecha: Dato<string> | null = null;
  const hf = buscar(paginas.slice(0, 3), FECHA);
  if (hf) {
    const iso = aIso(hf.m[1]!, ingles);
    if (iso) fecha = { valor: iso, pagina: hf.pagina, frase: fraseEn(hf.texto, hf.inicio, hf.fin) };
  }
  const costes: CostesFondo = { corrientes: coste(paginas, 'corrientes') ?? coste(paginas, 'corrientes', CORRIENTES_FICHA), operacion: coste(paginas, 'operacion'), entrada: coste(paginas, 'entrada'), salida: coste(paginas, 'salida'), rendimiento: coste(paginas, 'rendimiento') };
  const hd = buscar(paginas.slice(0, 3), /\b(?:divisa(?: del (?:fondo|producto|clase))?|moneda(?: del fondo)?|currency(?: of the (?:fund|share class))?|base currency)\s*:?\s*(EUR|USD|GBP|CHF|JPY)\b/i);
  const divisa = hd ? { valor: hd.m[1]!.toUpperCase(), pagina: hd.pagina, frase: fraseEn(hd.texto, hd.inicio, hd.fin) } : null;
  const indice = trasEtiqueta(paginas, /[ií]ndice de referencia|benchmark(?: index)?\s*:|reference index/i, 120);
  const obj = objetivo(paginas);
  const hi = buscar(obj ? [{ pagina: obj.pagina, texto: obj.valor }] : paginas.slice(0, 3), INDEXADO);
  const indexado: Dato<true> | null = hi ? { valor: true, pagina: hi.pagina, frase: fraseEn(hi.texto, hi.inicio, hi.fin) } : null;

  const doc: DocumentoFondo = {
    fichero, huella: createHash('sha256').update(bytes).digest('hex'), tipo: tipoDe(todo), idioma: ingles ? 'en' : 'es', paginas: pdf.paginas.length,
    isin, otrosIsin: isins.filter((x) => x !== isin?.valor), nombre, gestora, fecha, riesgo, plazoAnios, costes, divisa, indice, objetivo: obj,
    clase: clase(paginas, obj), indexado, estilo: estilo(paginas, obj, indexado),
    detalle: leerDetalle(paginas, ingles, isin, nombre?.valor ?? null), textos: paginas.map((p) => p.texto),
    faltan: [], avisos: pdf.avisos.map((a) => a.mensaje),
  };
  const NOMBRES: [unknown, string][] = [
    [doc.isin, 'el ISIN'], [doc.nombre, 'el nombre del fondo'], [doc.gestora, 'la gestora'], [doc.riesgo, 'el indicador de riesgo'], [doc.plazoAnios, 'el plazo recomendado'],
    [doc.costes.corrientes, 'los costes corrientes'], [doc.costes.operacion, 'los costes de operación'], [doc.costes.entrada, 'los costes de entrada'], [doc.costes.salida, 'los costes de salida'],
  ];
  doc.faltan = NOMBRES.filter(([v]) => !v).map(([, n]) => n);
  if (pdf.paginas.length > MAX_PAGINAS) doc.avisos.push(`Tiene ${pdf.paginas.length} páginas: se han leído las ${MAX_PAGINAS} primeras.`);
  if (doc.tipo === 'ficha' && doc.costes.corrientes && /comisi[oó]n (?:de )?gesti[oó]n/i.test(doc.costes.corrientes.frase)) doc.avisos.push('La ficha da la comisión de gestión: los costes corrientes del KID pueden ser algo mayores.');
  for (const x of doc.detalle.sinLeer) doc.avisos.push(`Hay ${x}.`);
  if (doc.otrosIsin.length) doc.avisos.push(`El documento nombra otros ISIN (${doc.otrosIsin.slice(0, 4).join(', ')}): se ha tomado ${doc.isin?.valor ?? 'el primero'}.`);

  // Si no hay nada de un fondo, no se finge una ficha.
  const algo = [doc.isin, doc.riesgo, doc.plazoAnios, ...Object.values(doc.costes)].filter(Boolean).length;
  if (algo < 2) return { ok: false, errores: ['No parece la ficha de un fondo: no encuentro ni su ISIN ni su riesgo ni sus costes. Sube el KID (documento de datos fundamentales) o la ficha de la gestora.'] };
  return { ok: true, doc, errores: [] };
}
