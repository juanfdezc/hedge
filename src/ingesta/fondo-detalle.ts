import { cortar } from '../almacen';
import Decimal from 'decimal.js';
import type { PaginaPdf } from './pdf';

/**
 * Todo lo demás que trae la ficha de un fondo (decisión 66), leído por el código con la página y la frase de cada dato:
 *
 * - los escenarios de rentabilidad del KID (tensión, desfavorable, moderado y favorable, a 1 año y al plazo recomendado);
 * - las rentabilidades de cada año y las acumuladas (en el año, 1, 3, 5 y 10 años, desde el inicio), con las del índice;
 * - las listas: principales posiciones y repartos por sector, país, clase de activo, divisa y calidad crediticia;
 * - los datos sueltos: patrimonio, valor liquidativo, fecha de lanzamiento, volatilidad, Sharpe, inversión mínima,
 *   depositario, gestor, domicilio, categoría, artículo SFDR, duración, TIR de la cartera, rating medio…
 *
 * Una tabla que no cuadra (un reparto que suma más de 100) no se usa: se dice que no se ha sabido leer. Lo que no está, no
 * se supone. Los números del documento se leen en el formato que traigan («7,270 EUR» en un KID español de una gestora
 * irlandesa, «18,09%» o «11.75»).
 */

export type UnidadDato = '%' | 'EUR' | 'nivel' | 'texto' | 'fecha' | 'anios';

export interface DatoFicha {
  id: string;
  /** Lo que es, en palabras de cliente. */
  etiqueta: string;
  /** Número como texto decimal con punto ("173.4"), fecha AAAA-MM-DD o texto. */
  valor: string;
  unidad: UnidadDato;
  pagina: number;
  frase: string;
}

export type IdEscenario = 'tension' | 'desfavorable' | 'moderado' | 'favorable';

export interface Escenario {
  id: IdEscenario;
  /** Lo que podría recibir tras costes, por columna (una por plazo), en la divisa del ejemplo. */
  importes: (string | null)[];
  /** Rendimiento medio cada año, por columna. */
  pcts: (string | null)[];
}

export interface Escenarios {
  /** Importe del ejemplo («10.000»). */
  inversion: string | null;
  divisa: string;
  /** Años de cada columna («1», «5»). */
  plazos: string[];
  filas: Escenario[];
  pagina: number;
  frase: string;
}

export interface FilaAnio {
  anio: number;
  fondo: string;
  indice: string | null;
}

export interface FilaPlazo {
  /** «en_el_anio», «1_anio», «3_anios», «5_anios», «10_anios», «desde_inicio», «1_mes»… */
  id: string;
  plazo: string;
  fondo: string;
  indice: string | null;
  anualizada: boolean;
}

export type IdLista = 'posiciones' | 'sectores' | 'paises' | 'activos' | 'divisas' | 'rating';

export interface FilaLista {
  nombre: string;
  /** Peso en %, texto decimal con punto. */
  peso: string;
  /** Si la tabla trae una segunda columna (el índice), su peso. */
  indice: string | null;
}

export interface ListaFicha {
  id: IdLista;
  titulo: string;
  filas: FilaLista[];
  /** Suma de los pesos del fondo. */
  suma: string;
  pagina: number;
  frase: string;
}

export interface DetalleFondo {
  escenarios: Escenarios | null;
  porAnio: { filas: FilaAnio[]; pagina: number; frase: string; delGrafico: boolean } | null;
  acumuladas: { filas: FilaPlazo[]; pagina: number; frase: string } | null;
  listas: ListaFicha[];
  datos: DatoFicha[];
  /** Lo que estaba pero no se ha sabido leer. */
  sinLeer: string[];
}

const MAX_FRASE = 240;
const plano = (t: string) => t.replace(/\s+/g, ' ').trim();
const recorta = (t: string) => {
  const f = plano(t);
  return f.length > MAX_FRASE ? `${f.slice(0, MAX_FRASE - 1).trimEnd()}…` : f;
};
/** Letras de cualquier idioma, para los límites de palabra (el \b de JavaScript no ve la «é»). */
const L = '\\p{L}';

/**
 * Un número tal como lo escribe el documento → texto decimal con punto. `importe`: un solo separador seguido de tres cifras
 * es de miles («7,270 EUR», «10.000 €»); en un porcentaje, siempre decimal («4.090» no existe en un peso).
 */
export function numeroDe(t: string, importe = false): string | null {
  let s = t.trim().replace(/[−–]/g, '-').replace(/(\d)[\s  '](?=\d{3}(?!\d))/g, '$1');
  const negativo = /^\(.*\)$/.test(s);
  s = s.replace(/[()+]/g, '');
  if (!/^-?\d[\d.,]*$/.test(s)) return null;
  const puntos = (s.match(/\./g) ?? []).length;
  const comas = (s.match(/,/g) ?? []).length;
  if (puntos && comas) {
    const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    s = s.split(dec === '.' ? ',' : '.').join('').replace(dec, '.');
  } else if (puntos + comas > 1) {
    s = s.replace(/[.,]/g, '');
  } else if (puntos + comas === 1) {
    const sep = puntos ? '.' : ',';
    const tras = s.split(sep)[1]!;
    s = importe && tras.length === 3 ? s.replace(sep, '') : s.replace(sep, '.');
  }
  try {
    const d = new Decimal(s);
    // Con los decimales que trae el documento: «4,0» es «4.0», no «4».
    return (negativo ? d.neg() : d).toFixed(s.split('.')[1]?.length ?? 0);
  } catch {
    return null;
  }
}

/** Un porcentaje en el texto: «-27.30%», «18,09 %», «−0,6%». */
const PCT = /(?<![\d.,])([-−–+]?\d{1,4}(?:[.,]\d{1,3})?)\s?%/gu;
/** Un importe con su divisa detrás («7,270 EUR», «10.540 €») o delante («€ 10,540»). */
const IMPORTE = /(?<![\d.,])(?:([-−]?\d{1,3}(?:[.,\s ]\d{3})*(?:[.,]\d{1,2})?|[-−]?\d+(?:[.,]\d{1,2})?)\s?(EUR|USD|GBP|CHF|€|\$|£)|(EUR|USD|GBP|€|\$|£)\s?([-−]?\d{1,3}(?:[.,\s ]\d{3})*(?:[.,]\d{1,2})?))(?![\d])/gu;
const DIVISA: Record<string, string> = { '€': 'EUR', $: 'USD', '£': 'GBP' };

function importes(t: string): { valor: string; divisa: string; i: number }[] {
  return [...t.matchAll(IMPORTE)].map((m) => ({ valor: numeroDe(m[1] ?? m[4]!, true)!, divisa: DIVISA[m[2] ?? m[3]!] ?? (m[2] ?? m[3]!), i: m.index! })).filter((x) => x.valor !== null);
}
function porcentajes(t: string): { valor: string; i: number }[] {
  return [...t.matchAll(PCT)].map((m) => ({ valor: numeroDe(m[1]!)!, i: m.index! })).filter((x) => x.valor !== null);
}

interface Sitio {
  pagina: PaginaPdf;
  i: number;
  fin: number;
}
function primero(paginas: PaginaPdf[], re: RegExp, desde = 0): Sitio | null {
  for (const p of paginas) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    g.lastIndex = p === paginas[0] ? desde : 0;
    const m = g.exec(p.texto);
    if (m) return { pagina: p, i: m.index, fin: m.index + m[0].length };
  }
  return null;
}

// ——— Escenarios de rentabilidad (Reglamento Delegado (UE) 2017/653, anexo V) ———

const ETIQUETAS_ESCENARIO: [IdEscenario, string][] = [
  ['tension', '(?:tensi[oó]n|estr[eé]s|stress)'],
  ['desfavorable', '(?:desfavorable|unfavou?rable|pessimistic)'],
  ['moderado', '(?:moderado|moderate|neutral|intermedio)'],
  ['favorable', '(?:favorable|favou?rable|optimistic)'],
];
const ESCENARIO = (e: string) => new RegExp(`(?<!${L})(?:escenario\\s+)?${e}(?!${L})`, 'giu');
const INICIO_ESCENARIOS = /escenarios de rentabilidad|performance scenarios/i;
const FIN_ESCENARIOS = /¿qu[eé] pasa si|what happens if|¿cu[aá]les son los costes|what are the costs|costes a lo largo del tiempo|costs over time/i;

function escenarios(paginas: PaginaPdf[]): Escenarios | null {
  const ini = primero(paginas, INICIO_ESCENARIOS);
  if (!ini) return null;
  // La sección puede seguir en la página siguiente.
  const desdeP = paginas.indexOf(ini.pagina);
  let texto = ini.pagina.texto.slice(ini.i);
  for (const p of paginas.slice(desdeP + 1, desdeP + 2)) if (!FIN_ESCENARIOS.test(texto)) texto += `\n${p.texto}`;
  const fin = FIN_ESCENARIOS.exec(texto);
  if (fin) texto = texto.slice(0, fin.index);
  // El ejemplo de inversión y los plazos de las columnas, antes de la primera fila.
  const ej = /(?:ejemplo de inversi[oó]n|investment example|inversi[oó]n(?: de)?|example investment)\s*:?\s*([^\n]{0,30})/i.exec(texto);
  const inv = ej ? importes(ej[1]!)[0] : undefined;
  let desde = ej ? ej.index + ej[0].length : 0;
  const plazos: string[] = [];
  const cabecera = texto.slice(0, Math.max(desde, (ESCENARIO(ETIQUETAS_ESCENARIO[0]![1]).exec(texto.slice(desde))?.index ?? 0) + desde));
  for (const m of cabecera.matchAll(/(?:despu[eé]s de|tras|after|salida a los|exit after)\s*(\d{1,2}(?:[.,]5)?)\s*(?:a[ñn]os?|years?)/gi)) {
    const v = m[1]!.replace(',', '.');
    if (!plazos.includes(v)) plazos.push(v);
  }
  // Cada fila: desde su etiqueta hasta la etiqueta de la siguiente.
  const sitios = ETIQUETAS_ESCENARIO.map(([id, e]) => {
    const g = ESCENARIO(e);
    g.lastIndex = desde;
    let m: RegExpExecArray | null;
    // La primera vez que la etiqueta va seguida de cifras (las frases de explicación no las tienen).
    while ((m = g.exec(texto))) {
      const tras = texto.slice(m.index + m[0].length, m.index + m[0].length + 220);
      if (importes(tras).length || porcentajes(tras).length) return { id, i: m.index, fin: m.index + m[0].length };
    }
    return null;
  });
  if (sitios.filter(Boolean).length < 3) return null;
  const filas: Escenario[] = [];
  const ordenados = sitios.filter(Boolean).sort((a, b) => a!.i - b!.i) as { id: IdEscenario; i: number; fin: number }[];
  for (const [k, s] of ordenados.entries()) {
    const hasta = ordenados[k + 1]?.i ?? Math.min(texto.length, s.fin + 400);
    const trozo = texto.slice(s.fin, hasta);
    const imps = importes(trozo).map((x) => x.valor);
    const pcts = porcentajes(trozo).map((x) => x.valor);
    if (!imps.length && !pcts.length) continue;
    filas.push({ id: s.id, importes: imps.slice(0, Math.max(plazos.length, 1)), pcts: pcts.slice(0, Math.max(plazos.length, 1)) });
    desde = hasta;
  }
  // Un importe por plazo: si no hay plazos en la cabecera, tantos como columnas tenga la fila más larga.
  const columnas = Math.max(...filas.map((f) => Math.max(f.importes.length, f.pcts.length)));
  if (!plazos.length && columnas === 1) plazos.push('1');
  if (filas.length < 3 || plazos.length < columnas) return null;
  const divisa = inv?.divisa ?? importes(texto.slice(ordenados[0]!.fin))[0]?.divisa ?? 'EUR';
  return { inversion: inv?.valor ?? null, divisa, plazos, filas, pagina: ini.pagina.pagina, frase: recorta(texto.slice(ordenados[0]!.i, ordenados[0]!.i + 200)) };
}

// ——— Rentabilidades ———

const INICIO_ANIOS = /rentabilidad(?:es)? (?:hist[oó]ricas?|pasadas?|anual(?:es)?|por a[ñn]os|a[ñn]o (?:a|por) a[ñn]o|de cada a[ñn]o|en a[ñn]os naturales)|hist[oó]rico de rentabilidad(?:es)?|rendimiento(?:s)? (?:hist[oó]ricos?|pasados?)|past performance|calendar year (?:performance|returns)|annual (?:performance|returns)|discrete (?:annual|calendar year) (?:performance|returns)|year[- ]by[- ]year/i;
const ANIO = '(?<![\\d.,])((?:19|20)\\d\\d)(?![\\d.,%])';

function porAnio(paginas: PaginaPdf[]): DetalleFondo['porAnio'] {
  for (const p of paginas) {
    const g = new RegExp(INICIO_ANIOS.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = g.exec(p.texto))) {
      const ventana = p.texto.slice(m.index, m.index + 1400);
      // En filas: «2026 18,09% 11,09% 7,00%».
      const filas: FilaAnio[] = [];
      for (const f of ventana.matchAll(new RegExp(`${ANIO}\\s*:?\\s+([-−–+]?\\d{1,3}(?:[.,]\\d{1,2})?)\\s?%(?:\\s+([-−–+]?\\d{1,3}(?:[.,]\\d{1,2})?)\\s?%)?`, 'gu'))) {
        const anio = Number(f[1]);
        if (filas.some((x) => x.anio === anio)) continue;
        filas.push({ anio, fondo: numeroDe(f[2]!)!, indice: f[3] ? numeroDe(f[3])! : null });
      }
      if (filas.length >= 2) return { filas: filas.sort((a, b) => b.anio - a.anio), pagina: p.pagina, frase: recorta(cortar(ventana, 200)), delGrafico: false };
      // En un gráfico de barras: una línea con los años seguidos y, después, los porcentajes en el mismo orden.
      const anios = [...ventana.matchAll(new RegExp(ANIO, 'gu'))].map((x) => ({ a: Number(x[1]), i: x.index! }));
      let mejor: { a: number; i: number }[] = [];
      for (let i = 0; i < anios.length; i++) {
        const tramo = [anios[i]!];
        while (anios[i + tramo.length] && anios[i + tramo.length]!.a === tramo.at(-1)!.a + 1) tramo.push(anios[i + tramo.length]!);
        if (tramo.length > mejor.length) mejor = tramo;
      }
      if (mejor.length >= 3) {
        const tras = porcentajes(ventana.slice(mejor.at(-1)!.i + 4)).map((x) => x.valor);
        if (tras.length >= mejor.length) {
          const n = mejor.length;
          const conIndice = tras.length >= 2 * n;
          return {
            filas: mejor.map((x, k) => ({ anio: x.a, fondo: tras[k]!, indice: conIndice ? tras[n + k]! : null })).sort((a, b) => b.anio - a.anio),
            pagina: p.pagina, frase: recorta(cortar(ventana, 200)), delGrafico: true,
          };
        }
      }
    }
  }
  return null;
}

const PLAZOS: [string, string, RegExp, boolean][] = [
  ['1_mes', '1 mes', /1 mes|en el mes|1 month|1m\b/i, false],
  ['3_meses', '3 meses', /3 meses|3 months|3m\b/i, false],
  ['6_meses', '6 meses', /6 meses|6 months|6m\b/i, false],
  ['en_el_anio', 'en lo que va de año', /en el a[ñn]o|a[ñn]o en curso|en lo que va de a[ñn]o|ytd|year to date/i, false],
  ['1_anio', '1 año', /1 a[ñn]o|12 meses|1 year|1y\b|12 months/i, false],
  ['3_anios', '3 años', /3 a[ñn]os|3 years|3y\b/i, false],
  ['5_anios', '5 años', /5 a[ñn]os|5 years|5y\b/i, false],
  ['10_anios', '10 años', /10 a[ñn]os|10 years|10y\b/i, false],
  ['desde_inicio', 'desde el inicio', /desde (?:el |su )?(?:inicio|lanzamiento|creaci[oó]n)|since (?:inception|launch)|incep(?:tion|\.)?/i, false],
];
const INICIO_ACUMULADAS = /rentabilidad(?:es)? (?:acumuladas?|anualizadas?|a \d|por periodos?)|rendimiento(?:s)? acumulados?|cumulative (?:performance|returns)|annuali[sz]ed (?:performance|returns)|trailing returns|fund performance|rentabilidad(?:es)?\s*\n/i;

function acumuladas(paginas: PaginaPdf[]): DetalleFondo['acumuladas'] {
  const etiqueta = PLAZOS.map(([, , re]) => `(?:${re.source})`).join('|');
  const num = '([-−–+]?\\d{1,4}(?:[.,]\\d{1,2})?)\\s?%';
  for (const p of paginas) {
    const filas: FilaPlazo[] = [];
    const g = new RegExp(INICIO_ACUMULADAS.source, 'gi');
    let m: RegExpExecArray | null;
    let donde = -1;
    while ((m = g.exec(p.texto)) && filas.length < 2) {
      if (donde < 0) donde = m.index;
      const ventana = p.texto.slice(m.index, m.index + 900);
      const anualizada = /anuali[sz]ad/i.test(m[0]);
      for (const f of ventana.matchAll(new RegExp(`(?<!${L})(${etiqueta})\\s*:?\\s+${num}(?:\\s+${num})?`, 'giu'))) {
        const [id, plazo] = PLAZOS.find(([, , re]) => new RegExp(`^(?:${re.source})$`, 'i').test(f[1]!.trim())) ?? [];
        if (!id || filas.some((x) => x.id === id)) continue;
        filas.push({ id, plazo: plazo!, fondo: numeroDe(f[2]!)!, indice: f[3] ? numeroDe(f[3])! : null, anualizada });
      }
    }
    // Los destacados de una ficha, con la cifra delante: «18,09% en el año», «199,18% desde inicio».
    for (const f of p.texto.matchAll(new RegExp(`(?<![\\d.,])${num}\\s*\\n?\\s*(en el a[ñn]o|en el mes|desde (?:el )?inicio|ytd|since inception)(?!${L})`, 'giu'))) {
      const [id, plazo] = PLAZOS.find(([, , re]) => new RegExp(`^(?:${re.source})$`, 'i').test(f[2]!.trim())) ?? [];
      if (id && !filas.some((x) => x.id === id)) {
        filas.push({ id, plazo: plazo!, fondo: numeroDe(f[1]!)!, indice: null, anualizada: false });
        if (donde < 0) donde = f.index!;
      }
    }
    if (filas.length >= 2) {
      const orden = PLAZOS.map(([id]) => id);
      return { filas: filas.sort((a, b) => orden.indexOf(a.id) - orden.indexOf(b.id)), pagina: p.pagina, frase: recorta(p.texto.slice(Math.max(0, donde), Math.max(0, donde) + 200)) };
    }
  }
  return null;
}

// ——— Listas: posiciones y repartos ———

const LISTAS: [IdLista, string, RegExp][] = [
  ['posiciones', 'Principales posiciones', /principales (?:posiciones|inversiones|valores|participaciones|emisores|compa[ñn][ií]as|t[ií]tulos)|(?:top|mayores|primeras)\s*\d{1,2}\s*(?:posiciones|valores|inversiones|holdings|positions|emisores|issuers)?|top holdings|largest holdings|major holdings|ten largest|10 largest|top issuers/i],
  ['sectores', 'Reparto por sectores', /distribuci[oó]n sectorial|(?:reparto|desglose|distribuci[oó]n|exposici[oó]n|composici[oó]n) (?:por )?sector(?:es|ial)?|principales sectores|(?:equity )?sector (?:allocation|breakdown|exposure|weightings?|weights)|industry (?:allocation|breakdown)/i],
  ['paises', 'Reparto por países', /distribuci[oó]n geogr[aá]fica|(?:reparto|desglose|distribuci[oó]n|exposici[oó]n|composici[oó]n) (?:por )?(?:pa[ií]s(?:es)?|zonas?(?: geogr[aá]ficas?)?|regi[oó]n(?:es)?|geogr[aá]fic[ao]|[aá]reas? geogr[aá]ficas?)|country (?:allocation|breakdown|exposure|weights)|geographic(?:al)? (?:allocation|breakdown|exposure)|regional (?:allocation|breakdown)|location allocation/i],
  ['activos', 'Reparto por clase de activo', /distribuci[oó]n (?:de |por )?activos?|(?:reparto|distribuci[oó]n|composici[oó]n|desglose) (?:por|de la cartera por) (?:tipo de |clase de )?activos?|asset (?:allocation|breakdown|class breakdown|mix)/i],
  ['divisas', 'Reparto por divisas', /(?:distribuci[oó]n|exposici[oó]n|reparto|desglose) (?:por )?divisas?|currency (?:allocation|exposure|breakdown)/i],
  ['rating', 'Reparto por calidad crediticia', /(?:distribuci[oó]n|reparto|desglose) por (?:rating|calidad crediticia)|calidad crediticia|credit (?:quality|rating)(?: breakdown| allocation| distribution)?|rating (?:breakdown|allocation|distribution)/i],
];
const FILA = new RegExp(`^(.*?${L}.*?)\\s*[:.]*\\s+([-−–]?\\d{1,3}(?:[.,]\\d{1,2})?)\\s?%?(?:\\s+([-−–]?\\d{1,3}(?:[.,]\\d{1,2})?)\\s?%?)?\\s*$`, 'u');
/** Cabeceras de tabla que no son filas: «Peso (%)», «Fondo Índice», «Datos a 30/11/2026». */
const CABECERA = /^(?:peso|weight|%|fondo|fund|[ií]ndice|index|benchmark|datos|data|as (?:at|of)|a fecha|fuente|source|sector|pa[ií]s|country|nombre|name|security|valor|emisor|issuer|location|category|share)\b/i;

function lista(paginas: PaginaPdf[], id: IdLista, titulo: string, re: RegExp): ListaFicha | 'sin_cuadrar' | null {
  let sinCuadrar = false;
  for (const p of paginas) {
    const g = new RegExp(re.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = g.exec(p.texto))) {
      const iniLinea = p.texto.lastIndexOf('\n', m.index) + 1;
      const finLinea = p.texto.indexOf('\n', m.index) < 0 ? p.texto.length : p.texto.indexOf('\n', m.index);
      if (m.index - iniLinea > 4 || finLinea - iniLinea > 70) continue;
      const lineas = p.texto.slice(finLinea, finLinea + 1600).split('\n').map(plano).filter(Boolean);
      const filas: FilaLista[] = [];
      let saltadas = 0;
      for (const l of lineas) {
        const f = FILA.exec(l);
        const nombre = f?.[1]!.replace(/^\d{1,2}[.)]\s+/, '').replace(/[\s:.·-]+$/, '').trim();
        if (f && nombre && (nombre.length >= 2 || /^[A-D][+-]?$/.test(nombre)) && nombre.length <= 70 && !CABECERA.test(nombre) && !/\d{2}[/.-]\d{2}[/.-]\d{2,4}/.test(l)) {
          const peso = numeroDe(f[2]!)!;
          if (new Decimal(peso).lt(0) || new Decimal(peso).gt(100)) break;
          filas.push({ nombre, peso, indice: f[3] ? numeroDe(f[3])! : null });
          if (filas.length >= 30) break;
          continue;
        }
        if (filas.length) break;
        // Antes de la primera fila, unas pocas líneas de cabecera («Peso (%)», «Datos de 3T 2026»).
        if (++saltadas > 3) break;
      }
      if (filas.length < 2) continue;
      const suma = filas.reduce((s, f) => s.add(f.peso), new Decimal(0));
      // Un reparto suma 100 (con redondeos y lo que no entra en la ficha, menos); si pasa de 100, se ha leído mal.
      if (suma.gt(id === 'posiciones' ? 100 : 101)) {
        sinCuadrar = true;
        continue;
      }
      return { id, titulo, filas, suma: suma.toString(), pagina: p.pagina, frase: recorta(`${m[0]} ${lineas.slice(0, 3).join(' · ')}`) };
    }
  }
  return sinCuadrar ? 'sin_cuadrar' : null;
}

// ——— Datos sueltos ———

type Lector = 'pct' | 'eur' | 'nivel' | 'entero' | 'texto' | 'fecha' | 'millones' | 'anios';
interface Campo {
  id: string;
  etiqueta: string;
  re: RegExp;
  lector: Lector;
}

const CAMPOS: Campo[] = [
  { id: 'valor_liquidativo', etiqueta: 'Valor liquidativo (precio de cada participación)', re: /valor liquidativo(?: \(?nav\)?)?|net asset value(?: per share)?|\bnav(?: per share)?\b|precio de la participaci[oó]n/i, lector: 'nivel' },
  { id: 'patrimonio', etiqueta: 'Patrimonio del fondo, en millones', re: /patrimonio(?: del fondo| total| gestionado)?|activos bajo gesti[oó]n|volumen gestionado|tama[ñn]o del fondo|fund size|total net assets|\baum\b|assets under management|fund assets/i, lector: 'millones' },
  { id: 'lanzamiento', etiqueta: 'Fecha de lanzamiento', re: /fecha de (?:creaci[oó]n|lanzamiento|constituci[oó]n|inicio|registro)|(?:inception|launch)(?: date)?|fund launch(?: date)?|share class launch/i, lector: 'fecha' },
  { id: 'volatilidad', etiqueta: 'Volatilidad', re: /volatilidad(?: anualizada| anual| hist[oó]rica)?|(?:annuali[sz]ed )?volatility|desviaci[oó]n (?:t[ií]pica|est[aá]ndar)|standard deviation/i, lector: 'pct' },
  { id: 'sharpe', etiqueta: 'Ratio de Sharpe', re: /(?:ratio de )?sharpe(?: ratio)?/i, lector: 'nivel' },
  { id: 'beta', etiqueta: 'Beta', re: /(?<!\p{L})beta(?!\p{L})/iu, lector: 'nivel' },
  { id: 'tracking_error', etiqueta: 'Tracking error (cuánto se separa de su índice)', re: /tracking error|error de seguimiento/i, lector: 'pct' },
  { id: 'inversion_minima', etiqueta: 'Inversión mínima', re: /inversi[oó]n m[ií]nima(?: inicial)?|m[ií]nimo de (?:inversi[oó]n|suscripci[oó]n)|suscripci[oó]n m[ií]nima|minimum (?:initial )?(?:investment|subscription)/i, lector: 'eur' },
  { id: 'num_posiciones', etiqueta: 'Número de posiciones', re: /n[uú]mero de (?:posiciones|valores|emisores|compa[ñn][ií]as|t[ií]tulos|empresas)|n[º°]\s*de (?:posiciones|valores)|number of (?:holdings|positions|securities|issuers|stocks|companies)/i, lector: 'entero' },
  { id: 'comision_gestion', etiqueta: 'Comisión de gestión', re: /comisi[oó]n (?:de )?gesti[oó]n(?! (?:sobre|de) (?:resultados|rendimiento))(?: sobre patrimonio)?|annual management (?:fee|charge)|management fee/i, lector: 'pct' },
  { id: 'comision_deposito', etiqueta: 'Comisión de depósito', re: /comisi[oó]n de dep[oó]sito|depositary fee|custody fee/i, lector: 'pct' },
  { id: 'duracion', etiqueta: 'Duración de la cartera (años)', re: /duraci[oó]n(?: modificada| efectiva| media| de la cartera)?|(?:modified |effective |average )?duration/i, lector: 'anios' },
  { id: 'tir_cartera', etiqueta: 'Rentabilidad a vencimiento de la cartera (TIR)', re: /tir(?: media)?(?: de la cartera| bruta)?|rentabilidad (?:a vencimiento|bruta a vencimiento)|yield to (?:maturity|worst)|\bytm\b|\bytw\b/i, lector: 'pct' },
  { id: 'depositario', etiqueta: 'Depositario', re: /(?:entidad )?depositari[oa]|depositary|custodian/i, lector: 'texto' },
  { id: 'gestor', etiqueta: 'Gestor del fondo', re: /(?:gestor(?:es)?(?: del fondo)?|equipo gestor|fund managers?|portfolio managers?)\s*:/i, lector: 'texto' },
  { id: 'domicilio', etiqueta: 'País donde está registrado', re: /pa[ií]s de (?:registro|domicilio|origen)|domicilio(?: del fondo)?|(?:fund )?domicile/i, lector: 'texto' },
  { id: 'categoria', etiqueta: 'Categoría', re: /categor[ií]a (?:morningstar|cnmv|vdos|del fondo)|vocaci[oó]n(?: inversora)?|morningstar category|fund category|sector (?:ia|investment association)/i, lector: 'texto' },
  { id: 'estructura', etiqueta: 'Estructura legal', re: /estructura (?:legal|jur[ií]dica)|forma jur[ií]dica|legal (?:structure|form)|fund type\s*:/i, lector: 'texto' },
];

const TRAS_ETIQUETA = /\s*(?:\([^)\n]{0,30}\))?\s*[:.]?\s*/y;
const FIN_TEXTO = /\n|\s{3,}|(?<=[a-záéíóú)])\.\s|\s(?=(?:ISIN|Gestora|Depositario|Pa[ií]s|Fecha|Comisi[oó]n|Valoraci[oó]n|Hora|Cierre|C[oó]digo|Activos|N[uú]mero|Estructura|Divisa|Categor[ií]a|Management|Depositary|Custodian|Domicile|Launch|Fund size|Currency)\b[^:\n]{0,25}:)/u;

function leerCampo(t: string, desde: number, lector: Lector): { valor: string; fin: number } | null {
  TRAS_ETIQUETA.lastIndex = desde;
  TRAS_ETIQUETA.exec(t);
  const i = TRAS_ETIQUETA.lastIndex || desde;
  const v = t.slice(i, i + 90);
  if (lector === 'texto') {
    // «El depositario de VIS es Brown Brothers…»: lo que va detrás del verbo.
    const linea = plano(v.split(FIN_TEXTO)[0]!).replace(/^(?:del? [^,:]{1,30}? )?(?:es|ser[aá]|is)\s+/i, '').replace(/[,;:.]$/, '');
    // Un texto que empieza por cifra o es muy corto no es un nombre («Depositario 0,08 %»).
    if (linea.length < 3 || linea.length > 80 || /^[\d%]/.test(linea) || !new RegExp(L, 'u').test(linea)) return null;
    return { valor: linea, fin: i + linea.length };
  }
  if (lector === 'fecha') {
    const m = /^(\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?\s+(?:de\s+)?[a-záéíóú]+\s+(?:de\s+)?\d{4}|[a-z]+\s+\d{1,2},?\s+\d{4})/i.exec(v);
    return m ? { valor: m[0], fin: i + m[0].length } : null;
  }
  if (lector === 'pct') {
    const m = /^(?:[a-zA-Záéíóú() ]{0,24}?)\s?([-−–]?\d{1,3}(?:[.,]\d{1,3})?)\s?%|^(?:[a-zA-Záéíóú() ]{0,24}?)\s?([-−–]?\d{1,3}[.,]\d{1,3})(?![\d%])/.exec(v);
    if (!m) return null;
    return { valor: numeroDe(m[1] ?? m[2]!)!, fin: i + m[0].length };
  }
  if (lector === 'millones') {
    const m = /^(?:(EUR|USD|GBP|€|\$|£)\s?)?(\d{1,3}(?:[.,\s]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s?(mil millones|millones|mill?\.?|mn|mm|m|bn|billion|million|M)?\s*(?:de\s+)?(EUR|USD|GBP|euros?|d[oó]lares|€|\$|£)?(?![\p{L}\d])/iu.exec(v);
    if (!m) return null;
    const escala = m[3]?.toLowerCase();
    let n = new Decimal(numeroDe(m[2]!, true)!);
    if (escala === 'bn' || escala === 'billion' || escala === 'mil millones') n = n.mul(1000);
    else if (!escala) n = n.div(1_000_000);
    // Sin escala y menos de un millón no es un patrimonio (sería un número suelto).
    if (n.lt(0.1)) return null;
    const divisa = DIVISA[m[1] ?? m[4] ?? ''] ?? (/^(usd|d[oó]lares)$/i.test(m[1] ?? m[4] ?? '') ? 'USD' : /^gbp$/i.test(m[1] ?? m[4] ?? '') ? 'GBP' : 'EUR');
    return { valor: `${n.toDecimalPlaces(2).toString()}|${divisa}`, fin: i + m[0].length };
  }
  if (lector === 'eur') {
    const imp = importes(v)[0];
    if (imp && imp.i < 20) return { valor: `${imp.valor}|${imp.divisa}`, fin: i + imp.i + 10 };
    const p = /^(\d+)\s*participaci[oó]n(?:es)?|^(\d+)\s*(?:shares?|units?)/i.exec(v);
    return p ? { valor: `${p[1] ?? p[2]} participación`, fin: i + p[0].length } : null;
  }
  if (lector === 'anios') {
    const m = /^(?:[a-zA-Záéíóú() ]{0,20}?)\s?(\d{1,2}(?:[.,]\d{1,2})?)\s?(?:a[ñn]os|years|yrs)?(?![\d%])/.exec(v);
    if (!m || !/[.,]|a[ñn]os|years|yrs/.test(m[0])) return null;
    return { valor: numeroDe(m[1]!)!, fin: i + m[0].length };
  }
  const m = lector === 'entero' ? /^(?:[a-zA-Záéíóú() ]{0,20}?)\s?(\d{1,5})(?![\d.,%])/.exec(v) : /^(?:[a-zA-Záéíóú() ]{0,20}?)\s?([-−–]?\d{1,6}(?:[.,]\d{1,4})?)(?![\d%]|[.,]\d)/.exec(v);
  if (!m) return null;
  return { valor: numeroDe(m[1]!)!, fin: i + m[0].length };
}

const MESES: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};
function fechaIso(t: string, ingles: boolean): string | null {
  const sin = t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  let d: number, mes: number, a: number;
  let m: RegExpExecArray | null;
  if ((m = /(\d{4})-(\d{2})-(\d{2})/.exec(sin))) [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(sin))) {
    [d, mes, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (ingles && d <= 12 && mes <= 12 && d !== mes) return null;
    if (mes > 12) [d, mes] = [mes, d];
  } else if ((m = /(\d{1,2})(?:st|nd|rd|th)?\s+(?:de\s+)?([a-z]+)\s+(?:de\s+)?(\d{4})/.exec(sin)) && MESES[m[2]!]) [d, mes, a] = [Number(m[1]), MESES[m[2]!]!, Number(m[3])];
  else if ((m = /([a-z]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(sin)) && MESES[m[1]!]) [d, mes, a] = [Number(m[2]), MESES[m[1]!]!, Number(m[3])];
  else return null;
  if (mes < 1 || mes > 12 || d < 1 || d > 31 || a < 1950 || a > 2100) return null;
  return `${a}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const PAISES: Record<string, string> = { ES: 'España', LU: 'Luxemburgo', IE: 'Irlanda', FR: 'Francia', DE: 'Alemania', GB: 'Reino Unido', NL: 'Países Bajos', IT: 'Italia', BE: 'Bélgica', AT: 'Austria', CH: 'Suiza', US: 'Estados Unidos', PT: 'Portugal', LI: 'Liechtenstein' };

function datos(paginas: PaginaPdf[], ingles: boolean, isin: { valor: string; pagina: number; frase: string } | null, nombre: string | null): DatoFicha[] {
  const fuera: DatoFicha[] = [];
  for (const c of CAMPOS) {
    let hecho = false;
    for (const p of paginas) {
      if (hecho) break;
      const g = new RegExp(c.re.source, c.re.flags.includes('u') ? 'giu' : 'gi');
      let m: RegExpExecArray | null;
      while ((m = g.exec(p.texto))) {
        // Los destacados de una ficha llevan la cifra encima de su etiqueta: «187,43 / valor liquidativo».
        const encima = c.id === 'valor_liquidativo' ? /(?:^|\n)\s*(\d{1,6}(?:[.,]\d{1,4})?)\s*\n\s*$/.exec(p.texto.slice(Math.max(0, m.index - 20), m.index)) : null;
        const l = encima ? { valor: numeroDe(encima[1]!)!, fin: m.index + m[0].length } : leerCampo(p.texto, m.index + m[0].length, c.lector);
        if (!l) continue;
        let valor = l.valor;
        let unidad: UnidadDato = c.lector === 'pct' ? '%' : c.lector === 'fecha' ? 'fecha' : c.lector === 'texto' ? 'texto' : c.lector === 'anios' ? 'anios' : 'nivel';
        let etiqueta = c.etiqueta;
        if (c.lector === 'fecha') {
          const iso = fechaIso(valor, ingles);
          if (!iso) continue;
          valor = iso;
        }
        if (c.lector === 'millones') {
          const [n, div] = valor.split('|');
          valor = n!;
          etiqueta = `Patrimonio del fondo, en millones de ${div}`;
        }
        if (c.lector === 'eur') {
          if (valor.endsWith('participación')) {
            unidad = 'texto';
            valor = valor.replace(/^1 participación$/, 'una participación').replace(/^(\d+) participación$/, '$1 participaciones');
          } else {
            const [n, div] = valor.split('|');
            valor = n!;
            unidad = div === 'EUR' ? 'EUR' : 'nivel';
            if (div !== 'EUR') etiqueta = `${c.etiqueta}, en ${div}`;
          }
        }
        // Un porcentaje de más de 100 o una volatilidad negativa no son lo que se busca.
        if (unidad === '%' && (new Decimal(valor).abs().gt(100) || (c.id === 'volatilidad' && new Decimal(valor).lt(0)))) continue;
        if (c.id === 'beta' && new Decimal(valor).abs().gt(5)) continue;
        if (c.id === 'sharpe' && new Decimal(valor).abs().gt(10)) continue;
        if (c.id === 'duracion' && new Decimal(valor).gt(40)) continue;
        fuera.push({ id: c.id, etiqueta, valor, unidad, pagina: p.pagina, frase: recorta(p.texto.slice(m.index, Math.max(l.fin, m.index + m[0].length) + 1)) });
        hecho = true;
        break;
      }
    }
  }
  // El artículo del reglamento de sostenibilidad (SFDR): 6, 8 o 9.
  const sfdr = primero(paginas, /(?:art[ií]culo|art\.|article)\s*(6|8|9)\s*(?:\(\d\)\s*)?(?:del |de la |of the |of |de )?(?:reglamento\s*(?:\(ue\)\s*)?2019\/2088|regulation\s*\(eu\)\s*2019\/2088|sfdr|reglamento de divulgaci[oó]n|disclosure regulation)|(?:sfdr|reglamento\s*(?:\(ue\)\s*)?2019\/2088)[^.\n]{0,60}?(?:art[ií]culo|article|art\.)\s*(6|8|9)(?!\d)|(?:fondo|fund|producto|product)\s+(?:del |de |under )?(?:art[ií]culo|article)\s*(6|8|9)(?!\d)|(?:art[ií]culo|article)\s*(6|8|9)\s+(?:fund|fondo|product|producto)/i);
  if (sfdr) {
    const m = new RegExp(/(?:art[ií]culo|art\.|article)\s*(6|8|9)/i).exec(sfdr.pagina.texto.slice(sfdr.i, sfdr.fin));
    if (m) fuera.push({ id: 'sfdr', etiqueta: 'Artículo del reglamento europeo de sostenibilidad (SFDR)', valor: m[1]!, unidad: 'texto', pagina: sfdr.pagina.pagina, frase: recorta(sfdr.pagina.texto.slice(Math.max(0, sfdr.i - 60), sfdr.fin + 60)) });
  }
  // Si reparte o acumula los rendimientos.
  const acum = primero(paginas, /(?:clase|participaci[oó]n|acciones|shares?)\s+de\s+acumulaci[oó]n|\bacumulaci[oó]n\b|se reinvertir[aá]n|los (?:ingresos|rendimientos|dividendos) (?:del fondo )?(?:se )?(?:reinvierten|acumulan)|\baccumulating\b|\baccumulation\b|income (?:is|will be) (?:reinvested|accumulated)|no reparte (?:dividendos|rendimientos)/i);
  const dist = primero(paginas, /\bde distribuci[oó]n\b|reparte (?:dividendos|rendimientos)|distribuye (?:dividendos|rendimientos)|\bdistributing\b|income (?:is|will be) (?:distributed|paid out)|pays? (?:out )?dividends/i);
  const porNombre = nombre && /(?<!\p{L})(acc|acum)(?!\p{L})/iu.test(nombre) ? 'acumulacion' : nombre && /(?<!\p{L})(dist|inc)(?!\p{L})/iu.test(nombre) ? 'distribucion' : null;
  const reparto = acum && (!dist || acum.i <= dist.i || acum.pagina.pagina < dist.pagina.pagina) ? { s: acum, v: 'acumulación' } : dist ? { s: dist, v: 'distribución' } : null;
  if (reparto) fuera.push({ id: 'rendimientos', etiqueta: 'Qué hace con los dividendos y cupones', valor: reparto.v === 'acumulación' ? 'los reinvierte (acumulación)' : 'los reparte (distribución)', unidad: 'texto', pagina: reparto.s.pagina.pagina, frase: recorta(reparto.s.pagina.texto.slice(Math.max(0, reparto.s.i - 40), reparto.s.fin + 80)) });
  else if (porNombre && isin) fuera.push({ id: 'rendimientos', etiqueta: 'Qué hace con los dividendos y cupones', valor: porNombre === 'acumulacion' ? 'los reinvierte (acumulación)' : 'los reparte (distribución)', unidad: 'texto', pagina: isin.pagina, frase: `El nombre de la clase lo dice: «${nombre}».` });
  // El rating medio de un fondo de bonos.
  const rating = primero(paginas, /(?:rating|calificaci[oó]n|calidad crediticia) (?:medi[oa]|promedio)|average (?:credit )?(?:rating|quality)/i);
  if (rating) {
    const m = /\b(AAA|AA[+-]?|A[+-]?|BBB[+-]?|BB[+-]?|B[+-]?|CCC[+-]?)(?![\w+-])/.exec(rating.pagina.texto.slice(rating.fin, rating.fin + 40));
    if (m) fuera.push({ id: 'rating_medio', etiqueta: 'Calidad crediticia media de los bonos', valor: m[1]!, unidad: 'texto', pagina: rating.pagina.pagina, frase: recorta(rating.pagina.texto.slice(rating.i, rating.fin + 40)) });
  }
  // El domicilio sale también del ISIN (las dos primeras letras), si el documento no lo dice.
  if (!fuera.some((d) => d.id === 'domicilio') && isin && PAISES[isin.valor.slice(0, 2)]) {
    fuera.push({ id: 'domicilio', etiqueta: 'País donde está registrado (por su ISIN)', valor: PAISES[isin.valor.slice(0, 2)]!, unidad: 'texto', pagina: isin.pagina, frase: `Su ISIN empieza por ${isin.valor.slice(0, 2)}: ${isin.frase}` });
  }
  return fuera;
}

export function leerDetalle(paginas: PaginaPdf[], ingles: boolean, isin: { valor: string; pagina: number; frase: string } | null, nombre: string | null): DetalleFondo {
  const sinLeer: string[] = [];
  const listas: ListaFicha[] = [];
  for (const [id, titulo, re] of LISTAS) {
    const l = lista(paginas, id, titulo, re);
    if (l === 'sin_cuadrar') sinLeer.push(`la tabla «${titulo.toLowerCase()}» (sus pesos suman más de 100: no la he sabido leer bien)`);
    else if (l) listas.push(l);
  }
  const esc = escenarios(paginas);
  if (!esc && primero(paginas, INICIO_ESCENARIOS)) sinLeer.push('la tabla de escenarios de rentabilidad');
  return { escenarios: esc, porAnio: porAnio(paginas), acumuladas: acumuladas(paginas), listas, datos: datos(paginas, ingles, isin, nombre), sinLeer };
}
