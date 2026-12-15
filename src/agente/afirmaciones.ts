import Decimal from 'decimal.js';
import type { Cifra } from '../herramientas';
import type { Evidencias } from './auditor';
import { escribirCifra, type Puesta } from './referencias';

/**
 * El auditor también comprueba lo que el texto **afirma** de las cifras (decisión 56). Que cada número salga del motor no
 * basta: «has ganado 4.710,04 €» con un resultado negativo, «más renta fija que variable» con un 17,8 % frente a un 79,0 %
 * o «más de 28.910 €» cuando son exactamente 28.910,00 € son falsos con cifras verdaderas.
 *
 * Cada afirmación es un predicado sobre las cifras que el modelo citó por referencia (referencias.ts), con su valor exacto,
 * no el redondeado. Solo se comprueba lo que se reconoce sin dudas; ante la duda, no se bloquea (un falso positivo haría
 * reescribir una respuesta buena, y eso también cuesta). Las respuestas fijas no pasan por aquí: las escribe el código.
 *
 * - signo: «ganas / has ganado / ganancia / beneficio» y «pierdes / pérdida / minusvalía / en rojo» junto a una cifra;
 * - comparación: «A … más / menos / mayor / menor / por encima / por debajo / superior / inferior … B», también «más del doble»;
 * - proporción: «el doble / el triple / la mitad de B» (con un 10 % de margen);
 * - aproximación: «más de A», «menos de A», «casi A», «al menos A» frente a su valor exacto;
 * - dirección: «sube / bajaría / se reduce … del A al B»;
 * - extremo: «el mayor / la que más … A» (o «menor / la que menos»): A tiene que ser la mayor (o la menor) de su familia.
 */
export const VERSION_AFIRMACIONES = '2026-12-13.a2';

export type TipoAfirmacion = 'signo' | 'comparacion' | 'proporcion' | 'aproximacion' | 'direccion' | 'extremo';

export interface AfirmacionFalsa {
  tipo: TipoAfirmacion;
  /** La frase del texto, con los números puestos. */
  frase: string;
  /** Por qué no cuadra, en palabras y con las cifras. */
  porque: string;
}

const GANA = /\b(?:gan(?:o|as|a|amos|an|ado|ada|ados|ando|aste|ó|ar|ará|arás|aría|arías|arían|e|es)|ganancias?|beneficios?|plusval[íi]as?|en positivo|revaloriz\w*)\b/i;
const PIERDE = /\b(?:pierd(?:o|es|e|en|as|a)|perd(?:ido|ida|idos|idas|iendo|ió|iste|er|erá|erás|ería|erías|erían)|p[ée]rdidas?|minusval[íi]as?|en negativo|en rojo|n[úu]meros rojos)\b/i;
/** Etiquetas que ya dicen la dirección («Pérdida diferida…», positiva): su signo no es el de la frase. */
const SOLO_PERDIDA = /p[ée]rdid|minusval/i;
const SOLO_GANANCIA = /gananci|plusval|beneficio/i;
/** Impuestos, costes y ahorros: cantidades sin dirección de ganancia o pérdida. No se comprueba su signo. */
const SIN_SIGNO = /impuest|cuota|retenci|coste|cuesta|ahorr|comisi|gasto|devol|tope|l[íi]mite/i;

const SUBE = /\b(?:sub(?:e|en|ir|iría|irían|ió|iendo)|aument\w*|crec\w*|se dispar\w*)\b/i;
const BAJA = /\b(?:baj(?:a|an|ar|aría|arían|ó|ando)|reduc\w*|disminu\w*|recort\w*|se recorta\w*)\b/i;

const MULTIPLO: Record<string, Decimal> = { doble: new Decimal(2), triple: new Decimal(3), 'cuádruple': new Decimal(4), cuadruple: new Decimal(4), mitad: new Decimal(0.5) };

/** El valor que afirma el texto: el exacto, sin signo si se escribió sin él. */
const valor = (p: Puesta) => (p.modo === 'abs' ? new Decimal(p.cifra.valor).abs() : new Decimal(p.cifra.valor));
/** El valor como se lee: con los decimales que se escribieron. */
const mostrado = (p: Puesta) => {
  const v = valor(p);
  return p.modo === '0' ? v.toDecimalPlaces(0, Decimal.ROUND_HALF_UP) : p.modo === '1' ? v.toDecimalPlaces(1, Decimal.ROUND_HALF_UP) : v;
};
const leer = (p: Puesta) => escribirCifra(p.cifra, p.modo);

interface Token {
  p: Puesta;
  /** Posición del token en la frase enmascarada. */
  en: number;
  fin: number;
}

/**
 * Comprueba las afirmaciones del texto sobre las cifras puestas. Devuelve solo las que no cuadran; `cuenta`, si se pasa,
 * suma las que ha reconocido (verdaderas o no), para saber cuánto comprueba.
 */
export function comprobarAfirmaciones(texto: string, puestas: Puesta[], ev: Evidencias, cuenta?: Partial<Record<TipoAfirmacion, number>>): AfirmacionFalsa[] {
  if (!puestas.length) return [];
  const orden = [...puestas].sort((a, b) => a.inicio - b.inicio);
  // Cada cifra puesta pasa a ser «⟨k⟩»: así ni sus puntos parten frases ni sus dígitos confunden a las reglas.
  let masc = '';
  let ultimo = 0;
  orden.forEach((p, k) => {
    masc += texto.slice(ultimo, p.inicio).replaceAll('⟨', '(') + `⟨${k}⟩`;
    ultimo = p.fin;
  });
  masc += texto.slice(ultimo).replaceAll('⟨', '(');
  const real = (frase: string) => frase.replace(/⟨(\d+)⟩/g, (orig, k: string) => {
    const p = orden[Number(k)];
    return p ? leer(p) : orig;
  }).trim();

  const falsas: AfirmacionFalsa[] = [];
  const vista = (tipo: TipoAfirmacion) => {
    if (cuenta) cuenta[tipo] = (cuenta[tipo] ?? 0) + 1;
  };
  const anotar = (tipo: TipoAfirmacion, frase: string, porque: string) => {
    if (!falsas.some((f) => f.frase === real(frase) && f.tipo === tipo)) falsas.push({ tipo, frase: real(frase), porque });
  };

  // Frases: hasta un punto, una interrogación, una exclamación o un salto de línea. Las filas de una tabla, cada una aparte.
  for (const frase of masc.split(/(?<=[.!?…])\s+|\n+/)) {
    const tokens: Token[] = [];
    for (const m of frase.matchAll(/⟨(\d+)⟩/g)) {
      const p = orden[Number(m[1])];
      if (p) tokens.push({ p, en: m.index!, fin: m.index! + m[0].length });
    }
    if (!tokens.length) continue;
    signo(frase, tokens, anotar, vista);
    const aprox = aproximaciones(frase, tokens, anotar, vista);
    comparaciones(frase, tokens, aprox, anotar, vista);
    direccion(frase, tokens, anotar, vista);
    extremos(frase, tokens, ev, anotar, vista);
  }
  return falsas;
}

type Anotar = (tipo: TipoAfirmacion, frase: string, porque: string) => void;
type Vista = (tipo: TipoAfirmacion) => void;

/** «has ganado A» con A negativa, o «pierdes A» con A positiva. */
function signo(frase: string, tokens: Token[], anotar: Anotar, vista: Vista) {
  tokens.forEach((t, i) => {
    const etiqueta = t.p.cifra.etiqueta;
    if (t.p.cifra.unidad !== 'EUR' && t.p.cifra.unidad !== '%') return;
    const pierdeEt = SOLO_PERDIDA.test(etiqueta);
    const ganaEt = SOLO_GANANCIA.test(etiqueta);
    if (pierdeEt && ganaEt) return; // «Ganancia o pérdida…»: el signo manda, pero la frase puede decir cualquiera de las dos.
    if (!pierdeEt && !ganaEt && SIN_SIGNO.test(etiqueta)) return;
    // Lo que va justo delante (desde la cifra anterior o una coma) y justo detrás («A de pérdidas»).
    const desde = Math.max(i ? tokens[i - 1]!.fin : 0, frase.lastIndexOf(',', t.en) + 1, frase.lastIndexOf(':', t.en) + 1, frase.lastIndexOf(';', t.en) + 1);
    const antes = frase.slice(desde, t.en).slice(-45);
    const despues = /^\s*(?:de|en)\s+([a-záéíóúñ ]{3,20})/i.exec(frase.slice(t.fin))?.[1] ?? '';
    const ganaTx = GANA.test(antes) || GANA.test(despues);
    const pierdeTx = PIERDE.test(antes) || PIERDE.test(despues);
    if (ganaTx === pierdeTx) return; // ninguna o las dos: no se afirma nada claro
    // Una etiqueta de pérdida guarda la pérdida en positivo: su sentido es el contrario de su signo.
    const v = new Decimal(t.p.cifra.valor).times(pierdeEt ? -1 : 1);
    if (v.isZero()) return;
    vista('signo');
    if (ganaTx && v.isNegative()) anotar('signo', frase, `dice que es una ganancia, pero ${etiqueta.toLowerCase()} es ${escribirCifra(t.p.cifra)}: es una pérdida`);
    if (pierdeTx && v.isPositive()) anotar('signo', frase, `dice que es una pérdida, pero ${etiqueta.toLowerCase()} es ${escribirCifra(t.p.cifra)}: no es una pérdida`);
  });
}

const UMBRAL = /umbral|desde|hasta|tope|l[íi]mite|tramo|m[íi]nimo|m[áa]ximo|se[ñn]al|nivel de/i;
const DELANTE = /\b(más de|menos de|casi|al menos|como m[íi]nimo|por encima de|por debajo de)\s+(?:(?:el|la|los|las|un|una|del|de la)\s+)?$/i;

/** «más de A», «menos de A», «casi A», «al menos A»: frente al valor exacto. Devuelve los tokens que eran aproximaciones. */
function aproximaciones(frase: string, tokens: Token[], anotar: Anotar, vista: Vista): Set<Token> {
  const usados = new Set<Token>();
  tokens.forEach((t, i) => {
    const antes = frase.slice(i ? tokens[i - 1]!.fin : 0, t.en);
    const m = DELANTE.exec(antes);
    if (!m) return;
    // «A, por encima del B»: eso es una comparación entre dos cifras, no una aproximación.
    if (/^por/i.test(m[1]!) && i > 0) return;
    usados.add(t);
    // Un umbral, un tramo o un tope: «más de 300.000 €» o «por encima de 160» describen una condición, no esa cifra.
    if (UMBRAL.test(t.p.cifra.etiqueta)) return;
    vista('aproximacion');
    const que = m[1]!.toLowerCase().replace('í', 'i');
    const v = valor(t.p).abs();
    const s = mostrado(t.p).abs();
    const ok = que === 'más de' || que === 'por encima de' ? v.gt(s)
      : que === 'menos de' || que === 'por debajo de' ? v.lt(s)
      : que === 'casi' ? v.lt(s) && v.gte(s.times(0.9))
      : v.gte(s); // al menos, como mínimo
    if (!ok) anotar('aproximacion', frase, `dice «${m[1]} ${leer(t.p)}», pero ${t.p.cifra.etiqueta.toLowerCase()} es exactamente ${escribirCifra({ valor: t.p.cifra.valor, unidad: t.p.cifra.unidad })}`);
  });
  return usados;
}

const COMPARA = /\b(?:(más|menos|casi)\s+(?:del?|que)\s+(?:el\s+|la\s+)?(doble|triple|cu[áa]druple|mitad)|(m[áa]s|menos|mayor(?:es)?|menor(?:es)?|superior(?:es)?|inferior(?:es)?|por encima|por debajo|supera\w*|deja\s+atr[áa]s|le\s+gana|aventaja|adelanta|por\s+detr[áa]s|queda\s+(?:por\s+)?detr[áa]s)|(?:el|la)\s+(doble|triple|cu[áa]druple|mitad)|(dobla|duplica|triplica|cuadruplica))\b/i;
/** Verbos que ya dicen la proporción: «A dobla a B». */
const VERBO_MULTIPLO: Record<string, string> = { dobla: 'doble', duplica: 'doble', triplica: 'triple', cuadruplica: 'cuádruple' };

/** «A … más que B», «A, por encima del B», «A, más del doble que B», «A, la mitad que B». */
function comparaciones(frase: string, tokens: Token[], aprox: Set<Token>, anotar: Anotar, vista: Vista) {
  for (let j = 1; j < tokens.length; j++) {
    const b = tokens[j]!;
    if (aprox.has(b)) continue;
    const a = tokens[j - 1]!;
    if (a.p.cifra.unidad !== b.p.cifra.unidad) continue;
    const entre = frase.slice(a.fin, b.en);
    if (entre.length > 90 || /[;:]/.test(entre)) continue;
    const m = COMPARA.exec(entre);
    if (!m) {
      // «más en renta variable (A) que en renta fija (B)»: la palabra va delante de A y el «que», entre las dos.
      const delante = /\b(m[áa]s|menos)\b[^⟨,;:]{0,50}$/i.exec(frase.slice(j > 1 ? tokens[j - 2]!.fin : 0, a.en));
      if (delante && /^[^⟨]{0,40}\bque\b/i.test(entre) && !/\b(?:m[áa]s|menos) de\b/i.test(delante[0])) {
        const mayor = /^m[áa]s$/i.test(delante[1]!);
        vista('comparacion');
        if (mayor ? !valor(a.p).gt(valor(b.p)) : !valor(a.p).lt(valor(b.p))) anotar('comparacion', frase, `${leer(a.p)} no es ${mayor ? 'más' : 'menos'} que ${leer(b.p)}`);
      }
      continue;
    }
    // «A más que…» pegado a la cifra es «A de más» (una diferencia), no una comparación.
    if (/^\s*$/.test(entre.slice(0, m.index))) continue;
    // Lo que sigue a la palabra tiene que llevar a B: «que», «a», «al», «de», «del», «frente a»…
    const resto = entre.slice(m.index + m[0].length);
    if (!/^\s*(?:(?:que|a|al|a la|de|del|de la|frente a|frente al)\b[^⟨]{0,40})?$/i.test(resto) && !/^(?:supera|aventaja|adelanta|dobla|duplica|triplica|cuadruplica)/i.test(m[0])) continue;
    const va = valor(a.p);
    const vb = valor(b.p);
    const [ta, tb] = [leer(a.p), leer(b.p)];
    const veces = m[2] ?? m[4] ?? (m[5] ? VERBO_MULTIPLO[m[5].toLowerCase()] : undefined);
    vista(veces ? 'proporcion' : 'comparacion');
    if (veces) {
      const k = MULTIPLO[veces.toLowerCase()]!;
      const objetivo = vb.times(k);
      const que = m[1]?.toLowerCase();
      const ok = que === 'más' ? va.gt(objetivo) : que === 'menos' ? va.lt(objetivo)
        : que === 'casi' ? va.lt(objetivo) && va.gte(objetivo.times(0.85))
        : va.minus(objetivo).abs().lte(objetivo.abs().times(0.1));
      if (!ok) anotar('proporcion', frase, `${ta} no es ${que ? `${que} ` : ''}${k.eq(0.5) ? 'la mitad' : `el ${veces.toLowerCase()}`} de ${tb}`);
      continue;
    }
    const palabra = m[3]!.toLowerCase();
    const mayor = /^(m[áa]s|mayor|superior|por encima|supera|deja|le\s+gana|aventaja|adelanta)/.test(palabra);
    if (mayor ? !va.gt(vb) : !va.lt(vb)) anotar('comparacion', frase, `${ta} no es ${mayor ? 'más' : 'menos'} que ${tb}`);
  }
}

/** «bajaría del A al B», «sube de A a B»: B tiene que estar por debajo (o por encima) de A. */
function direccion(frase: string, tokens: Token[], anotar: Anotar, vista: Vista) {
  for (let j = 1; j < tokens.length; j++) {
    const a = tokens[j - 1]!;
    const b = tokens[j]!;
    if (a.p.cifra.unidad !== b.p.cifra.unidad) continue;
    if (!/^\s+al?\s+(?:la\s+)?$/i.test(frase.slice(a.fin, b.en))) continue;
    const antes = frase.slice(j > 1 ? tokens[j - 2]!.fin : 0, a.en);
    if (!/\bde(?:l| la)?\s+$/i.test(antes)) continue;
    // El verbo, en lo que va justo antes («pasaría del…», «bajaría la parte fuera del modelo del…»).
    const cerca = antes.slice(-70);
    const sube = SUBE.test(cerca);
    const baja = BAJA.test(cerca);
    if (sube === baja) continue;
    const [va, vb] = [valor(a.p), valor(b.p)];
    vista('direccion');
    if (sube && !vb.gt(va)) anotar('direccion', frase, `dice que sube, pero va de ${leer(a.p)} a ${leer(b.p)}`);
    if (baja && !vb.lt(va)) anotar('direccion', frase, `dice que baja, pero va de ${leer(a.p)} a ${leer(b.p)}`);
  }
}

/** Solo con una palabra de cantidad detrás: «lo más importante» no afirma que nada sea lo mayor. */
const CANTIDAD = 'pes\\w*|tien\\w*|val\\w*|cuest\\w*|gan\\w*|pierd\\w*|rind\\w*|rentab\\w*|sub\\w*|baj\\w*|ca[eí]\\w*|aport\\w*|invert\\w*|se alej\\w*|alej\\w*|se desv\\w*|desv\\w*|ocup\\w*|supon\\w*|represent\\w*|grande\\w*|alt[oa]s?|car[oa]s?|barat[oa]s?|peque[ñn]\\w*|expuest\\w*|concentr\\w*';
const EXTREMO = new RegExp(`\\b(?:(?:el|la|lo|los|las)\\s+(?:que\\s+)?(m[áa]s|menos)\\s+(?:se\\s+)?(${CANTIDAD})\\b|(?:el|la|lo|los|las)\\s+(mayor|menor)(?:es)?\\b)`, 'i');
/** Lo que invierte el sentido: «el más barato», «la que más pierde», «lo que más cae». */
const AL_REVES = /^(?:barat|baj|peque|ca[eí]|pierd)/i;

/**
 * «la renta variable es lo que más pesa, A» o «A, la mayor de tus posiciones»: A tiene que ser la mayor (o la menor) de
 * alguna familia de cifras hermanas (los ids que solo cambian en un trozo: las clases, los productos…). Basta con una.
 */
function extremos(frase: string, tokens: Token[], ev: Evidencias, anotar: Anotar, vista: Vista) {
  tokens.forEach((t, i) => {
    const antes = frase.slice(i ? tokens[i - 1]!.fin : 0, t.en).slice(-50);
    const despues = frase.slice(t.fin, i + 1 < tokens.length ? tokens[i + 1]!.en : undefined).slice(0, 50);
    const m = EXTREMO.exec(antes) ?? EXTREMO.exec(despues);
    if (!m) return;
    const palabra = (m[1] ?? m[3])!.toLowerCase();
    let max = /^(m[áa]s|mayor)/.test(palabra);
    if (m[2] && AL_REVES.test(m[2])) max = !max;
    const familias = familiasDe(t.p.cifra, ev).filter((f) => f.length >= 2);
    if (!familias.length) return;
    vista('extremo');
    const v = valor(t.p);
    const esExtremo = familias.some((f) => f.every((c) => (max ? new Decimal(c.valor).lte(v) : new Decimal(c.valor).gte(v))));
    if (!esExtremo) {
      const otra = familias[0]!.reduce((x, c) => ((max ? new Decimal(c.valor).gt(x.valor) : new Decimal(c.valor).lt(x.valor)) ? c : x));
      anotar('extremo', frase, `${leer(t.p)} no es ${max ? 'la mayor' : 'la menor'}: ${otra.etiqueta.toLowerCase()} es ${escribirCifra(otra)}`);
    }
  });
}

/** Las familias de una cifra: para cada trozo de su id, las cifras con el resto igual y la misma unidad (la última de cada id). */
function familiasDe(c: Cifra, ev: Evidencias): Cifra[][] {
  const ultimas = new Map<string, Cifra>();
  for (const x of ev.cifras) if (x.unidad === c.unidad) ultimas.set(x.id, x);
  const partes = c.id.split('.');
  return partes.map((_, j) => [...ultimas.values()].filter((x) => {
    const q = x.id.split('.');
    return q.length === partes.length && q.every((s, k) => k === j || s === partes[k]);
  }));
}
