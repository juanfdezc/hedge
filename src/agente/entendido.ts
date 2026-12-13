import type { Conversacion } from './bucle';
import { normalizar } from './intencion';
import { buscarTermino, plano, terminosEn, type Glosario, type TerminoGlosario, type TipoDuda } from '../herramientas';

/**
 * ¿Lo ha entendido? (decisión 61). El código lee en lo que escribe el cliente las señales de que se ha perdido, sin modelo:
 * - «¿Qué es la TIR?», «no entiendo lo del FIFO» o «¿FIFO?» justo después de usar la palabra: pregunta por un término;
 * - «no entiendo», «me he perdido», «??»: no ha entendido la respuesta anterior;
 * - «más fácil», «en cristiano», «dímelo de otra forma»: la quiere más clara;
 * - la misma pregunta otra vez: lo anterior no le sirvió.
 * Lo que se hace con cada una lo decide `carriles.ts`: una definición fija, las palabras de la respuesta anterior dichas en
 * claro, o el modelo con una nota para que lo diga de otra forma.
 */

export interface Senal {
  tipo: TipoDuda;
  /** El término del glosario por el que pregunta (que_es). */
  termino?: TerminoGlosario;
  /** Lo que pregunta y el glosario no tiene («¿qué es el VaR?»), si es corto. */
  palabra?: string;
  /** Las palabras del glosario de la respuesta anterior (no_entiende, mas_claro). */
  terminos: TerminoGlosario[];
  /** El mensaje es solo la señal («no lo entiendo»); si trae otra pregunta, la sigue el carril de siempre. */
  sola: boolean;
}

/** El texto de la última respuesta de Hedge en la conversación. */
export function ultimaRespuesta(conv: Pick<Conversacion, 'mensajes'>): string | null {
  for (let i = conv.mensajes.length - 1; i >= 0; i--) {
    const m = conv.mensajes[i]!;
    if (m.role !== 'assistant') continue;
    if (typeof m.content === 'string') return m.content;
    const t = m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    if (t) return t;
  }
  return null;
}

// Lo que va delante del término cuando pregunta qué es.
const QUE_ES = [
  'que es', 'que son', 'que significa', 'que significan', 'que quiere decir', 'que seria', 'que es eso de', 'que es lo de', 'que son los', 'que es exactamente',
  'no entiendo', 'no entiendo que es', 'no entiendo lo de', 'no entiendo eso de', 'no se que es', 'no se que son', 'no se lo que es', 'no se que significa',
  'explicame', 'explicame que es', 'explicame lo de', 'me explicas', 'me explicas que es', 'me explicas lo de', 'puedes explicarme', 'puedes explicarme que es',
  'a que te refieres con', 'que quieres decir con', 'definicion de', 'significado de', 'y que es', 'y eso de', 'eso de', 'lo de',
].map((f) => f.split(' ')).sort((a, b) => b.length - a.length);
// Lo que va delante cuando pregunta qué es algo que el glosario quizá no tiene («¿qué es el VaR?»): sin dudas de que pregunta eso.
const PREGUNTA_QUE_ES = new Set(['que es', 'que son', 'que significa', 'que significan', 'que quiere decir', 'que es eso de', 'que es lo de', 'que son los', 'que es exactamente', 'no se que es', 'no se que son', 'no se lo que es', 'no se que significa', 'explicame que es', 'me explicas que es', 'puedes explicarme que es', 'definicion de', 'significado de', 'y que es']);
const ARTICULOS = new Set(['el', 'la', 'los', 'las', 'lo', 'un', 'una', 'unos', 'unas', 'de', 'del', 'eso', 'esto', 'esa', 'ese', 'mi', 'mis', 'tu', 'tus', 'exactamente', 'porfa', 'pues', 'oye', 'hedge']);

/**
 * Quita lo que va delante («qué es la») y el relleno: lo que queda es el término, o null si no pregunta por uno.
 * `delante` dice si iba un «qué es…» claro delante (para lo que el glosario no tiene).
 */
function terminoPreguntado(q: string, bruto: string): { t: string; delante: string | null } | null {
  const palabras = q.replace(/ por favor$/, '').split(' ');
  const delante = QUE_ES.find((f) => f.every((p, i) => palabras[i] === p));
  // Sin nada delante, solo la palabra suelta con su interrogación («¿FIFO?»), no «¿y la renta variable?».
  if (!delante && (!/\?\s*$/.test(bruto) || palabras[0] === 'y')) return null;
  let resto = delante ? palabras.slice(delante.length) : palabras;
  while (resto.length && ARTICULOS.has(resto[0]!)) resto = resto.slice(1);
  while (resto.length && ARTICULOS.has(resto.at(-1)!)) resto = resto.slice(0, -1);
  const t = resto.join(' ');
  if (!t || resto.length > 5) return null;
  return { t, delante: delante ? delante.join(' ') : null };
}

const PERDIDO = new RegExp(
  '^(?:(?:perdona|perdon|uf+|vaya|pues|es que|la verdad es que|sinceramente|lo siento|hedge|oye) )*' +
    '(?:no (?:lo |te )?(?:entiendo|entendi|he entendido|comprendo|pillo|pille|capto|sigo|me entero|me he enterado)|sigo sin (?:entender(?:lo)?|enterarme|pillarlo)|sigo igual|tampoco (?:lo )?(?:entiendo|pillo)|no se de que (?:me )?hablas|no se que (?:me )?(?:dices|quieres decir)|' +
    '(?:me he|me he quedado|estoy|me quede) (?:perdid[oa]|liad[oa]|igual|en blanco|a cuadros)|que lio|me lio|me pierdo|eh|como|que|mande|no me queda claro|no me ha quedado claro|no queda claro)' +
    '(?: (?:nada|de nada|muy bien|bien|del todo|lo que dices|lo que me dices|eso|esto|la respuesta|tu respuesta|lo anterior|lo ultimo|hedge|la verdad))*$',
);
const MAS_CLARO = [
  'mas facil', 'mas claro', 'mas sencillo', 'mas despacio', 'mas simple', 'en cristiano', 'sin tecnicismos', 'sin jerga', 'con palabras normales', 'con palabras sencillas',
  'como si tuviera', 'para tontos', 'de otra forma', 'de otra manera', 'en sencillo', 'para que lo entienda', 'que lo entienda', 'no soy experto', 'no soy experta', 'no se nada de',
];
const SOLO_PIDE_CLARO = /^(?:(?:puedes|podrias|me lo puedes|me lo podrias|lo puedes|lo podrias) )?(?:explicar(?:melo|lo)?|explica(?:melo|lo)?|decir(?:melo|lo)?|dimelo|dilo|repetir(?:melo)?|repitemelo|repitelo|cuentamelo|contar(?:melo)?|ponmelo|y)? ?(?:lo )?/;
// Dentro de un mensaje más largo, solo lo que habla de la respuesta («no entiendo por qué ha bajado» es otra pregunta).
const CONFUSION = /\b(?:no (?:lo|te) (?:entiendo|entendi|sigo|pillo)|no entiendo (?:eso|esto|nada|lo que (?:dices|me dices|has dicho))|no me entero|me he perdido|estoy perdid[oa]|no me (?:ha )?queda(?:do)? claro)\b/;

/** Palabras en común de dos preguntas (sin relleno corto), de 0 a 1. */
function parecido(a: string, b: string): number {
  const pa = new Set(a.split(' ').filter((p) => p.length > 2));
  const pb = new Set(b.split(' ').filter((p) => p.length > 2));
  if (pa.size < 2 || pb.size < 2) return a === b ? 1 : 0;
  const comun = [...pa].filter((p) => pb.has(p)).length;
  return comun / new Set([...pa, ...pb]).size;
}

/**
 * La señal de este mensaje, si la hay. `anteriores` son las preguntas que el cliente ya escribió en esta conversación
 * (`conv.evidencias.usuario`) y `ultima`, la respuesta anterior de Hedge.
 */
export function leerSenal(pregunta: string, conv: Pick<Conversacion, 'mensajes' | 'evidencias'>, g: Glosario): Senal | null {
  const ultima = ultimaRespuesta(conv);
  const enLaUltima = ultima ? terminosEn(g, ultima).map((x) => g.terminos.find((t) => t.id === x.id)!).filter(Boolean) : [];
  const bruto = pregunta.trim();
  const q = normalizar(bruto);
  if (!bruto || bruto.length > 200) return null;

  // «??» o «¿?» justo después de una respuesta.
  if (!q) return ultima && /^[¿?!¡.\s]+$/.test(bruto) && /\?/.test(bruto) ? { tipo: 'no_entiende', terminos: enLaUltima, sola: true } : null;

  // Pregunta por un término: «¿Qué es la TIR?», «no entiendo lo de la regla de recompra», «¿FIFO?».
  const p = terminoPreguntado(q, bruto);
  if (p) {
    const termino = buscarTermino(g, p.t);
    const exacto = termino && [termino.termino, ...termino.variantes, ...termino.marcar].some((v) => plano(v) === p.t);
    // «¿Qué es la TIR?» con la palabra entera; «¿qué es lo que más pesa?» no es una pregunta por un término. Sin nada
    // delante («¿FIFO?»), solo si la acaba de usar Hedge.
    if (exacto && (p.delante || enLaUltima.includes(termino))) return { tipo: 'que_es', termino, terminos: [], sola: true };
    if (p.delante && PREGUNTA_QUE_ES.has(p.delante) && /[a-zñ]/.test(p.t) && p.t.split(' ').length <= 3 && !/\b(mi|mis|me|tengo|llevo|he|hay|cuanto|cuando|donde|como|mejor|peor|que|por)\b/.test(p.t)) {
      return { tipo: 'que_es', palabra: p.t.slice(0, 40), terminos: [], sola: true };
    }
  }

  if (ultima) {
    if (PERDIDO.test(q)) return { tipo: 'no_entiende', terminos: enLaUltima, sola: true };
    const claro = MAS_CLARO.find((f) => q.includes(f));
    if (claro) {
      const resto = q.replace(SOLO_PIDE_CLARO, '').replace(claro, '').replace(/\b(por favor|porfa|anos|\d+|tuviera|como si|un nino|una nina|que|lo|me|eso|esto|esa respuesta|la respuesta|todo|un poco|algo|y)\b/g, ' ').trim();
      return { tipo: 'mas_claro', terminos: enLaUltima, sola: resto.length === 0 };
    }
    if (CONFUSION.test(q)) return { tipo: 'no_entiende', terminos: enLaUltima, sola: false };
  }

  // La misma pregunta otra vez (escrita, no un botón: eso lo mira antes `carriles.ts`).
  const previa = conv.evidencias.usuario.at(-1);
  if (ultima && previa && parecido(q, normalizar(previa)) >= 0.8) return { tipo: 'repite', terminos: enLaUltima, sola: true };
  return null;
}

/** La nota para el modelo cuando contesta él: qué ha pasado y cómo decirlo. Va como mensaje de sistema solo en este turno. */
export function notaEntendido(s: Senal): string {
  const palabras = s.terminos.length ? ` En tu respuesta anterior salían estas palabras: ${s.terminos.map((t) => t.termino).join(', ')}.` : '';
  const que = {
    toca: '',
    que_es: `El cliente pregunta qué significa «${s.palabra ?? s.termino?.termino ?? ''}». Si está en el glosario, usa que_significa; si no, explícalo con palabras sencillas, sin cifras, y di que es una explicación general.`,
    no_entiende: 'El cliente no ha entendido tu respuesta anterior.',
    mas_claro: 'El cliente pide que se lo digas más claro.',
    repite: 'El cliente pregunta lo mismo otra vez: tu respuesta anterior no le ha servido.',
  }[s.tipo];
  return `SEÑAL DE LA CONVERSACIÓN (la ha leído el código, no el cliente). ${que}${palabras} Dilo de otra forma: frases cortas, una idea por frase, sin jerga (si usas una palabra técnica, explícala con que_significa), y si ayuda, un ejemplo con una cifra suya. No repitas la respuesta anterior. Termina preguntando qué parte no queda clara.`;
}
