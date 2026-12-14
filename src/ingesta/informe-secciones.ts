import Decimal from 'decimal.js';
import { D } from '../motor';
import { servicioDe } from './comun';
import { type DetalleInforme, leerDetalleInforme, type ProductoConocido, textosParaBuscar } from './informe-detalle';
import type { DocumentoPdf } from './pdf';

/**
 * El resto del informe de cartera del banco (decisión 50): idoneidad MiFID, evolución mes a mes (global y por subcartera),
 * entradas y salidas del año, índices de referencia, reparto por clase de activo, divisa, región, sector, rating y
 * vencimiento, depósitos y glosario. Determinista: reconoce cada tabla por su contenido, no por su posición en la página,
 * y comprueba que cuadra (con su total o con otra página del mismo informe). Lo que no cuadra no se usa: se dice por qué.
 */

/** Importes y porcentajes como texto con punto decimal («2060258.93», «4.28»). */
export interface FilaDistribucion {
  etiqueta: string;
  valor: string;
  pct: string;
}

export type TipoDistribucion = 'divisa' | 'rf_sector' | 'rf_region' | 'rf_vencimiento' | 'rf_rating' | 'rv_sector' | 'rv_region' | 'alternativos';

export interface Distribucion {
  tipo: TipoDistribucion;
  /** En palabras: «Divisas», «Renta fija por rating». */
  titulo: string;
  pagina: number;
  filas: FilaDistribucion[];
  total: string;
  cuadra: boolean;
}

export interface PuntoEvolucion {
  fecha: string;
  valor: string;
  /** Rentabilidad acumulada en el año, según el banco. */
  acumPct: string;
  mensualPct: string;
}

export interface SerieEvolucion {
  /** «Cartera global» o el nombre de la subcartera («Cartera Asesorada»). */
  cartera: string;
  servicio: 'asesorada' | 'no_asesorada' | 'discrecional' | null;
  pagina: number;
  puntos: PuntoEvolucion[];
  /** Solo en la global: lo que el banco da como rentabilidad del año y anualizada, y la de cada año. */
  anioPct?: string;
  anualizadaPct?: string;
  anuales?: { anio: string; pct: string }[];
}

export interface Idoneidad {
  pagina: number;
  /** De qué cartera es el test («Cartera asesorada»). */
  cartera: string;
  fechaTest: string | null;
  /** «3/7». */
  perfilRiesgo: string | null;
  volatilidad: { maximaPct: string; carteraPct: string };
  liquidez: { minimaPct: string; carteraPct: string };
  /** El test pide una política (texto) y la cartera tiene un porcentaje sostenible. */
  sostenibilidad: { test: string; carteraPct: string } | null;
  concentracion: { cumple: boolean; maximoPct: string | null; incumplen: { emisor: string; pct: string }[]; pagina: number } | null;
  /** Productos que el banco marca como no idóneos (vacío si todos lo son). */
  noIdoneos: string[];
}

export interface FlujosAnio {
  pagina: number;
  desde: string;
  hasta: string;
  inicial: string;
  entradas: string;
  salidas: string;
  rendimientos: string;
  retenciones: string;
  variacionNeta: string;
  final: string;
}

export interface IndiceMercado {
  clase: string;
  nombre: string;
  mesPct: string;
  anioPct: string;
  unAnioPct: string;
  tresAniosPct: string;
  cincoAniosPct: string;
}

export interface ClaseActivo {
  clase: string;
  pct: string;
  partes: { nombre: string; pct: string }[];
}

export interface RepartoActivos {
  cartera: string;
  servicio: 'asesorada' | 'no_asesorada' | 'discrecional' | null;
  pagina: number;
  clases: ClaseActivo[];
}

export interface Deposito {
  producto: string;
  inicio: string;
  vencimiento: string;
  importe: string;
  interesPct: string;
  taePct: string;
  liquidacion: string;
  abonados: string;
  devengados: string;
  pagina: number;
}

export interface TerminoGlosario {
  termino: string;
  definicion: string;
  pagina: number;
}

export interface SeccionesInforme {
  idoneidad: Idoneidad | null;
  evolucion: SerieEvolucion[];
  flujos: FlujosAnio | null;
  indices: { pagina: number; fecha: string | null; filas: IndiceMercado[] } | null;
  activos: RepartoActivos[];
  distribuciones: Distribucion[];
  depositos: Deposito[];
  glosario: TerminoGlosario[];
  /** Las tablas de detalle (titulares, atribución, entre fechas, lo cobrado, cada compra viva, la cartera gestionada…), cada una cuadrada (informe-detalle.ts). */
  detalle?: DetalleInforme;
  /** El texto de cada página, sin la cabecera y el pie del banco, para buscar en el informe. */
  paginas?: string[];
  errores: { pagina?: number; mensaje: string }[];
  avisos: { pagina?: number; mensaje: string }[];
}

const NUM = String.raw`-?\d{1,3}(?:\.\d{3})*,\d{2}`;
const PCT = String.raw`-?\d{1,3}(?:[.,]\d{1,2})?\s?%`;
const FECHA = String.raw`\d{2}/\d{2}/\d{4}`;
const num = (s: string) => D(s.replace(/\./g, '').replace(',', '.'));
/** «7,88%», «3.71%» o «-0,16 %» → «7.88». */
const pct = (s: string) => D(s.replace(/\s?%/, '').replace(',', '.')).toString();
const iso = (f: string) => `${f.slice(6, 10)}-${f.slice(3, 5)}-${f.slice(0, 2)}`;
const cerca = (a: Decimal.Value, b: Decimal.Value, tol: Decimal.Value) => new Decimal(a).minus(b).abs().lte(tol);

const lineasDe = (texto: string) => texto.split('\n').map((l) => l.trim()).filter(Boolean);
const titulo = (texto: string) => lineasDe(texto)[0] ?? '';

/** Qué es cada tabla de «etiqueta · efectivo · %», por sus etiquetas. */
function tipoDe(etiquetas: string[]): { tipo: TipoDistribucion; titulo: string } | null {
  const hay = (x: string | RegExp) => etiquetas.some((e) => (typeof x === 'string' ? e === x : x.test(e)));
  if (hay('EUR') && hay('USD')) return { tipo: 'divisa', titulo: 'Divisas' };
  if (hay('Deuda Pública') || hay('Bonos Corporativos')) return { tipo: 'rf_sector', titulo: 'Renta fija por tipo de emisor' };
  if (hay('Eurozona')) return { tipo: 'rf_region', titulo: 'Renta fija por región' };
  if (hay(/\bdías$/) || hay(/\baños$/)) return { tipo: 'rf_vencimiento', titulo: 'Renta fija por vencimiento' };
  if (hay('AAA') || hay('BBB')) return { tipo: 'rf_rating', titulo: 'Renta fija por rating' };
  if (hay('Tecnología') || hay('Financieras')) return { tipo: 'rv_sector', titulo: 'Renta variable por sector' };
  if (hay('Norte América') || hay('Japón')) return { tipo: 'rv_region', titulo: 'Renta variable por región' };
  if (hay('Commodities') || hay('Hedge Funds')) return { tipo: 'alternativos', titulo: 'Activos alternativos' };
  return null;
}

const FILA_DIST = new RegExp(String.raw`^(.+?)\s+(${NUM})\s+(${PCT})$`);
const TOTAL_DIST = new RegExp(String.raw`^Total\s+(${NUM})\s+(${PCT}|100,00)$`);

function distribuciones(doc: DocumentoPdf, out: SeccionesInforme) {
  for (const p of doc.paginas) {
    if (!/^(Distribución de activos|Activos Alternativos|Divisas)/.test(titulo(p.texto)) && !/>>\s*(Divisas|Distribución)/.test(p.texto)) continue;
    let filas: FilaDistribucion[] = [];
    for (const l of lineasDe(p.texto)) {
      const t = TOTAL_DIST.exec(l);
      if (t && filas.length) {
        const tipo = tipoDe(filas.map((f) => f.etiqueta));
        const total = num(t[1]!);
        const suma = filas.reduce((s, f) => s.add(f.valor), new Decimal(0));
        const sumaPct = filas.reduce((s, f) => s.add(f.pct), new Decimal(0));
        const cuadra = cerca(suma, total, '0.05') && cerca(sumaPct, 100, '0.05');
        if (!tipo) out.avisos.push({ pagina: p.pagina, mensaje: `Una tabla de ${filas.length} filas (${filas[0]!.etiqueta}…) que no sé qué reparte: no se usa.` });
        else {
          if (!cuadra) out.errores.push({ pagina: p.pagina, mensaje: `«${tipo.titulo}»: sus filas suman ${suma.toFixed(2)} € (${sumaPct.toFixed(2)} %) y el total es ${total.toFixed(2)} €.` });
          if (out.distribuciones.some((d) => d.tipo === tipo.tipo)) out.avisos.push({ pagina: p.pagina, mensaje: `«${tipo.titulo}» sale dos veces: se usa la primera.` });
          else out.distribuciones.push({ ...tipo, pagina: p.pagina, filas, total: total.toFixed(2), cuadra });
        }
        filas = [];
        continue;
      }
      const f = FILA_DIST.exec(l);
      if (f && !/^Total\b/.test(f[1]!)) filas.push({ etiqueta: f[1]!.trim(), valor: num(f[2]!).toFixed(2), pct: pct(f[3]!) });
      else if (!f) filas = filas.length && /^[\d,.%\s-]+$/.test(l) ? filas : [];
    }
  }
}

const CLASES = ['Liquidez', 'Renta Fija', 'Renta Variable', 'Alternativos', 'Estructurados', 'Otros'];
const INICIO_CLASE = new RegExp(String.raw`^(${CLASES.join('|')})\s+(.+?)\s+(${PCT})$`);
const PCT_CLASE = new RegExp(String.raw`^(${PCT})(?:\s+(.+?)\s+(${PCT}))?$`);
const PARTE = new RegExp(String.raw`^(.+?)\s+(${PCT})$`);

/** «Liquidez Euro 28,09%» / «29,78% No Euro 1,69%»: cada clase con su peso y el de sus partes. */
function leerClases(lineas: string[], pagina: number, cartera: string, out: SeccionesInforme): RepartoActivos | null {
  const clases: ClaseActivo[] = [];
  let actual: ClaseActivo | null = null;
  let esperaPct = false;
  for (const l of lineas) {
    const ini = INICIO_CLASE.exec(l);
    // «Renta Fija Otros 3,53%» es una parte de Renta Fija, no otra clase: cada clase empieza una sola vez.
    if (ini && !(actual && esperaPct) && !clases.some((c) => c.clase === ini[1])) {
      actual = { clase: ini[1]!, pct: '', partes: [{ nombre: ini[2]!, pct: pct(ini[3]!) }] };
      clases.push(actual);
      esperaPct = true;
      continue;
    }
    if (!actual) continue;
    if (esperaPct) {
      const pc = PCT_CLASE.exec(l);
      if (pc) {
        actual.pct = pct(pc[1]!);
        if (pc[2]) actual.partes.push({ nombre: pc[2], pct: pct(pc[3]!) });
        esperaPct = false;
        continue;
      }
    }
    const pa = PARTE.exec(l);
    if (pa && !/^[\d,.%\s-]+$/.test(pa[1]!)) actual.partes.push({ nombre: pa[1]!, pct: pct(pa[2]!) });
  }
  if (clases.length < 4) return null;
  const suma = clases.reduce((s, c) => s.add(c.pct || 0), new Decimal(0));
  if (clases.some((c) => !c.pct) || !cerca(suma, 100, '0.05')) {
    out.errores.push({ pagina, mensaje: `Reparto por clase de activo de «${cartera}»: las clases suman ${suma.toFixed(2)} %, no 100 %.` });
    return null;
  }
  // Si el desglose de una clase no suma su peso, se queda el peso (que sí cuadra con el 100 %) y no se usa el desglose.
  for (const c of clases) {
    const partes = c.partes.reduce((s, x) => s.add(x.pct), new Decimal(0));
    if (!cerca(partes, c.pct, '0.05')) {
      out.avisos.push({ pagina, mensaje: `«${cartera}»: el desglose de ${c.clase} suma ${partes.toFixed(2)} % y la clase ${new Decimal(c.pct).toFixed(2)} %; se usa solo el peso de la clase.` });
      c.partes = [];
    }
  }
  return { cartera, servicio: cartera === 'Cartera global' ? null : (servicioDe(cartera) ?? null), pagina, clases };
}

function activos(doc: DocumentoPdf, out: SeccionesInforme) {
  for (const p of doc.paginas) {
    if (!/^Distribución de activos/.test(titulo(p.texto))) continue;
    const lineas = lineasDe(p.texto);
    if (lineas.some((l) => /Cartera Global - Distribución de activos/.test(l))) {
      const r = leerClases(lineas, p.pagina, 'Cartera global', out);
      if (r) out.activos.push(r);
      continue;
    }
    // Una página con varias subcarteras, cada una detrás de «>> Nombre».
    let nombre: string | null = null;
    let bloque: string[] = [];
    const cerrar = () => {
      if (nombre && bloque.length) {
        const r = leerClases(bloque, p.pagina, nombre, out);
        if (r) out.activos.push(r);
      }
    };
    for (const l of lineas) {
      const s = /^>>\s*(.+)$/.exec(l);
      if (s) {
        cerrar();
        nombre = s[1]!.trim();
        bloque = [];
      } else bloque.push(l);
    }
    cerrar();
  }
}

function idoneidad(doc: DocumentoPdf, out: SeccionesInforme) {
  const p = doc.paginas.find((x) => /^Idoneidad de cartera/.test(titulo(x.texto)) && /Volatilidad test de idoneidad/.test(x.texto));
  if (!p) return;
  const t = p.texto.replace(/\s+/g, ' ');
  const vol = new RegExp(String.raw`Volatilidad test de idoneidad (${PCT}) Volatilidad cartera (${PCT})`).exec(t);
  const liq = new RegExp(String.raw`Liquidez test de idoneidad (${PCT}) Liquidez cartera (${PCT})`).exec(t);
  if (!vol || !liq) {
    out.errores.push({ pagina: p.pagina, mensaje: 'La página de idoneidad no trae la volatilidad y la liquidez del test y de la cartera.' });
    return;
  }
  const sos = new RegExp(String.raw`Preferencia sostenibilidad Test de idoneidad (.+?) Preferencia sostenibilidad cartera (${PCT})`).exec(t);
  const perfil = /perfil de riesgo (\d\/\d)/.exec(t);
  const fechaTest = new RegExp(String.raw`Fecha Test (${FECHA})`).exec(t);
  const cartera = titulo(p.texto).replace(/^Idoneidad de cartera\.?\s*/, '').trim() || 'Cartera';
  const noIdoneos: string[] = [];
  if (!/Todos los productos de la cartera son idóneos/.test(t)) {
    const ls = lineasDe(p.texto);
    const i = ls.findIndex((l) => /^Producto\s+Isin/i.test(l));
    for (const l of ls.slice(i + 1)) {
      if (/^\(\*\)/.test(l) || /^\d+$/.test(l)) break;
      noIdoneos.push(l);
    }
    if (i < 0 || !noIdoneos.length) out.avisos.push({ pagina: p.pagina, mensaje: 'La lista de productos no idóneos no se puede leer.' });
  }
  // La concentración por emisor puede estar en la página siguiente.
  let concentracion: Idoneidad['concentracion'] = null;
  const pc = doc.paginas.find((x) => /incumplen ratio de concentración/i.test(x.texto));
  const cumple = /Ratio de concentración (Cumple|No cumple)/i.exec(t);
  if (cumple || pc) {
    const tc = (pc?.texto ?? '').replace(/\s+/g, ' ');
    const maximo = /establecido por \((\d+,\d+)%\)/.exec(tc);
    const incumplen: { emisor: string; pct: string }[] = [];
    if (pc && !/Todos los productos de la cartera cumplen/.test(tc)) {
      for (const l of lineasDe(pc.texto)) {
        const m = new RegExp(String.raw`^(.+?)\s+(${PCT})$`).exec(l);
        if (m && !/Emisor que excede/.test(l)) incumplen.push({ emisor: m[1]!, pct: pct(m[2]!) });
      }
    }
    concentracion = { cumple: cumple ? /^Cumple$/i.test(cumple[1]!) : !incumplen.length, maximoPct: maximo ? pct(`${maximo[1]}%`) : null, incumplen, pagina: pc?.pagina ?? p.pagina };
  }
  out.idoneidad = {
    pagina: p.pagina, cartera, fechaTest: fechaTest ? iso(fechaTest[1]!) : null, perfilRiesgo: perfil?.[1] ?? null,
    volatilidad: { maximaPct: pct(vol[1]!), carteraPct: pct(vol[2]!) },
    liquidez: { minimaPct: pct(liq[1]!), carteraPct: pct(liq[2]!) },
    sostenibilidad: sos ? { test: sos[1]!.trim(), carteraPct: pct(sos[2]!) } : null,
    concentracion, noIdoneos,
  };
}

const FILA_EVOL = new RegExp(String.raw`^(${FECHA})\s+(${NUM})\s+(${PCT})\s+(${PCT})$`);

function evolucion(doc: DocumentoPdf, out: SeccionesInforme, totales: TotalesInforme) {
  // Global: «Fecha · Posición de la Cartera · Rent. Acum. · Rent. Mensual».
  const pg = doc.paginas.find((x) => /Posición de la Cartera\s+Rent\. Acum\./.test(x.texto));
  if (pg) {
    const puntos = lineasDe(pg.texto).flatMap((l) => {
      const m = FILA_EVOL.exec(l);
      return m ? [{ fecha: iso(m[1]!), valor: num(m[2]!).toFixed(2), acumPct: pct(m[3]!), mensualPct: pct(m[4]!) }] : [];
    });
    const t = pg.texto.replace(/\s+/g, ' ');
    const anualizada = new RegExp(String.raw`Rentabilidad Anualizada (${PCT})`).exec(t);
    const anio = new RegExp(String.raw`Rentabilidad Anualizada ${PCT} Rentabilidad (${PCT})`).exec(t);
    const anuales: { anio: string; pct: string }[] = [];
    const ls = lineasDe(pg.texto);
    const ia = ls.findIndex((l) => /^>>\s*Rentabilidades Anuales/.test(l));
    if (ia >= 0) {
      const anios = (ls[ia + 1] ?? '').match(/\b(19|20)\d{2}\b/g) ?? [];
      const pcts = (ls[ia + 2] ?? '').match(new RegExp(PCT, 'g')) ?? [];
      anios.forEach((a, k) => pcts[k] && anuales.push({ anio: a, pct: pct(pcts[k]!) }));
    }
    const ultimo = puntos.at(-1);
    if (puntos.length < 2) out.errores.push({ pagina: pg.pagina, mensaje: 'La evolución de la cartera no tiene meses que leer.' });
    else if (totales.global && !cerca(ultimo!.valor, totales.global, '0.015')) {
      out.errores.push({ pagina: pg.pagina, mensaje: `La evolución acaba en ${ultimo!.valor} € y el total del informe es ${totales.global} €.` });
    } else {
      out.evolucion.push({
        cartera: 'Cartera global', servicio: null, pagina: pg.pagina, puntos,
        ...(anio ? { anioPct: pct(anio[1]!) } : {}), ...(anualizada ? { anualizadaPct: pct(anualizada[1]!) } : {}), ...(anuales.length ? { anuales } : {}),
      });
    }
  }
  // Por subcartera: tres columnas de «Posición · Rentab. Acum. · Rentab. Mens.» por fecha.
  const ps = doc.paginas.find((x) => /Rentabilidad por subcartera/.test(x.texto));
  if (!ps) return;
  const ls = lineasDe(ps.texto);
  const cab = ls.find((l) => /^Cartera\b.*\bCartera\b/.test(l) && !/\d/.test(l));
  if (!cab) return;
  const nombres = cab.split(/(?=\bCartera\b)/).map((s) => s.trim()).filter(Boolean);
  const fila = new RegExp(String.raw`^(${FECHA})((?:\s+${NUM}\s+${PCT}\s+${PCT}){${nombres.length}})$`);
  const series: SerieEvolucion[] = nombres.map((n) => ({ cartera: n, servicio: servicioDe(n) ?? null, pagina: ps.pagina, puntos: [] }));
  for (const l of ls) {
    const m = fila.exec(l);
    if (!m) continue;
    const trozos = [...m[2]!.matchAll(new RegExp(String.raw`(${NUM})\s+(${PCT})\s+(${PCT})`, 'g'))];
    trozos.forEach((x, k) => series[k]!.puntos.push({ fecha: iso(m[1]!), valor: num(x[1]!).toFixed(2), acumPct: pct(x[2]!), mensualPct: pct(x[3]!) }));
  }
  // Cuadre: en cada fecha las subcarteras suman la global, y cada una acaba en el total de su subcartera.
  const global = out.evolucion.find((s) => s.cartera === 'Cartera global');
  let cuadra = series.every((s) => s.puntos.length >= 2);
  if (global && cuadra) {
    for (const g of global.puntos) {
      const suma = series.reduce((s, x) => s.add(x.puntos.find((p) => p.fecha === g.fecha)?.valor ?? 'NaN'), new Decimal(0));
      if (suma.isNaN() || !cerca(suma, g.valor, '0.05')) {
        out.errores.push({ pagina: ps.pagina, mensaje: `El ${g.fecha} las subcarteras suman ${suma.isNaN() ? 'otra cosa' : `${suma.toFixed(2)} €`} y la cartera global ${g.valor} €.` });
        cuadra = false;
        break;
      }
    }
  }
  for (const s of series) {
    const sub = totales.subcarteras.find((x) => servicioDe(x.nombre) === s.servicio && s.servicio);
    if (sub && !cerca(s.puntos.at(-1)?.valor ?? 0, sub.valor, '0.015')) {
      out.errores.push({ pagina: ps.pagina, mensaje: `«${s.cartera}» acaba en ${s.puntos.at(-1)?.valor} € y su total en el informe es ${sub.valor} €.` });
      cuadra = false;
    }
  }
  if (cuadra) out.evolucion.push(...series);
}

function flujos(doc: DocumentoPdf, out: SeccionesInforme) {
  const p = doc.paginas.find((x) => /Evolución de la cartera en el año/.test(x.texto));
  if (!p) return;
  const t = p.texto.replace(/\s+/g, ' ');
  const campo = (re: string) => new RegExp(re).exec(t);
  const ini = campo(String.raw`Posición inicial al (${FECHA}) (${NUM})`);
  const fin = campo(String.raw`Posición final al (${FECHA}) (${NUM})`);
  const ent = campo(String.raw`Entradas (${NUM})`);
  const sal = campo(String.raw`Salidas (${NUM})`);
  const ren = campo(String.raw`Rendimientos (${NUM})`);
  const ret = campo(String.raw`Retenciones (${NUM})`);
  const vn = campo(String.raw`Variación Patrimonial Neta (${NUM})`);
  if (!ini || !fin || !ent || !sal || !ren || !vn) {
    out.avisos.push({ pagina: p.pagina, mensaje: 'Las entradas y salidas del año no se pueden leer enteras.' });
    return;
  }
  // El banco la define así: posición final − inicial + salidas − entradas + rendimientos (las salidas vienen en negativo).
  const calculada = num(fin[2]!).minus(num(ini[2]!)).add(num(sal[1]!).abs()).minus(num(ent[1]!)).add(num(ren[1]!));
  if (!cerca(calculada, num(vn[1]!), '0.02')) {
    out.errores.push({ pagina: p.pagina, mensaje: `Variación patrimonial neta: el informe dice ${num(vn[1]!).toFixed(2)} € y sus partes dan ${calculada.toFixed(2)} €.` });
    return;
  }
  out.flujos = {
    pagina: p.pagina, desde: iso(ini[1]!), hasta: iso(fin[1]!), inicial: num(ini[2]!).toFixed(2), entradas: num(ent[1]!).toFixed(2), salidas: num(sal[1]!).toFixed(2),
    rendimientos: num(ren[1]!).toFixed(2), retenciones: ret ? num(ret[1]!).toFixed(2) : '0.00', variacionNeta: num(vn[1]!).toFixed(2), final: num(fin[2]!).toFixed(2),
  };
}

const CLASES_INDICE = ['Renta fija', 'Renta variable', 'Activo alternativo', 'Divisa'];
function indices(doc: DocumentoPdf, out: SeccionesInforme) {
  const p = doc.paginas.find((x) => /^Rentabilidad índices/i.test(titulo(x.texto)));
  if (!p) return;
  const fila = new RegExp(String.raw`^(.+?)\s+(${PCT})\s+(${PCT})\s+(${PCT})\s+(${PCT})\s+(${PCT})$`);
  let clase = '';
  const filas: IndiceMercado[] = [];
  for (const l of lineasDe(p.texto)) {
    const m = fila.exec(l);
    if (!m) continue;
    let nombre = m[1]!.trim();
    const c = CLASES_INDICE.find((x) => nombre.startsWith(`${x} `));
    if (c) {
      clase = c;
      nombre = nombre.slice(c.length + 1).trim();
    }
    filas.push({ clase, nombre, mesPct: pct(m[2]!), anioPct: pct(m[3]!), unAnioPct: pct(m[4]!), tresAniosPct: pct(m[5]!), cincoAniosPct: pct(m[6]!) });
  }
  const f = new RegExp(String.raw`Fecha: (${FECHA})`).exec(p.texto);
  if (filas.length) out.indices = { pagina: p.pagina, fecha: f ? iso(f[1]!) : null, filas };
}

function depositos(doc: DocumentoPdf, out: SeccionesInforme) {
  const FILA = new RegExp(String.raw`^(.+?)\s+(\d{2}/\d{2}/\d{2})\s+(\d{2}/\d{2}/\d{2})\s+(${NUM})\s+(\d+,\d+)\s+(\d+,\d+)\s+(\S+)\s+(${NUM})\s+(${NUM})$`);
  const TOTAL = new RegExp(String.raw`^Total Cartera\s+(${NUM})`);
  const dmy = (f: string) => `20${f.slice(6, 8)}-${f.slice(3, 5)}-${f.slice(0, 2)}`;
  for (const p of doc.paginas) {
    if (!/ahorro a plazo/i.test(titulo(p.texto))) continue;
    const aqui: Deposito[] = [];
    let total: Decimal | null = null;
    for (const l of lineasDe(p.texto)) {
      const m = FILA.exec(l);
      if (m) aqui.push({
        producto: m[1]!, vencimiento: dmy(m[2]!), inicio: dmy(m[3]!), importe: num(m[4]!).toFixed(2), interesPct: pct(`${m[5]}%`), taePct: pct(`${m[6]}%`),
        liquidacion: m[7]!.toLowerCase(), abonados: num(m[8]!).toFixed(2), devengados: num(m[9]!).toFixed(2), pagina: p.pagina,
      });
      const t = TOTAL.exec(l);
      if (t) total = num(t[1]!);
    }
    const suma = aqui.reduce((s, d) => s.add(d.importe), new Decimal(0));
    if (aqui.length && total && !cerca(suma, total, '0.015')) out.errores.push({ pagina: p.pagina, mensaje: `Depósitos: suman ${suma.toFixed(2)} € y el total es ${total.toFixed(2)} €.` });
    else out.depositos.push(...aqui);
  }
}

function glosario(doc: DocumentoPdf, out: SeccionesInforme) {
  for (const p of doc.paginas) {
    if (!/^Glosario/i.test(titulo(p.texto))) continue;
    for (const l of lineasDe(p.texto).slice(1)) {
      if (/^\d+$/.test(l) || /^\d{2}\/\d{2}\/\d{4}$/.test(l)) continue;
      const m = /^([^:]{2,70}):\s+(.+)$/.exec(l);
      if (m && !/^(Ejemplo|Si )/i.test(m[1]!)) out.glosario.push({ termino: m[1]!.trim(), definicion: m[2]!.trim(), pagina: p.pagina });
      else if (out.glosario.length && out.glosario.at(-1)!.pagina === p.pagina) out.glosario.at(-1)!.definicion += ` ${l}`;
    }
    // Lo que sigue al último término en la página es la plantilla del banco, no su definición.
    const ult = out.glosario.at(-1);
    if (ult) ult.definicion = ult.definicion.replace(/\s+(Cliente|ORVENZA|XXXX).*$/, '');
  }
}

/** Totales del lector de posiciones (informe-pdf.ts), ya cuadrados, y sus productos (para poner nombre a las filas que el PDF deja sin él). */
export interface TotalesInforme {
  global: string | null;
  subcarteras: { nombre: string; valor: string }[];
  productos?: ProductoConocido[];
}

/** Lo que dos páginas del mismo informe dicen de lo mismo tiene que coincidir. Si no, se avisa: no se elige una. */
function cruces(out: SeccionesInforme) {
  const d = out.detalle;
  if (!d) return;
  const dif = (que: string, a: string | undefined | null, b: string | undefined | null, pa: number | undefined, tol = '0.015') => {
    if (a != null && b != null && !cerca(a, b, tol)) out.avisos.push({ ...(pa ? { pagina: pa } : {}), mensaje: `${que}: una página del informe dice ${a} y otra ${b}.` });
  };
  const global = out.evolucion.find((s) => s.servicio === null);
  dif('Rentabilidad del año', d.atribucionProducto?.total.rentAnioPct, global?.anioPct, d.atribucionProducto?.total.pagina, '0.011');
  dif('Rentabilidad del año por tipo de activo', d.atribucionTipo?.total.rentAnioPct, d.atribucionProducto?.total.rentAnioPct, d.atribucionTipo?.total.pagina, '0.011');
  dif('Valor a principio de año', d.entreFechas?.total.inicial, out.flujos?.inicial, d.entreFechas?.total.pagina);
  dif('Rendimientos cobrados en el año', d.entreFechas?.total.rendimiento, out.flujos?.rendimientos, d.entreFechas?.total.pagina);
  dif('Lo ganado en el año', d.entreFechas?.total.revalorizacion, out.flujos?.variacionNeta, d.entreFechas?.total.pagina);
  dif('Retenciones del año', d.rendimientos?.total.retencion, out.flujos?.retenciones, d.rendimientos?.total.pagina);
  if (d.rendimientos && out.flujos) {
    const t = d.rendimientos.total;
    dif('Rendimientos del año', new Decimal(t.cobrados).add(t.dividendos).add(t.devengados).toFixed(2), out.flujos.rendimientos, t.pagina);
  }
  if (d.flujosMes && out.flujos) {
    const s = (c: 'inversion' | 'desinversion' | 'rendimientos' | 'variacionNeta') => d.flujosMes!.meses.reduce((x, m) => x.add(m[c]), new Decimal(0)).toFixed(2);
    dif('Entradas del año, mes a mes', s('inversion'), out.flujos.entradas, d.flujosMes.pagina);
    dif('Salidas del año, mes a mes', s('desinversion'), out.flujos.salidas, d.flujosMes.pagina);
    dif('Lo ganado en el año, mes a mes', s('variacionNeta'), out.flujos.variacionNeta, d.flujosMes.pagina);
  }
}

/**
 * Lee las secciones del informe. `totales` son los del lector de posiciones (informe-pdf.ts), ya cuadrados:
 * la evolución tiene que acabar en ellos.
 */
export function leerSeccionesInforme(doc: DocumentoPdf, totales: TotalesInforme): SeccionesInforme {
  const out: SeccionesInforme = { idoneidad: null, evolucion: [], flujos: null, indices: null, activos: [], distribuciones: [], depositos: [], glosario: [], errores: [], avisos: [] };
  idoneidad(doc, out);
  evolucion(doc, out, totales);
  flujos(doc, out);
  indices(doc, out);
  activos(doc, out);
  distribuciones(doc, out);
  depositos(doc, out);
  glosario(doc, out);
  // Una tabla que no cuadra no se usa.
  out.distribuciones = out.distribuciones.filter((d) => d.cuadra);
  out.detalle = leerDetalleInforme(doc, totales.productos ?? [], totales.global, out);
  out.paginas = textosParaBuscar(doc);
  cruces(out);
  return out;
}
