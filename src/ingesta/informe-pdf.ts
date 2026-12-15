import Decimal from 'decimal.js';
import { D } from '../motor';
import { servicioDe } from './comun';
import { type CabeceraAprendida, type CabeceraCandidata, leerInformeGeneral } from './informe-general';
import type { DocumentoPdf } from './pdf';

/**
 * Lee el informe de cartera de un banco en PDF: las tablas de posición por subcartera, con sus totales.
 * Es determinista: reconoce las líneas con fecha, divisa e importes, y comprueba que cada grupo suma su "Total…",
 * que los grupos suman el total de su subcartera y que las subcarteras suman el total del informe.
 * Si algo no cuadra, lo dice y no da el informe por bueno: las cifras de un PDF no se usan sin cuadrar.
 */

export interface PosicionInforme {
  producto: string;
  /** El nombre no estaba en su línea y se ha tomado de un texto suelto de la página (supuesto). */
  nombreSupuesto?: boolean;
  grupo: string | null;
  fecha: string;
  divisa: string;
  valorDivisa: string;
  valor: string;
  pesoPct: string;
  rentabilidades: Partial<Record<Rentabilidad, string>>;
  pagina: number;
  /** Lo que trae un informe de otro banco (src/ingesta/informe-general.ts), si lo trae. */
  isin?: string;
  titulos?: string;
  precio?: string;
}

export type Rentabilidad = 'revalorizacionDivisa' | 'doceMeses' | 'anio' | 'anualizada';

export interface SubcarteraInforme {
  nombre: string;
  servicio: 'asesorada' | 'no_asesorada' | 'discrecional' | null;
  valor: string;
  pesoPct: string | null;
  rentabilidades: Partial<Record<Rentabilidad, string>>;
  posiciones: PosicionInforme[];
  /** Páginas donde están sus posiciones y su total. */
  paginas: number[];
  cuadra: boolean;
}

/** Estado de lectura de una subcartera, que puede seguir en la página siguiente. */
interface Abierta {
  grupo: string | null;
  enGrupo: PosicionInforme[];
}

export interface InformeCartera {
  /** Qué lector lo ha leído: el del formato de Orvenza o el de cualquier banco (decisión 94). */
  lector?: 'orvenza' | 'general';
  /** Del lector general: las cabeceras que no ha entendido, para pedir ayuda (src/ingesta/informe-asistido.ts). */
  candidatas?: CabeceraCandidata[];
  fecha: string | null;
  subcarteras: SubcarteraInforme[];
  total: { valor: string; pagina: number } | null;
  cuadra: boolean;
  errores: { pagina?: number; mensaje: string }[];
  avisos: { pagina?: number; mensaje: string }[];
}

const NUM = String.raw`-?\d{1,3}(?:\.\d{3})*,\d{2}`;
const PCT = String.raw`-?\d{1,3}(?:\.\d{3})*,\d{2}\s?%`;
const FECHA = String.raw`\d{2}/\d{2}/\d{4}`;
/** Producto · fecha · divisa · efectivo en divisa · efectivo en euros · peso · rentabilidades. */
const LINEA_POSICION = new RegExp(String.raw`^(.*?)\s*(${FECHA})\s+([A-Z]{3})\s+(${NUM})\s+(${NUM})\s+(${PCT})((?:\s+(?:${PCT}|-))*)\s*$`);
/** "Total <algo> <importe> <peso> [rentabilidades]". */
const LINEA_TOTAL = new RegExp(String.raw`^Total(?:\s+(.*?))?\s+(${NUM})\s+(${PCT}|100,00)((?:\s+(?:${PCT}|-))*)\s*$`);

const num = (s: string) => D(s.replace(/\./g, '').replace(',', '.'));
const pct = (s: string) => s.replace(/\s?%/, '').replace(/\./g, '').replace(',', '.');
const iso = (f: string) => `${f.slice(6, 10)}-${f.slice(3, 5)}-${f.slice(0, 2)}`;
const tolerancia = new Decimal('0.015');

/** Orden de las columnas de rentabilidad según la cabecera de la tabla en esa página. */
function columnasRentabilidad(texto: string): Rentabilidad[] {
  const marcas: [Rentabilidad, RegExp][] = [
    ['revalorizacionDivisa', /revaloriz/i], ['doceMeses', /rentab\.?\s*12/i], ['anio', /rentab\.?\s*a[ñn]o/i], ['anualizada', /anualizada/i],
  ];
  return marcas.map(([k, re]) => [k, texto.search(re)] as const).filter(([, i]) => i >= 0).sort((a, b) => a[1] - b[1]).map(([k]) => k);
}

function rentabilidades(resto: string, columnas: Rentabilidad[]): Partial<Record<Rentabilidad, string>> {
  const vals = resto.trim() ? resto.trim().split(/\s+(?=-|\d)/).map((v) => v.trim()) : [];
  // Las líneas de total no traen la revalorización por divisa: se alinean por la derecha.
  const cols = columnas.slice(columnas.length - vals.length);
  const r: Partial<Record<Rentabilidad, string>> = {};
  vals.forEach((v, i) => {
    if (v !== '-' && cols[i]) r[cols[i]!] = pct(v);
  });
  return r;
}

/** Líneas que se repiten en casi todas las páginas (cabecera y pie del banco): no son nombres de producto. */
function lineasDePlantilla(doc: DocumentoPdf): Set<string> {
  const cuenta = new Map<string, number>();
  for (const p of doc.paginas) for (const l of new Set(p.texto.split('\n').map((x) => x.trim()))) cuenta.set(l, (cuenta.get(l) ?? 0) + 1);
  return new Set([...cuenta].filter(([, n]) => n >= Math.max(3, doc.paginas.length * 0.4)).map(([l]) => l));
}

/** Palabras de la cabecera de la tabla, que el PDF parte en varias líneas. */
const CABECERA = /^(Producto|Fecha|Divisa|Posición|Revaloriz|Rentab|meses|en curso|anualizada|Efectivo|Porcentaje)/i;

const limpiarNombre = (s: string) => s.replace(/^[a-záéíóúñ]+\s+(?=[A-ZÁÉÍÓÚÑ])/, '').replace(/^[-–·\s]+/, '').trim();

export function leerInformeCartera(doc: DocumentoPdf): InformeCartera {
  const errores: InformeCartera['errores'] = [];
  const avisos: InformeCartera['avisos'] = [];
  const plantilla = lineasDePlantilla(doc);
  const subcarteras: SubcarteraInforme[] = [];
  let total: InformeCartera['total'] = null;
  const fechas = new Map<string, number>();
  const abiertas = new Map<SubcarteraInforme, Abierta>();

  for (const p of doc.paginas) {
    const lineas = p.texto.split('\n').map((l) => l.trim());
    for (const l of lineas) if (/^\d{2}\/\d{2}\/\d{4}$/.test(l)) fechas.set(l, (fechas.get(l) ?? 0) + 1);
    if (!lineas.some((l) => /^>>/.test(l)) || !/Producto/.test(p.texto) || !/Efectivo/.test(p.texto)) continue;
    const columnas = columnasRentabilidad(p.texto);
    let actual: SubcarteraInforme | undefined;
    let abierta: Abierta = { grupo: null, enGrupo: [] };
    const sinNombre: PosicionInforme[] = [];
    const usadas = new Set<number>();

    lineas.forEach((l, i) => {
      const seccion = /^>>\s*(.+)$/.exec(l);
      if (seccion) {
        const nombre = seccion[1]!.trim();
        actual = subcarteras.find((s) => s.nombre === nombre);
        if (!actual) {
          actual = { nombre, servicio: servicioDe(nombre) ?? null, valor: '0', pesoPct: null, rentabilidades: {}, posiciones: [], paginas: [], cuadra: false };
          subcarteras.push(actual);
          abiertas.set(actual, { grupo: null, enGrupo: [] });
        }
        abierta = abiertas.get(actual)!;
        if (!actual.paginas.includes(p.pagina)) actual.paginas.push(p.pagina);
        usadas.add(i);
        return;
      }
      if (!actual) return;
      const pos = LINEA_POSICION.exec(l);
      if (pos) {
        const nombre = limpiarNombre(pos[1]!);
        const posicion: PosicionInforme = {
          producto: nombre, grupo: abierta.grupo, fecha: iso(pos[2]!), divisa: pos[3]!, valorDivisa: num(pos[4]!).toFixed(2), valor: num(pos[5]!).toFixed(2),
          pesoPct: pct(pos[6]!), rentabilidades: rentabilidades(pos[7] ?? '', columnas), pagina: p.pagina,
        };
        if (!nombre) sinNombre.push(posicion);
        actual.posiciones.push(posicion);
        abierta.enGrupo.push(posicion);
        usadas.add(i);
        return;
      }
      const tot = LINEA_TOTAL.exec(l);
      if (tot) {
        usadas.add(i);
        const que = (tot[1] ?? '').trim();
        const valor = num(tot[2]!);
        if (!que) {
          total = { valor: valor.toFixed(2), pagina: p.pagina };
          return;
        }
        if (/^cartera\b/i.test(que) || servicioDe(que)) {
          // Total de la subcartera: tiene que ser la suma de sus grupos (o de sus posiciones si no hay grupos).
          const suma = actual.posiciones.reduce((s, x) => s.add(x.valor), new Decimal(0));
          actual.valor = valor.toFixed(2);
          actual.pesoPct = pct(tot[3]!);
          actual.rentabilidades = rentabilidades(tot[4] ?? '', columnas);
          actual.cuadra = suma.minus(valor).abs().lte(tolerancia);
          if (!actual.cuadra) errores.push({ pagina: p.pagina, mensaje: `«${actual.nombre}»: el total del informe es ${valor.toFixed(2)} € y sus posiciones suman ${suma.toFixed(2)} €.` });
          return;
        }
        const { enGrupo } = abierta;
        const suma = enGrupo.reduce((s, x) => s.add(x.valor), new Decimal(0));
        // El nombre del grupo es el de su línea de total (el de arriba puede venir cortado en el PDF).
        for (const x of enGrupo) x.grupo = que;
        if (enGrupo.length && suma.minus(valor).abs().gt(tolerancia)) {
          errores.push({ pagina: p.pagina, mensaje: `«${que}» en «${actual.nombre}»: el informe dice ${valor.toFixed(2)} € y sus líneas suman ${suma.toFixed(2)} €.` });
        }
        abierta = { grupo: null, enGrupo: [] };
        abiertas.set(actual, abierta);
        return;
      }
      // Una línea sin cifras justo antes de posiciones es el nombre del grupo (Fondos de Inversión, Depósitos…).
      if (l && !/\d/.test(l) && !plantilla.has(l) && !CABECERA.test(l) && LINEA_POSICION.test(lineas[i + 1] ?? '')) {
        if (!abierta.enGrupo.length) abierta.grupo = l;
        usadas.add(i);
      }
    });

    // Productos sin nombre en su línea: si en la página queda exactamente un texto suelto por producto, se toma (supuesto).
    if (sinNombre.length) {
      const sueltos = lineas.filter((l, i) => !usadas.has(i) && l && !plantilla.has(l) && !/\d/.test(l) && /[A-Za-z]{3}/.test(l) && !CABECERA.test(l)
        && l.length <= 60 && !/[.:]$/.test(l) && i > lineas.findIndex((x) => /^Total\s/.test(x)));
      if (sueltos.length === sinNombre.length) {
        sinNombre.forEach((x, k) => {
          x.producto = sueltos[k]!;
          x.nombreSupuesto = true;
        });
        avisos.push({ pagina: p.pagina, mensaje: `El nombre de ${sinNombre.length === 1 ? 'un producto' : `${sinNombre.length} productos`} no estaba en su línea: se ha tomado del texto suelto de la página (${sueltos.join(', ')}). Supuesto.` });
      } else {
        sinNombre.forEach((x) => (x.producto = `Producto sin nombre (p. ${p.pagina})`));
        avisos.push({ pagina: p.pagina, mensaje: `${sinNombre.length} producto(s) sin nombre legible en el PDF.` });
      }
    }
  }

  for (const s of subcarteras) {
    if (s.valor === '0') errores.push({ mensaje: `«${s.nombre}» no tiene línea de total en el informe: no se puede comprobar.` });
    if (!s.servicio) avisos.push({ mensaje: `«${s.nombre}»: el informe no dice el tipo de servicio.` });
  }
  const t = total as InformeCartera['total'];
  if (t && subcarteras.length) {
    const suma = subcarteras.reduce((x, s) => x.add(s.valor), new Decimal(0));
    if (suma.minus(t.valor).abs().gt(tolerancia)) errores.push({ pagina: t.pagina, mensaje: `Las subcarteras suman ${suma.toFixed(2)} € y el total del informe es ${t.valor} €.` });
  }
  if (!subcarteras.length) errores.push({ mensaje: 'No encuentro tablas de posición (producto, fecha, divisa e importe) en el PDF.' });
  const fecha = [...fechas].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    fecha: fecha ? iso(fecha) : null, subcarteras, total: t, errores, avisos,
    cuadra: !errores.length && subcarteras.every((s) => s.cuadra),
  };
}

/**
 * El informe de cartera de cualquier banco: primero el lector del formato de Orvenza, que saca además sus rentabilidades y
 * el resto del informe; si no encuentra sus tablas, el lector general, que lee las de cualquier banco por sus columnas.
 */
export function leerInformeDeCartera(doc: DocumentoPdf, op: { aprendidas?: CabeceraAprendida[] } = {}): InformeCartera {
  const orvenza = leerInformeCartera(doc);
  if (orvenza.subcarteras.length) return { ...orvenza, lector: 'orvenza' };
  return leerInformeGeneral(doc, op);
}

/**
 * ¿Es el informe de la cartera de un cliente o un informe de estrategia del banco? Por lo que dice, no por el nombre del
 * fichero: un informe de otro banco puede llamarse de cualquier forma. Si el lector encuentra posiciones, es de cartera;
 * si no, se cuentan las señales de cada tipo en el texto. Ante la duda, de cartera: así, si no se puede leer, se dice qué
 * tabla no se ha entendido, en lugar de guardarlo callado como un informe más del banco.
 */
export function clasePdf(doc: DocumentoPdf): { clase: 'informe_cliente' | 'estrategia'; motivo: string } {
  const inf = leerInformeDeCartera(doc);
  if (inf.subcarteras.length || inf.total) return { clase: 'informe_cliente', motivo: 'tiene tablas de posición' };
  const texto = doc.paginas.map((p) => p.texto).join('\n');
  const cuenta = (res: RegExp[]) => res.filter((re) => re.test(texto)).length;
  const deCartera = cuenta([
    /\b[A-Z]{2}[A-Z0-9]{9}\d\b/, /posici[oó]n(?:es)?\b/i, /\btitular\b/i, /\bcontrato\b|cuenta de valores|n\.?[ºo] de cuenta/i,
    /\bpatrimonio\b|valoraci[oó]n|valor de mercado/i, /\bt[ií]tulos\b|participaciones|\bunidades\b/i, /plusval[ií]a|minusval[ií]a|rentabilidad de (?:tu|su) cartera/i,
  ]);
  const deEstrategia = cuenta([
    /\bcomit[eé]\b/i, /\bestrategia\b/i, /perspectivas?|outlook/i, /sobreponder|infraponder|recomendamos/i, /bancos? centrales?|\bBCE\b|\bFed\b/,
    /escenario (?:central|adverso)|previsi[oó]n(?:es)?/i,
  ]);
  return deCartera >= 2 && deCartera >= deEstrategia
    ? { clase: 'informe_cliente', motivo: `habla de una cartera (${deCartera} señales), pero el lector no ha encontrado sus tablas` }
    : { clase: 'estrategia', motivo: `parece un informe del banco (${deEstrategia} señales de estrategia, ${deCartera} de cartera)` };
}
