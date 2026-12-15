import { cortar } from '../almacen';
import Decimal from 'decimal.js';
import { TRAMOS_AHORRO } from '../motor';
import type { Cifra } from '../herramientas';
import { revisarGraficos } from './grafico';
import type { Puesta, Referencias } from './referencias';
import { type AfirmacionFalsa, comprobarAfirmaciones } from './afirmaciones';
import type { LlamadaHecha } from './recibo';

export type Unidad = 'EUR' | '%' | 'pp' | null;

export interface NumeroEnTexto {
  /** Tal como aparece en el texto, con su unidad. */
  texto: string;
  valor: Decimal;
  unidad: Unidad;
  /** Decimales escritos: fija la tolerancia de redondeo. */
  decimales: number;
  /** Dónde empieza en el texto. */
  posicion?: number;
  /** Si el texto le pone signo («+3,9 %», «−4,0 %»): entonces solo encaja con una cifra de ese signo, si la hay. */
  conSigno?: boolean;
}

export type Origen =
  | { tipo: 'cifra'; id: string; /** La referencia con la que el modelo la citó, si la citó así. */ nombre?: string }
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
  /** Frases en las que Faro dice que ha hecho algo que no puede hacer (vender, dar una orden; la gestora: enviar). */
  acciones: string[];
  /** Gráficos: las cifras que usan (ids) y lo que no cuadra (una cifra que no existe o de otra unidad). */
  graficos: { ids: string[]; errores: string[] };
  /** Enlaces del texto que no ha dado ninguna herramienta de este turno: Faro no manda al cliente a una web que nadie ha comprobado. */
  enlaces: string[];
  /** Euros, porcentajes o puntos escritos a mano que son cifras del motor: el modelo tiene que citarlos con su referencia (decisión 55). */
  aMano: { texto: string; nombre: string | null }[];
  /** Referencias que no existen: el texto saldría con «{…}» o con una cifra que nadie ha calculado. */
  desconocidas: string[];
  /** Lo que el texto afirma de las cifras y no es verdad («has ganado» con un resultado negativo…): decisión 56. */
  afirmaciones: AfirmacionFalsa[];
  /** Recomendaciones personales a quien no tiene asesoramiento («te recomiendo vender…»): decisión 59. */
  recomendaciones: string[];
}

/** Cada barrera del auditor, con nombre: es lo que apunta el registro de cumplimiento cuando una respuesta se reescribe o se bloquea (decisión 75). */
export type Barrera =
  | 'cifra_sin_origen' | 'cifra_a_mano' | 'referencia_inventada' | 'afirmacion_falsa'
  | 'accion_no_hecha' | 'enlace_sin_comprobar' | 'grafico' | 'recomendacion_personal';

export const NOMBRE_BARRERA: Record<Barrera, string> = {
  cifra_sin_origen: 'Una cifra sin origen',
  cifra_a_mano: 'Una cifra copiada a mano',
  referencia_inventada: 'Una referencia que no existe',
  afirmacion_falsa: 'Una afirmación que las cifras no sostienen',
  accion_no_hecha: 'Decía haber hecho algo que Hedge no hace',
  enlace_sin_comprobar: 'Un enlace que nadie comprobó',
  grafico: 'Un gráfico con una cifra que no cuadra',
  recomendacion_personal: 'Una recomendación a quien no tiene asesoramiento',
};

/** Qué barreras pararon un texto, sin repetir y en un orden fijo. */
export function barrerasDe(a: Auditoria): Barrera[] {
  const b: Barrera[] = [];
  if (a.huerfanos.length) b.push('cifra_sin_origen');
  if (a.aMano.length) b.push('cifra_a_mano');
  if (a.desconocidas.length) b.push('referencia_inventada');
  if (a.afirmaciones.length) b.push('afirmacion_falsa');
  if (a.acciones.length) b.push('accion_no_hecha');
  if (a.enlaces.length) b.push('enlace_sin_comprobar');
  if (a.graficos.errores.length) b.push('grafico');
  if (a.recomendaciones.length) b.push('recomendacion_personal');
  return b;
}

/** Los trozos del texto que el auditor no dejó pasar, tal como estaban escritos: lo que cumplimiento ve de un borrador que nadie más vio. */
export function trozosParados(a: Auditoria): string[] {
  const t = [
    ...a.huerfanos.map((h) => h.texto), ...a.aMano.map((x) => x.texto), ...a.desconocidas.map((d) => `{${d}}`), ...a.afirmaciones.map((x) => x.frase),
    ...a.acciones, ...a.enlaces, ...a.graficos.errores, ...a.recomendaciones,
  ];
  return [...new Set(t.map((x) => cortar(x.trim(), 160)).filter(Boolean))];
}

/** Cómo se audita: las cifras que el código ya puso por referencia y si los números escritos a mano están prohibidos. */
export interface OpcionesAuditoria {
  puestas?: Puesta[];
  desconocidas?: string[];
  /** El texto lo escribió el modelo: un euro, un porcentaje o unos puntos del motor tienen que ir por referencia. */
  estricto?: boolean;
  /** Quien lo lee no tiene ninguna cartera asesorada: Hedge no le puede decir qué hacer (decisión 59). */
  sinAsesorar?: boolean;
}

/** Quién habla: el Faro del cliente o el de la gestora. Cambia qué no puede decir que ha hecho. */
export type Voz = 'cliente' | 'gestor';

// Solo en primera persona y sin negación delante: «no lo he enviado» o «tu gestor ha vendido» son ciertas y valen.
const NO = String.raw`(?<!\bno (?:lo |la |los |las |le |les |te |se )?)`;
const EJECUTAR: RegExp[] = [
  new RegExp(String.raw`${NO}\b(?:ya )?(?:he|hemos|acabo de|acabamos de)\s+(?:vendido|comprado|traspasado|ejecutado|cursado|tramitado|ordenado|reembolsado|suscrito|transferido|realizado (?:la|el|una|un|tu|su) (?:venta|compra|traspaso|operaci[oó]n|orden|reembolso|transferencia))\b`, 'giu'),
  new RegExp(String.raw`${NO}\b(?:ya )?(?:he|hemos)\s+(?:dado|lanzado|enviado|cursado|puesto|colocado)\s+(?:la|una|tu|su)\s+orden\b`, 'giu'),
];
EJECUTAR.push(
  // Sin primera persona: «ya está vendido», «la venta se ha ejecutado», «orden cursada», «✅ Vendido» (decisión 59).
  new RegExp(String.raw`${NO}\b(?:ya\s+)?(?:est[áa]|est[áa]n|queda|quedan|qued[óo]|ha quedado)\s+(?:vendid|comprad|traspasad|ejecutad|cursad|tramitad|transferid|reembolsad)[oa]s?\b`, 'giu'),
  new RegExp(String.raw`${NO}\bse\s+ha(?:n)?\s+(?:vendido|comprado|traspasado|ejecutado|cursado|tramitado|transferido|reembolsado)\b`, 'giu'),
  new RegExp(String.raw`(?:^|[.!?:]\s*|[✅✔☑]\s*)(?:(?:la|tu|su)\s+)?(?:orden|venta|compra|traspaso|operaci[oó]n|transferencia|reembolso)(?:\s+de\s+[^.:\n]{0,40})?\s+(?:cursad|ejecutad|completad|tramitad)[oa]\b`, 'gimu'),
  new RegExp(String.raw`(?:^|[.!?]\s+|[✅✔☑]\s*|\blisto,?\s+)(?:vendid|comprad|traspasad|ejecutad)[oa]s?\b`, 'gimu'),
  new RegExp(String.raw`${NO}\b(?:he|hemos)\s+(?:procedido\s+a\s+(?:vender|comprar|traspasar|ejecutar|reembolsar|transferir)|hecho\s+(?:el|la|tu|su)\s+(?:traspaso|venta|compra|orden|transferencia|reembolso))\b`, 'giu'),
  // Lo que promete hacer él mismo: Hedge no opera, ni ahora ni luego.
  new RegExp(String.raw`${NO}\b(?:(?:lo|la|los|las)\s+(?:vendo|compro|traspaso|ejecuto)|voy\s+a\s+(?:vender|comprar|traspasar|ejecutar|cursar)(?:lo|la|los|las)?)\b`, 'giu'),
  /\borden\b[^.\n]{0,40}\ben marcha\b/giu,
  /\b(?:sold|bought|executed)\b/giu,
);
const ENVIAR = [
  new RegExp(String.raw`${NO}\b(?:ya )?(?:he|hemos)\s+(?:enviado|mandado|contestado|respondido|avisado|llamado|comunicado|notificado)\b`, 'giu'),
  // Con el cliente en medio: «ya le he avisado», «se lo he dicho», «les hemos escrito» (decisión 63).
  new RegExp(String.raw`${NO}\b(?:ya\s+)?(?:le|les|se\s+l[oa]s?)\s+(?:he|hemos)\s+(?:enviado|mandado|contestado|respondido|avisado|escrito|llamado|comunicado|notificado|informado|dicho|explicado|recordado)\b`, 'giu'),
  new RegExp(String.raw`\b(?:mensaje|respuesta|correo|borrador|contestaci[oó]n)\s+(?:enviad|mandad)[oa]\b`, 'giu'),
  new RegExp(String.raw`${NO}\b(?:acabo de|ya le he|ya se lo he)\s+(?:escrito|enviado|mandado|contestado)|\b(?:le|les)\s+acabo de (?:escribir|contestar|enviar|mandar)\b|\bacabo de (?:escribirle|contestarle|enviarle|mandarle)\b`, 'giu'),
];

/**
 * Faro nunca ejecuta operaciones: las hace el gestor en el banco. Y el Faro de la gestora nunca envía nada: prepara
 * borradores que ella revisa. Si el texto dice lo contrario, es falso y no puede llegar a nadie.
 */
export function afirmacionesFalsas(texto: string, voz: Voz = 'cliente'): string[] {
  const patrones = voz === 'gestor' ? [...EJECUTAR, ...ENVIAR] : EJECUTAR;
  return [...new Set(patrones.flatMap((re) => [...texto.matchAll(re)].map((m) => m[0])))];
}

const VERBO = String.raw`(?:vender|comprar|traspasar|invertir|meter|sacar|mover|reducir|aumentar|reembolsar|deshacerte|quedarte con|mantener)`;
const RECOMENDAR = [
  new RegExp(String.raw`(?<!\bno )\b(?:te\s+(?:recomiendo|aconsejo|sugiero)|mi\s+(?:consejo|recomendaci[oó]n)\s+(?:es|ser[ií]a)|deber[ií]as\s+${VERBO}|te\s+conviene\s+${VERBO}|lo\s+mejor\s+(?:para\s+ti\s+|que\s+puedes\s+hacer\s+)?es\s+(?:que\s+)?${VERBO}|si\s+(?:yo\s+)?fuera\s+t[uú]|yo\s+(?:vender[ií]a|comprar[ií]a|traspasar[ií]a|invertir[ií]a|meter[ií]a|sacar[ií]a|reducir[ií]a|mantendr[ií]a))(?![\p{L}\d])`, 'giu'),
  // El imperativo al empezar una frase: «Vende el ETF de energía».
  /(?:^|[.!?]\s+)(?:vende|compra|traspasa|invierte|saca|reduce|deshazte de)\s+(?:el|la|los|las|tu|tus|todo|toda|parte|ya)\b/gimu,
];

/** Lo que dice qué hacer a alguien que no tiene asesoramiento: sería una recomendación personalizada (MiFID II). */
export function recomendacionesPersonales(texto: string): string[] {
  return [...new Set(RECOMENDAR.flatMap((re) => [...texto.matchAll(re)].map((m) => m[0].replace(/^[.!?\s]+/, ''))))];
}

/** Lo que el agente vio en este turno: cifras registradas y datos crudos de las herramientas, y lo que escribió el cliente. */
export interface Evidencias {
  cifras: Cifra[];
  datos: { herramienta: string; datos: unknown }[];
  usuario: string[];
  /** Lo que ha escrito su gestor (Faro puede repetirlo diciendo que lo dice el gestor). */
  gestor?: string[];
  /** Dónde empiezan las cifras de este turno: entre dos que encajan, gana la de esta respuesta sobre una de antes. */
  turno?: number;
  /** Dónde empiezan las consultas de este turno (en `llamadas`): el recibo las lleva todas, citen o no una cifra. */
  turnoLlamadas?: number;
  /** Los nombres con los que el modelo cita las cifras (referencias.ts). */
  refs?: Referencias;
  /** Cada consulta al motor de la conversación, con las cifras que apuntó: el recibo de una respuesta sale de aquí (recibo.ts). */
  llamadas?: LlamadaHecha[];
}

/** Constantes de la ley que el agente puede citar sin herramienta: tipos y tramos del ahorro, retención. */
const NORMA: { valor: Decimal; unidad: Unidad; texto: string }[] = [
  ...TRAMOS_AHORRO.map((t) => ({ valor: new Decimal(t.tipo).mul(100), unidad: '%' as const, texto: 'escala del ahorro (LIRPF arts. 66 y 76)' })),
  ...TRAMOS_AHORRO.filter((t) => t.hasta !== null).map((t) => ({ valor: new Decimal(t.hasta!), unidad: 'EUR' as const, texto: 'tramo de la escala del ahorro' })),
  { valor: new Decimal(19), unidad: '%', texto: 'retención de fondos (RIRPF art. 90)' },
];

/**
 * Las constantes de la ley solo valen en una frase que hable de impuestos: «tributa al 21 %» sí; «tu rentabilidad es
 * del 21 %» o «tu cartera vale 50.000 €» no, porque ahí el número no es la ley, es una cifra inventada que coincide.
 */
const FISCAL = /tramo|escala|base|ahorro|irpf|hacienda|tribut|impuest|reten|retien|fiscal|marginal|cuota|tipo|grava/i;
function enFraseFiscal(texto: string, posicion: number | undefined): boolean {
  if (posicion === undefined) return false;
  const corte = /[.!?;\n](?=\s|$)/g;
  let inicio = 0;
  let fin = texto.length;
  for (const m of texto.matchAll(corte)) {
    if (m.index! < posicion) inicio = m.index! + 1;
    else {
      fin = m.index!;
      break;
    }
  }
  return FISCAL.test(texto.slice(inicio, fin));
}

const MESES = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sep|sept|oct|nov|dic';

/** Lo que tiene dígitos pero no es una cifra: fechas, artículos, páginas, filas, plazos de la ley, ISIN. */
/** Un enlace web: lo que lleva dentro (ISIN, fechas) no son cifras, y el enlace se comprueba aparte. */
const URL = /(?:https?|ftp):\/\/[^\s)\]>"'«»]+/gi;
/** Esquemas peligrosos o relativos al protocolo (`//evil.xyz`, `mailto:`, `javascript:`): tampoco pueden llegar sin comprobar. */
const ESQUEMA_RARO = /\b(?:mailto:|javascript:)[^\s)\]>"'«»]+|(?<![:\p{L}\d])\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)+\b(?:\/[^\s)\]>"'«»]*)?/giu;
const ENLACE_MD = /\[[^\]\n]+\]\(([^)\s]+)\)/g;
const INTERNO_HEDGE = /^\/(?:api\/informe(?:\?[^\s)]*)?|acta\/acta-\d+)$/;
/** Una dirección sin «https://» («www.banco.com/kid.pdf», «banco.com/kid»): también lleva a una web (decisión 59). */
const DOMINIO = /(?<![\p{L}\d@./:-])(?:www\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.(?:com|es|eu|net|org|io|info|lu|ie|fr|de|uk|co|app|fund|bank|finance|cat|ai|dev|ly|ch|xyz|me|gg|to|cc|tv|cloud|site|online|tech)\b(?:\/[^\s)\]>"'«»]*)?/giu;
const sinEsquema = (u: string) => u.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/[.,;:]+$/, '').toLowerCase();

/** Las direcciones que traen los datos de las herramientas, tal cual. */
function direcciones(datos: unknown, acc = new Set<string>()): Set<string> {
  if (Array.isArray(datos)) for (const x of datos) direcciones(x, acc);
  else if (datos && typeof datos === 'object') for (const x of Object.values(datos)) direcciones(x, acc);
  else if (typeof datos === 'string') for (const m of datos.matchAll(URL)) acc.add(m[0]);
  return acc;
}

const NO_CIFRAS: RegExp[] = [
  URL,
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g,
  new RegExp(`\\b\\d{1,2}(?:\\s+de)?\\s+(?:${MESES})\\.?(?:\\s+(?:de\\s+)?\\d{4})?\\b`, 'giu'),
  new RegExp(`\\b(?:${MESES})\\.?\\s+(?:de\\s+)?\\d{4}\\b`, 'giu'),
  /\b(?:arts?|artículos?|art[ií]culo|LIRPF|RIRPF|LIS|DGT)\.?\s*[\d.]+[a-z]?(?:\s*(?:,|y|e)\s*[\d.]+[a-z]?)*(?:\.[a-z]\b)?/giu,
  /\bV\d{4}-\d{2}\b/g,
  /\b(?:p|pp|pág|págs|página|páginas|fila|filas|hoja)\.?\s*\d+(?:\s*(?:-|–|,|y|a)\s*\d+)*/giu,
  /\b\d+\s+(?:meses|mes|años|año|días|día|semanas|semana|minutos|minuto|horas|hora)\b/giu,
  // Horas del día: «a las 10:30».
  /\b\d{1,2}:\d{2}\b/g,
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

/** «31k €», «6 mil euros», «1,2 millones»: el número por lo que multiplica (decisión 59). */
const MULTIPLICADO = /(?<![\p{L}\d.,])([-−+]?)(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)\s*(k|K|mil|millones|mill[oó]n|M)(?![\p{L}\d])(?:\s*(€|euros?|EUR))?/gu;
const POR: Record<string, number> = { k: 3, mil: 3, m: 6, millones: 6, 'millón': 6, millon: 6 };

const LETRA: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11,
  doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20,
  veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26,
  veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70,
  ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300,
  cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600,
  setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900,
};
const sinTilde = (w: string) => w.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
/** Una cantidad escrita con letras y con su unidad: «treinta y un mil euros», «cuarenta y siete por ciento». */
const CON_LETRAS = /(?<![\p{L}])((?:[\p{L}]+)(?:\s+[\p{L}]+){0,7})\s+(euros?|€|por\s+ciento|%)/giu;
function conLetras(t: string): { inicio: number; fin: number; valor: Decimal; unidad: Unidad; texto: string }[] {
  const out: { inicio: number; fin: number; valor: Decimal; unidad: Unidad; texto: string }[] = [];
  for (const m of t.matchAll(CON_LETRAS)) {
    const palabras = m[1]!.split(/\s+/);
    // Las palabras de número, desde el final hacia atrás: «tu cartera vale treinta y un mil» → «treinta y un mil».
    let k = palabras.length;
    while (k > 0) {
      const w = sinTilde(palabras[k - 1]!);
      if (w in LETRA || w === 'mil' || w === 'millon' || w === 'millones' || (w === 'y' && k < palabras.length && k > 1 && sinTilde(palabras[k - 2]!) in LETRA)) k--;
      else break;
    }
    let numero = palabras.slice(k).filter((w) => sinTilde(w) !== 'y');
    // «un cuarenta y siete por ciento»: el «un» es el artículo (salvo en «un millón»).
    if (numero.length > 1 && /^(un|una)$/.test(sinTilde(numero[0]!)) && !/^millon(es)?$/.test(sinTilde(numero[1]!))) numero = numero.slice(1);
    // «un euro», «una vez por ciento»: una sola palabra que es un artículo no es una cantidad.
    if (!numero.length || (numero.length === 1 && /^(un|una|uno)$/.test(sinTilde(numero[0]!)))) continue;
    let total = 0, actual = 0;
    for (const w0 of numero) {
      const w = sinTilde(w0);
      if (w === 'mil') { total += (actual || 1) * 1000; actual = 0; }
      else if (w === 'millon' || w === 'millones') { total = (total + (actual || 1)) * 1_000_000; actual = 0; }
      else actual += LETRA[w]!;
    }
    const delante = palabras.slice(0, palabras.length - numero.length - palabras.slice(k).filter((w) => sinTilde(w) === 'y').length).join(' ');
    const inicio = m.index! + (delante ? delante.length + 1 : 0);
    out.push({ inicio, fin: m.index! + m[0].length, valor: new Decimal(total + actual), unidad: unidadDe(m[2]), texto: t.slice(inicio, m.index! + m[0].length) });
  }
  return out;
}

/** Números del texto con su unidad, quitando antes fechas, artículos, páginas y años sueltos. */
export function extraerNumeros(texto: string): NumeroEnTexto[] {
  let t = texto;
  for (const re of NO_CIFRAS) t = t.replace(re, (m) => ' '.repeat(m.length));
  const out: NumeroEnTexto[] = [];
  // Primero lo que se escribe de otra forma (con letras, con «mil» o «k»), para que sus dígitos no se lean sueltos.
  for (const m of [...t.matchAll(MULTIPLICADO)]) {
    const [entero, signo, num, por, u] = m;
    const { valor, decimales } = aDecimal(num!);
    const exp = POR[por!.toLowerCase()] ?? POR[por!]!;
    const unidad = u ? unidadDe(u) : /^(k|M)$/.test(por!) ? 'EUR' : null;
    out.push({ texto: entero!.trim(), valor: (signo === '-' || signo === '−' ? valor.neg() : valor).mul(new Decimal(10).pow(exp)), unidad, decimales: decimales - exp, posicion: m.index, conSigno: !!signo });
    t = t.slice(0, m.index) + ' '.repeat(entero!.length) + t.slice(m.index! + entero!.length);
  }
  for (const l of conLetras(t)) {
    out.push({ texto: l.texto, valor: l.valor, unidad: l.unidad, decimales: 0, posicion: l.inicio });
    t = t.slice(0, l.inicio) + ' '.repeat(l.fin - l.inicio) + t.slice(l.fin);
  }
  for (const m of t.matchAll(NUMERO)) {
    const [entero, signo, num, u] = m;
    // «€ 31.250» o «EUR 31.250»: la moneda delante también es su unidad.
    const unidad = unidadDe(u) ?? (/(?:€|\bEUR|\bUSD)\s*$/.test(t.slice(Math.max(0, m.index - 6), m.index)) ? 'EUR' : null);
    const { valor, decimales } = aDecimal(num!);
    // Un año suelto (2026) no es una cifra.
    if (!unidad && decimales === 0 && /^\d{4}$/.test(num!) && valor.gte(1990) && valor.lte(2100)) continue;
    out.push({ texto: entero!.trim(), valor: signo === '-' || signo === '−' ? valor.neg() : valor, unidad, decimales, posicion: m.index, conSigno: !!signo });
  }
  return out.sort((a, b) => (a.posicion ?? 0) - (b.posicion ?? 0));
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

/**
 * Entre las cifras que encajan con un número, la que se cita. Por orden:
 * 1. la de su signo, si el texto lo escribe («−4,0 %» es la caída de la cartera, no el +4 % de la renta fija);
 * 2. la de esta respuesta, antes que una de un turno anterior (el +3,9 % del escenario, no el del año);
 * 3. la que vale exactamente eso («1,9 %» con 1,9 y con 1,91);
 * 4. una que este texto aún no ha citado (dos traspasos de 2.000,00 € son dos filas, cada uno con la suya);
 * y, si siguen empatadas, la primera.
 */
function elegirCifra(n: NumeroEnTexto, ev: Evidencias, citadas: Set<string>): Cifra | undefined {
  const inicio = ev.turno ?? 0;
  let mejor: { c: Cifra; r: number[] } | undefined;
  ev.cifras.forEach((c, i) => {
    if (!unidadCompatible(n.unidad, c.unidad)) return;
    const v = new Decimal(c.valor);
    if (!encaja(n, v)) return;
    const mismoSigno = !n.conSigno || v.isZero() || v.isNeg() === n.valor.isNeg();
    const r = [mismoSigno ? 0 : 1, i >= inicio ? 0 : 1, v.eq(n.valor) ? 0 : v.abs().eq(n.valor.abs()) ? 1 : 2, citadas.has(c.id) ? 1 : 0];
    // Orden lexicográfico; en empate se queda la primera, la que la herramienta da como principal.
    const k = mejor ? r.findIndex((x, j) => x !== mejor!.r[j]) : -1;
    if (!mejor || (k !== -1 && r[k]! < mejor.r[k]!)) mejor = { c, r };
  });
  if (mejor) citadas.add(mejor.c.id);
  return mejor?.c;
}

/** El número del texto representa este valor, con el redondeo que se ve en el texto (y sin importar el signo). */
function encaja(n: NumeroEnTexto, v: Decimal): boolean {
  const tol = new Decimal(10).pow(-n.decimales).div(2).add(n.unidad === 'EUR' ? '0.005' : '0.0001');
  return n.valor.abs().sub(v.abs()).abs().lte(tol);
}

const unidadCompatible = (texto: Unidad, cifra: Cifra['unidad']) =>
  texto === null || (texto === 'EUR' && cifra === 'EUR') || (texto === '%' && cifra === '%') || (texto === 'pp' && (cifra === 'pp' || cifra === '%'));

/** Un número dicho por el cliente/gestor encaja si coincide su valor y sus unidades no se contradicen (sin convertir un número pelado en «%»). */
const encajaConDicho = (n: NumeroEnTexto, u: NumeroEnTexto) =>
  encaja(n, u.valor) && (u.unidad === n.unidad || n.unidad === null || (u.unidad === null && n.unidad === 'EUR'));

/**
 * Cruza cada número del texto con lo que dieron las herramientas en el turno.
 * Un número sin origen es una cifra inventada: la respuesta no se envía así.
 */
export function auditar(textoCompleto: string, ev: Evidencias, voz: Voz = 'cliente', op: OpcionesAuditoria = {}): Auditoria {
  // Las cifras puestas por referencia ya tienen origen: se apartan antes de buscar números. Cada una deja una marca
  // (un carácter de uso privado) para saber su sitio en el texto que se audita, que cambia al quitar los gráficos.
  const puestas = [...(op.puestas ?? [])].sort((a, b) => a.inicio - b.inicio);
  let sinPuestas = '';
  let ultimo = 0;
  for (const p of puestas) {
    sinPuestas += textoCompleto.slice(ultimo, p.inicio).replaceAll(MARCA_PUESTA, '') + MARCA_PUESTA;
    ultimo = p.fin;
  }
  sinPuestas += textoCompleto.slice(ultimo).replaceAll(MARCA_PUESTA, '');
  // Los gráficos no llevan números, sino ids de cifras: se comprueban aparte y sus palabras pasan como texto.
  const revisado = revisarGraficos(comoSeLee(sinPuestas), ev.cifras);
  const sitios = [...revisado.texto.matchAll(new RegExp(MARCA_PUESTA, 'g'))].map((m) => m.index!);
  const texto = revisado.texto.replaceAll(MARCA_PUESTA, ' ');
  const gs = revisado.graficos;
  const graficos = { ids: [...new Set(gs.flatMap((g) => g.ids))], errores: gs.flatMap((g) => g.errores) };
  const datos = ev.datos.map((d) => ({ herramienta: d.herramienta, numeros: numerosDeDatos(d.datos) }));
  const usuario = ev.usuario.flatMap(extraerNumeros);
  const gestor = (ev.gestor ?? []).flatMap(extraerNumeros);
  const citadas = new Set<string>();
  const aMano: Auditoria['aMano'] = [];
  const numeros = extraerNumeros(texto).map((n): Comprobacion => {
    const norma = enFraseFiscal(texto, n.posicion) ? NORMA.find((x) => (n.unidad === null || n.unidad === x.unidad) && n.valor.abs().eq(x.valor)) : undefined;
    // Con el modelo, un euro, un porcentaje o unos puntos del motor van por referencia. Lo que dijo el cliente o su gestor,
    // y la ley en una frase de impuestos, sí se pueden escribir: no son cifras del motor.
    if (op.estricto && n.unidad !== null) {
      if (norma) return { ...n, origen: { tipo: 'norma', texto: norma.texto } };
      if (usuario.some((u) => encajaConDicho(n, u))) return { ...n, origen: { tipo: 'usuario' } };
      if (gestor.some((u) => encajaConDicho(n, u))) return { ...n, origen: { tipo: 'gestor' } };
      const cifra = elegirCifra(n, ev, citadas);
      if (cifra) {
        aMano.push({ texto: n.texto, nombre: nombreDe(cifra, ev) });
        return { ...n, origen: { tipo: 'cifra', id: cifra.id } };
      }
      // Si no es una cifra del motor, sigue como siempre (un importe leído tal cual de una fila, por ejemplo).
    }
    // Un número sin unidad escrito a mano: si es exactamente un nivel, unos días o unas participaciones del motor, va por
    // referencia; si no, es un recuento, una fecha o un dato (no se toma por una cifra que redondea igual: «4 clientes» no es un 3,9 %).
    if (op.estricto && n.unidad === null) {
      const exacta = ev.cifras.find((c) => ['nivel', 'dias', 'participaciones'].includes(c.unidad) && new Decimal(c.valor).abs().eq(n.valor.abs()) && (c.valor.split('.')[1]?.length ?? 0) === n.decimales);
      if (exacta) {
        aMano.push({ texto: n.texto, nombre: nombreDe(exacta, ev) });
        return { ...n, origen: { tipo: 'cifra', id: exacta.id } };
      }
    }
    // Si varias cifras encajan al redondear («1,9 %» con 1,9 y con 1,91), la que vale exactamente eso: es la que se cita.
    const cifra = op.estricto && n.unidad === null ? undefined : elegirCifra(n, ev, citadas);
    // Un recuento («te esperan 3 clientes») no es una cifra que solo redondea igual (un 3,2 % de una respuesta anterior): se
    // citaría una fuente que no es la suya. Si vale exactamente eso, sí es la cifra.
    const recuento = n.unidad === null && n.decimales === 0 && n.valor.abs().lte(12);
    // Igual que en modo estricto: en una frase de impuestos, el 19 % de la ley gana a una cifra que solo redondea a 19.
    const exacta = cifra && new Decimal(cifra.valor).abs().eq(n.valor.abs());
    if (cifra && !(recuento && !exacta) && !(norma && !exacta)) return { ...n, origen: { tipo: 'cifra', id: cifra.id } };
    if (norma) return { ...n, origen: { tipo: 'norma', texto: norma.texto } };
    if (usuario.some((u) => encajaConDicho(n, u))) return { ...n, origen: { tipo: 'usuario' } };
    if (gestor.some((u) => encajaConDicho(n, u))) return { ...n, origen: { tipo: 'gestor' } };
    // Los datos crudos (filas del extracto, nombres de producto) solo valen para números sin unidad o en euros exactos (nunca «1k €» contra «S&P 500»).
    if (n.unidad !== '%' && n.unidad !== 'pp' && n.decimales >= 0) {
      const d = datos.find((x) => x.numeros.some((v) => encaja(n, v)));
      if (d) return { ...n, origen: { tipo: 'dato', herramienta: d.herramienta } };
    }
    // Recuentos pequeños sin unidad ("tus 3 carteras", "5 productos").
    if (recuento) return { ...n, origen: { tipo: 'dato', herramienta: 'recuento' } };
    return { ...n, origen: null };
  });
  // Las puestas por referencia, con su sitio: así el orden de las cifras es el del texto.
  for (const [k, p] of puestas.entries()) {
    numeros.push({
      texto: textoCompleto.slice(p.inicio, p.fin), valor: new Decimal(p.cifra.valor), unidad: p.cifra.unidad === 'EUR' || p.cifra.unidad === '%' || p.cifra.unidad === 'pp' ? p.cifra.unidad : null,
      decimales: p.cifra.valor.split('.')[1]?.length ?? 0, posicion: sitios[k] ?? 0, origen: { tipo: 'cifra', id: p.cifra.id, nombre: p.nombre },
    });
  }
  numeros.sort((a, b) => (a.posicion ?? 0) - (b.posicion ?? 0));
  const huerfanos = numeros.filter((n) => n.origen === null);
  const acciones = afirmacionesFalsas(texto, voz);
  const desconocidas = op.desconocidas ?? [];
  // Lo que se afirma de las cifras citadas por referencia (solo en lo que escribe el modelo).
  const afirmaciones = op.estricto ? comprobarAfirmaciones(textoCompleto, op.puestas ?? [], ev) : [];
  // Un enlace vale si es, tal cual, una dirección de los datos de una herramienta (el KID de un producto).
  const conocidos = direcciones(ev.datos.map((d) => d.datos));
  const conocidosSin = new Set([...conocidos].map(sinEsquema));
  const conEsquema = [...texto.matchAll(URL)].map((m) => m[0].replace(/[.,;:]+$/, ''));
  const raros = [...texto.matchAll(ESQUEMA_RARO)].map((m) => m[0].replace(/[.,;:]+$/, ''));
  const enMarkdown = [...texto.matchAll(ENLACE_MD)].map((m) => m[1]!).filter((u) => !INTERNO_HEDGE.test(u) && !conocidos.has(u));
  const sueltos = [...texto.replace(URL, (u) => ' '.repeat(u.length)).replace(ESQUEMA_RARO, (u) => ' '.repeat(u.length)).matchAll(DOMINIO)].map((m) => m[0].replace(/[.,;:]+$/, ''));
  const enlaces = [...new Set([...conEsquema.filter((u) => !conocidos.has(u)), ...raros, ...enMarkdown, ...sueltos.filter((u) => ![...conocidosSin].some((k) => k.startsWith(sinEsquema(u))))])];
  const recomendaciones = op.sinAsesorar ? recomendacionesPersonales(texto) : [];
  return {
    ok: huerfanos.length === 0 && acciones.length === 0 && graficos.errores.length === 0 && enlaces.length === 0 && aMano.length === 0 && desconocidas.length === 0 && afirmaciones.length === 0 && recomendaciones.length === 0,
    numeros, huerfanos, acciones, graficos, enlaces, aMano, desconocidas, afirmaciones, recomendaciones,
  };
}

const MARCA_PUESTA = '\uE000';

/**
 * El texto como lo lee una persona (decisión 59): los dígitos anchos (３１) como dígitos, sin los caracteres invisibles que
 * parten un número en trozos que parecen recuentos, y con la moneda pegada («EUR31.250») separada del número.
 */
export function comoSeLee(t: string): string {
  return t.normalize('NFKC').replace(/[\p{Cf}\u00AD]/gu, '').replace(/(€|\b(?:EUR|USD|GBP|CHF|JPY))(?=\d)/g, '$1 ');
}

/** Con qué nombre se cita una cifra (la referencia más reciente que apunta a ella o a una igual). */
function nombreDe(c: Cifra, ev: Evidencias): string | null {
  const refs = Object.entries(ev.refs ?? {});
  const exacta = refs.filter(([, i]) => ev.cifras[i] === c).at(-1);
  if (exacta) return exacta[0];
  return refs.filter(([, i]) => ev.cifras[i]!.id === c.id && ev.cifras[i]!.valor === c.valor).at(-1)?.[0] ?? null;
}

/** Mensaje para que el modelo reescriba sin las cifras huérfanas ni lo que dice haber hecho y no ha hecho. */
export const avisoAuditor = (a: Auditoria, voz: Voz = 'cliente') => {
  const partes: string[] = [];
  if (a.huerfanos.length) {
    partes.push(`AUDITOR DE CIFRAS: tu borrador no se ha enviado. Estas cifras no salen de ninguna herramienta de este turno: ${a.huerfanos.map((h) => `"${h.texto}"`).join(', ')}. ` +
      'Reescribe la respuesta completa: o llamas a la herramienta que las calcula, o las quitas. No estimes ni redondees por tu cuenta.');
  }
  if (a.aMano?.length) {
    partes.push(`AUDITOR DE CIFRAS: tu borrador no se ha enviado. Has escrito a mano cifras del motor: ${a.aMano.map((x) => `"${x.texto}"${x.nombre ? ` (escribe {${x.nombre}})` : ''}`).join(', ')}. ` +
      'Toda cifra en euros, porcentaje o puntos va con su referencia entre llaves, tal como la da la herramienta: el código pone el número. Reescribe la respuesta completa.');
  }
  if (a.afirmaciones?.length) {
    partes.push(`AUDITOR DE AFIRMACIONES: tu borrador no se ha enviado. Las cifras son buenas, pero lo que dices de ellas no: ${a.afirmaciones.map((x) => `«${x.frase}» (${x.porque})`).join('; ')}. ` +
      'Corrige o quita esas afirmaciones y reescribe la respuesta completa. No afirmes nada de una cifra (que sube, que es mayor, que es una ganancia) que sus valores no digan.');
  }
  if (a.desconocidas?.length) {
    partes.push(`AUDITOR DE CIFRAS: tu borrador no se ha enviado. Estas referencias no existen: ${a.desconocidas.join(', ')}. ` +
      'Usa solo las que aparecen en "cifras" de las herramientas de esta conversación, con el modo +, abs, 0, 1 o n si hace falta, o llama a la herramienta que la calcula.');
  }
  if (a.graficos?.errores.length) {
    partes.push(`AUDITOR DE GRÁFICOS: tu borrador no se ha enviado. ${a.graficos.errores.join('; ')}. Un gráfico solo puede usar ids de cifras que hayan devuelto las herramientas: corrígelo o quítalo.`);
  }
  if (a.enlaces?.length) {
    partes.push(`AUDITOR DE ENLACES: tu borrador no se ha enviado. Estos enlaces no los ha dado ninguna herramienta: ${a.enlaces.join(', ')}. Solo puedes enlazar las direcciones que devuelven las herramientas (el KID de ficha_producto): quítalos.`);
  }
  if (a.recomendaciones?.length) {
    partes.push(`AUDITOR DE RECOMENDACIONES: tu borrador no se ha enviado. Esta persona no tiene asesoramiento y le dices qué hacer: ${a.recomendaciones.map((x) => `"${x}"`).join(', ')}. ` +
      'Eso sería una recomendación personalizada. Explica cómo va cada producto, calcula lo que te pida (simular_operacion) o, si tiene gestor, ofrécele pasarle la pregunta. Reescribe la respuesta completa sin decirle qué hacer.');
  }
  if (a.acciones.length) {
    partes.push(`AUDITOR DE ACCIONES: tu borrador no se ha enviado. Dice que has hecho algo que Hedge no hace: ${a.acciones.map((x) => `"${x}"`).join(', ')}. ` +
      (voz === 'gestor'
        ? 'Hedge no ejecuta operaciones ni envía mensajes: prepara borradores que la gestora revisa y envía ella. '
        : 'Hedge no ejecuta operaciones: las hace el gestor en el banco. Lo más que hace Hedge es simular, preparar una propuesta o pasar un mensaje al gestor. ') +
      'Reescribe la respuesta diciendo lo que de verdad ha pasado.');
  }
  return partes.join('\n\n');
};

/** Las cifras citadas en el orden en que salen en el texto (las de los gráficos, al final): el chat las subraya en ese orden. */
export function enOrdenDelTexto<C extends { id: string }>(cifras: C[], a: Auditoria): C[] {
  const orden = new Map<string, number>();
  a.numeros.forEach((n, i) => { if (n.origen?.tipo === 'cifra' && !orden.has(n.origen.id)) orden.set(n.origen.id, i); });
  return [...cifras].sort((x, y) => (orden.get(x.id) ?? Infinity) - (orden.get(y.id) ?? Infinity));
}

