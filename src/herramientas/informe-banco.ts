import { z } from 'zod';
import { D, diasEntre } from '../motor';
import type { SerieEvolucion, TipoDistribucion } from '../ingesta/informe-secciones';
import { fechaEs } from './cartera';
import { pdf, Registro } from './cifras';
import { SECCIONES_DETALLE, type SeccionDetalle, seccionDetalle } from './informe-detalle';
import { type ContextoResuelto, definir, ErrorHerramienta, type ValoracionInforme } from './tipos';

/**
 * Lo que trae el informe de cartera del banco más allá de las posiciones (decisión 50): idoneidad MiFID, evolución mes a mes,
 * entradas y salidas, índices de referencia, repartos (clase de activo, divisa, renta fija, renta variable), depósitos y glosario.
 * Las cifras son del banco, leídas de su página y comprobadas contra sus totales; Hedge no las recalcula ni opina sobre ellas.
 */

export const SECCIONES_INFORME = [
  'idoneidad', 'evolucion', 'entradas_y_salidas', 'indices', 'clases_de_activo', 'divisas', 'renta_fija', 'renta_variable', 'alternativos', 'depositos', 'glosario',
  ...SECCIONES_DETALLE,
] as const;
export type SeccionInforme = (typeof SECCIONES_INFORME)[number];

const DISTRIBUCIONES: Partial<Record<SeccionInforme, TipoDistribucion[]>> = {
  divisas: ['divisa'],
  renta_fija: ['rf_rating', 'rf_vencimiento', 'rf_sector', 'rf_region'],
  renta_variable: ['rv_region', 'rv_sector'],
  alternativos: ['alternativos'],
};

/** El informe del cliente: el de la cartera pedida o, sin cartera, el de cualquiera de las suyas (todas comparten el mismo). */
async function delInforme(ctx: ContextoResuelto): Promise<{ v: ValoracionInforme & { secciones: NonNullable<ValoracionInforme['secciones']> } }> {
  for (const k of ctx.cartera ? [ctx.cartera] : ctx.ficha.carteras) {
    const v = (await ctx.datos.valoraciones(k.id)).at(-1);
    if (v?.secciones) return { v: v as ValoracionInforme & { secciones: NonNullable<ValoracionInforme['secciones']> } };
  }
  throw new ErrorHerramienta(
    'no_encontrada',
    ctx.cartera
      ? `De la ${ctx.cartera.nombre} no hay informe de cartera del banco: sus datos salen del extracto de movimientos (resumen_cartera, rentabilidad, evolucion).`
      : 'Este cliente no tiene informe de cartera del banco: sus datos salen del extracto de movimientos (resumen_cartera, rentabilidad, evolucion).',
  );
}

const clave = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** La serie de la cartera pedida (por su tipo de servicio) o la global. */
function serieDe(series: SerieEvolucion[], ctx: ContextoResuelto) {
  if (!ctx.cartera) return series.find((s) => s.servicio === null) ?? null;
  return series.find((s) => s.servicio === ctx.cartera!.servicio) ?? null;
}

export const informeDelBanco = definir({
  nombre: 'informe_del_banco',
  descripcion:
    'Lo que dice el informe de cartera del banco, más allá de las posiciones (solo clientes con informe en PDF). Secciones: idoneidad (su test MiFID frente a la cartera: volatilidad, liquidez, sostenibilidad, concentración y productos no idóneos; «¿estoy dentro de mi perfil?»), evolucion (valor y rentabilidad mes a mes del año; sin cartera, la global), entradas_y_salidas (posición inicial, entradas, salidas, rendimientos y final del año, y cada mes), indices (rentabilidad de los índices de referencia a 1 mes, año, 1, 3 y 5 años, y la del cliente en el año: «¿y el mercado?»), clases_de_activo (liquidez, renta fija, variable…; sin cartera, la global), divisas («¿cuánto tengo en dólares?»), renta_fija (por rating, vencimiento, emisor y región), renta_variable (por región y sector), alternativos, depositos (importe, tipo, TAE, vencimiento e intereses) y glosario (definiciones del banco: VaR, Sharpe…; pasa el término). ' +
    'Y el detalle producto a producto: atribucion (qué producto ha aportado más y menos a la rentabilidad del año y de 12 meses: «¿qué me ha ido mejor?»), entre_fechas (lo que valía cada producto a principio de año y hoy, lo que entró, lo que salió, lo cobrado y lo ganado), rendimientos (intereses, cupones y dividendos cobrados, retenciones, ganancias de ventas y lo que lleva ganado sin vender con cada producto), lo_invertido (cuánto puso y cuándo en cada fondo, plan de pensiones, seguro de inversión, acción y en la cartera gestionada, y cuánto vale hoy: «¿cuánto he metido en mi plan?»; con producto, cada compra o aportación), rentabilidad_productos (fondos y acciones a 1 y 3 meses, 1, 3 y 5 años, y su volatilidad), cartera_gestionada (la ficha de la cartera de gestión discrecional: aportado, rentabilidad, el comentario del gestor, en qué está invertida y qué ha cambiado), sostenibilidad (inversión sostenible según el reglamento europeo), titulares (qué parte es de cada grupo de titularidad), tarjetas_y_seguros y vencimientos. ' +
    'Para cualquier otra cosa del informe, buscar (con consulta): devuelve el trozo literal de las páginas donde se habla de ello. Las cifras son del banco, con su página; no las juzgues: explica qué son.',
  entrada: z.object({
    seccion: z.enum(SECCIONES_INFORME),
    cartera: z.string().optional().describe('Id de la cartera para idoneidad, evolucion y clases_de_activo. Sin ella, la cartera global. Los demás repartos son siempre de toda la cartera.'),
    termino: z.string().optional().describe('Para glosario: el término que se busca («VaR», «Sharpe»). Sin él, la lista de términos.'),
    producto: z.string().optional().describe('Para lo_invertido: el producto del que se quiere cada compra o aportación («Cabk Destino», «Repsol»). Sin él, el resumen de todos.'),
    consulta: z.string().optional().describe('Para buscar: las palabras del tema, como las diría el informe («comentario del gestor», «tarjetas», «taxonomía»).'),
  }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  soloConInforme: true,
  async ejecutar(e, ctx) {
    const { v } = await delInforme(ctx);
    if ((SECCIONES_DETALLE as readonly string[]).includes(e.seccion)) return seccionDetalle({ ...e, seccion: e.seccion as SeccionDetalle }, ctx, v);
    const s = v.secciones;
    const f = v.fichero;
    const r = new Registro('informe');
    const avisos: string[] = [];
    const base = { fuente: 'informe de cartera del banco', fichero: f, fecha: v.fecha };
    const falta = (que: string): never => {
      throw new ErrorHerramienta('no_encontrada', `El informe del banco no trae ${que}, o no cuadra con sus totales y no se usa.`);
    };

    switch (e.seccion) {
      case 'idoneidad': {
        const i = s.idoneidad ?? falta('la evaluación de idoneidad');
        const ev = [pdf(f, i.pagina)];
        if (ctx.cartera && !new RegExp(ctx.cartera.servicio.replace('_', '.?'), 'i').test(i.cartera)) avisos.push(`El test de idoneidad del informe es de la «${i.cartera}».`);
        const volMax = D(i.volatilidad.maximaPct);
        const volCar = D(i.volatilidad.carteraPct);
        const liqMin = D(i.liquidez.minimaPct);
        const liqCar = D(i.liquidez.carteraPct);
        return {
          datos: {
            ...base, cartera: i.cartera, fechaTest: i.fechaTest, perfilRiesgo: i.perfilRiesgo,
            volatilidad: {
              maxima: r.pctDirecto('idoneidad.vol_max', 'Volatilidad máxima de su perfil (test de idoneidad)', volMax, ev),
              cartera: r.pctDirecto('idoneidad.vol_cartera', 'Volatilidad de la cartera', volCar, ev),
              margen: r.pp('idoneidad.vol_margen', 'Margen de volatilidad hasta el máximo de su perfil', volMax.minus(volCar), ev, 'máxima del test − la de la cartera'),
              dentro: volCar.lte(volMax),
            },
            liquidez: {
              minima: r.pctDirecto('idoneidad.liq_min', 'Liquidez mínima que pide su test', liqMin, ev),
              cartera: r.pctDirecto('idoneidad.liq_cartera', 'Liquidez de la cartera', liqCar, ev),
              dentro: liqCar.gte(liqMin),
            },
            ...(i.sostenibilidad ? { sostenibilidad: { test: i.sostenibilidad.test, cartera: r.pctDirecto('idoneidad.sost', 'Parte de la cartera que cumple su preferencia de sostenibilidad', i.sostenibilidad.carteraPct, ev) } } : {}),
            ...(i.concentracion ? {
              concentracion: {
                cumple: i.concentracion.cumple,
                ...(i.concentracion.maximoPct ? { maximoPorEmisor: r.pctDirecto('idoneidad.conc_max', 'Máximo por emisor sobre el patrimonio', i.concentracion.maximoPct, [pdf(f, i.concentracion.pagina)]) } : {}),
                incumplen: i.concentracion.incumplen.map((x, k) => ({ emisor: x.emisor, peso: r.pctDirecto(`idoneidad.conc.${k}`, `Peso de ${x.emisor}`, x.pct, [pdf(f, i.concentracion!.pagina)]) })),
              },
            } : {}),
            todosIdoneos: i.noIdoneos.length === 0,
            noIdoneos: i.noIdoneos,
          },
          cifras: r.cifras,
          avisos: [...avisos, 'Es la evaluación del propio banco, con los datos de su test; Hedge no la recalcula.'],
        };
      }

      case 'evolucion': {
        const se = serieDe(s.evolucion, ctx) ?? falta(ctx.cartera ? `la evolución de la ${ctx.cartera.nombre}` : 'la evolución de la cartera');
        const ev = [pdf(f, se.pagina)];
        const k = se.servicio ?? 'global';
        return {
          datos: {
            ...base, cartera: se.cartera,
            puntos: se.puntos.map((p) => ({
              fecha: p.fecha,
              valor: r.eur(`evolucion.${k}.${p.fecha}.valor`, `Valor de la ${se.cartera.toLowerCase()} el ${fechaEs(p.fecha)}`, p.valor, ev),
              acumulada: r.pctDirecto(`evolucion.${k}.${p.fecha}.acum`, `Rentabilidad acumulada en el año hasta el ${fechaEs(p.fecha)}`, p.acumPct, ev),
              delMes: r.pctDirecto(`evolucion.${k}.${p.fecha}.mes`, `Rentabilidad del mes que acaba el ${fechaEs(p.fecha)}`, p.mensualPct, ev),
            })),
            ...(se.anioPct ? { rentabilidadAnio: r.pctDirecto(`evolucion.${k}.anio`, 'Rentabilidad en lo que va de año, según el banco', se.anioPct, ev) } : {}),
            ...(se.anualizadaPct ? { rentabilidadAnualizada: r.pctDirecto(`evolucion.${k}.anualizada`, 'Rentabilidad del año anualizada, según el banco', se.anualizadaPct, ev) } : {}),
            ...(se.anuales ? { porAnio: se.anuales.map((a) => ({ anio: a.anio, rentabilidad: r.pctDirecto(`evolucion.${k}.anual.${a.anio}`, `Rentabilidad de ${a.anio}`, a.pct, ev) })) } : {}),
          },
          cifras: r.cifras,
          avisos: ['El valor incluye entradas y salidas de dinero; la rentabilidad del banco las descuenta.'],
        };
      }

      case 'entradas_y_salidas': {
        const x = s.flujos ?? falta('las entradas y salidas del año');
        const ev = [pdf(f, x.pagina)];
        return {
          datos: {
            ...base, desde: x.desde, hasta: x.hasta,
            inicial: r.eur('flujos.inicial', `Valor de la cartera el ${fechaEs(x.desde)}`, x.inicial, ev),
            entradas: r.eur('flujos.entradas', 'Entradas de dinero y valores en el año', x.entradas, ev),
            salidas: r.eur('flujos.salidas', 'Salidas de dinero y valores en el año', D(x.salidas).abs(), ev),
            rendimientos: r.eur('flujos.rendimientos', 'Rendimientos cobrados en el año (intereses, dividendos, cupones)', x.rendimientos, ev),
            retenciones: r.eur('flujos.retenciones', 'Retenciones a cuenta del IRPF en el año', x.retenciones, ev),
            variacionNeta: r.eur('flujos.variacion_neta', 'Lo que ha ganado la cartera en el año, quitando entradas y salidas', x.variacionNeta, ev, 'final − inicial + salidas − entradas + rendimientos (definición del banco)'),
            final: r.eur('flujos.final', `Valor de la cartera el ${fechaEs(x.hasta)}`, x.final, ev),
            ...(s.detalle?.flujosMes ? {
              porMes: s.detalle.flujosMes.meses.map((m) => {
                const em = [pdf(f, s.detalle!.flujosMes!.pagina)];
                const k = `flujos.mes.${m.fecha}`;
                return {
                  hasta: m.fecha,
                  entradas: r.eur(`${k}.entradas`, `Entradas del mes que acaba el ${fechaEs(m.fecha)}`, m.inversion, em),
                  salidas: r.eur(`${k}.salidas`, `Salidas del mes que acaba el ${fechaEs(m.fecha)}`, D(m.desinversion).abs(), em),
                  rendimientos: r.eur(`${k}.rendimientos`, `Rendimientos cobrados en el mes que acaba el ${fechaEs(m.fecha)}`, m.rendimientos, em),
                  ganado: r.eur(`${k}.ganado`, `Lo que ganó la cartera en el mes que acaba el ${fechaEs(m.fecha)}, quitando entradas y salidas`, m.variacionNeta, em),
                };
              }),
            } : {}),
          },
          cifras: r.cifras,
          avisos: ['Muchas entradas y salidas son movimientos entre productos del propio banco (vencimientos, traspasos, depósitos), no dinero nuevo.'],
        };
      }

      case 'indices': {
        const x = s.indices ?? falta('la rentabilidad de los índices');
        const ev = [pdf(f, x.pagina)];
        const glob = s.evolucion.find((y) => y.servicio === null);
        return {
          datos: {
            ...base, fechaIndices: x.fecha,
            ...(glob?.anioPct ? { suCarteraEnElAnio: r.pctDirecto('indices.cartera_anio', 'Rentabilidad de su cartera en el año, según el banco', glob.anioPct, [pdf(f, glob.pagina)]) } : {}),
            indices: x.filas.map((i) => {
              const k = clave(`${i.clase}_${i.nombre}`);
              return {
                clase: i.clase, nombre: i.nombre,
                mes: r.pctDirecto(`indices.${k}.mes`, `${i.nombre}: último mes`, i.mesPct, ev),
                anio: r.pctDirecto(`indices.${k}.anio`, `${i.nombre}: en lo que va de año`, i.anioPct, ev),
                unAnio: r.pctDirecto(`indices.${k}.1a`, `${i.nombre}: un año`, i.unAnioPct, ev),
                tresAnios: r.pctDirecto(`indices.${k}.3a`, `${i.nombre}: tres años`, i.tresAniosPct, ev),
                cincoAnios: r.pctDirecto(`indices.${k}.5a`, `${i.nombre}: cinco años`, i.cincoAniosPct, ev),
              };
            }),
          },
          cifras: r.cifras,
          avisos: ['Un índice es solo renta fija, solo bolsa o solo una divisa; su cartera mezcla varias cosas a la medida de su perfil, así que compararla con uno solo no dice si va bien o mal.'],
        };
      }

      case 'clases_de_activo': {
        const a = (ctx.cartera ? s.activos.find((y) => y.servicio === ctx.cartera!.servicio) : s.activos.find((y) => y.servicio === null))
          ?? falta(ctx.cartera ? `el reparto por clase de activo de la ${ctx.cartera.nombre}` : 'el reparto por clase de activo');
        const ev = [pdf(f, a.pagina)];
        const k = a.servicio ?? 'global';
        return {
          datos: {
            ...base, cartera: a.cartera,
            clases: a.clases.map((c) => ({
              clase: c.clase,
              peso: r.pctDirecto(`activos.${k}.${clave(c.clase)}`, `${c.clase} en la ${a.cartera.toLowerCase()}`, c.pct, ev),
              partes: c.partes.map((p) => ({ nombre: p.nombre, peso: r.pctDirecto(`activos.${k}.${clave(c.clase)}.${clave(p.nombre)}`, `${c.clase}, ${p.nombre}`, p.pct, ev) })),
            })),
          },
          cifras: r.cifras,
          avisos: ['Es el reparto del banco mirando dentro de cada fondo, no por tipo de producto. «Otros» negativo suelen ser coberturas con derivados.'],
        };
      }

      case 'glosario': {
        if (!s.glosario.length) falta('glosario');
        const q = e.termino ? clave(e.termino) : '';
        const encontrados = q ? s.glosario.filter((g) => clave(g.termino).includes(q) || q.includes(clave(g.termino).split('_')[0]!)) : [];
        if (q && !encontrados.length) avisos.push(`El glosario del banco no define «${e.termino}».`);
        return {
          datos: { ...base, ...(q ? { definiciones: encontrados.map((g) => ({ termino: g.termino, definicion: g.definicion, pagina: g.pagina })) } : {}), terminos: s.glosario.map((g) => g.termino) },
          cifras: [],
          avisos,
        };
      }

      case 'depositos': {
        if (!s.depositos.length) falta('depósitos a plazo');
        const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);
        return {
          datos: {
            ...base,
            depositos: s.depositos.map((d, k) => {
              const ev = [pdf(f, d.pagina)];
              const dias = diasEntre(hoy, d.vencimiento);
              return {
                producto: d.producto, inicio: d.inicio, vencimiento: d.vencimiento, liquidacion: d.liquidacion,
                importe: r.eur(`depositos.${k}.importe`, `Importe de ${d.producto}`, d.importe, ev),
                interes: r.pctDirecto(`depositos.${k}.interes`, `Tipo de interés de ${d.producto}`, d.interesPct, ev),
                tae: r.pctDirecto(`depositos.${k}.tae`, `TAE de ${d.producto}`, d.taePct, ev),
                interesesCobrados: r.eur(`depositos.${k}.abonados`, `Intereses ya cobrados de ${d.producto}`, d.abonados, ev),
                interesesPendientes: r.eur(`depositos.${k}.devengados`, `Intereses generados y aún no cobrados de ${d.producto}`, d.devengados, ev),
                interesAnual: r.eur(`depositos.${k}.anual`, `Intereses de un año de ${d.producto}, antes de impuestos`, D(d.importe).mul(d.interesPct).div(100), ev, 'importe × tipo de interés; antes de la retención'),
                ...(dias >= 0 ? { diasParaVencer: r.dias(`depositos.${k}.dias`, `Días hasta el vencimiento de ${d.producto}`, dias, ev, `del ${fechaEs(hoy)} al ${fechaEs(d.vencimiento)}`) } : { vencido: true }),
              };
            }),
          },
          cifras: r.cifras,
          avisos: ['Los intereses tributan como rendimientos del capital mobiliario y el banco retiene el 19 % al pagarlos.'],
        };
      }

      default: {
        const tipos = DISTRIBUCIONES[e.seccion as SeccionInforme]!;
        const ds = tipos.map((t) => s.distribuciones.find((d) => d.tipo === t)).filter((d) => d !== undefined);
        if (!ds.length) falta(`el reparto de ${e.seccion.replace('_', ' ')}`);
        if (ctx.cartera) avisos.push(`El banco da este reparto para toda la cartera, no para la ${ctx.cartera.nombre}.`);
        return {
          datos: {
            ...base,
            repartos: ds.map((d) => {
              const ev = [pdf(f, d.pagina)];
              const euro = d.tipo === 'divisa' ? d.filas.find((x) => x.etiqueta === 'EUR') : undefined;
              return {
                tipo: d.tipo, titulo: d.titulo,
                total: r.eur(`${d.tipo}.total`, `${d.titulo}: total`, d.total, ev),
                ...(euro ? {
                  fueraDelEuro: {
                    valor: r.eur('divisa.fuera.valor', 'Patrimonio fuera del euro', D(d.total).minus(euro.valor), ev, 'total − lo que está en euros'),
                    peso: r.pctDirecto('divisa.fuera.peso', 'Peso del patrimonio fuera del euro', D(100).minus(euro.pct), ev, '100 − el peso del euro'),
                  },
                } : {}),
                filas: d.filas.map((x) => ({
                  etiqueta: x.etiqueta,
                  valor: r.eur(`${d.tipo}.${clave(x.etiqueta)}.valor`, `${d.titulo}: ${x.etiqueta}`, x.valor, ev),
                  peso: r.pctDirecto(`${d.tipo}.${clave(x.etiqueta)}.peso`, `${d.titulo}: peso de ${x.etiqueta}`, x.pct, ev),
                })),
              };
            }),
          },
          cifras: r.cifras,
          avisos: [...avisos, ...(e.seccion === 'divisas' ? ['Lo que no está en euros sube o baja también con el tipo de cambio.'] : [])],
        };
      }
    }
  },
});
