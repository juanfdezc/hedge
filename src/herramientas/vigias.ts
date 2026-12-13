import Decimal from 'decimal.js';
import { z } from 'zod';
import { CLASE, eur, pct } from '../formato';
import { CERO, D } from '../motor';
import { cargarCartera, fechaEs } from './cartera';
import { apuntado, Registro } from './cifras';
import { sinTildes } from './fichas';
import { type Cifra, type Clase, type ContextoResuelto, type Datos, definir, ErrorHerramienta, type Evidencia, type Vigia } from './tipos';

/**
 * Vigías del cliente (decisión 73): «avísame si mi renta variable pasa del 80 %». Los pone el cliente, los ve solo él y los
 * comprueba el código con los datos del día, cada vez que llega un extracto. No prevén nada y no dicen qué hacer: dicen que
 * lo que él pidió vigilar ha pasado, con la cifra y su fuente.
 */

export const MAX_VIGIAS = 8;
const memoriaDe = (datos: Datos) => {
  if (!datos.memoria) throw new ErrorHerramienta('no_encontrada', 'Esta instalación de Hedge no guarda vigías.');
  return datos.memoria;
};
const EN_EUROS = new Set(['valor', 'liquidez']);

/** Lo que vigila, dicho como lo diría el cliente. */
export function tituloVigia(v: Pick<Vigia, 'metrica' | 'clase' | 'cuando' | 'umbral'>, producto?: string): string {
  const umbral = EN_EUROS.has(v.metrica) ? eur(v.umbral) : pct(v.umbral);
  const pasa = v.cuando === 'mayor' ? 'pasa de' : 'baja de';
  switch (v.metrica) {
    case 'peso_clase': return `Si mi ${CLASE[v.clase!].toLowerCase()} ${pasa}l ${umbral} de la cartera`;
    case 'peso_producto': return `Si ${producto ?? 'el producto'} ${pasa}l ${umbral} de la cartera`;
    case 'resultado_producto': return v.cuando === 'menor' && D(v.umbral).lt(0) ? `Si ${producto ?? 'el producto'} pierde más de un ${pct(D(v.umbral).abs().toFixed(1))}` : `Si el resultado de ${producto ?? 'el producto'} ${pasa}l ${umbral}`;
    case 'valor': return `Si mi cartera ${pasa} ${umbral}`;
    default: return `Si mi liquidez ${pasa} ${umbral}`;
  }
}

/** Un vigía contra los datos de hoy: lo que hay, el umbral, cuánto queda y si ha saltado. */
export async function vigilarVigia(ctx: ContextoResuelto, v: Vigia, reg: Registro) {
  const k = ctx.ficha.carteras.find((x) => x.id === v.cartera);
  const base = { id: v.id, cartera: v.cartera, metrica: v.metrica, cuando: v.cuando, apuntado: v.creado.slice(0, 10) };
  if (!k || !(await ctx.datos.movimientos(v.cartera))) return { ...base, titulo: tituloVigia(v), estado: 'sin_datos' as const, atencion: false, motivo: 'Ya no hay extracto de esa cartera: no se puede vigilar.' };
  const c = await cargarCartera({ ...ctx, cartera: k });
  const pos = v.isin ? c.val.posiciones.find((x) => x.isin === v.isin) : undefined;
  const nombre = v.isin ? (pos?.nombre ?? c.productos[v.isin]?.nombre ?? v.isin) : undefined;
  const titulo = tituloVigia(v, nombre);
  const suyo: Evidencia = apuntado('cliente', `«${titulo}», apuntado el ${fechaEs(v.creado.slice(0, 10))}`);
  const p = v.id;
  const enEuros = EN_EUROS.has(v.metrica);
  let ahora: Decimal;
  let ev: Evidencia[] = [c.todas];
  let que: string;
  if (v.metrica === 'peso_clase') {
    ahora = c.val.total.gt(0) ? c.val.importePorClase[v.clase!].div(c.val.total).mul(100) : CERO;
    que = `Peso de ${CLASE[v.clase!].toLowerCase()} en la cartera`;
  } else if (v.metrica === 'peso_producto') {
    ahora = pos && c.val.total.gt(0) ? pos.valor.div(c.val.total).mul(100) : CERO;
    if (pos) ev = c.evidenciaPosicion(v.isin!);
    que = `Peso de ${nombre} en la cartera`;
  } else if (v.metrica === 'resultado_producto') {
    if (!pos || pos.coste.lte(0)) return { ...base, titulo, isin: v.isin, estado: 'sin_datos' as const, atencion: false, motivo: `Ya no tienes ${nombre} en la cartera.` };
    ahora = pos.latente.div(pos.coste).mul(100);
    ev = c.evidenciaPosicion(v.isin!);
    que = `Resultado de ${nombre} sobre lo invertido`;
  } else if (v.metrica === 'valor') {
    ahora = c.val.total;
    que = 'Valor de la cartera';
  } else {
    ahora = c.val.efectivo;
    que = 'Liquidez (efectivo sin invertir)';
  }
  const umbral = D(v.umbral);
  // Se compara lo que se enseña: con un decimal en los porcentajes y al céntimo en los euros.
  const visto = ahora.toDecimalPlaces(enEuros ? 2 : 1, Decimal.ROUND_HALF_UP);
  const saltado = v.cuando === 'mayor' ? visto.gt(umbral) : visto.lt(umbral);
  const margen = (v.cuando === 'mayor' ? umbral.sub(visto) : visto.sub(umbral)).abs();
  const cifra = (id: string, etiqueta: string, valor: Decimal, e: Evidencia[], calculo?: string) => (enEuros ? reg.eur(id, etiqueta, valor, e, calculo) : reg.pctDec(id, etiqueta, valor, 1, e, calculo));
  return {
    ...base, titulo, ...(v.clase ? { clase: v.clase } : {}), ...(v.isin ? { isin: v.isin, producto: nombre } : {}),
    unidad: enEuros ? 'eur' as const : 'pct' as const, fechaDatos: c.st.fechaUltimoMovimiento,
    estado: saltado ? 'saltado' as const : 'tranquilo' as const, atencion: saltado,
    umbral: cifra(`${p}.umbral`, `Umbral del aviso «${titulo}»`, umbral, [suyo]),
    ahora: cifra(`${p}.ahora`, `${que} (datos a ${fechaEs(c.st.fechaUltimoMovimiento)})`, ahora, ev),
    margen: enEuros
      ? reg.eur(`${p}.margen`, `Distancia entre el dato y el umbral de «${titulo}»`, margen, [suyo, ...ev], 'diferencia entre el dato de hoy y el umbral')
      : reg.pp(`${p}.margen`, `Distancia entre el dato y el umbral de «${titulo}»`, margen, [suyo, ...ev], 'diferencia entre el dato de hoy y el umbral'),
  };
}

export type VigiaVigilado = Awaited<ReturnType<typeof vigilarVigia>>;

/** Todos los vigías del cliente (o los de la cartera pedida), contra los datos de hoy. */
export async function vigilarVigias(ctx: ContextoResuelto, reg: Registro): Promise<VigiaVigilado[]> {
  const mem = ctx.datos.memoria;
  if (!mem) return [];
  const salida: VigiaVigilado[] = [];
  for (const v of (await mem.vigias(ctx.ficha.alias)).filter((x) => !ctx.cartera || x.cartera === ctx.cartera.id)) salida.push(await vigilarVigia(ctx, v, reg));
  return salida;
}

const SOLO_TUYOS = 'Los vigías son del cliente: los pone él, los ve solo él y los quita cuando quiere. Su gestora no los ve.';
const SIN_PREVISION = 'Un vigía compara el dato de hoy con el umbral que puso el cliente: no prevé nada ni dice qué hacer. Si ha saltado, dilo con la cifra; no recomiendes comprar ni vender.';

export const vigias = definir({
  nombre: 'vigias',
  descripcion:
    'Los vigías del cliente: los avisos que él mismo ha puesto sobre su cartera («avísame si mi renta variable pasa del 80 %», «si mi liquidez baja de 1.000 €», «si un producto pierde más de un 10 %»), cada uno con el dato de hoy, su umbral, cuánto queda y si ha saltado. Solo compara con los datos del día: no prevé. Para «¿qué avisos tengo?» o «¿ha saltado algo?».',
  entrada: z.object({ cartera: z.string().optional().describe('Solo los de una cartera (si no, todos)') }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  async ejecutar(_e, ctx) {
    memoriaDe(ctx.datos);
    const reg = new Registro('vigia');
    const lista = await vigilarVigias(ctx, reg);
    return {
      datos: { vigias: lista, saltados: lista.filter((v) => v.atencion).length, soloTuyos: SOLO_TUYOS },
      cifras: reg.cifras,
      avisos: [SOLO_TUYOS, lista.length ? SIN_PREVISION : 'No tiene ningún vigía puesto. Puede poner uno diciéndolo («avísame si…») o en «Tus avisos».'],
    };
  },
});

export const ENTRADA_VIGIA = z.object({
  cartera: z.string().optional().describe('Id de la cartera que vigila (obligatoria si el cliente tiene varias)'),
  metrica: z.enum(['peso_clase', 'peso_producto', 'resultado_producto', 'valor', 'liquidez']).describe('peso_clase: % de una clase de activo en la cartera; peso_producto: % de un producto; resultado_producto: lo que gana o pierde un producto sobre lo invertido, en % (negativo si pierde); valor: euros que vale la cartera; liquidez: euros sin invertir'),
  clase: z.enum(['liquidez', 'renta_fija', 'renta_variable', 'alternativos', 'oro']).optional().describe('Solo en peso_clase'),
  producto: z.string().trim().min(2).max(80).optional().describe('Solo en peso_producto y resultado_producto: ISIN o nombre de un producto que tiene'),
  cuando: z.enum(['mayor', 'menor']).describe('mayor: avisa si el dato pasa por encima del umbral; menor: si baja por debajo'),
  umbral: z.number().min(-100).max(1_000_000_000).describe('En % para pesos y resultado (80 es el 80 %; −10 es perder un 10 %); en euros para valor y liquidez'),
});

export const apuntarVigia = definir({
  nombre: 'apuntar_vigia',
  descripcion:
    'Pone un vigía del cliente sobre su cartera, cuando él lo pide con su umbral («avísame si mi renta variable pasa del 80 %», «si mi liquidez baja de 1.000 €», «si el fondo X pierde más de un 10 %»). Hedge lo comprueba con cada extracto y se lo dice al abrir el chat. No pongas uno que el cliente no ha pedido ni inventes el umbral.',
  entrada: ENTRADA_VIGIA,
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  soloConMovimientos: true,
  async ejecutar(e, ctx) {
    const mem = memoriaDe(ctx.datos);
    const mal = (m: string) => new ErrorHerramienta('entrada_invalida', m);
    const conExtracto = [];
    for (const k of ctx.ficha.carteras) if (await ctx.datos.movimientos(k.id)) conExtracto.push(k);
    const k = ctx.cartera ?? (conExtracto.length === 1 ? conExtracto[0]! : null);
    if (!k) throw mal(`Tiene varias carteras: ¿cuál quiere vigilar? (${conExtracto.map((x) => x.id).join(', ')})`);
    if (!conExtracto.some((x) => x.id === k.id)) throw mal('De esa cartera solo hay el informe del banco, sin movimientos: no se puede vigilar.');
    const pct100 = e.metrica === 'peso_clase' || e.metrica === 'peso_producto';
    if (e.metrica === 'peso_clase' && !e.clase) throw mal('¿Qué clase de activo? (renta variable, renta fija, liquidez…)');
    if ((e.metrica === 'peso_producto' || e.metrica === 'resultado_producto') && !e.producto) throw mal('¿Qué producto?');
    if (pct100 && (e.umbral <= 0 || e.umbral >= 100)) throw mal('Un peso va entre el 0 % y el 100 %.');
    if (!pct100 && e.metrica !== 'resultado_producto' && e.umbral <= 0) throw mal('El importe tiene que ser mayor que cero.');
    if ((await mem.vigias(ctx.ficha.alias)).length >= MAX_VIGIAS) throw mal(`Ya tiene ${MAX_VIGIAS} vigías puestos: para poner otro, que quite alguno.`);
    let isin: string | undefined;
    if (e.producto && e.metrica !== 'peso_clase' && e.metrica !== 'valor' && e.metrica !== 'liquidez') {
      const c = await cargarCartera({ ...ctx, cartera: k });
      const q = e.producto.trim().toUpperCase();
      const terminos = sinTildes(e.producto).split(' ').filter((t) => t.length >= 2);
      const suyos = c.val.posiciones.filter((x) => x.isin === q || (terminos.length > 0 && terminos.every((t) => sinTildes(x.nombre).split(' ').some((w) => w === t || (t.length >= 4 && w.startsWith(t.slice(0, 5)))))));
      if (!suyos.length) throw new ErrorHerramienta('no_encontrada', `No tiene ningún producto que encaje con «${e.producto}» en esa cartera.`);
      if (suyos.length > 1) throw mal(`«${e.producto}» encaja con varios de sus productos: ${suyos.map((x) => `${x.nombre} (${x.isin})`).join('; ')}. ¿Cuál?`);
      isin = suyos[0]!.isin;
    }
    const umbral = new Decimal(e.umbral).toDecimalPlaces(EN_EUROS.has(e.metrica) ? 2 : 1, Decimal.ROUND_HALF_UP).toFixed(EN_EUROS.has(e.metrica) ? 2 : 1);
    const v = await mem.apuntarVigia({
      cliente: ctx.ficha.alias, cartera: k.id, metrica: e.metrica, cuando: e.cuando, umbral,
      ...(e.metrica === 'peso_clase' ? { clase: e.clase as Clase } : {}), ...(isin ? { isin } : {}),
    });
    const reg = new Registro('vigia');
    const visto = await vigilarVigia(ctx, v, reg);
    return {
      datos: { vigia: visto, soloTuyos: SOLO_TUYOS },
      cifras: reg.cifras,
      avisos: ['Puesto. Dile cómo está hoy frente a su umbral y que lo verá en «Tus avisos», donde puede quitarlo.', SOLO_TUYOS, SIN_PREVISION],
    };
  },
});

export const quitarVigia = definir({
  nombre: 'quitar_vigia',
  descripcion: 'Quita un vigía del cliente (deja de comprobarlo y lo borra), cuando él lo pide. Indica su id (ver vigias).',
  entrada: z.object({ id: z.string().describe('El id del vigía (vig-…)') }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const v = await memoriaDe(ctx.datos).quitarVigia(ctx.ficha.alias, e.id);
    if (!v) throw new ErrorHerramienta('no_encontrada', `No hay ningún vigía "${e.id}" del cliente.`);
    return { datos: { quitado: { id: v.id, titulo: tituloVigia(v) } }, cifras: [] as Cifra[], avisos: ['Quitado: Hedge ya no lo comprueba ni lo guarda.'] };
  },
});
