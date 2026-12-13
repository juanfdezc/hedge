import Decimal from 'decimal.js';
import { z } from 'zod';
import { leerTabla, type Valor } from '../ingesta/tabla';
import { CERO, D } from '../motor';
import { cargarCartera } from './cartera';
import { excel, Registro, supuesto } from './cifras';
import { type CarteraInfo, type ContextoResuelto, definir, ErrorHerramienta, type Evidencia } from './tipos';

/**
 * Fichas de producto: lo que la entidad sabe de cada producto que vende. Por ley (PRIIPs y MiFID II) tiene, de cada uno, el
 * documento de datos fundamentales (KID) de su gestora, con el indicador de riesgo de 1 a 7, el plazo recomendado y los costes.
 * La entidad lo pasa a Faro como una tabla (`datos/ref/fichas-producto.csv`), una fila por producto: así cada cifra cita su
 * fila, el gestor abre la tabla en el visor y el cliente tiene el enlace al KID de la gestora.
 *
 * Faro informa y compara costes; no recomienda ningún producto. Lo que cobra el banco por su servicio (custodia, asesoramiento)
 * no está aquí: lo detalla el banco en su informe anual de costes.
 */

export interface FichaProducto {
  isin: string;
  nombre: string;
  gestora: string;
  tipo: string;
  divisa: string;
  /** Indicador resumido de riesgo del KID, de 1 a 7. */
  riesgo: number;
  /** Periodo de mantenimiento recomendado, en años. */
  plazoAnios: number;
  /** Porcentajes al año sobre lo invertido, con dos decimales ("0.10"). */
  corrientes: string;
  operacion: string;
  /** Porcentajes sobre lo que se mete o se saca, una vez. */
  entrada: string;
  salida: string;
  rendimiento: string;
  /** AAAA-MM-DD del KID, si la entidad la trae. */
  fechaKid: string | null;
  /** Dirección del KID (o de la ficha oficial) en la web de la gestora. */
  kid: string;
  nota: string | null;
  /** Fila de la tabla: la evidencia de sus cifras. */
  fila: number;
}

export interface CatalogoFichas {
  fichero: string;
  fichas: FichaProducto[];
}

const COLUMNAS = ['isin', 'nombre', 'gestora', 'tipo', 'divisa', 'riesgo', 'plazo_anios', 'costes_corrientes_pct', 'costes_operacion_pct', 'entrada_max_pct', 'salida_max_pct', 'rendimiento_pct', 'fecha_kid', 'kid', 'nota'] as const;

const texto = (v: Valor | undefined) => (v === undefined || v === null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

/** "0,10" o "0.1" → "0.10". Sin pasar por number. */
function porcentaje(v: string, donde: string): string {
  const t = v.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) throw new Error(`${donde}: «${v}» no es un porcentaje.`);
  const d = new Decimal(t);
  if (d.gte(20)) throw new Error(`${donde}: ${v} % es demasiado para un coste.`);
  return d.toFixed(2);
}

/** Lee la tabla de fichas que pasa la entidad y la comprueba entera: una fila mal no se usa a medias, se dice. */
export async function leerFichasProducto(fichero: string, bytes: Uint8Array): Promise<CatalogoFichas> {
  const tabla = await leerTabla(bytes);
  const hoja = tabla.hojas[0];
  if (!hoja) throw new Error(`${fichero}: está vacío.`);
  const cab = hoja.filas.get(1);
  const col = new Map<string, number>();
  for (const [j, c] of cab ?? []) col.set(texto(c.valor).toLowerCase(), j);
  const faltan = COLUMNAS.filter((c) => c !== 'nota' && c !== 'fecha_kid' && !col.has(c));
  if (faltan.length) throw new Error(`${fichero}: faltan las columnas ${faltan.join(', ')}.`);
  const fichas: FichaProducto[] = [];
  for (const [n, f] of [...hoja.filas].sort((a, b) => a[0] - b[0])) {
    if (n === 1) continue;
    const v = (c: (typeof COLUMNAS)[number]) => texto(col.has(c) ? f.get(col.get(c)!)?.valor : undefined);
    const donde = `${fichero}, fila ${n}`;
    const isin = v('isin').toUpperCase();
    if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin)) throw new Error(`${donde}: «${v('isin')}» no es un ISIN.`);
    const riesgo = Number(v('riesgo'));
    if (!Number.isInteger(riesgo) || riesgo < 1 || riesgo > 7) throw new Error(`${donde}: el riesgo va de 1 a 7 («${v('riesgo')}»).`);
    const plazo = Number(v('plazo_anios').replace(',', '.'));
    if (!(plazo > 0 && plazo <= 30)) throw new Error(`${donde}: el plazo recomendado no es válido («${v('plazo_anios')}»).`);
    const kid = v('kid');
    if (!/^https:\/\/[^\s]+$/.test(kid)) throw new Error(`${donde}: el enlace al KID tiene que ser una dirección https.`);
    const fecha = v('fecha_kid');
    if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error(`${donde}: la fecha del KID va como AAAA-MM-DD («${fecha}»).`);
    if (fichas.some((x) => x.isin === isin)) throw new Error(`${donde}: ${isin} está repetido.`);
    fichas.push({
      isin, nombre: v('nombre'), gestora: v('gestora'), tipo: v('tipo').toLowerCase(), divisa: v('divisa').toUpperCase() || 'EUR', riesgo, plazoAnios: plazo,
      corrientes: porcentaje(v('costes_corrientes_pct'), donde), operacion: porcentaje(v('costes_operacion_pct'), donde),
      entrada: porcentaje(v('entrada_max_pct'), donde), salida: porcentaje(v('salida_max_pct'), donde), rendimiento: porcentaje(v('rendimiento_pct'), donde),
      fechaKid: fecha || null, kid, nota: v('nota') || null, fila: n,
    });
  }
  return { fichero, fichas };
}

/** Lo que dice el KID de cada nivel de riesgo. */
export const RIESGO: Record<number, string> = { 1: 'el más bajo', 2: 'bajo', 3: 'medio-bajo', 4: 'medio', 5: 'medio-alto', 6: 'alto', 7: 'el más alto' };

/** Costes de cada año: corrientes (gestión y otros) más los de operación. Lo que pesa si se mantiene. */
export const costeAnual = (f: FichaProducto) => D(f.corrientes).add(D(f.operacion));

export const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const RELLENO = new Set(['ficha', 'fichas', 'fondo', 'fondos', 'etf', 'etc', 'el', 'la', 'los', 'las', 'del', 'de', 'producto', 'kid', 'index', 'fund', 'ucits', 'acc', 'eur', 'usd', 'investor', 'mi', 'tu', 'su', 'que', 'tengo', 'y', 'con', 'en']);

/** Busca un producto por ISIN o por nombre (basta una parte: «Carmignac», «semiconductores»). Por la raíz, para que «bonos» encuentre «bond». */
export function buscarFicha(fichas: FichaProducto[], q: string): FichaProducto[] {
  const isin = q.trim().toUpperCase();
  if (/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin)) return fichas.filter((f) => f.isin === isin);
  const terminos = sinTildes(q).split(' ').filter((t) => t.length >= 2 && !RELLENO.has(t));
  if (!terminos.length) return [];
  const raiz = (t: string) => t.slice(0, Math.min(t.length, 5));
  return fichas.filter((f) => {
    const palabras = sinTildes(`${f.nombre} ${f.gestora}`).split(' ');
    return terminos.every((t) => palabras.some((p) => p === t || (t.length >= 4 && p.startsWith(raiz(t)))));
  });
}

export async function catalogoFichas(ctx: ContextoResuelto): Promise<CatalogoFichas> {
  const c = await ctx.datos.fichasProducto?.();
  if (!c) throw new ErrorHerramienta('no_encontrada', 'La entidad no ha pasado las fichas de sus productos, así que no puedo enseñar riesgos ni costes.');
  return c;
}

/**
 * Una ficha: la única que encaja, o un error que dice cuáles hay. Si encajan varias y el cliente solo tiene una de ellas, es
 * esa («el S&P 500» de quien tiene el fondo de Vanguard que lo sigue, no el ETF de energía del mismo índice).
 */
function una(c: CatalogoFichas, q: string, tiene: Set<string> = new Set()): FichaProducto {
  const fs = buscarFicha(c.fichas, q);
  if (fs.length === 1) return fs[0]!;
  const suyas = fs.filter((f) => tiene.has(f.isin));
  if (suyas.length === 1) return suyas[0]!;
  if (fs.length > 1) throw new ErrorHerramienta('entrada_invalida', `«${q}» encaja con varios productos: ${fs.map((f) => `${f.nombre} (${f.isin})`).join('; ')}. Indica cuál.`);
  throw new ErrorHerramienta('no_encontrada', `La entidad no ha pasado la ficha de «${q}». Tiene las de: ${c.fichas.map((f) => `${f.nombre} (${f.isin})`).join('; ')}.`);
}

/** Los ISIN que tiene el cliente en sus carteras con movimientos. */
export async function isinsDelCliente(ctx: ContextoResuelto): Promise<Set<string>> {
  const out = new Set<string>();
  for (const k of ctx.ficha.carteras) {
    if (!(await ctx.datos.movimientos(k.id))) continue;
    for (const p of (await cargarCartera({ ...ctx, cartera: k })).val.posiciones) out.add(p.isin);
  }
  return out;
}

/** Lo que el cliente tiene del producto, cartera a cartera (solo las que traen movimientos: el informe en PDF no trae ISIN). */
async function tenencias(ctx: ContextoResuelto, isin: string) {
  const out: { k: CarteraInfo; valor: Decimal; ev: Evidencia[] }[] = [];
  for (const k of ctx.ficha.carteras) {
    if (!(await ctx.datos.movimientos(k.id))) continue;
    const c = await cargarCartera({ ...ctx, cartera: k });
    const p = c.val.posiciones.find((x) => x.isin === isin);
    if (p) out.push({ k, valor: p.valor, ev: c.evidenciaPosicion(isin) });
  }
  return out;
}

/** Las cifras de la ficha (porcentajes del KID), con su fila. */
function cifrasFicha(r: Registro, c: CatalogoFichas, f: FichaProducto) {
  const ev = [excel(c.fichero, [f.fila])];
  return {
    corrientesPct: r.pctDec(`${f.isin}.corrientes`, `Costes corrientes de ${f.nombre} (gestión y otros, al año)`, f.corrientes, 2, ev),
    operacionPct: r.pctDec(`${f.isin}.operacion`, `Costes de operación de ${f.nombre} (al año)`, f.operacion, 2, ev),
    entradaPct: r.pctDec(`${f.isin}.entrada`, `Coste de entrada máximo de ${f.nombre}`, f.entrada, 2, ev),
    salidaPct: r.pctDec(`${f.isin}.salida`, `Coste de salida máximo de ${f.nombre}`, f.salida, 2, ev),
    rendimientoPct: r.pctDec(`${f.isin}.rendimiento`, `Comisión de rendimiento de ${f.nombre}`, f.rendimiento, 2, ev),
    anualPct: r.pctDec(`${f.isin}.anual`, `Costes de cada año de ${f.nombre}`, costeAnual(f), 2, ev, 'costes corrientes + costes de operación'),
  };
}

const enlace = (f: FichaProducto) => ({ url: f.kid, fecha: f.fechaKid, de: f.gestora });
const datosFicha = (f: FichaProducto) => ({
  isin: f.isin, nombre: f.nombre, gestora: f.gestora, tipo: f.tipo, divisa: f.divisa,
  riesgo: { nivel: f.riesgo, de: 7, texto: RIESGO[f.riesgo] }, plazoRecomendadoAnios: f.plazoAnios,
});

const TODOS = ['asesorada', 'no_asesorada', 'discrecional'] as const;
const NO_RECOMIENDA = 'Es información del documento oficial del producto, no una recomendación: el coste es una parte; el riesgo, el plazo y lo que encaja con el perfil también cuentan.';
const DESCONTADOS = 'Los costes del producto ya van descontados de su precio: no llegan como un cargo aparte. Lo que cobre el banco por su servicio (custodia, asesoramiento) va aparte y lo detalla en su informe anual de costes.';

export const fichaProducto = definir({
  nombre: 'ficha_producto',
  descripcion:
    'La ficha de un producto según su documento de datos fundamentales (KID), que la entidad tiene de cada producto que vende: indicador de riesgo de 1 a 7, plazo recomendado, ' +
    'costes (corrientes, de operación, de entrada, de salida y de rendimiento) y el enlace al KID de la gestora. Si el cliente lo tiene, cuánto le cuesta al año en euros; si no, por cada 10.000 €. ' +
    'Sirve para un producto que tiene o para otro del catálogo. Informa: no recomienda.',
  entrada: z.object({ producto: z.string().min(2).describe('ISIN o nombre (basta una parte: «Carmignac», «semiconductores»)') }),
  servicios: [...TODOS],
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const c = await catalogoFichas(ctx);
    const f = una(c, e.producto, await isinsDelCliente(ctx));
    const r = new Registro('ficha');
    const costes = cifrasFicha(r, c, f);
    const anual = costeAnual(f);
    const ev = [excel(c.fichero, [f.fila])];
    const suyas = await tenencias(ctx, f.isin);
    const enCartera = suyas.map((t) => ({
      cartera: t.k.id, nombreCartera: t.k.nombre,
      valor: r.eur(`${f.isin}.${t.k.id}.valor`, `Valor de ${f.nombre} en la ${t.k.nombre}`, t.valor, t.ev, 'participaciones × último precio'),
      costeAnual: r.eur(`${f.isin}.${t.k.id}.coste_anual`, `Lo que cuesta al año ${f.nombre} en la ${t.k.nombre}`, t.valor.mul(anual).div(100), [...t.ev, ...ev], `valor × ${anual.toFixed(2)} % (costes de cada año del KID)`),
    }));
    const ejemplo = suyas.length ? null : {
      importe: r.eur(`${f.isin}.ejemplo.importe`, 'Importe de ejemplo', 10000, [supuesto('importe de ejemplo de 10.000 €, el mismo que usa el KID')]),
      costeAnual: r.eur(`${f.isin}.ejemplo.coste_anual`, `Lo que costaría al año ${f.nombre} con 10.000 €`, D(10000).mul(anual).div(100), [...ev, supuesto('importe de ejemplo de 10.000 €')], `10.000 € × ${anual.toFixed(2)} %`),
    };
    const avisos = [NO_RECOMIENDA, ...(f.nota ? [f.nota] : [])];
    if (suyas.some((t) => t.valor)) avisos.push('Valorado al precio de la última operación de cada producto: el extracto no trae cotizaciones de hoy.');
    return {
      datos: { ...datosFicha(f), costes, enCartera, ...(ejemplo ? { ejemplo } : {}), kid: enlace(f), fuente: `ficha del producto que pasa la entidad (fila ${f.fila}), del KID de la gestora` },
      cifras: r.cifras, avisos,
    };
  },
});

export const compararProductos = definir({
  nombre: 'comparar_productos',
  descripcion:
    'Compara de 2 a 6 productos del catálogo por su riesgo (1 a 7), plazo recomendado y costes, con lo que costaría cada uno al año en euros para un mismo importe ' +
    '(el que diga el cliente o 10.000 €). Ordenados de menos a más coste. Informa: no dice cuál elegir.',
  entrada: z.object({
    productos: z.array(z.string().min(2)).min(2).max(6).describe('ISIN o nombre de cada producto'),
    importe: z.number().positive().max(100_000_000).optional().describe('Importe en euros para calcular el coste de cada uno (si el cliente lo dice)'),
  }),
  servicios: [...TODOS],
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const c = await catalogoFichas(ctx);
    const tiene = await isinsDelCliente(ctx);
    const fs = e.productos.map((q) => una(c, q, tiene));
    const distintos = [...new Map(fs.map((f) => [f.isin, f])).values()];
    if (distintos.length < 2) throw new ErrorHerramienta('entrada_invalida', 'Son el mismo producto: indica al menos dos distintos.');
    const r = new Registro('comparar');
    const importe = D(e.importe ?? 10000);
    const evImporte = e.importe ? [supuesto(`importe que indica el cliente: ${importe.toFixed(2)} €`)] : [supuesto('importe de ejemplo de 10.000 €, el mismo que usa el KID')];
    const ordenados = distintos.sort((a, b) => costeAnual(a).cmp(costeAnual(b)) || a.nombre.localeCompare(b.nombre));
    const filas = ordenados.map((f) => {
      const ev = [excel(c.fichero, [f.fila])];
      return {
        ...datosFicha(f), costes: cifrasFicha(r, c, f), kid: enlace(f),
        costeAnual: r.eur(`${f.isin}.coste_anual`, `Lo que costaría al año ${f.nombre}`, importe.mul(costeAnual(f)).div(100), [...ev, ...evImporte], `importe × ${costeAnual(f).toFixed(2)} %`),
      };
    });
    const caro = ordenados.at(-1)!;
    const barato = ordenados[0]!;
    const diferencia = r.eur('diferencia', `Diferencia al año entre ${caro.nombre} y ${barato.nombre}`, importe.mul(costeAnual(caro).sub(costeAnual(barato))).div(100),
      [excel(c.fichero, [caro.fila, barato.fila]), ...evImporte], 'coste del más caro − coste del más barato');
    const avisos = [NO_RECOMIENDA];
    const riesgos = new Set(ordenados.map((f) => f.riesgo));
    if (riesgos.size > 1) avisos.push(`No tienen el mismo riesgo (de ${Math.min(...riesgos)} a ${Math.max(...riesgos)} sobre 7): no son productos intercambiables, y comparar solo su coste se queda corto.`);
    for (const f of ordenados) if (f.nota) avisos.push(`${f.nombre}: ${f.nota.charAt(0).toLowerCase()}${f.nota.slice(1)}`);
    return {
      datos: { importe: r.eur('importe', 'Importe para comparar', importe, evImporte), productos: filas, diferencia, fuente: 'fichas de producto que pasa la entidad, de los KID de cada gestora' },
      cifras: r.cifras, avisos,
    };
  },
});

export const costesCartera = definir({
  nombre: 'costes_cartera',
  descripcion:
    'Cuánto le cuestan al cliente sus productos cada año, en euros y en porcentaje: producto a producto (valor × costes corrientes y de operación de su KID) y en total. ' +
    'Sin cartera, todas. Dice qué productos no tienen ficha. No incluye lo que cobra el banco por su servicio.',
  entrada: z.object({ cartera: z.string().optional().describe('Id de la cartera (ver resumen_cartera). Sin ella, todas.') }),
  servicios: [...TODOS],
  porCartera: 'opcional',
  async ejecutar(_e, ctx) {
    const c = await catalogoFichas(ctx);
    const r = new Registro('costes');
    const avisos = new Set<string>();
    const carteras: Record<string, unknown>[] = [];
    let total = CERO;
    const evTotal: Evidencia[] = [];
    for (const k of ctx.cartera ? [ctx.cartera] : ctx.ficha.carteras) {
      if (!(await ctx.datos.movimientos(k.id))) {
        carteras.push({ id: k.id, nombre: k.nombre, sinDetalle: 'El informe del banco no trae el ISIN de cada producto, así que no puedo cruzarlo con sus fichas.' });
        continue;
      }
      const cc = await cargarCartera({ ...ctx, cartera: k });
      avisos.add(cc.avisoPrecios);
      const productos: Record<string, unknown>[] = [];
      const sinFicha: Record<string, unknown>[] = [];
      let suma = CERO;
      let base = CERO;
      const evCartera: Evidencia[] = [];
      for (const p of [...cc.val.posiciones].sort((a, b) => b.valor.cmp(a.valor))) {
        const f = c.fichas.find((x) => x.isin === p.isin);
        const evPos = cc.evidenciaPosicion(p.isin);
        const valor = r.eur(`${k.id}.${p.isin}.valor`, `Valor de ${p.nombre}`, p.valor, evPos, 'participaciones × último precio');
        if (!f) {
          sinFicha.push({ isin: p.isin, nombre: p.nombre, valor });
          continue;
        }
        const anual = costeAnual(f);
        const ev = [...evPos, excel(c.fichero, [f.fila])];
        const euros = p.valor.mul(anual).div(100);
        suma = suma.add(euros);
        base = base.add(p.valor);
        evCartera.push(...ev);
        productos.push({
          isin: p.isin, nombre: p.nombre, valor, riesgo: f.riesgo,
          anualPct: r.pctDec(`${k.id}.${p.isin}.anual_pct`, `Costes de cada año de ${p.nombre}`, anual, 2, [excel(c.fichero, [f.fila])], 'costes corrientes + costes de operación del KID'),
          costeAnual: r.eur(`${k.id}.${p.isin}.anual`, `Lo que cuesta al año ${p.nombre}`, euros, ev, `valor × ${anual.toFixed(2)} %`),
          kid: enlace(f),
        });
      }
      total = total.add(suma);
      evTotal.push(...evCartera);
      carteras.push({
        id: k.id, nombre: k.nombre, fechaDatos: cc.st.fechaUltimoMovimiento, productos, sinFicha,
        ...(productos.length ? {
          total: r.eur(`${k.id}.total`, `Lo que cuestan al año los productos de la ${k.nombre}`, suma, evCartera, 'suma de lo que cuesta cada producto'),
          sobreLoInvertido: r.pctDec(`${k.id}.medio`, `Costes de cada año sobre lo invertido con ficha en la ${k.nombre}`, suma.div(base).mul(100), 2, evCartera, 'coste total ÷ valor de los productos con ficha'),
        } : {}),
      });
      if (sinFicha.length) avisos.add(`De ${sinFicha.length === 1 ? 'un producto' : `${sinFicha.length} productos`} no hay ficha: su coste no está en el total.`);
    }
    avisos.add(DESCONTADOS);
    const datos: Record<string, unknown> = { carteras, fuente: 'fichas de producto que pasa la entidad, de los KID de cada gestora' };
    const conTotal = carteras.filter((k) => k.total);
    if (conTotal.length > 1) datos.total = r.eur('total', 'Lo que cuestan al año los productos de todas las carteras', total, evTotal, 'suma de las carteras');
    return { datos, cifras: r.cifras, avisos: [...avisos] };
  },
});

/** Para el cliente: de dónde sale una cifra de la ficha, en palabras. */
export const FUENTE_FICHA = 'La ficha oficial del producto (KID) que publica su gestora y tiene tu banco.';

