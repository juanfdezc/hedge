import Decimal from 'decimal.js';
import { z } from 'zod';
import { extraerNumeros } from '../agente/auditor';
import { pdf, Registro } from './cifras';
import { type Cifra, type Datos, definir, ErrorHerramienta, type InformeBanco } from './tipos';

/**
 * Buscar en los informes del banco (estrategia, renta fija, calendario…) y citar la página.
 * Es una búsqueda por palabras sobre el texto de cada página, no un modelo: con media docena de informes cortos basta, es
 * inmediata, no necesita índices externos y siempre devuelve lo mismo. Lo que devuelve son trozos literales con su página;
 * los porcentajes que contienen se apuntan como cifras con esa página como fuente, para que el auditor los acepte.
 */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Sin tildes y en minúsculas; las formas de escribir EE. UU. se juntan en una palabra. */
export function normalizar(t: string): string {
  return t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\bee\.?\s?uu\.?|\beeuu\b|\bestados unidos\b|\busa\b/g, ' eeuu ')
    .replace(/\bs&p\s?500\b/g, ' sp500 ');
}

const VACIAS = new Set(`de la el los las lo que y o u en del al por con para un una unos unas es son se su sus le les me mi mis tu tus te
nos a ante bajo como cual cuales cuando donde quien este esta estos estas ese esa eso esto hay ha han he va van ser estar mas muy ya
sobre entre hasta desde sin tras pero sino tambien porque segun dice dicen decir opina opinan piensa piensan banco informe informes
comite orvenza que+ cosa cosas algo algun alguna sera seran puede pueden hacer hace vez veces the and of to in`.split(/\s+/));

/** Palabras de la pregunta que cuentan para buscar. */
export function terminos(consulta: string): string[] {
  return [...new Set(normalizar(consulta).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 2 && !VACIAS.has(w)))];
}

/** Una palabra de la pregunta encaja con una del texto si comparten la raíz (tipos ~ tipo, bonos ~ bono, subida ~ subidas). */
const raiz = (w: string) => (w.length > 4 ? w.slice(0, Math.max(4, w.length - 2)) : w);
const encaja = (palabra: string, termino: string) => palabra === termino || (termino.length > 3 && palabra.startsWith(raiz(termino)));

/** Título y fecha de un informe a partir de su primera página; si no se encuentran, del nombre del fichero. */
function titulo(fichero: string, p1: string): string {
  const lineas = p1.split('\n').map((l) => l.trim()).filter(Boolean);
  // La primera línea con texto normal que no sea la cabecera de la entidad ni un rótulo en mayúsculas espaciadas.
  const i = lineas.findIndex((l, k) => k > 0 && l.length >= 4 && l.length <= 60 && !/^(\S )+\S$/.test(l) && !/banca privada|documento para/i.test(l));
  if (i >= 0) {
    const sigue = lineas[i + 1];
    return sigue && /^[a-zñáéíóú]/.test(sigue) && sigue.length <= 40 ? `${lineas[i]} ${sigue}` : lineas[i]!;
  }
  return fichero.replace(/\.pdf$/i, '').replace(/^\d+[_ -]*/, '').replace(/[_-]+/g, ' ');
}

function publicado(p1: string): string | null {
  const m = normalizar(p1).match(new RegExp(`(\\d{1,2}) de (${MESES.join('|')}) de (\\d{4})`));
  return m ? `${m[3]}-${String(MESES.indexOf(m[2]!) + 1).padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null;
}

/**
 * Lee un informe en PDF, página a página. Quita lo que se repite en casi todas las páginas (cabeceras y pies del banco:
 * avisos legales, «documento para clientes»…), que no aporta y confundiría la búsqueda.
 */
export async function leerInformeBanco(fichero: string, bytes: Uint8Array): Promise<InformeBanco> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const doc = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(doc, { mergePages: false });
  return informeBancoDePaginas(fichero, text as string[]);
}

/** El mismo informe, a partir del texto de sus páginas ya extraído (el que guarda la base: bronze.paginas_pdf). */
export function informeBancoDePaginas(fichero: string, paginas: string[]): InformeBanco {
  const veces = new Map<string, number>();
  for (const p of paginas) for (const l of new Set(p.split('\n').map((x) => x.trim()).filter(Boolean))) veces.set(l, (veces.get(l) ?? 0) + 1);
  const repetida = (l: string) => paginas.length >= 3 && (veces.get(l) ?? 0) > paginas.length / 2;
  const limpias = paginas.map((p) => p.split('\n').map((x) => x.trim()).filter((l) => l && !repetida(l)).join('\n'));
  return { fichero, titulo: titulo(fichero, paginas[0] ?? ''), publicado: publicado(paginas[0] ?? ''), paginas: limpias };
}

export interface Hallazgo {
  informe: string;
  fichero: string;
  publicado: string | null;
  pagina: number;
  extracto: string;
  puntos: number;
}

/** BM25 sobre las páginas de todos los informes. Devuelve las mejores, con el trozo de la página donde más se habla de ello. */
export function buscar(informes: InformeBanco[], consulta: string, max = 3): Hallazgo[] {
  const ts = terminos(consulta);
  if (!ts.length) return [];
  const docs = informes.flatMap((inf) => inf.paginas.map((texto, i) => ({ inf, pagina: i + 1, texto, palabras: normalizar(texto).split(/[^a-z0-9ñ]+/).filter(Boolean) })));
  const media = docs.reduce((s, d) => s + d.palabras.length, 0) / Math.max(1, docs.length);
  const idf = new Map(ts.map((t) => {
    const n = docs.filter((d) => d.palabras.some((w) => encaja(w, t))).length;
    return [t, Math.log(1 + (docs.length - n + 0.5) / (n + 0.5))];
  }));
  // Poca penalización por longitud: una portada corta que solo anuncia el tema no debe ganar al artículo que lo explica.
  const k1 = 1.5;
  const b = 0.3;
  const puntuados = docs.map((d) => {
    let puntos = 0;
    let distintos = 0;
    for (const t of ts) {
      const tf = d.palabras.filter((w) => encaja(w, t)).length;
      if (!tf) continue;
      distintos++;
      puntos += idf.get(t)! * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * d.palabras.length) / media)));
    }
    // Premia las páginas que hablan de todo lo que se pregunta, no solo de una palabra.
    return { d, puntos: puntos * (distintos / ts.length) };
  }).filter((x) => x.puntos > 0).sort((a, b2) => b2.puntos - a.puntos);
  return puntuados.slice(0, max).map(({ d, puntos }) => ({
    informe: d.inf.titulo, fichero: d.inf.fichero, publicado: d.inf.publicado, pagina: d.pagina, extracto: extracto(d.texto, ts), puntos: Math.round(puntos * 100) / 100,
  }));
}

/** El trozo de la página (unas líneas seguidas, hasta ~600 caracteres) con más palabras de la pregunta. */
function extracto(texto: string, ts: string[], largo = 600): string {
  const lineas = texto.split('\n');
  const valor = lineas.map((l) => normalizar(l).split(/[^a-z0-9ñ]+/).filter((w) => ts.some((t) => encaja(w, t))).length);
  let mejor = { desde: 0, hasta: 0, puntos: -1 };
  // La ventana empieza en una línea que habla del tema (si ninguna, en la primera).
  for (let i = 0; i < lineas.length; i++) {
    if (!valor[i] && (mejor.puntos >= 0 || valor.some((v) => v > 0))) continue;
    let n = 0;
    let puntos = 0;
    let j = i;
    while (j < lineas.length && n + lineas[j]!.length <= largo) {
      n += lineas[j]!.length + 1;
      puntos += valor[j]!;
      j++;
    }
    if (puntos > mejor.puntos) mejor = { desde: i, hasta: Math.max(j, i + 1), puntos };
  }
  const trozo = lineas.slice(mejor.desde, mejor.hasta).join(' ')
    // Rótulos en mayúsculas espaciadas («M AT E R I A S P R I M A S»): no se leen y no aportan.
    .replace(/(?:\b\p{Lu}{1,2}\s){3,}\p{Lu}{1,2}\b/gu, ' ')
    // Palabras partidas con guion al final de línea («cerca‐ na»).
    .replace(/(\p{L})[‐-]\s+(\p{Ll})/gu, '$1$2')
    .replace(/\s+/g, ' ').trim();
  return `${mejor.desde > 0 ? '… ' : ''}${trozo.length > largo ? `${trozo.slice(0, largo).replace(/\s\S*$/, '')} …` : trozo}${mejor.hasta < lineas.length && trozo.length <= largo ? ' …' : ''}`;
}

/**
 * Quita de todos los informes las líneas que se repiten en tres o más de ellos: la cabecera y el pie de la entidad,
 * los avisos legales… (dentro de cada informe ya se quitó lo que se repite en casi todas sus páginas).
 */
export function quitarComunes(informes: InformeBanco[]): InformeBanco[] {
  const en = new Map<string, Set<string>>();
  for (const inf of informes) for (const p of inf.paginas) for (const l of p.split('\n')) (en.get(l) ?? en.set(l, new Set()).get(l)!).add(inf.fichero);
  if (informes.length < 3) return informes;
  return informes.map((inf) => ({ ...inf, paginas: inf.paginas.map((p) => p.split('\n').filter((l) => (en.get(l)?.size ?? 0) < 3).join('\n')) }));
}

/** Busca y apunta los porcentajes de cada trozo como cifras, con su página como fuente. La comparten el cliente y la gestora. */
export async function buscarEnInformes(datos: Datos, consulta: string, max = 3, prefijo = 'informes') {
  const informes = (await datos.informes?.()) ?? [];
  if (!informes.length) throw new ErrorHerramienta('no_encontrada', 'No hay informes del banco cargados.');
  const hallazgos = buscar(informes, consulta, max);
  const r = new Registro(prefijo);
  const cifras: Cifra[] = [];
  hallazgos.forEach((h, i) => {
    for (const [k, n] of extraerNumeros(h.extracto).entries()) {
      if (n.unidad !== '%' && n.unidad !== 'pp') continue;
      const ev = [pdf(h.fichero, h.pagina)];
      const etiqueta = `Dato del informe «${h.informe}», p. ${h.pagina}`;
      if (n.unidad === '%') r.pctDirecto(`${i + 1}.${k}`, etiqueta, new Decimal(n.valor), ev, 'leído tal cual del informe');
      else r.pp(`${i + 1}.${k}`, etiqueta, new Decimal(n.valor), ev, 'leído tal cual del informe');
    }
  });
  cifras.push(...r.cifras);
  const avisos = hallazgos.length
    ? ['Son textos de los informes del banco: cuéntalos como opinión o previsión del banco, con el informe y la página, no como algo que dice Hedge ni como una certeza. No los cruces tú con la cartera del cliente.']
    : [`No he encontrado nada sobre «${consulta}» en los informes del banco (${informes.map((x) => x.titulo).join(', ')}). Dilo así; no lo completes con lo que sepas tú.`];
  return {
    datos: { consulta, informes: informes.map((x) => ({ informe: x.titulo, fichero: x.fichero, publicado: x.publicado, paginas: x.paginas.length })), resultados: hallazgos.map(({ puntos: _p, ...h }) => h) },
    cifras,
    avisos,
  };
}

export const ENTRADA_BUSCAR = z.object({
  consulta: z.string().min(2).max(200).describe('Qué buscar, con las palabras del tema: «petróleo», «tipos del BCE», «bolsa japonesa yen», «duración renta fija»'),
  max: z.number().int().min(1).max(6).optional().describe('Cuántas páginas devolver (3 si no se indica)'),
});

export const DESCRIPCION_BUSCAR =
  'Busca en los informes del banco (perspectivas, notas de mercado, renta fija, comité, calendario y riesgos) y devuelve las páginas donde se habla del tema, con el trozo literal, el informe y la página. Para "¿qué dice el banco de…?", "¿qué esperan del petróleo / los tipos / el yen?" o "¿por qué piensan eso?". Cita siempre informe y página.';

export const buscarInformes = definir({
  nombre: 'buscar_informes',
  descripcion: DESCRIPCION_BUSCAR,
  entrada: ENTRADA_BUSCAR,
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  soloBancaPrivada: true,
  porCartera: 'opcional',
  ejecutar: (e, ctx) => buscarEnInformes(ctx.datos, e.consulta, e.max),
});
