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
}

/** Cómo se audita: las cifras que el código ya puso por referencia y si los números escritos a mano están prohibidos. */
export interface OpcionesAuditoria {
  puestas?: Puesta[];
  desconocidas?: string[];
  /** El texto lo escribió el modelo: un euro, un porcentaje o unos puntos del motor tienen que ir por referencia. */
  estricto?: boolean;
}

/** Quién habla: el Faro del cliente o el de la gestora. Cambia qué no puede decir que ha hecho. */
export type Voz = 'cliente' | 'gestor';

// Solo en primera persona y sin negación delante: «no lo he enviado» o «tu gestor ha vendido» son ciertas y valen.
const NO = String.raw`(?<!\bno (?:lo |la |los |las |le |les |te |se )?)`;
const EJECUTAR = [
  new RegExp(String.raw`${NO}\b(?:ya )?(?:he|hemos|acabo de|acabamos de)\s+(?:vendido|comprado|traspasado|ejecutado|cursado|tramitado|ordenado|reembolsado|suscrito|transferido|realizado (?:la|el|una|un|tu|su) (?:venta|compra|traspaso|operaci[oó]n|orden|reembolso|transferencia))\b`, 'giu'),
  new RegExp(String.raw`${NO}\b(?:ya )?(?:he|hemos)\s+(?:dado|lanzado|enviado|cursado|puesto|colocado)\s+(?:la|una|tu|su)\s+orden\b`, 'giu'),
];
const ENVIAR = [new RegExp(String.raw`${NO}\b(?:ya )?(?:he|hemos)\s+(?:enviado|mandado|contestado|respondido)\b`, 'giu')];

/**
 * Faro nunca ejecuta operaciones: las hace el gestor en el banco. Y el Faro de la gestora nunca envía nada: prepara
 * borradores que ella revisa. Si el texto dice lo contrario, es falso y no puede llegar a nadie.
 */
export function afirmacionesFalsas(texto: string, voz: Voz = 'cliente'): string[] {
  const patrones = voz === 'gestor' ? [...EJECUTAR, ...ENVIAR] : EJECUTAR;
  return [...new Set(patrones.flatMap((re) => [...texto.matchAll(re)].map((m) => m[0])))];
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
const URL = /https?:\/\/[^\s)\]>"'«»]+/g;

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
  /\b(?:arts?|artículos?|art[ií]culo|LIRPF|RIRPF|LIS|DGT|V)\.?\s*[\d.]+[a-z]?(?:\s*(?:,|y|e)\s*[\d.]+[a-z]?)*(?:\.[a-z]\b)?/giu,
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
    out.push({ texto: entero!.trim(), valor: signo === '-' || signo === '−' ? valor.neg() : valor, unidad, decimales, posicion: m.index, conSigno: !!signo });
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

/**
 * Cruza cada número del texto con lo que dieron las herramientas en el turno.
 * Un número sin origen es una cifra inventada: la respuesta no se envía así.
 */
export function auditar(textoCompleto: string, ev: Evidencias, voz: Voz = 'cliente', op: OpcionesAuditoria = {}): Auditoria {
  // Las cifras puestas por referencia ya tienen origen: se apartan antes de buscar números. Cada una deja una marca
  // (un carácter de uso privado) para saber su sitio en el texto que se audita, que cambia al quitar los gráficos.
  const puestas = [...(op.puestas ?? [])].sort((a, b) => a.inicio - b.inicio);
  let sinPuestas = textoCompleto;
  for (const p of [...puestas].reverse()) sinPuestas = sinPuestas.slice(0, p.inicio) + MARCA_PUESTA + sinPuestas.slice(p.fin);
  // Los gráficos no llevan números, sino ids de cifras: se comprueban aparte y sus palabras pasan como texto.
  const revisado = revisarGraficos(sinPuestas, ev.cifras);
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
      if (usuario.some((u) => encaja(n, u.valor))) return { ...n, origen: { tipo: 'usuario' } };
      if (gestor.some((u) => encaja(n, u.valor))) return { ...n, origen: { tipo: 'gestor' } };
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
    if (cifra) return { ...n, origen: { tipo: 'cifra', id: cifra.id } };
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
  const enlaces = [...new Set([...texto.matchAll(URL)].map((m) => m[0].replace(/[.,;:]+$/, '')))].filter((u) => !conocidos.has(u));
  return {
    ok: huerfanos.length === 0 && acciones.length === 0 && graficos.errores.length === 0 && enlaces.length === 0 && aMano.length === 0 && desconocidas.length === 0 && afirmaciones.length === 0,
    numeros, huerfanos, acciones, graficos, enlaces, aMano, desconocidas, afirmaciones,
  };
}

const MARCA_PUESTA = '\uE000';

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

