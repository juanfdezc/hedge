import Decimal from 'decimal.js';
import { D } from '../motor';
import type { DocumentoPdf, PaginaPdf } from './pdf';

/**
 * Las tablas de detalle del informe de cartera del banco (decisión 83): de quién es cada cosa, sostenibilidad, qué producto
 * ha aportado qué a la rentabilidad, la cartera entre dos fechas, lo cobrado y lo que se lleva ganado con cada producto,
 * la rentabilidad de fondos y acciones, cada compra o aportación que sigue viva (fondos, planes de pensiones, seguros de
 * inversión y acciones), la ficha de la cartera gestionada, tarjetas y seguros y el calendario de vencimientos.
 *
 * Como el resto del lector: sin modelo, por el contenido de cada tabla, y cada tabla se comprueba con sus propios totales
 * (sus filas suman su grupo, los grupos el total, y el total lo que dice otra página del mismo informe). Lo que no cuadra
 * no se usa y se dice por qué. Los gráficos sin tabla no se leen: no hay con qué comprobarlos.
 */

/** Un producto que ya se conoce por la tabla de posiciones: sirve para poner nombre a una fila que el PDF dejó sin él. */
export interface ProductoConocido {
  nombre: string;
  grupo: string | null;
  valor: string;
}

export interface GrupoTitularidad {
  grupo: string;
  relacion: string;
  valor: string;
  pct: string;
}

export interface ContratoTitularidad {
  /** Grupo de titularidad. Si la fila no lo trae, el de la fila anterior (se comprueba con la suma de cada grupo). */
  grupo: string;
  tipo: string | null;
  producto: string;
  nombreSupuesto?: boolean;
  titulos: string | null;
  fecha: string;
  valor: string;
  pct: string;
  pagina: number;
}

export interface Titularidad {
  pagina: number;
  grupos: GrupoTitularidad[];
  total: string;
  /** Vacío si el detalle de contratos no cuadra con sus tipos, con el total o con cada grupo. */
  contratos: ContratoTitularidad[];
  tipos: { tipo: string; valor: string; pct: string; pagina: number }[];
  paginasContratos: number[];
}

export interface Sostenibilidad {
  pagina: number;
  /** Lo que entra en la cuenta (fondos, carteras, previsión y seguros; no las cuentas ni las acciones). */
  base: string;
  paginaBase: number;
  medidas: { etiqueta: string; valor: string; pct: string }[];
  /** El % de inversión sostenible de la cartera, mes a mes, si el informe lo trae y acaba en el de hoy. */
  evolucion: { mes: string; pct: string }[];
  productos: { producto: string; grupo: string | null; valor: string; pct: string; pagina: number }[];
}

export interface FilaAtribucion {
  producto: string;
  nombreSupuesto?: boolean;
  grupo: string | null;
  pesoPct: string;
  rent12mPct: string | null;
  atrib12mPct: string;
  rentAnioPct: string | null;
  atribAnioPct: string;
  pagina: number;
}

export interface Atribucion {
  paginas: number[];
  filas: FilaAtribucion[];
  grupos: (Omit<FilaAtribucion, 'producto' | 'nombreSupuesto' | 'grupo'> & { grupo: string })[];
  total: { rent12mPct: string; rentAnioPct: string; pagina: number };
}

export interface FilaEntreFechas {
  producto: string;
  nombreSupuesto?: boolean;
  grupo: string | null;
  divisa: string;
  inicial: string;
  final: string;
  inversion: string;
  desinversion: string;
  /** Lo cobrado en el periodo (intereses, dividendos, cupones). */
  rendimiento: string;
  /** Lo ganado en el periodo, contando lo cobrado: final − inicial − inversión − desinversión + rendimiento. */
  revalorizacion: string;
  pagina: number;
}

export interface EntreFechas {
  paginas: number[];
  desde: string;
  hasta: string;
  filas: FilaEntreFechas[];
  grupos: (Omit<FilaEntreFechas, 'producto' | 'nombreSupuesto' | 'grupo' | 'divisa'> & { grupo: string })[];
  total: Omit<FilaEntreFechas, 'producto' | 'nombreSupuesto' | 'grupo' | 'divisa'>;
}

export interface FilaRendimientos {
  producto: string;
  nombreSupuesto?: boolean;
  grupo: string | null;
  divisa: string;
  /** En el periodo. null: el banco pone «N/D». */
  cobrados: string | null;
  plusvaliasDivisa: string | null;
  plusvaliasRealizadas: string | null;
  dividendos: string | null;
  retencion: string | null;
  /** Desde que se invirtió. */
  devengados: string | null;
  latentes: string | null;
  pagina: number;
}

export interface Rendimientos {
  paginas: number[];
  desde: string | null;
  hasta: string | null;
  filas: FilaRendimientos[];
  total: { cobrados: string; plusvaliasDivisa: string; plusvaliasRealizadas: string; dividendos: string; retencion: string; devengados: string; latentes: string; pagina: number };
}

export interface RentabilidadProducto {
  clase: 'fondos' | 'acciones';
  producto: string;
  nombreSupuesto?: boolean;
  /** Acumulada. */
  unMesPct: string;
  tresMesesPct: string;
  unAnioPct: string;
  tresAniosPct: string;
  cincoAniosPct: string;
  enElAnioPct: string;
  /** Anualizada. */
  tresAniosAnualPct: string;
  cincoAniosAnualPct: string;
  volatilidad1aPct: string;
  volatilidad3aPct: string;
  volatilidad5aPct: string;
  pagina: number;
}

export type ClaseOperaciones = 'fondos' | 'planes_pensiones' | 'unit_linked' | 'acciones';

export interface LoteOperacion {
  /** «Aportación periódica», «Prima de constitución de póliza», «Regulariz. por alta»… si el informe lo dice. */
  tipo: string | null;
  fecha: string;
  unidades: string | null;
  /** Lo que se puso: la inversión inicial, la aportación o el coste de adquisición. null si el banco no lo da («-»). */
  puesto: string | null;
  valor: string;
  /** Lo que ha subido desde que se puso, según el banco. */
  rentPct: string | null;
  pagina: number;
}

export interface ProductoOperaciones {
  producto: string;
  nombreSupuesto?: boolean;
  lotes: LoteOperacion[];
  unidades: string | null;
  puesto: string;
  valor: string;
  rentPct: string | null;
  rentAnioPct: string | null;
  pagina: number;
}

export interface OperacionesVigentes {
  clase: ClaseOperaciones;
  paginas: number[];
  productos: ProductoOperaciones[];
  puesto: string;
  valor: string;
  rentPct: string | null;
  rentAnioPct: string | null;
}

export interface RepartoGestionada {
  tipo: 'activos' | 'divisa' | 'rv_region' | 'rf_tipo';
  titulo: string;
  pagina: number;
  antes: string;
  ahora: string;
  filas: { etiqueta: string; antesPct: string; ahoraPct: string }[];
}

export interface CarteraGestionada {
  nombre: string;
  pagina: number;
  fecha: string;
  constitucion: string | null;
  aportaciones: string;
  reembolsos: string;
  latentes: string;
  final: string;
  rentInicioPct: string | null;
  taePct: string | null;
  rentAnioPct: string | null;
  rentInteranualPct: string | null;
  volatilidadPct: string | null;
  comentario: { fecha: string; parrafos: string[]; pagina: number } | null;
  comentarioFondos: { fecha: string; parrafos: string[]; pagina: number } | null;
  repartos: RepartoGestionada[];
  gestoras: { pagina: number; filas: { nombre: string; pct: string }[] } | null;
  /** De la cartera modelo que sigue, no de la del cliente: qué ha aportado cada clase de activo en el año. */
  aportacionModelo: { fecha: string; pagina: number; totalPct: string; clases: { clase: string; pct: string; partes: { nombre: string; pct: string }[] }[] } | null;
}

export interface Financiacion {
  pagina: number;
  tarjetas: { producto: string; vinculacion: string | null; dispuesto: string; limite: string }[];
  seguros: string[];
}

export interface FlujoMes {
  fecha: string;
  inversion: string;
  desinversion: string;
  rendimientos: string;
  variacionNeta: string;
  variacionPatrimonio: string;
}

export interface DetalleInforme {
  titularidad: Titularidad | null;
  sostenibilidad: Sostenibilidad | null;
  atribucionProducto: Atribucion | null;
  atribucionTipo: Atribucion | null;
  entreFechas: EntreFechas | null;
  rendimientos: Rendimientos | null;
  rentabilidades: RentabilidadProducto[];
  operaciones: OperacionesVigentes[];
  gestionada: CarteraGestionada | null;
  financiacion: Financiacion | null;
  /** El calendario de vencimientos del informe: vacío si el banco lo trae sin filas; null si no hay esa página. */
  vencimientos: { pagina: number; filas: { producto: string; inicio: string; vencimiento: string; valor: string; pct: string }[] } | null;
  flujosMes: { pagina: number; meses: FlujoMes[] } | null;
}

type Incidencias = { errores: { pagina?: number; mensaje: string }[]; avisos: { pagina?: number; mensaje: string }[] };

const NUM = String.raw`-?\d{1,3}(?:\.\d{3})*,\d{2}`;
const PCT = String.raw`-?\d{1,3}(?:\.\d{3})*,\d{1,2}\s?%`;
const FECHA = String.raw`\d{2}/\d{2}/\d{4}`;
const F8 = String.raw`\d{2}/\d{2}/\d{2}`;
const num = (s: string) => D(s.replace(/\./g, '').replace(',', '.'));
const eur = (s: string) => num(s).toFixed(2);
const pct = (s: string) => num(s.replace(/\s?%/, '')).toString();
const iso = (f: string) => `${f.slice(6, 10)}-${f.slice(3, 5)}-${f.slice(0, 2)}`;
const iso8 = (f: string) => `20${f.slice(6, 8)}-${f.slice(3, 5)}-${f.slice(0, 2)}`;
const cerca = (a: Decimal.Value, b: Decimal.Value, tol: Decimal.Value) => new Decimal(a).minus(b).abs().lte(tol);
const suma = (xs: (Decimal.Value | null)[]) => xs.reduce<Decimal>((s, x) => s.add(x ?? 0), new Decimal(0));
/** Tolerancia al sumar n cifras que el banco ya redondeó a dos decimales. */
const tolRedondeo = (n: number) => new Decimal('0.005').mul(Math.max(1, n)).add('0.006');
const CENTIMO = '0.015';

const lineas = (texto: string) => texto.split('\n').map((l) => l.trim()).filter(Boolean);
const titulo = (p: PaginaPdf) => lineas(p.texto)[0] ?? '';
/** Lo que queda de un nombre al que el PDF le ha quitado un trozo por delante («a - Cartera X», «ank Seleccion…»). */
const limpiar = (s: string) => s.replace(/^[a-záéíóúñ]{1,4}\s+(?=[-–·A-ZÁÉÍÓÚÑ])/, '').replace(/^[-–·\s]+/, '').replace(/\s+/g, ' ').trim();
const clave = (s: string) => limpiar(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

interface Linea { texto: string; pagina: number }

/** El cuerpo de una página (hasta su número de página) y lo que el PDF deja suelto detrás (pie y trozos de nombres). */
function partes(p: PaginaPdf): { cuerpo: string[]; sueltos: string[] } {
  const ls = lineas(p.texto);
  const i = ls.lastIndexOf(String(p.pagina));
  return i < 0 ? { cuerpo: ls, sueltos: [] } : { cuerpo: ls.slice(0, i), sueltos: ls.slice(i + 1) };
}

/**
 * Las líneas de una tabla que ocupa varias páginas, una detrás de otra: de cada página, lo que va después de la última
 * línea de su cabecera y antes de las notas al pie.
 */
function flujo(paginas: PaginaPdf[], finCabecera: RegExp): Linea[] {
  const out: Linea[] = [];
  for (const p of paginas) {
    const { cuerpo } = partes(p);
    let desde = -1;
    cuerpo.forEach((l, i) => {
      if (finCabecera.test(l)) desde = i;
    });
    if (desde < 0) continue;
    for (const l of cuerpo.slice(desde + 1)) {
      if (/^\(\*\)|^\*\s/.test(l)) break;
      out.push({ texto: l, pagina: p.pagina });
    }
  }
  return out;
}

interface Total { nombre: string; m: RegExpExecArray; pagina: number }
interface Fila {
  /** Las líneas sin cifras que van delante (rótulo de grupo, nombre partido, tipo de operación) y lo que hay en su propia línea. */
  pendientes: string[];
  propio: string;
  m: RegExpExecArray;
  pagina: number;
  /** El «Total …» que la cierra: su grupo o, en las tablas de operaciones, su producto. */
  cierre: Total | null;
}
const grupoDe = (f: Fila) => f.cierre?.nombre ?? null;

/**
 * Parte el flujo en filas y totales. `fila` y `total` llevan en su primer grupo el texto de delante (el nombre). Un nombre
 * o un total partidos en varias líneas se juntan: lo que no es fila ni total se guarda para la fila siguiente.
 */
function registros(ls: Linea[], fila: RegExp, total: RegExp): { filas: Fila[]; totales: Total[]; general: Total | null } {
  const filas: Fila[] = [];
  const totales: Total[] = [];
  let general: Total | null = null;
  let pendientes: string[] = [];
  let totalAMedias: string[] | null = null;
  let abiertas: Fila[] = [];
  for (const l of ls) {
    if (general) break;
    if (totalAMedias || /^Total\b/i.test(l.texto)) {
      const cand = [...(totalAMedias ?? []), l.texto].join(' ');
      const t = total.exec(cand);
      if (t) {
        totalAMedias = null;
        pendientes = [];
        const nombre = (t[1] ?? '').trim();
        const reg: Total = { nombre, m: t, pagina: l.pagina };
        if (!nombre || /^cartera$/i.test(nombre)) general = reg;
        else {
          totales.push(reg);
          for (const f of abiertas) f.cierre = reg;
          abiertas = [];
        }
        continue;
      }
      if (totalAMedias || !fila.test(l.texto)) {
        // Un total cuyo nombre sigue en la línea siguiente. Si pasa de cuatro líneas no era un total.
        totalAMedias = [...(totalAMedias ?? []), l.texto];
        if (totalAMedias.length > 4) totalAMedias = null;
        continue;
      }
    }
    const f = fila.exec(l.texto);
    if (f) {
      const reg: Fila = { pendientes, propio: (f[1] ?? '').trim(), m: f, pagina: l.pagina, cierre: null };
      filas.push(reg);
      abiertas.push(reg);
      pendientes = [];
    } else pendientes.push(l.texto);
  }
  return { filas, totales, general };
}

/** El nombre de una fila: lo que hay delante, sin las líneas que son el rótulo de un grupo (los que tienen su «Total …»). */
function nombreDe(f: Fila, grupos: Set<string>): string {
  return limpiar([...f.pendientes.filter((x) => !grupos.has(clave(x))), f.propio].join(' '));
}

/**
 * Pone nombre a las filas que el PDF dejó sin él: si entre los textos sueltos de su página hay exactamente un producto
 * conocido que ninguna otra fila de esa página nombra, es ese (supuesto, como en la tabla de posiciones).
 */
function nombrar<T extends { producto: string; nombreSupuesto?: boolean; pagina: number }>(filas: T[], doc: DocumentoPdf, conocidos: ProductoConocido[], inc: Incidencias, tabla: string) {
  for (const p of new Set(filas.filter((f) => !f.producto).map((f) => f.pagina))) {
    const sin = filas.filter((f) => f.pagina === p && !f.producto);
    const pagina = doc.paginas.find((x) => x.pagina === p);
    const usados = new Set(filas.filter((f) => f.pagina === p && f.producto).map((f) => clave(f.producto)));
    const sueltos = pagina ? partes(pagina).sueltos.map(clave) : [];
    const candidatos = [...new Set(conocidos.map((c) => c.nombre).filter((n) => sueltos.includes(clave(n)) && !usados.has(clave(n))))];
    if (candidatos.length === 1) {
      for (const f of sin) {
        f.producto = candidatos[0]!;
        f.nombreSupuesto = true;
      }
    } else {
      for (const f of sin) f.producto = `Producto sin nombre (p. ${p})`;
      inc.avisos.push({ pagina: p, mensaje: `${tabla}: ${sin.length === 1 ? 'un producto' : `${sin.length} productos`} sin nombre legible en el PDF.` });
    }
  }
}

const paginasDe = (xs: { pagina: number }[]) => [...new Set(xs.map((x) => x.pagina))].sort((a, b) => a - b);

// ——— De quién es cada cosa ———

function titularidad(doc: DocumentoPdf, conocidos: ProductoConocido[], global: string | null, inc: Incidencias): Titularidad | null {
  const pg = doc.paginas.find((p) => /^Composición grupos de titularidad/i.test(titulo(p)) && lineas(p.texto).some((l) => /^Grupo\s+Relación/i.test(l)));
  if (!pg) return null;
  const FILA = new RegExp(String.raw`^(\d{1,2})\s+(.*?)\s*(${NUM})\s+(${PCT})$`);
  const TOTAL = new RegExp(String.raw`^Total\s+(${NUM})\s+(?:${PCT}|100,00)$`);
  const grupos: GrupoTitularidad[] = [];
  let total: Decimal | null = null;
  for (const l of partes(pg).cuerpo) {
    const f = FILA.exec(l);
    if (f) grupos.push({ grupo: f[1]!, relacion: f[2]!.trim() || 'Titular', valor: eur(f[3]!), pct: pct(f[4]!) });
    const t = TOTAL.exec(l);
    if (t) total = num(t[1]!);
  }
  if (!grupos.length || !total) return null;
  const sg = suma(grupos.map((g) => g.valor));
  if (!cerca(sg, total, CENTIMO) || (global && !cerca(total, global, CENTIMO))) {
    inc.errores.push({ pagina: pg.pagina, mensaje: `Grupos de titularidad: suman ${sg.toFixed(2)} €, su total es ${total.toFixed(2)} € y el del informe ${global ?? '?'} €.` });
    return null;
  }
  const out: Titularidad = { pagina: pg.pagina, grupos, total: total.toFixed(2), contratos: [], tipos: [], paginasContratos: [] };

  // El detalle: cada contrato con su grupo. Se da solo si cuadra por tipo, con el total y con cada grupo.
  const pags = doc.paginas.filter((p) => /^Composición grupos de titularidad/i.test(titulo(p)) && lineas(p.texto).some((l) => /^Contrato\s+Grupo\s+Producto/i.test(l)));
  if (!pags.length) return out;
  const reg = registros(
    flujo(pags, /^Contrato\s+Grupo\s+Producto/i),
    new RegExp(String.raw`^(.*?)\s*(?:(${NUM})\s+)?(${FECHA})\s+(${NUM})\s+(${PCT})$`),
    new RegExp(String.raw`^Total\s+(.+?)\s+(${NUM})\s+(${PCT}|100,00)$`),
  );
  const tipos = new Set(reg.totales.map((t) => clave(t.nombre)));
  let grupo = '';
  const contratos: ContratoTitularidad[] = reg.filas.map((f) => {
    let nombre = [...f.pendientes.filter((x) => !tipos.has(clave(x))), f.propio].join(' ').trim();
    const g = /^(\d{1,2})(?:\s+(.*))?$/.exec(nombre);
    if (g) {
      grupo = g[1]!;
      nombre = g[2] ?? '';
    }
    return { grupo, tipo: grupoDe(f), producto: limpiar(nombre), titulos: f.m[2] ? num(f.m[2]).toString() : null, fecha: iso(f.m[3]!), valor: eur(f.m[4]!), pct: pct(f.m[5]!), pagina: f.pagina };
  });
  const fallos: string[] = [];
  for (const t of reg.totales) {
    const s = suma(contratos.filter((c) => c.tipo === t.nombre).map((c) => c.valor));
    if (!cerca(s, num(t.m[2]!), CENTIMO)) fallos.push(`«${t.nombre}» suma ${s.toFixed(2)} € y su total es ${eur(t.m[2]!)} €`);
  }
  const todo = suma(contratos.map((c) => c.valor));
  if (!reg.general || !cerca(todo, num(reg.general.m[2]!), CENTIMO) || !cerca(todo, total, CENTIMO)) fallos.push(`los contratos suman ${todo.toFixed(2)} € y la cartera ${total.toFixed(2)} €`);
  for (const g of grupos) {
    const s = suma(contratos.filter((c) => c.grupo === g.grupo).map((c) => c.valor));
    if (!cerca(s, g.valor, CENTIMO)) fallos.push(`los contratos del grupo ${g.grupo} suman ${s.toFixed(2)} € y el grupo ${g.valor} €`);
  }
  if (fallos.length) {
    inc.errores.push({ pagina: pags[0]!.pagina, mensaje: `Detalle de contratos por titular: ${fallos.join('; ')}.` });
    return out;
  }
  nombrar(contratos, doc, conocidos, inc, 'Detalle de contratos');
  out.contratos = contratos;
  out.tipos = reg.totales.map((t) => ({ tipo: t.nombre, valor: eur(t.m[2]!), pct: pct(t.m[3]!), pagina: t.pagina }));
  out.paginasContratos = paginasDe(contratos);
  return out;
}

// ——— Sostenibilidad ———

function sostenibilidad(doc: DocumentoPdf, inc: Incidencias): Sostenibilidad | null {
  const pags = doc.paginas.filter((p) => /^Detalle de categorías de sostenibilidad/i.test(titulo(p)));
  if (!pags.length) return null;
  const reg = registros(
    flujo(pags, /^Medioambientales\s+Sociales$/i),
    new RegExp(String.raw`^(.*?)\s*(${FECHA})\s+(${NUM})\s+(${PCT})((?:\s+${PCT})*)$`),
    new RegExp(String.raw`^Total\s+(.+?)\s+(${NUM})\s+(${PCT})((?:\s+${PCT})*)$`),
  );
  const pr = pags.find((p) => lineas(p.texto).some((l) => /^% Inversión Sostenible Artículo 8.*\d/.test(l)));
  if (!reg.general || !pr) return null;
  const base = num(reg.general.m[2]!);
  const grupos = new Set(reg.totales.map((t) => clave(t.nombre)));
  const productos = reg.filas.map((f) => ({ producto: nombreDe(f, grupos), grupo: grupoDe(f), valor: eur(f.m[3]!), pct: pct(f.m[4]!), pagina: f.pagina }));
  const sp = suma(productos.map((x) => x.valor));
  const st = suma(reg.totales.map((t) => num(t.m[2]!)));
  if (!cerca(sp, base, CENTIMO) || !cerca(st, base, CENTIMO)) {
    inc.errores.push({ pagina: reg.general.pagina, mensaje: `Sostenibilidad: los productos suman ${sp.toFixed(2)} €, sus grupos ${st.toFixed(2)} € y el total es ${base.toFixed(2)} €.` });
    return null;
  }
  const MEDIDA = new RegExp(String.raw`^((?:% Inversión|PIAs)\s.+?)\s+(${NUM})\s+(${PCT})$`);
  const medidas: Sostenibilidad['medidas'] = [];
  const ls = partes(pr).cuerpo;
  for (const l of ls) {
    const m = MEDIDA.exec(l);
    if (m) medidas.push({ etiqueta: m[1]!.replace(/^%\s+/, '').trim(), valor: eur(m[2]!), pct: pct(m[3]!) });
  }
  if (!medidas.length) return null;
  // Cada medida es una parte de la base: su porcentaje tiene que salir de dividir.
  const mal = medidas.find((m) => !cerca(D(m.valor).div(base).mul(100), m.pct, '0.011'));
  if (mal) {
    inc.errores.push({ pagina: pr.pagina, mensaje: `Sostenibilidad: «${mal.etiqueta}» son ${mal.valor} € de ${base.toFixed(2)} €, que no es el ${mal.pct} % que dice el informe.` });
    return null;
  }
  // La evolución es un gráfico con sus valores escritos: vale solo si hay uno por mes y el último es el de hoy.
  const evolucion: Sostenibilidad['evolucion'] = [];
  const im = ls.findIndex((l) => /^(?:[a-z]{3}-\d{2}\s+){5,}[a-z]{3}-\d{2}$/i.test(l));
  if (im >= 0) {
    const meses = ls[im]!.split(/\s+/);
    const valores = ls.slice(im + 1).flatMap((l) => l.split(/\s+/)).filter((t) => /^\d{1,3},\d{2}%$/.test(t)).map(pct);
    if (valores.length === meses.length && cerca(valores.at(-1)!, medidas[0]!.pct, '0.001')) meses.forEach((mes, i) => evolucion.push({ mes, pct: valores[i]! }));
    else inc.avisos.push({ pagina: pr.pagina, mensaje: 'Sostenibilidad: la evolución de los últimos meses es un gráfico que no se puede comprobar; no se usa.' });
  }
  return { pagina: pr.pagina, base: base.toFixed(2), paginaBase: reg.general.pagina, medidas, evolucion, productos };
}

// ——— Qué ha aportado cada producto a la rentabilidad ———

function atribucion(doc: DocumentoPdf, tituloPag: RegExp, conocidos: ProductoConocido[], inc: Incidencias, que: string): Atribucion | null {
  const pags = doc.paginas.filter((p) => tituloPag.test(titulo(p)));
  if (!pags.length) return null;
  const P = String.raw`(${PCT})`;
  const PG = String.raw`(${PCT}|-)`;
  const reg = registros(
    flujo(pags, /^Posición\s+Rentabilidad\s+Atribución/i),
    new RegExp(String.raw`^(.*?)\s*(?:${FECHA}\s+)?${P}\s+${PG}\s+${P}\s+${PG}\s+${P}$`),
    new RegExp(String.raw`^Total\s+(.+?)\s+${P}\s+${P}\s+${P}\s+${P}\s+${P}$`),
  );
  if (!reg.general || !reg.filas.length) return null;
  const nombresGrupo = new Set(reg.totales.map((t) => clave(t.nombre)));
  const op = (s: string) => (s === '-' ? null : pct(s));
  const filas: FilaAtribucion[] = reg.filas.map((f) => ({
    producto: nombreDe(f, nombresGrupo), grupo: grupoDe(f), pesoPct: pct(f.m[2]!), rent12mPct: op(f.m[3]!), atrib12mPct: pct(f.m[4]!), rentAnioPct: op(f.m[5]!), atribAnioPct: pct(f.m[6]!), pagina: f.pagina,
  }));
  const grupos = reg.totales.map((t) => ({ grupo: t.nombre, pesoPct: pct(t.m[2]!), rent12mPct: pct(t.m[3]!), atrib12mPct: pct(t.m[4]!), rentAnioPct: pct(t.m[5]!), atribAnioPct: pct(t.m[6]!), pagina: t.pagina }));
  const g = reg.general;
  const total = { rent12mPct: pct(g.m[3]!), rentAnioPct: pct(g.m[5]!), pagina: g.pagina };
  const fallos: string[] = [];
  // Lo que aporta cada grupo suma la rentabilidad de la cartera, y lo que aporta cada producto, lo de su grupo.
  for (const [campo, t, nombre] of [['atrib12mPct', pct(g.m[4]!), 'los últimos 12 meses'], ['atribAnioPct', pct(g.m[6]!), 'el año']] as const) {
    const s = suma(grupos.map((x) => x[campo]));
    if (!cerca(s, t, tolRedondeo(grupos.length))) fallos.push(`en ${nombre} los grupos aportan ${s.toFixed(2)} y la cartera ${t}`);
    for (const x of grupos) {
      const fs = filas.filter((f) => f.grupo === x.grupo);
      const sf = suma(fs.map((f) => f[campo]));
      if (fs.length && !cerca(sf, x[campo], tolRedondeo(fs.length))) fallos.push(`en ${nombre} «${x.grupo}» aporta ${x[campo]} y sus productos ${sf.toFixed(2)}`);
    }
  }
  const pesos = suma(grupos.map((x) => x.pesoPct));
  if (!cerca(pesos, 100, tolRedondeo(grupos.length))) fallos.push(`los grupos pesan ${pesos.toFixed(2)} %, no 100 %`);
  if (!cerca(pct(g.m[4]!), total.rent12mPct, '0.001') || !cerca(pct(g.m[6]!), total.rentAnioPct, '0.001')) fallos.push('la cartera no aporta lo mismo que su rentabilidad');
  if (fallos.length) {
    inc.errores.push({ pagina: pags[0]!.pagina, mensaje: `Atribución de resultados ${que}: ${fallos.join('; ')}.` });
    return null;
  }
  nombrar(filas, doc, conocidos, inc, `Atribución de resultados ${que}`);
  return { paginas: pags.map((p) => p.pagina), filas, grupos, total };
}

// ——— La cartera entre dos fechas ———

function entreFechas(doc: DocumentoPdf, conocidos: ProductoConocido[], global: string | null, inc: Incidencias): EntreFechas | null {
  const pags = doc.paginas.filter((p) => /^Comparativa entre fechas/i.test(titulo(p)));
  if (!pags.length) return null;
  const CAB = new RegExp(String.raw`^Producto\s+Div\S*\s+(${FECHA})\s+(${FECHA})`);
  const cab = pags.flatMap((p) => lineas(p.texto)).map((l) => CAB.exec(l)).find(Boolean);
  const N = String.raw`(${NUM})`;
  const reg = registros(
    flujo(pags, CAB),
    new RegExp(String.raw`^(.*?)\s*([A-Z]{3})\s+${N}\s+${N}\s+${N}\s+${N}\s+${N}\s+${N}$`),
    new RegExp(String.raw`^Total(?:\s+(.+?))?\s+${N}\s+${N}\s+${N}\s+${N}\s+${N}\s+(?:\*\s+)?${N}$`),
  );
  if (!cab || !reg.general || !reg.filas.length) return null;
  const nombresGrupo = new Set(reg.totales.map((t) => clave(t.nombre)));
  const seis = (m: RegExpExecArray, d: number) => ({ inicial: eur(m[d]!), final: eur(m[d + 1]!), inversion: eur(m[d + 2]!), desinversion: eur(m[d + 3]!), rendimiento: eur(m[d + 4]!), revalorizacion: eur(m[d + 5]!) });
  const filas: FilaEntreFechas[] = reg.filas.map((f) => ({ producto: nombreDe(f, nombresGrupo), grupo: grupoDe(f), divisa: f.m[2]!, ...seis(f.m, 3), pagina: f.pagina }));
  const grupos = reg.totales.map((t) => ({ grupo: t.nombre, ...seis(t.m, 2), pagina: t.pagina }));
  const total = { ...seis(reg.general.m, 2), pagina: reg.general.pagina };
  const CAMPOS = ['inicial', 'final', 'inversion', 'desinversion', 'rendimiento', 'revalorizacion'] as const;
  const fallos: string[] = [];
  // Cada fila: lo que valía, más lo metido, menos lo sacado (viene en negativo), más lo ganado y menos lo cobrado, es lo que vale.
  const descuadra = filas.find((f) => !cerca(D(f.inicial).add(f.inversion).add(f.desinversion).add(f.revalorizacion).minus(f.rendimiento), f.final, '0.02'));
  if (descuadra) fallos.push(`«${descuadra.producto || 'un producto'}» no llega a su valor final con sus entradas, salidas y lo ganado`);
  for (const c of CAMPOS) {
    for (const g of grupos) {
      const s = suma(filas.filter((f) => f.grupo === g.grupo).map((f) => f[c]));
      if (!cerca(s, g[c], CENTIMO)) fallos.push(`«${g.grupo}»: ${c} suma ${s.toFixed(2)} € y su total es ${g[c]} €`);
    }
    const s = suma(grupos.map((g) => g[c]));
    if (!cerca(s, total[c], CENTIMO)) fallos.push(`${c}: los grupos suman ${s.toFixed(2)} € y el total es ${total[c]} €`);
  }
  if (global && !cerca(total.final, global, CENTIMO)) fallos.push(`acaba en ${total.final} € y el informe en ${global} €`);
  if (fallos.length) {
    inc.errores.push({ pagina: pags[0]!.pagina, mensaje: `Comparativa entre fechas: ${fallos.slice(0, 3).join('; ')}.` });
    return null;
  }
  nombrar(filas, doc, conocidos, inc, 'Comparativa entre fechas');
  return { paginas: pags.map((p) => p.pagina), desde: iso(cab[1]!), hasta: iso(cab[2]!), filas, grupos, total };
}

// ——— Lo cobrado y lo que se lleva ganado ———

const COLUMNAS_REND = ['cobrados', 'plusvaliasDivisa', 'plusvaliasRealizadas', 'dividendos', 'retencion', 'devengados', 'latentes'] as const;

/** Los totales de esta tabla solo escriben algunas columnas: lo escrito tiene que ser, en orden, sumas de columna, y lo no escrito, cero. */
function encajan(sumas: Decimal[], escritos: Decimal[]): boolean {
  let i = 0;
  const usadas = new Set<number>();
  for (const e of escritos) {
    while (i < sumas.length && !cerca(sumas[i]!, e, CENTIMO)) i++;
    if (i >= sumas.length) return false;
    usadas.add(i++);
  }
  return sumas.every((s, k) => usadas.has(k) || cerca(s, 0, CENTIMO));
}

function rendimientos(doc: DocumentoPdf, conocidos: ProductoConocido[], inc: Incidencias): Rendimientos | null {
  const pags = doc.paginas.filter((p) => /^Detalle de Rendimientos entre fechas/i.test(titulo(p)));
  if (!pags.length) return null;
  const V = String.raw`(${NUM}|N/D)`;
  const reg = registros(
    flujo(pags, /^cobrados\s+\+\/-\s*pv latentes$/i),
    new RegExp(String.raw`^(.*?)\s*([A-Z]{3})\s+${V}\s+${V}\s+${V}\s+${V}\s+${V}\s+${V}\s+${V}$`),
    new RegExp(String.raw`^Total(?:\s+(.+?))?((?:\s+${NUM})+)$`),
  );
  if (!reg.general || !reg.filas.length) return null;
  const nombresGrupo = new Set(reg.totales.map((t) => clave(t.nombre)));
  const v = (s: string) => (s === 'N/D' ? null : eur(s));
  const filas: FilaRendimientos[] = reg.filas.map((f) => ({
    producto: nombreDe(f, nombresGrupo), grupo: grupoDe(f), divisa: f.m[2]!,
    cobrados: v(f.m[3]!), plusvaliasDivisa: v(f.m[4]!), plusvaliasRealizadas: v(f.m[5]!), dividendos: v(f.m[6]!), retencion: v(f.m[7]!), devengados: v(f.m[8]!), latentes: v(f.m[9]!), pagina: f.pagina,
  }));
  const sumasDe = (fs: FilaRendimientos[]) => COLUMNAS_REND.map((c) => suma(fs.map((f) => f[c])));
  const escritos = (t: Total) => [...t.m[2]!.matchAll(new RegExp(NUM, 'g'))].map((x) => num(x[0]));
  const fallos: string[] = [];
  for (const t of reg.totales) if (!encajan(sumasDe(filas.filter((f) => f.grupo === t.nombre)), escritos(t))) fallos.push(`«${t.nombre}» no suma lo que dice su total`);
  const todas = sumasDe(filas);
  if (!encajan(todas, escritos(reg.general))) fallos.push('las columnas no suman el total de la cartera');
  if (fallos.length) {
    inc.errores.push({ pagina: pags[0]!.pagina, mensaje: `Rendimientos entre fechas: ${fallos.slice(0, 3).join('; ')}.` });
    return null;
  }
  nombrar(filas, doc, conocidos, inc, 'Rendimientos entre fechas');
  const per = /\((\d{2})-(\d{2})-(\d{4})\s+(\d{2})-(\d{2})-(\d{4})\)/.exec(titulo(pags[0]!));
  const [cobrados, plusvaliasDivisa, plusvaliasRealizadas, dividendos, retencion, devengados, latentes] = todas.map((x) => x.toFixed(2)) as [string, string, string, string, string, string, string];
  return {
    paginas: pags.map((p) => p.pagina), desde: per ? `${per[3]}-${per[2]}-${per[1]}` : null, hasta: per ? `${per[6]}-${per[5]}-${per[4]}` : null, filas,
    total: { cobrados, plusvaliasDivisa, plusvaliasRealizadas, dividendos, retencion, devengados, latentes, pagina: reg.general.pagina },
  };
}

// ——— Rentabilidad de fondos y de acciones ———

function rentabilidades(doc: DocumentoPdf, conocidos: ProductoConocido[], inc: Incidencias): RentabilidadProducto[] {
  const out: RentabilidadProducto[] = [];
  const P = String.raw`-?\d{1,3}(?:\.\d{3})*,\d{2}\s?%`;
  const FILA = new RegExp(String.raw`(.*?)((?:${P}\s+){11}${P})(?=\s|$)`, 'gs');
  for (const p of doc.paginas) {
    if (!/^Rentabilidad de fondos/i.test(titulo(p))) continue;
    const cuerpo = partes(p).cuerpo;
    const i = cuerpo.findIndex((l) => /^Nombre\s+1 Mes/i.test(l));
    if (i < 0) continue;
    const clase: RentabilidadProducto['clase'] = cuerpo.some((l) => /^Rentabilidad de acciones/i.test(l)) ? 'acciones' : 'fondos';
    // Un «%» que el PDF baja de línea vuelve con su número.
    const texto = cuerpo.slice(i + 1).join(' ');
    const aqui: RentabilidadProducto[] = [];
    for (const m of texto.matchAll(FILA)) {
      const v = [...m[2]!.matchAll(new RegExp(P, 'g'))].map((x) => pct(x[0]));
      const [unMesPct, tresMesesPct, unAnioPct, tresAniosPct, cincoAniosPct, enElAnioPct, unAnioAnual, tresAniosAnualPct, cincoAniosAnualPct, volatilidad1aPct, volatilidad3aPct, volatilidad5aPct] = v as [string, string, string, string, string, string, string, string, string, string, string, string];
      const nombre = limpiar(m[1]!);
      // La tabla se comprueba con ella misma: a un año, acumulada y anualizada son lo mismo; a tres y cinco, una sale de la otra.
      const anual = (acum: string, anios: number) => D(acum).div(100).add(1).pow(new Decimal(1).div(anios)).minus(1).mul(100);
      const cuadra = cerca(unAnioPct, unAnioAnual, '0.001') && cerca(anual(tresAniosPct, 3), tresAniosAnualPct, '0.02') && cerca(anual(cincoAniosPct, 5), cincoAniosAnualPct, '0.02');
      if (!cuadra) {
        inc.errores.push({ pagina: p.pagina, mensaje: `Rentabilidad de ${clase}: la fila de «${nombre || 'un producto'}» no cuadra su rentabilidad acumulada con la anualizada.` });
        continue;
      }
      aqui.push({ clase, producto: nombre, unMesPct, tresMesesPct, unAnioPct, tresAniosPct, cincoAniosPct, enElAnioPct, tresAniosAnualPct, cincoAniosAnualPct, volatilidad1aPct, volatilidad3aPct, volatilidad5aPct, pagina: p.pagina });
    }
    nombrar(aqui, doc, conocidos, inc, `Rentabilidad de ${clase}`);
    out.push(...aqui);
  }
  return out;
}

// ——— Cada compra o aportación que sigue viva ———

interface FormatoLotes {
  clase: ClaseOperaciones;
  titulo: RegExp;
  finCabecera: RegExp;
  fila: RegExp;
  total: RegExp;
  /** De una fila: sus campos. */
  lote: (m: RegExpExecArray) => Omit<LoteOperacion, 'tipo' | 'pagina'>;
  /** De los importes de un total (los porcentajes aparte): unidades, puesto y valor, y las rentabilidades. */
  totalDe: (nums: string[], pcts: string[], general: boolean) => { unidades: string | null; puesto: string; valor: string; rentPct: string | null; rentAnioPct: string | null } | null;
}

const guion = (s: string) => (/^-+$/.test(s) ? null : s);
const N = String.raw`(${NUM})`;
const NG = String.raw`(${NUM}|--?)`;
const numeros = (s: string) => [...s.matchAll(new RegExp(String.raw`${NUM}(?!\s?%)`, 'g'))].map((x) => x[0]);
const porcentajes = (s: string) => [...s.matchAll(new RegExp(PCT, 'g'))].map((x) => x[0]);

const FORMATOS_LOTES: FormatoLotes[] = [
  {
    // Inversión inicial (fecha, importe) · entrada en el fondo (fecha, importe, participaciones, vl) · valoración (importe, vl, fecha) · rendimientos.
    clase: 'fondos', titulo: /^Detalle de operaciones vigentes fondos/i, finCabecera: /^año$/i,
    fila: new RegExp(String.raw`^(.*?)\s*(${F8})\s+${N}\s+(${F8})\s+${N}\s+${N}\s+${N}\s+${N}\s+${N}\s+(${F8})\s+${N}\s+${N}\s+${N}$`),
    total: new RegExp(String.raw`^Total(?:\s+(.+?))?((?:\s+${NUM}){5,6})$`),
    lote: (m) => ({ fecha: iso8(m[2]!), puesto: eur(m[3]!), unidades: num(m[6]!).toString(), valor: eur(m[8]!), rentPct: pct(m[12]!) }),
    totalDe: (n, _p, general) => (general && n.length === 5
      ? { unidades: null, puesto: eur(n[0]!), valor: eur(n[2]!), rentPct: pct(n[4]!), rentAnioPct: null }
      : !general && n.length === 6 ? { unidades: num(n[2]!).toString(), puesto: eur(n[0]!), valor: eur(n[3]!), rentPct: pct(n[5]!), rentAnioPct: null } : null),
  },
  {
    // Fecha · participaciones · valor de la participación · importe · fecha · precio · derechos consolidados · % año · % inicio.
    clase: 'planes_pensiones', titulo: /^Detalle de operaciones vigentes de planes de pensiones/i, finCabecera: /^inicio$/i,
    fila: new RegExp(String.raw`^(.*?)\s*(${F8})\s+${N}\s+${N}\s+${N}\s+(${F8})\s+${N}\s+${N}\s+(${PCT})\s+(${PCT})$`),
    total: new RegExp(String.raw`^Total(?:\s+(.+?))?((?:\s+${NUM}){2,3}\s+${PCT}\s+${PCT})$`),
    lote: (m) => ({ fecha: iso8(m[2]!), unidades: num(m[3]!).toString(), puesto: eur(m[5]!), valor: eur(m[8]!), rentPct: pct(m[10]!) }),
    totalDe: (n, p, general) => (p.length !== 2 ? null : general && n.length === 2
      ? { unidades: null, puesto: eur(n[0]!), valor: eur(n[1]!), rentAnioPct: pct(p[0]!), rentPct: pct(p[1]!) }
      : !general && n.length === 3 ? { unidades: num(n[0]!).toString(), puesto: eur(n[1]!), valor: eur(n[2]!), rentAnioPct: pct(p[0]!), rentPct: pct(p[1]!) } : null),
  },
  ...([
    ['unit_linked', /^Detalle de operaciones vigentes unit link/i, /^Adquisición\s+Fecha\s+Precio\s+Valor Mercado/i],
    ['acciones', /^Detalle de operaciones vigentes renta variable/i, /^Producto\s+Tipo Op\./i],
  ] as const).map(([clase, tit, fin]): FormatoLotes => ({
    // Fecha · títulos · precio de adquisición · coste · fecha · precio · valor de mercado · % de incremento.
    clase, titulo: tit, finCabecera: fin,
    fila: new RegExp(String.raw`^(.*?)\s*(${F8})\s+${N}\s+${NG}\s+${NG}\s+(${F8})\s+${N}\s+${N}\s+${NG}$`),
    total: new RegExp(String.raw`^Total(?:\s+(.+?))?((?:\s+${NUM}){3,4})$`),
    lote: (m) => ({ fecha: iso8(m[2]!), unidades: num(m[3]!).toString(), puesto: guion(m[5]!) ? eur(m[5]!) : null, valor: eur(m[8]!), rentPct: guion(m[9]!) ? num(m[9]!).toString() : null }),
    totalDe: (n, _p, general) => (general && n.length === 3
      ? { unidades: null, puesto: eur(n[0]!), valor: eur(n[1]!), rentPct: num(n[2]!).toString(), rentAnioPct: null }
      : !general && n.length === 4 ? { unidades: num(n[0]!).toString(), puesto: eur(n[1]!), valor: eur(n[2]!), rentPct: num(n[3]!).toString(), rentAnioPct: null } : null),
  })),
];

function operaciones(doc: DocumentoPdf, conocidos: ProductoConocido[], inc: Incidencias): OperacionesVigentes[] {
  const out: OperacionesVigentes[] = [];
  for (const fmt of FORMATOS_LOTES) {
    const pags = doc.paginas.filter((p) => fmt.titulo.test(titulo(p)));
    if (!pags.length) continue;
    const reg = registros(flujo(pags, fmt.finCabecera), fmt.fila, fmt.total);
    const cual = `Operaciones vigentes de ${fmt.clase.replace('_', ' ')}`;
    const gen = reg.general && fmt.totalDe(numeros(reg.general.m[2]!), porcentajes(reg.general.m[2]!), true);
    if (!gen || !reg.filas.length) {
      if (reg.filas.length) inc.errores.push({ pagina: pags[0]!.pagina, mensaje: `${cual}: no encuentro su total; no se usa.` });
      continue;
    }
    // Cada «Total <producto>» cierra un producto: sus filas son las que hay desde el total anterior.
    const productos: ProductoOperaciones[] = [];
    const fallos: string[] = [];
    const sale = (puesto: string, valor: string, rent: string | null) => !rent || !D(puesto).gt(0) || cerca(D(valor).div(puesto).minus(1).mul(100), rent, '0.02');
    for (const t of reg.totales) {
      const tot = fmt.totalDe(numeros(t.m[2]!), porcentajes(t.m[2]!), false);
      if (!tot) {
        fallos.push(`el total de «${t.nombre}» no se entiende`);
        continue;
      }
      const nombre = limpiar(t.nombre);
      // Un nombre de una o dos letras es lo que queda de uno que el PDF ha borrado: se busca por lo que vale.
      const borrado = nombre.length <= 2;
      const lotes: LoteOperacion[] = reg.filas.filter((f) => f.cierre === t).map((f) => {
        // Delante de las cifras va el nombre del producto (solo en su primera fila) y el tipo de operación.
        let antes = limpiar([...f.pendientes, f.propio].join(' '));
        if (!borrado && antes.toLowerCase().startsWith(nombre.toLowerCase())) antes = antes.slice(nombre.length).trim();
        return { tipo: antes || null, ...fmt.lote(f.m), pagina: f.pagina };
      });
      const sp = suma(lotes.map((l) => l.puesto));
      const sv = suma(lotes.map((l) => l.valor));
      if (!cerca(sp, tot.puesto, tolRedondeo(lotes.length)) || !cerca(sv, tot.valor, tolRedondeo(lotes.length))) {
        fallos.push(`«${nombre}»: sus operaciones suman ${sp.toFixed(2)} € puestos y ${sv.toFixed(2)} € de valor, y su total dice ${tot.puesto} € y ${tot.valor} €`);
      }
      // Lo que ha subido tiene que salir de lo puesto y lo que vale.
      if (!sale(tot.puesto, tot.valor, tot.rentPct)) fallos.push(`«${nombre}»: de ${tot.puesto} € a ${tot.valor} € no es el ${tot.rentPct} % que dice`);
      const conocido = borrado ? conocidos.find((c) => cerca(c.valor, tot.valor, CENTIMO)) : undefined;
      productos.push({
        producto: conocido ? conocido.nombre : borrado ? `Producto sin nombre (p. ${t.pagina})` : nombre, ...(conocido ? { nombreSupuesto: true } : {}),
        lotes, ...tot, pagina: t.pagina,
      });
    }
    if (!sale(gen.puesto, gen.valor, gen.rentPct)) fallos.push(`el total: de ${gen.puesto} € a ${gen.valor} € no es el ${gen.rentPct} % que dice`);
    const sp = suma(productos.map((p) => p.puesto));
    const sv = suma(productos.map((p) => p.valor));
    if (!cerca(sp, gen.puesto, CENTIMO) || !cerca(sv, gen.valor, CENTIMO)) fallos.push(`los productos suman ${sp.toFixed(2)} € puestos y ${sv.toFixed(2)} € de valor, y el total dice ${gen.puesto} € y ${gen.valor} €`);
    if (reg.filas.some((f) => !f.cierre)) fallos.push('hay operaciones sin total de producto');
    if (fallos.length) {
      inc.errores.push({ pagina: pags[0]!.pagina, mensaje: `${cual}: ${fallos.slice(0, 3).join('; ')}.` });
      continue;
    }
    out.push({ clase: fmt.clase, paginas: pags.map((p) => p.pagina), productos, puesto: gen.puesto, valor: gen.valor, rentPct: gen.rentPct, rentAnioPct: gen.rentAnioPct });
  }
  return out;
}

// ——— La ficha de la cartera gestionada ———

const REPARTOS_GESTIONADA: [RepartoGestionada['tipo'], string, RegExp][] = [
  ['divisa', 'Divisas', /^(EUR|USD)$/],
  ['activos', 'Clases de activo', /^(Liquidez|R\.\s?F[iI]ja)$/],
  ['rv_region', 'Renta variable por región', /^(Europa|Norte América)$/],
  ['rf_tipo', 'Renta fija por tipo', /^Deuda Púb/],
];

function gestionada(doc: DocumentoPdf, inc: Incidencias): CarteraGestionada | null {
  const pg = doc.paginas.find((p) => /Datos de la cartera/.test(p.texto) && /Fecha constitución/.test(p.texto));
  if (!pg) return null;
  const t = pg.texto.replace(/\s+/g, ' ');
  const campo = (re: string) => new RegExp(re).exec(t);
  const ap = campo(String.raw`Aportaciones (${NUM})`);
  const re = campo(String.raw`Reembolsos (${NUM})`);
  const la = campo(String.raw`Rendimientos latentes (${NUM})`);
  const fi = campo(String.raw`Posición final a fecha (${FECHA}) (${NUM})`);
  if (!ap || !re || !la || !fi) return null;
  if (!cerca(num(ap[1]!).minus(num(re[1]!).abs()).add(num(la[1]!)), num(fi[2]!), '0.02')) {
    inc.errores.push({ pagina: pg.pagina, mensaje: `Ficha de la cartera gestionada: aportaciones, reembolsos y lo ganado no dan su posición final (${eur(fi[2]!)} €).` });
    return null;
  }
  const co = campo(String.raw`Fecha constitución (${FECHA})`);
  const p1 = (etq: string) => {
    const m = campo(String.raw`${etq} (${PCT})`);
    return m ? pct(m[1]!) : null;
  };
  const nombre = partes(pg).sueltos.map((l) => /^Evolución de la (.+)$/.exec(l)?.[1]).find(Boolean) ?? 'Cartera gestionada';
  const out: CarteraGestionada = {
    nombre, pagina: pg.pagina, fecha: iso(fi[1]!), constitucion: co ? iso(co[1]!) : null, aportaciones: eur(ap[1]!), reembolsos: eur(re[1]!), latentes: eur(la[1]!), final: eur(fi[2]!),
    rentInicioPct: p1('Rentabilidad desde inicio'), taePct: p1('TAE desde inicio'), rentAnioPct: p1('Rentabilidad en el año'), rentInteranualPct: p1('Rentabilidad interanual'), volatilidadPct: p1('Volatilidad a 1 año'),
    comentario: null, comentarioFondos: null, repartos: [], gestoras: null, aportacionModelo: null,
  };

  // Las páginas de su ficha van seguidas y no llevan el título de las demás secciones.
  const suyas = doc.paginas.filter((p) => p.pagina > pg.pagina && p.pagina <= pg.pagina + 10 && /^Nº Expediente/.test(titulo(p)));
  for (const p of suyas) {
    const cuerpo = partes(p).cuerpo;
    // Comentarios: párrafos que empiezan con la viñeta del banco.
    for (const [marca, destino] of [[/^>> Comentario de la cartera\s+(\d{2}\/\d{2}\/\d{4})/, 'comentario'], [/^>> Comentario de fondos\s+(\d{2}\/\d{2}\/\d{4})/, 'comentarioFondos']] as const) {
      const i = cuerpo.findIndex((l) => marca.test(l));
      if (i < 0) continue;
      const parrafos: string[] = [];
      for (const l of cuerpo.slice(i + 1)) {
        if (/^\.·\./.test(l)) parrafos.push(l.replace(/^\.·\.\s*/, ''));
        else if (parrafos.length && !/[.:]$/.test(parrafos.at(-1)!)) parrafos[parrafos.length - 1] += ` ${l}`;
        else parrafos.push(l);
      }
      if (parrafos.length) out[destino] = { fecha: iso(marca.exec(cuerpo[i]!)![1]!), parrafos, pagina: p.pagina };
    }
    // Repartos con dos fechas: «etiqueta · % antes · % ahora».
    const DOS = new RegExp(String.raw`^(${FECHA})\s+(${FECHA})$`);
    const FILA = new RegExp(String.raw`^(.+?)\s+(${PCT})\s+(${PCT})$`);
    cuerpo.forEach((l, i) => {
      const d = DOS.exec(l);
      if (!d) return;
      const filas: RepartoGestionada['filas'] = [];
      for (const x of cuerpo.slice(i + 1)) {
        const f = FILA.exec(x);
        if (!f) break;
        filas.push({ etiqueta: f[1]!.trim(), antesPct: pct(f[2]!), ahoraPct: pct(f[3]!) });
      }
      const tipo = REPARTOS_GESTIONADA.find(([, , re2]) => filas.some((f) => re2.test(f.etiqueta)));
      if (!tipo || filas.length < 3) return;
      const [sa, sh] = [suma(filas.map((f) => f.antesPct)), suma(filas.map((f) => f.ahoraPct))];
      if (!cerca(sa, 100, '0.05') || !cerca(sh, 100, '0.05')) {
        inc.avisos.push({ pagina: p.pagina, mensaje: `Cartera gestionada, «${tipo[1]}»: sus filas suman ${sh.toFixed(2)} %, no 100 %; no se usa.` });
        return;
      }
      out.repartos.push({ tipo: tipo[0], titulo: tipo[1], pagina: p.pagina, antes: iso(d[1]!), ahora: iso(d[2]!), filas });
    });
    // Quién gestiona: una fila por gestora, hasta su «Total 100,00%».
    const ig = cuerpo.findIndex((l) => /^Gestora$/.test(l));
    if (ig >= 0 && !out.gestoras) {
      const filas: { nombre: string; pct: string }[] = [];
      let total: string | null = null;
      for (const x of cuerpo.slice(ig + 1)) {
        const tt = new RegExp(String.raw`^Total\s+(${PCT})$`).exec(x);
        if (tt) {
          total = pct(tt[1]!);
          break;
        }
        const f = new RegExp(String.raw`^(.+?)\s+(${PCT})$`).exec(x);
        if (!f) break;
        filas.push({ nombre: f[1]!.trim(), pct: pct(f[2]!) });
      }
      if (filas.length && total && cerca(suma(filas.map((f) => f.pct)), total, '0.05') && cerca(total, 100, '0.001')) out.gestoras = { pagina: p.pagina, filas };
    }
    // Lo que ha aportado cada clase de activo en la cartera modelo: las clases suman el total y cada desglose, su clase.
    const im = cuerpo.findIndex((l) => /^>> Aportación a la rentabilidad por tipología de activos\s+\d{2}\/\d{2}\/\d{4}/.test(l));
    if (im >= 0) {
      const fecha = /(\d{2}\/\d{2}\/\d{4})/.exec(cuerpo[im]!)![1]!;
      const tot = cuerpo.map((l) => /^Total\s+\((-?\d{1,3},\d{2})\s?%\)$/.exec(l)).find(Boolean);
      const items = cuerpo.slice(im + 1).flatMap((l) => {
        const m = /^(.+?)\s+(-?\d{1,3},\d{2})\s?%$/.exec(l);
        return m ? [{ nombre: m[1]!.trim(), pct: pct(`${m[2]}%`) }] : [];
      });
      if (tot && items.length) {
        const total = pct(`${tot[1]}%`);
        let k = 0;
        let acum = new Decimal(0);
        while (k < items.length && !(k > 0 && cerca(acum, total, '0.015'))) acum = acum.add(items[k++]!.pct);
        if (cerca(acum, total, '0.015')) {
          const clases = items.slice(0, k).map((c) => ({ clase: c.nombre, pct: c.pct, partes: [] as { nombre: string; pct: string }[] }));
          // El desglose va detrás, seguido: cada tramo que suma lo de una clase es el suyo.
          let tramo: { nombre: string; pct: string }[] = [];
          for (const it of items.slice(k)) {
            tramo.push(it);
            const s = suma(tramo.map((x) => x.pct));
            const c = clases.find((x) => !x.partes.length && tramo.length > 1 && cerca(s, x.pct, '0.015'));
            if (c) {
              c.partes = tramo;
              tramo = [];
            }
          }
          if (tramo.length) for (const c of clases) c.partes = [];
          out.aportacionModelo = { fecha: iso(fecha), pagina: p.pagina, totalPct: total, clases };
        } else inc.avisos.push({ pagina: p.pagina, mensaje: 'Cartera gestionada: la aportación por clase de activo no suma su total; no se usa.' });
      }
    }
  }
  return out;
}

// ——— Tarjetas y seguros, vencimientos y los flujos de cada mes ———

function financiacion(doc: DocumentoPdf, inc: Incidencias): Financiacion | null {
  const p = doc.paginas.find((x) => /^Detalle de financiación y seguros/i.test(titulo(x)));
  if (!p) return null;
  const cuerpo = partes(p).cuerpo;
  const tarjetas: Financiacion['tarjetas'] = [];
  const seguros: string[] = [];
  let zona: 'tarjetas' | 'seguros' | null = null;
  let total: Decimal | null = null;
  for (const l of cuerpo) {
    const z = /^>>\s*(.+)$/.exec(l);
    if (z) {
      zona = /tarjeta/i.test(z[1]!) ? 'tarjetas' : /seguro/i.test(z[1]!) ? 'seguros' : null;
      continue;
    }
    if (/^Producto\b/.test(l)) continue;
    if (zona === 'tarjetas') {
      const t = new RegExp(String.raw`^Total\s+(${NUM})$`).exec(l);
      if (t) total = num(t[1]!);
      const f = new RegExp(String.raw`^(.+?)\s+(${NUM})\s+(${NUM})$`).exec(l);
      if (f && !t) {
        const v = /^(.*?)\s+(Titular|Autorizad[oa]|Beneficiari[oa])$/i.exec(f[1]!);
        tarjetas.push({ producto: (v ? v[1]! : f[1]!).trim(), vinculacion: v ? v[2]! : null, dispuesto: eur(f[2]!), limite: eur(f[3]!) });
      }
    } else if (zona === 'seguros' && /[A-Za-z]{3}/.test(l)) seguros.push(l.replace(/\s+[A-Z]$/, '').trim());
  }
  if (total && !cerca(suma(tarjetas.map((x) => x.dispuesto)), total, CENTIMO)) {
    inc.errores.push({ pagina: p.pagina, mensaje: 'Tarjetas: lo dispuesto no suma su total; no se usa.' });
    return null;
  }
  return tarjetas.length || seguros.length ? { pagina: p.pagina, tarjetas, seguros } : null;
}

function vencimientos(doc: DocumentoPdf): DetalleInforme['vencimientos'] {
  const p = doc.paginas.find((x) => /^Calendario de vencimientos/i.test(titulo(x)));
  if (!p) return null;
  const FILA = new RegExp(String.raw`^(.+?)\s+(${FECHA})\s+(${FECHA})\s+(${NUM})\s+(${PCT})$`);
  const filas = partes(p).cuerpo.flatMap((l) => {
    const m = FILA.exec(l);
    return m ? [{ producto: m[1]!.trim(), inicio: iso(m[2]!), vencimiento: iso(m[3]!), valor: eur(m[4]!), pct: pct(m[5]!) }] : [];
  });
  return { pagina: p.pagina, filas };
}

function flujosMes(doc: DocumentoPdf, inc: Incidencias): DetalleInforme['flujosMes'] {
  const p = doc.paginas.find((x) => /^>>\s*Variación Patrimonial$/m.test(x.texto) && /^TOTAL\s/m.test(x.texto));
  if (!p) return null;
  const C = String.raw`\s+(${NUM})`;
  const FILA = new RegExp(String.raw`^(${FECHA})${C}${C}${C}${C}${C}$`);
  const TOTAL = new RegExp(String.raw`^TOTAL${C}${C}${C}${C}${C}$`);
  const meses: FlujoMes[] = [];
  let total: string[] | null = null;
  for (const l of partes(p).cuerpo) {
    const m = FILA.exec(l);
    if (m) meses.push({ fecha: iso(m[1]!), inversion: eur(m[2]!), desinversion: eur(m[3]!), rendimientos: eur(m[4]!), variacionNeta: eur(m[5]!), variacionPatrimonio: eur(m[6]!) });
    const t = TOTAL.exec(l);
    if (t) total = t.slice(1, 6).map(eur);
  }
  if (!meses.length || !total) return null;
  const campos = ['inversion', 'desinversion', 'rendimientos', 'variacionNeta', 'variacionPatrimonio'] as const;
  const mal = campos.find((c, i) => !cerca(suma(meses.map((x) => x[c])), total![i]!, CENTIMO));
  if (mal) {
    inc.errores.push({ pagina: p.pagina, mensaje: `Flujos de cada mes: la columna ${mal} no suma su total; no se usa.` });
    return null;
  }
  return { pagina: p.pagina, meses };
}

/** Lee las tablas de detalle. `conocidos` son los productos de la tabla de posiciones y `global`, el total del informe. */
export function leerDetalleInforme(doc: DocumentoPdf, conocidos: ProductoConocido[], global: string | null, inc: Incidencias): DetalleInforme {
  return {
    titularidad: titularidad(doc, conocidos, global, inc),
    sostenibilidad: sostenibilidad(doc, inc),
    atribucionProducto: atribucion(doc, /^Atribución de resultados y rentabilidad por producto/i, conocidos, inc, 'por producto'),
    atribucionTipo: atribucion(doc, /^Atribución de resultados y rentabilidad por tipo de activo/i, [], inc, 'por tipo de activo'),
    entreFechas: entreFechas(doc, conocidos, global, inc),
    rendimientos: rendimientos(doc, conocidos, inc),
    rentabilidades: rentabilidades(doc, conocidos, inc),
    operaciones: operaciones(doc, conocidos, inc),
    gestionada: gestionada(doc, inc),
    financiacion: financiacion(doc, inc),
    vencimientos: vencimientos(doc),
    flujosMes: flujosMes(doc, inc),
  };
}

/** El texto de cada página sin lo que se repite en casi todas (cabecera y pie del banco), para buscar en él. */
export function textosParaBuscar(doc: DocumentoPdf): string[] {
  const veces = new Map<string, number>();
  for (const p of doc.paginas) for (const l of new Set(lineas(p.texto))) veces.set(l, (veces.get(l) ?? 0) + 1);
  const repetida = (l: string) => doc.paginas.length >= 3 && (veces.get(l) ?? 0) > doc.paginas.length * 0.4;
  return doc.paginas.map((p) => lineas(p.texto).filter((l) => !repetida(l) && !/^X{2,}(\s+X{2,})*$/.test(l) && l !== String(p.pagina)).join('\n'));
}
