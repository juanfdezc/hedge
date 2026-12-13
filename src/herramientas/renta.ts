import Decimal from 'decimal.js';
import { z } from 'zod';
import {
  ahorroEstatalPlan, ANIOS_COMPENSACION, CERO, D, diasEntre, integrarConAnteriores, LIMITE_PLAN_PENSIONES,
  NORMA_ANTERIORES, NORMA_COMPENSACION, NORMA_ESCALA_ESTATAL, NORMA_FIFO, NORMA_GASTOS, NORMA_PLAN_PENSIONES, NORMA_RENDIMIENTOS,
  NORMA_TRAMOS, NORMA_TRASPASO, normaRecompra, type PendienteAnterior, plazoRecompraMeses, resultadoComputable, resumenFiscal,
  type ResumenFiscal, simularVenta, sumarMeses,
} from '../motor';
import { type CarteraCargada, cargarCartera, fechaEs } from './cartera';
import { entidad, excel, norma, Registro, supuesto } from './cifras';
import { type CarteraInfo, type ContextoResuelto, definir, ErrorHerramienta, type Evidencia } from './tipos';

/**
 * Lo fiscal del año con todas las carteras del cliente juntas (decisión 52): la Renta es de la persona, no de cada cartera.
 * El motor calcula cada cartera; aquí se suman y se compensan con lo que quede de años anteriores (LIRPF art. 49), que no
 * está en ningún extracto: lo pasa la entidad con la ficha del cliente. Hedge solo ve las carteras de este banco.
 */

const TODOS = ['asesorada', 'no_asesorada', 'discrecional'] as const;
const NORMA_RESCATE = 'LIRPF art. 17.2.a.3.ª (lo que se cobra de un plan de pensiones tributa como rendimiento del trabajo)';
const BLOQUE = { ganancias: 'ganancias y pérdidas', rendimientos: 'intereses, dividendos y cupones' } as const;

interface DeCartera {
  k: CarteraInfo;
  c: CarteraCargada;
  rf: ResumenFiscal;
  /** Filas de lo fiscal del año: ventas, rendimientos y gastos deducibles. */
  ev: Evidencia;
}

/** Las carteras del cliente con movimientos pasadas por el motor, el año y lo que queda de años anteriores. */
async function delCliente(ctx: ContextoResuelto, anio: number) {
  const elegidas = ctx.cartera ? [ctx.cartera] : ctx.ficha.carteras;
  const carteras: DeCartera[] = [];
  const sinMovimientos: CarteraInfo[] = [];
  for (const k of elegidas) {
    if (!(await ctx.datos.movimientos(k.id))) {
      sinMovimientos.push(k);
      continue;
    }
    const c = await cargarCartera({ ...ctx, cartera: k });
    const rf = resumenFiscal(c.st, anio);
    carteras.push({ k, c, rf, ev: excel(c.fichero, [...rf.ventas.flatMap((v) => v.fuente.filas), ...rf.filasRendimientos]) });
  }
  const anteriores: (PendienteAnterior & { fuente: string })[] = (ctx.ficha.perdidasAnteriores ?? []).map((p) => ({ ...p, importe: D(p.importe) }));
  const ganancias = carteras.reduce((s, x) => s.add(x.rf.saldo), CERO);
  const rendimientos = carteras.reduce((s, x) => s.add(x.rf.rendimientoNeto), CERO);
  const integ = integrarConAnteriores(ganancias, rendimientos, anteriores, anio);
  const retenciones = carteras.reduce((s, x) => s.add(x.rf.retenciones), CERO);
  const evTodas = carteras.map((x) => x.ev);
  const evAnteriores = (ejercicio: number) => {
    const p = anteriores.find((a) => a.ejercicio === ejercicio);
    return [entidad(p?.fuente ?? 'tu última declaración'), norma(NORMA_ANTERIORES)];
  };
  return { carteras, sinMovimientos, anteriores, integ, retenciones, evTodas, evAnteriores, ganancias, rendimientos };
}

type Cliente = Awaited<ReturnType<typeof delCliente>>;

/** Lo que queda de años anteriores (y de este) para los siguientes, con el último año en que vale. */
function apuntarQuedan(r: Registro, d: Cliente, anio: number) {
  return d.integ.quedan.map((q) => ({
    deAnio: q.ejercicio,
    de: BLOQUE[q.bloque],
    importe: r.eur(`queda.${q.ejercicio}.${q.bloque}`, `Saldo negativo de ${q.ejercicio} (${BLOQUE[q.bloque]}) que queda por compensar`, q.importe,
      q.ejercicio === anio ? [...d.evTodas, norma(NORMA_COMPENSACION)] : d.evAnteriores(q.ejercicio)),
    ultimoAnio: q.ultimoAnio,
  }));
}

const anioDeHoy = (ctx: ContextoResuelto) => Number((ctx.hoy ?? new Date().toISOString()).slice(0, 4));

function sinNada(d: Cliente) {
  if (d.carteras.length) return;
  const nombres = d.sinMovimientos.map((k) => k.nombre).join(', ');
  throw new ErrorHerramienta('no_encontrada',
    `De ${nombres || 'estas carteras'} solo hay la foto del informe del banco, sin las ventas ni los cobros: Hedge no puede calcular lo que va a la Renta. Los datos fiscales los manda el banco cada año (o están en el borrador de la Agencia Tributaria).`);
}

export const borradorRenta = definir({
  nombre: 'borrador_renta',
  descripcion:
    'Lo que va en la declaración de la Renta de un año, con todas las carteras del cliente juntas: intereses, dividendos y cupones con sus retenciones y los gastos que se restan; cada venta (fondos con retención; ETF y ETC sin ella, que hay que comprobar que aparecen); los traspasos, que no se declaran; la compensación con pérdidas de años anteriores; la base, la cuota estimada, lo ya retenido y lo que saldría a pagar o a devolver por esta parte; y lo que queda para los años siguientes. Para «¿qué pongo en la Renta?», «¿cuánto pagaré por mis inversiones?». Solo estas carteras: el resto de la Renta (trabajo, otras cuentas) no lo ve Hedge.',
  entrada: z.object({
    cartera: z.string().optional().describe('Solo una cartera. Sin ella, todas: la Renta es de la persona.'),
    anio: z.number().int().min(2000).max(2100).optional().describe('Año de la Renta. Por defecto, el de hoy (se presenta en primavera del siguiente).'),
  }),
  servicios: [...TODOS],
  porCartera: 'opcional',
  control: 'fiscalidad',
  soloConMovimientos: true,
  async ejecutar(e, ctx) {
    const anio = e.anio ?? anioDeHoy(ctx);
    const d = await delCliente(ctx, anio);
    sinNada(d);
    const r = new Registro(`renta.${anio}`);
    const avisos: string[] = [];

    // Intereses, dividendos y cupones, sumados por tipo; y los gastos que se restan (art. 26.1.a).
    const porTipo = new Map<string, { bruto: Decimal; retencion: Decimal; ev: Evidencia[] }>();
    let gastos = CERO;
    const evGastos: Evidencia[] = [];
    for (const x of d.carteras) {
      for (const y of x.rf.rendimientos) {
        const t = porTipo.get(y.tipo) ?? { bruto: CERO, retencion: CERO, ev: [] };
        t.bruto = t.bruto.add(y.bruto);
        t.retencion = t.retencion.add(y.retencion);
        t.ev.push(excel(x.c.fichero, [y.fila]));
        porTipo.set(y.tipo, t);
      }
      if (!x.rf.gastosDeducibles.isZero()) {
        gastos = gastos.add(x.rf.gastosDeducibles);
        evGastos.push(excel(x.c.fichero, x.c.st.gastos.filter((g) => g.deducible && g.fecha.startsWith(`${anio}-`)).map((g) => g.fila)));
      }
    }
    const NOMBRE_TIPO: Record<string, string> = { Interés: 'Intereses', Dividendo: 'Dividendos', Cupón: 'Cupones' };
    const rendimientos = [...porTipo].map(([tipo, t]) => ({
      que: NOMBRE_TIPO[tipo] ?? tipo,
      bruto: r.eur(`rendimientos.${tipo}.bruto`, `${NOMBRE_TIPO[tipo] ?? tipo} cobrados en ${anio}, en bruto`, t.bruto, [...t.ev, norma(NORMA_RENDIMIENTOS)]),
      retencion: r.eur(`rendimientos.${tipo}.retencion`, `Retención de los ${(NOMBRE_TIPO[tipo] ?? tipo).toLowerCase()}`, t.retencion, t.ev),
    }));

    // Cada venta: valor de transmisión, de adquisición (FIFO) y resultado. Fondos (con retención) y lo que cotiza (sin ella).
    const ventas = d.carteras.flatMap((x) => x.c.st.ventas.filter((v) => v.fecha.startsWith(`${anio}-`)).map((v) => {
      const p = x.c.productos[v.isin]!;
      const ev = [excel(x.c.fichero, v.fuente.filas), norma(v.fuente.norma ?? NORMA_FIFO)];
      const id = `${x.k.id}.venta.${v.fila}`;
      const computable = resultadoComputable(v);
      const fila: Record<string, unknown> = {
        cartera: x.k.id, producto: p.nombre, isin: v.isin, fecha: v.fecha, tipo: p.tipo,
        valorTransmision: r.eur(`${id}.transmision`, `Valor de venta de ${p.nombre} (${fechaEs(v.fecha)}), menos comisión`, v.valorTransmision, ev),
        valorAdquisicion: r.eur(`${id}.adquisicion`, `Lo que costó lo vendido de ${p.nombre} (FIFO)`, v.valorAdquisicion, ev),
        resultado: r.eur(`${id}.resultado`, `Ganancia o pérdida de la venta de ${p.nombre}`, v.resultado, ev, 'valor de venta − coste FIFO'),
      };
      // Antes que la retención: si las dos valen 0,00 €, el auditor cita la primera.
      if (!computable.eq(v.resultado)) fila.cuentaEsteAnio = r.eur(`${id}.computable`, `Lo que cuenta este año de la venta de ${p.nombre}`, computable, [...ev, norma(normaRecompra(p.cotiza))]);
      fila.retencion = r.eur(`${id}.retencion`, `Retención de la venta de ${p.nombre}`, v.retencion, [excel(x.c.fichero, [v.fila])]);
      if (!computable.eq(v.resultado)) {
        if (!v.perdidaNoComputable.isZero()) avisos.push(`La pérdida de ${p.nombre} del ${fechaEs(v.fecha)} no cuenta este año entera: compraste el mismo producto dentro del plazo (${normaRecompra(p.cotiza)}). Contará cuando vendas esas participaciones.`);
      }
      return fila;
    }));
    const fondos = ventas.filter((v) => v.tipo === 'fondo');
    const cotizados = ventas.filter((v) => v.tipo !== 'fondo');
    if (cotizados.length) avisos.push('Las ventas de ETF y ETC no llevan retención: comprueba que aparecen en el borrador de la Agencia Tributaria y, si no, añádelas.');

    const traspasos = d.carteras.flatMap((x) => x.c.st.traspasos.filter((t) => t.fecha.startsWith(`${anio}-`)).map((t) => ({
      cartera: x.k.id, fecha: t.fecha,
      origen: x.c.productos[t.isinOrigen]?.nombre ?? t.isinOrigen, destino: x.c.productos[t.isinDestino]?.nombre ?? t.isinDestino,
      importe: r.eur(`${x.k.id}.traspaso.${t.filaSalida}`, 'Importe traspasado entre fondos (no se declara)', t.valor, [excel(x.c.fichero, [t.filaSalida, t.filaEntrada]), norma(NORMA_TRASPASO)]),
    })));

    const { integ } = d;
    const todas = [...d.evTodas];
    const datos: Record<string, unknown> = {
      anio, seDeclaraEn: `abril a junio de ${anio + 1}`,
      carteras: d.carteras.map((x) => ({ cartera: x.k.id, nombre: x.k.nombre, datosHasta: x.c.st.fechaUltimoMovimiento })),
      ...(rendimientos.length || !gastos.isZero() ? {
        rendimientos,
        ...(gastos.isZero() ? {} : { gastosQueSeRestan: r.eur('gastos', 'Comisiones de custodia y administración que se restan', gastos.neg(), [...evGastos, norma(NORMA_GASTOS)]) }),
        rendimientoNeto: r.eur('rendimiento_neto', `Intereses, dividendos y cupones de ${anio}, netos de gastos`, d.rendimientos, [...todas, norma(NORMA_RENDIMIENTOS)]),
      } : {}),
      ventasDeFondos: fondos,
      ventasDeEtfYEtc: cotizados,
      saldoVentas: r.eur('saldo_ventas', `Ganancias menos pérdidas de lo vendido en ${anio}`, d.ganancias, todas),
      traspasosNoSeDeclaran: traspasos,
      ...(integ.compensadoAnio.isZero() ? {} : { compensadoEntreBloques: r.eur('compensado', 'Saldo negativo de este año que resta del otro bloque (máximo el 25 %)', integ.compensadoAnio, [...todas, norma(NORMA_COMPENSACION)]) }),
      ...(integ.aplicados.length ? {
        deAniosAnteriores: integ.aplicados.map((a) => ({
          deAnio: a.ejercicio, de: BLOQUE[a.bloque], contra: BLOQUE[a.contra],
          importe: r.eur(`aplicado.${a.ejercicio}.${a.bloque}.${a.contra}`, `Pérdidas de ${a.ejercicio} (${BLOQUE[a.bloque]}) que se restan en ${anio}`, a.importe.neg(), d.evAnteriores(a.ejercicio)),
        })),
      } : {}),
      base: r.eur('base', `Base del ahorro de ${anio} con estas carteras`, integ.base, [...todas, norma(NORMA_COMPENSACION)]),
      cuota: r.eur('cuota', 'Impuesto estimado sobre esa base', integ.cuota, [...todas, norma(NORMA_TRAMOS)], 'escala del ahorro: 19 %, 21 %, 23 %, 27 % y 30 %'),
      retenido: r.eur('retenido', 'Lo que el banco ya ha retenido', d.retenciones, todas),
      [integ.cuota.gte(d.retenciones) ? 'aPagar' : 'aDevolver']: r.eur('diferencial', integ.cuota.gte(d.retenciones) ? 'Lo que faltaría por pagar por esta parte' : 'Lo que te devolverían por esta parte', integ.cuota.sub(d.retenciones).abs(), [...todas, norma(NORMA_TRAMOS)], 'impuesto − retenido'),
      ...(integ.quedan.length ? { paraAniosSiguientes: apuntarQuedan(r, d, anio) } : {}),
      ...(integ.caducados.length ? { yaNoValen: integ.caducados.map((c) => ({ deAnio: c.ejercicio, de: BLOQUE[c.bloque] })) } : {}),
    };
    const diferidas = d.carteras.filter((x) => !x.rf.perdidasPendientes.isZero());
    if (diferidas.length) {
      datos.perdidasQueEsperan = diferidas.map((x) => ({
        cartera: x.k.id,
        importe: r.eur(`${x.k.id}.diferidas`, 'Pérdidas que esperan a que vendas lo que recompraste', x.rf.perdidasPendientes.neg(), [x.c.todas]),
      }));
    }
    if (!ventas.length && !rendimientos.length) avisos.push(`En ${anio} no hubo ventas ni cobros en estas carteras: no hay nada de ellas que declarar.`);
    if (integ.caducados.length) avisos.push(`Hay pérdidas de hace más de ${ANIOS_COMPENSACION} años que ya no se pueden usar (${NORMA_ANTERIORES}).`);
    if (!ctx.ficha.perdidasAnteriores) avisos.push('El banco no ha pasado si te quedan pérdidas de años anteriores: si las tienes (están en tu última declaración), restarían de esta base.');
    if (d.sinMovimientos.length) avisos.push(`De ${d.sinMovimientos.map((k) => k.nombre).join(', ')} no hay movimientos: no entran en este cálculo.`);
    const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);
    if (d.carteras.some((x) => x.c.st.fechaUltimoMovimiento < `${anio}-12-31`) && hoy <= `${anio}-12-31`) {
      avisos.push(`El año ${anio} aún no ha terminado: lo que vendas o cobres hasta el 31/12 también entra.`);
    }
    avisos.push(
      'Es una estimación con las carteras de este banco. La Renta incluye además tu trabajo y otras cuentas: el borrador de la Agencia Tributaria es el que vale.',
      ...d.carteras.flatMap((x) => (x.k.servicioSupuesto ? [`El banco no indica el tipo de servicio de la ${x.k.nombre} (supuesto).`] : [])),
    );
    return { datos, cifras: r.cifras, avisos: [...new Set(avisos)] };
  },
});

export const cierreFiscal = definir({
  nombre: 'cierre_fiscal',
  descripcion:
    'Lo que aún se puede tener en cuenta en los impuestos antes del 31 de diciembre, con todas las carteras juntas: lo ganado en el año y el impuesto estimado; las pérdidas de años anteriores y cuándo caducan; las pérdidas que esperan por la regla de recompra; lo que pasaría con el impuesto si se vendiera cada producto que va en pérdidas (con el plazo de recompra); cuántas ganancias se podrían realizar sin pagar; y el plan de pensiones (art. 52: hasta 1.500 € al año, lo que ahorra en la parte estatal según el tramo). Para «¿qué puedo hacer antes de fin de año con mis impuestos?». Informa y calcula: no recomienda vender ni aportar; en carteras discrecionales lo decide el gestor.',
  entrada: z.object({ cartera: z.string().optional().describe('Solo una cartera. Sin ella, todas.') }),
  servicios: [...TODOS],
  porCartera: 'opcional',
  control: 'fiscalidad',
  soloConMovimientos: true,
  async ejecutar(_e, ctx) {
    const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);
    const anio = Number(hoy.slice(0, 4));
    const finDeAnio = `${anio}-12-31`;
    const d = await delCliente(ctx, anio);
    sinNada(d);
    const r = new Registro(`cierre.${anio}`);
    const avisos: string[] = [];
    const { integ } = d;
    const todas = [...d.evTodas];
    const quedan = diasEntre(hoy, finDeAnio);

    const datos: Record<string, unknown> = {
      anio, hoy,
      diasHasta31Dic: r.dias('dias', 'Días que quedan hasta el 31 de diciembre', quedan, [norma('el año fiscal acaba el 31 de diciembre (LIRPF art. 12)')]),
      ganadoEnVentas: r.eur('saldo_ventas', `Ganancias menos pérdidas de lo vendido en ${anio}, hasta hoy`, d.ganancias, todas),
      ...(d.rendimientos.isZero() ? {} : { interesesYDividendos: r.eur('rendimiento_neto', `Intereses, dividendos y cupones de ${anio}, netos de gastos`, d.rendimientos, [...todas, norma(NORMA_RENDIMIENTOS)]) }),
      impuestoEstimado: r.eur('cuota', `Impuesto estimado de ${anio} por estas carteras, hasta hoy`, integ.cuota, [...todas, norma(NORMA_TRAMOS)], 'escala del ahorro sobre la base, ya compensada'),
    };
    if (integ.quedan.some((q) => q.ejercicio < anio)) datos.perdidasDeAniosAnteriores = apuntarQuedan(r, d, anio).filter((q) => q.deAnio < anio);
    const caducan = integ.quedan.filter((q) => q.ejercicio < anio && q.ultimoAnio === anio);
    if (caducan.length) {
      datos.caducanEl31 = caducan.map((q) => ({ deAnio: q.ejercicio, de: BLOQUE[q.bloque] }));
      avisos.push(`Hay pérdidas de ${caducan.map((q) => q.ejercicio).join(' y ')} que se pierden el 31/12 si este año no hay ganancias contra las que restarlas (${NORMA_ANTERIORES}).`);
    }

    // Lo que esperan por la regla de recompra: cuentan cuando se venda lo recomprado.
    const diferidas = d.carteras.filter((x) => !x.rf.perdidasPendientes.isZero());
    if (diferidas.length) {
      datos.perdidasQueEsperan = diferidas.map((x) => ({
        cartera: x.k.id,
        importe: r.eur(`${x.k.id}.diferidas`, 'Pérdidas que esperan a que vendas lo que recompraste', x.rf.perdidasPendientes.neg(), [x.c.todas]),
        cuando: 'cuentan el año en que vendas las participaciones que compraste dentro del plazo de la regla de recompra',
      }));
    }

    // Cada producto en pérdidas, y qué pasaría con el impuesto si se vendiera hoy (al último precio conocido).
    const efecto = (gp: Decimal) => integrarConAnteriores(gp, d.rendimientos, d.anteriores, anio).cuota.sub(integ.cuota);
    const enPerdidas: Record<string, unknown>[] = [];
    const enGanancias: { x: (typeof d.carteras)[number]; isin: string; nombre: string; latente: Decimal }[] = [];
    const discrecionales = d.carteras.filter((x) => x.k.servicio === 'discrecional');
    for (const x of d.carteras) {
      if (x.k.servicio === 'discrecional') continue;
      const fecha = hoy > x.c.st.fechaUltimoMovimiento ? hoy : x.c.st.fechaUltimoMovimiento;
      for (const p of x.c.val.posiciones) {
        const prod = x.c.productos[p.isin]!;
        if (p.latente.gt(0)) enGanancias.push({ x, isin: p.isin, nombre: p.nombre, latente: p.latente });
        if (!p.latente.lt(0)) continue;
        const sim = simularVenta(x.c.st, x.c.productos, p.isin, { fecha });
        const computable = sim.resultado.sub(sim.perdidaNoComputable).add(sim.perdidaLiberada);
        const cambio = efecto(d.ganancias.add(computable));
        const id = `${x.k.id}.${p.isin}`;
        const ev = [...x.c.evidenciaPosicion(p.isin), norma(NORMA_FIFO), ...(prod.tipo === 'fondo' ? [] : [supuesto('una comisión de venta de 2 € (el extracto no dice cuánto cobra el banco por vender en bolsa)')])];
        enPerdidas.push({
          cartera: x.k.id, producto: p.nombre, isin: p.isin, tipo: prod.tipo,
          perdida: r.eur(`${id}.latente`, `Pérdida de ${p.nombre} si se vendiera hoy`, sim.resultado, ev, 'valor al último precio − coste FIFO'),
          ...(sim.perdidaNoComputable.isZero() ? {} : { noContaria: r.eur(`${id}.no_contaria`, `Parte que no contaría este año por la regla de recompra`, sim.perdidaNoComputable, [...ev, norma(normaRecompra(prod.cotiza))]) }),
          impuestoBajaria: r.eur(`${id}.ahorro`, `Cuánto bajaría el impuesto de ${anio} si se vendiera ${p.nombre}`, cambio.neg(), [...ev, ...todas, norma(NORMA_TRAMOS), norma(NORMA_COMPENSACION)], 'impuesto con la venta − impuesto sin ella'),
          siVuelvesAComprar: `Si vuelves a comprar ${p.nombre} antes del ${fechaEs(sumarMeses(fecha, plazoRecompraMeses(prod)))}, la pérdida no cuenta hasta que lo vendas (${normaRecompra(prod.cotiza)}).`,
          ...(prod.tipo === 'fondo' ? { como: 'con un reembolso: un traspaso a otro fondo no realiza la pérdida' } : {}),
        });
      }
    }
    if (enPerdidas.length) datos.productosEnPerdidas = enPerdidas;
    // Ganancias que se pueden realizar sin pagar: lo que queda de pérdidas del mismo bloque (sin el límite del 25 %).
    const margen = integ.quedan.filter((q) => q.bloque === 'ganancias').reduce((s, q) => s.add(q.importe), CERO);
    if (margen.gt(0) && enGanancias.length) {
      datos.gananciasSinImpuesto = {
        hasta: r.eur('margen', `Ganancias que se podrían realizar en ${anio} sin pagar más impuesto`, margen, [...todas, ...integ.quedan.filter((q) => q.ejercicio < anio).flatMap((q) => d.evAnteriores(q.ejercicio)), norma(NORMA_COMPENSACION)], 'pérdidas que quedan por compensar en ganancias y pérdidas'),
        productosConGanancia: enGanancias.map((g) => ({
          cartera: g.x.k.id, producto: g.nombre, isin: g.isin,
          ganancia: r.eur(`${g.x.k.id}.${g.isin}.latente`, `Ganancia de ${g.nombre} si se vendiera hoy`, g.latente, [...g.x.c.evidenciaPosicion(g.isin)], 'valor al último precio − coste FIFO'),
        })),
      };
    }
    if (discrecionales.length) avisos.push(`En la ${discrecionales.map((x) => x.k.nombre).join(' y la ')} las ventas las decide tu gestor dentro del mandato: puedes pedirle que tenga en cuenta tus impuestos antes del 31/12.`);

    // El plan de pensiones: reduce la base general (no la del ahorro); el ahorro depende del tramo de cada uno.
    const evPlan = [norma(NORMA_PLAN_PENSIONES), norma(NORMA_ESCALA_ESTATAL)];
    datos.planDePensiones = {
      hastaElDia: finDeAnio,
      limite: r.eur('plan.limite', 'Lo máximo que reduce un plan de pensiones individual en un año', LIMITE_PLAN_PENSIONES, [norma(NORMA_PLAN_PENSIONES)]),
      topeSobreElTrabajo: r.pct('plan.tope', 'Tope sobre lo que se gana trabajando (rendimientos netos del trabajo y de actividades)', '0.3', [norma(NORMA_PLAN_PENSIONES)]),
      ahorroEstatalSegunTramo: ahorroEstatalPlan().map((t, i) => ({
        desde: r.eur(`plan.tramo${i}.desde`, 'Base general desde', t.desde, [norma(NORMA_ESCALA_ESTATAL)]),
        ...(t.hasta === null ? {} : { hasta: r.eur(`plan.tramo${i}.hasta`, 'Base general hasta', t.hasta, [norma(NORMA_ESCALA_ESTATAL)]) }),
        tipoEstatal: r.pct(`plan.tramo${i}.tipo`, 'Tipo estatal del tramo', t.tipo, [norma(NORMA_ESCALA_ESTATAL)]),
        ahorro: r.eur(`plan.tramo${i}.ahorro`, 'Lo que ahorran 1.500 € en la parte estatal, en ese tramo', t.ahorro, evPlan, 'aportación × tipo estatal del tramo'),
      })),
      aTenerEnCuenta: [
        'A esto se suma la parte de tu comunidad autónoma, que tiene su propia escala.',
        'Como mucho, el 30 % de lo que ganas trabajando; y hay que hacerlo antes del 31/12 para que cuente este año.',
        `No es un ahorro para siempre: lo que cobres del plan al jubilarte tributará como sueldo (${NORMA_RESCATE}).`,
      ],
    };
    avisos.push(
      'Hedge no sabe lo que ganas trabajando ni en qué comunidad vives: el ahorro del plan de pensiones depende de tu tramo.',
      'Valores al precio de la última operación de cada producto, no a la cotización de hoy.',
      'Hedge no recomienda vender ni aportar: dice qué pasaría con tus impuestos. La decisión es tuya.',
    );
    if (!ctx.ficha.perdidasAnteriores) avisos.push('El banco no ha pasado si te quedan pérdidas de años anteriores (están en tu última declaración).');
    if (d.sinMovimientos.length) avisos.push(`De ${d.sinMovimientos.map((k) => k.nombre).join(', ')} no hay movimientos: no entran en este cálculo.`);
    return { datos, cifras: r.cifras, avisos: [...new Set(avisos)] };
  },
});
