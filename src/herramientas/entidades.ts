import Decimal from 'decimal.js';
import { z } from 'zod';
import { fechaEs } from './cartera';
import { Registro } from './cifras';
import { posiciones, resumenCartera } from './consulta';
import { type CarteraInfo, type Cifra, type Clase, CLASES, type ContextoResuelto, definir, type Evidencia } from './tipos';

/**
 * Todas tus entidades juntas (decisión 77).
 *
 * Un cliente con dinero en más de un sitio trae el extracto de la otra entidad y lo ve todo junto: cuánto tiene entre
 * todas, cuánto en cada una, cómo queda repartido por clase de activo y qué productos tiene repetidos. Cada extracto
 * entra por el mismo importador y pasa por el mismo motor.
 *
 * Lo de otra entidad es del cliente: su gestora no lo ve, y Hedge sobre esa parte informa y simula, no propone. Esta
 * herramienta suma y compara; no dice dónde conviene tener el dinero.
 */
export const ENTIDAD_PROPIA = 'Tu banco';
export const entidadDe = (k: CarteraInfo) => k.entidad ?? ENTIDAD_PROPIA;
/** Un nombre como identificador: sin tildes ni espacios, para que se pueda citar por referencia. */
const slug = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

const SOLO_TUYO = 'Lo que tienes en otra entidad lo has traído tú: tu gestora no lo ve. Sobre esa parte Hedge informa y simula, no propone.';
const SIN_CONSEJO = 'Hedge suma y compara lo que hay; no dice dónde conviene tener el dinero ni si algo sobra.';

interface Posicion { isin: string; nombre: string; clase: Clase; valor: string }

export const todasMisEntidades = definir({
  nombre: 'todas_mis_entidades',
  descripcion:
    'Lo que el cliente tiene entre todas sus entidades, junto: el total, cuánto tiene en cada entidad, cómo queda repartido por clase de activo sumándolo todo y qué productos tiene repetidos en más de una (con lo que suman). Úsala para «¿cuánto tengo en total?», «¿cuánto tengo en cada banco?», «¿qué tengo repetido?» o «¿cuánta renta variable tengo contando lo del otro banco?». Lo de otra entidad lo ha traído el cliente: su gestora no lo ve y Hedge no propone nada sobre ello. No dice dónde conviene tener el dinero.',
  entrada: z.object({}),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  soloVariasEntidades: true,
  async ejecutar(_e, ctx) {
    const reg = new Registro('entidades');
    const carteras: { k: CarteraInfo; valor: Decimal; cifraValor: Cifra; fechaDatos: string | null; porClase: Map<Clase, { importe: Decimal; ev: Evidencia[] }>; posiciones: (Posicion & { ev: Evidencia[] })[] }[] = [];
    for (const k of ctx.ficha.carteras) {
      const de: ContextoResuelto = { ...ctx, cartera: k };
      const r = await resumenCartera.ejecutar({ cartera: k.id }, de);
      const cifraValor = r.cifras.find((c) => c.id === `resumen.${k.id}.valor`);
      if (!cifraValor) continue;
      const info = (r.datos.carteras as { id: string; fechaDatos?: string }[]).find((x) => x.id === k.id);
      const porClase = new Map<Clase, { importe: Decimal; ev: Evidencia[] }>();
      for (const clase of CLASES) {
        const c = r.cifras.find((x) => x.id === `resumen.${k.id}.importe.${clase}`);
        if (c && !new Decimal(c.valor).isZero()) porClase.set(clase, { importe: new Decimal(c.valor), ev: c.evidencias });
      }
      const p = await posiciones.ejecutar({ cartera: k.id }, de).catch(() => null);
      const lista = ((p?.datos.posiciones as Posicion[] | undefined) ?? []).map((x) => ({ isin: x.isin, nombre: x.nombre, clase: x.clase, valor: x.valor, ev: p!.cifras.find((c) => c.id === `posiciones.${x.isin}.valor`)?.evidencias ?? cifraValor.evidencias }));
      carteras.push({ k, valor: new Decimal(cifraValor.valor), cifraValor, fechaDatos: info?.fechaDatos ?? null, porClase, posiciones: lista });
    }
    const juntar = (evs: Evidencia[][]) => evs.flat();
    const total = carteras.reduce((t, c) => t.add(c.valor), new Decimal(0));
    const totalTxt = reg.eur('total', 'Lo que tienes entre todas tus entidades', total, juntar(carteras.map((c) => c.cifraValor.evidencias)), 'suma de tus carteras en todas las entidades');
    const peso = (v: Decimal) => (total.isZero() ? new Decimal(0) : v.div(total));

    // Por entidad: una entidad puede tener varias carteras.
    const nombres = [...new Set(carteras.map((c) => entidadDe(c.k)))];
    const porEntidad = nombres.map((nombre) => {
      const suyas = carteras.filter((c) => entidadDe(c.k) === nombre);
      const valor = suyas.reduce((t, c) => t.add(c.valor), new Decimal(0));
      const ev = juntar(suyas.map((c) => c.cifraValor.evidencias));
      const id = slug(nombre);
      return {
        entidad: nombre, deOtra: suyas.every((c) => c.k.externa), carteras: suyas.map((c) => ({ id: c.k.id, nombre: c.k.nombre, servicio: c.k.servicio, fechaDatos: c.fechaDatos })),
        valor: reg.eur(`${id}.valor`, `Lo que tienes en ${nombre}`, valor, ev, suyas.length > 1 ? 'suma de sus carteras' : undefined),
        peso: reg.pct(`${id}.peso`, `Parte de tu dinero que está en ${nombre}`, peso(valor), ev, 'lo de esa entidad / el total'),
      };
    }).sort((a, b) => Number(b.valor) - Number(a.valor));

    // Por clase de activo, sumándolo todo.
    const porClase = CLASES.map((clase) => {
      const partes = carteras.filter((c) => c.porClase.has(clase));
      if (!partes.length) return null;
      const importe = partes.reduce((t, c) => t.add(c.porClase.get(clase)!.importe), new Decimal(0));
      const ev = juntar(partes.map((c) => c.porClase.get(clase)!.ev));
      return {
        clase,
        importe: reg.eur(`clase.${clase}.importe`, `En ${clase.replace('_', ' ')}, entre todas`, importe, ev, 'suma de esa clase en todas las carteras'),
        peso: reg.pct(`clase.${clase}.peso`, `Peso de ${clase.replace('_', ' ')}, entre todas`, peso(importe), ev, 'lo de esa clase / el total'),
      };
    }).filter((x) => x !== null);

    // Lo repetido: el mismo producto (por su ISIN) en más de una entidad.
    const isines = [...new Set(carteras.flatMap((c) => c.posiciones.map((p) => p.isin)))];
    const repetidos = isines.map((isin) => {
      const donde = carteras.flatMap((c) => c.posiciones.filter((p) => p.isin === isin).map((p) => ({ c, p })));
      if (new Set(donde.map((d) => entidadDe(d.c.k))).size < 2) return null;
      const suma = donde.reduce((t, d) => t.add(d.p.valor), new Decimal(0));
      const ev = juntar(donde.map((d) => d.p.ev));
      return {
        isin, nombre: donde[0]!.p.nombre, clase: donde[0]!.p.clase, suma,
        en: donde.map((d) => ({ entidad: entidadDe(d.c.k), cartera: d.c.k.id, valor: reg.eur(`repetido.${isin}.${d.c.k.id}`, `${d.p.nombre} en ${entidadDe(d.c.k)}`, d.p.valor, d.p.ev) })),
        total: reg.eur(`repetido.${isin}.total`, `${donde[0]!.p.nombre}, entre todas`, suma, ev, 'suma de lo que tienes de ese producto en cada entidad'),
        peso: reg.pct(`repetido.${isin}.peso`, `Peso de ${donde[0]!.p.nombre}, entre todas`, peso(suma), ev, 'lo de ese producto / el total'),
      };
    }).filter((x) => x !== null).sort((a, b) => b.suma.cmp(a.suma)).map(({ suma: _, ...x }) => x);

    const fechas = [...new Set(carteras.map((c) => c.fechaDatos).filter((f): f is string => !!f))].sort();
    return {
      datos: { total: totalTxt, entidades: porEntidad, porClase, repetidos, fechas: { desde: fechas[0] ?? null, hasta: fechas.at(-1) ?? null } },
      cifras: reg.cifras,
      avisos: [
        SOLO_TUYO,
        SIN_CONSEJO,
        ...(fechas.length > 1 ? [`Los datos de cada entidad son de días distintos (del ${fechaEs(fechas[0]!)} al ${fechaEs(fechas.at(-1)!)}): la suma junta fotos de fechas distintas.`] : []),
        ...(repetidos.length ? ['Un mismo producto se valora en cada entidad con el precio de su última operación allí: puede no ser el mismo.'] : []),
      ],
    };
  },
});
