import Decimal from 'decimal.js';
import { z } from 'zod';
import {
  CERO, D, diaAnterior, diasDelTrimestre, diasEntre, evolucion as evolucionMotor, fechasDeCierre, periodo as periodoMotor, flujosCliente, NORMA_COMPENSACION, NORMA_FIFO, NORMA_GASTOS, NORMA_RENDIMIENTOS, NORMA_TRAMOS, NORMA_TRASPASO, normaRecompra,
  r2, rentabilidadTiempo, resumenFiscal, TIPO_RETENCION, TIPOS_MOVIMIENTO, tasaDelPeriodo, tirAnual,
} from '../motor';
import { cargarCartera, fechaEs } from './cartera';
import { excel, norma, pdf, Registro } from './cifras';
import { claseDeGrupo } from './comite';
import { CLASES, type ContextoResuelto, definir, ErrorHerramienta, type Evidencia } from './tipos';

const TODOS = ['asesorada', 'no_asesorada', 'discrecional'] as const;
const cartera = z.string().describe('Id de la cartera (ver resumen_cartera). Si el cliente solo tiene una, se puede omitir.');

/** «Traspaso salida» → «traspaso_salida»: una referencia sin espacios ni tildes, que el modelo pueda citar ({…}). */
const idDeTipo = (tipo: string) => tipo.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** Aviso que acompaña a cualquier cartera cuyo tipo de servicio es un supuesto. */
export const avisoServicio = (ctx: ContextoResuelto) =>
  ctx.cartera?.servicioSupuesto ? [`El banco no indica el tipo de servicio de la ${ctx.cartera.nombre}: se trata como ${ctx.cartera.servicio.replace('_', ' ')} (supuesto).`] : [];

export const resumenCartera = definir({
  nombre: 'resumen_cartera',
  descripcion:
    'Valor, aportado neto, resultado (en euros y sobre lo aportado), liquidez, reparto por clase de activo y fecha de los datos. Sin cartera, devuelve todas las carteras del cliente con su tipo de servicio. Úsala primero.',
  entrada: z.object({ cartera: cartera.optional() }),
  servicios: [...TODOS],
  porCartera: 'opcional',
  async ejecutar(_e, ctx) {
    const carteras = ctx.cartera ? [ctx.cartera] : ctx.ficha.carteras;
    const r = new Registro('resumen');
    const avisos: string[] = [];
    let total = CERO;
    const evTotal: Evidencia[] = [];
    const filas = [];
    for (const k of carteras) {
      const sub = { ...ctx, cartera: k };
      const movs = await ctx.datos.movimientos(k.id);
      if (movs) {
        const c = await cargarCartera(sub);
        const v = c.val;
        const fila = {
          id: k.id, nombre: k.nombre, servicio: k.servicio, servicioSupuesto: k.servicioSupuesto,
          fechaDatos: c.st.fechaUltimoMovimiento,
          valor: r.eur(`${k.id}.valor`, `Valor de la ${k.nombre}`, v.total, [c.todas], 'posiciones al último precio + efectivo'),
          aportadoNeto: r.eur(`${k.id}.aportado`, 'Aportado neto (ingresos − retiradas)', v.aportadoNeto, [c.aportaciones]),
          resultado: r.eur(`${k.id}.resultado`, 'Resultado (valor − aportado neto)', v.ganancia, [c.todas]),
          efectivo: r.eur(`${k.id}.efectivo`, 'Efectivo', v.efectivo, [c.todas]),
          invertido: r.eur(`${k.id}.invertido`, 'Invertido en productos', v.invertido, [c.todas]),
          porClase: Object.fromEntries(CLASES.map((cl) => [cl, r.pct(`${k.id}.peso.${cl}`, `Peso en ${cl.replace('_', ' ')}`, v.porClase[cl], [c.todas])])),
          importePorClase: Object.fromEntries(CLASES.map((cl) => [cl, r.eur(`${k.id}.importe.${cl}`, `Importe en ${cl.replace('_', ' ')}`, v.importePorClase[cl], [c.todas], cl === 'liquidez' ? 'efectivo' : 'suma de sus posiciones al último precio')])),
          // Lo que un asistente calculaba por su cuenta (resultado ÷ aportado): ahora lo da el motor, con su fuente.
          ...(v.aportadoNeto.gt(0) ? { sobreAportado: r.pct(`${k.id}.sobre_aportado`, 'Resultado sobre lo aportado neto', v.ganancia.div(v.aportadoNeto), [c.todas], 'resultado ÷ aportado neto (no tiene en cuenta cuándo se aportó)') } : {}),
          posiciones: v.posiciones.length,
          fuente: 'extracto de movimientos',
        };
        filas.push(fila);
        total = total.add(v.total);
        evTotal.push(c.todas);
        avisos.push(c.avisoPrecios);
      } else {
        const vals = await ctx.datos.valoraciones(k.id);
        const u = vals.at(-1);
        if (!u) {
          filas.push({ id: k.id, nombre: k.nombre, servicio: k.servicio, servicioSupuesto: k.servicioSupuesto, sinDatos: true });
          continue;
        }
        const ev = [pdf(u.fichero, u.pagina)];
        // Por clase de activo, si cada posición se sabe de qué clase es: por el grupo en que la pone el banco o por su ISIN.
        const porClase = await clasesDeInforme(u, ctx);
        if (porClase) avisos.push(`La clase de cada producto de la ${k.nombre} sale del grupo en que lo pone el banco en su informe (o de su ISIN, si Hedge lo conoce).`);
        filas.push({
          id: k.id, nombre: k.nombre, servicio: k.servicio, servicioSupuesto: k.servicioSupuesto, fechaDatos: u.fecha,
          valor: r.eur(`${k.id}.valor`, `Valor de la ${k.nombre}`, u.valor, ev),
          ...(porClase ? {
            importePorClase: Object.fromEntries(CLASES.map((cl) => [cl, r.eur(`${k.id}.importe.${cl}`, `Importe en ${cl.replace('_', ' ')}`, porClase.importe[cl], porClase.ev, 'suma de sus posiciones en el informe, por el grupo en que las pone el banco')])),
            porClase: Object.fromEntries(CLASES.map((cl) => [cl, r.pct(`${k.id}.peso.${cl}`, `Peso en ${cl.replace('_', ' ')}`, porClase.importe[cl].div(D(u.valor)), porClase.ev, 'suma de la clase ÷ total del informe')])),
          } : {}),
          ...(u.rentAnioPct ? { rentabilidadAnioPct: r.pctDirecto(`${k.id}.rent_anio`, 'Rentabilidad del año según el informe', u.rentAnioPct, ev) } : {}),
          fuente: 'informe de cartera del banco (sin detalle de movimientos)',
        });
        total = total.add(D(u.valor));
        evTotal.push(...ev);
      }
      if (k.servicioSupuesto) avisos.push(`El banco no indica el tipo de servicio de la ${k.nombre}: se trata como ${k.servicio.replace('_', ' ')} (supuesto).`);
    }
    const datos: Record<string, unknown> = { perfil: ctx.ficha.perfil, ...(ctx.ficha.perfilEscala ? { perfilEscala: ctx.ficha.perfilEscala } : {}), carteras: filas };
    if (carteras.length > 1) {
      datos.valorTotal = r.eur('total', 'Valor de todas las carteras', total, evTotal, 'suma de las carteras');
      const fechas = new Set(filas.map((f) => ('fechaDatos' in f ? f.fechaDatos : null)).filter(Boolean));
      if (fechas.size > 1) avisos.push('Las carteras tienen datos de fechas distintas: el total suma valores de días diferentes.');
    }
    return { datos, cifras: r.cifras, avisos: [...new Set(avisos)] };
  },
});

export const posiciones = definir({
  nombre: 'posiciones',
  descripcion: 'Productos que tiene la cartera: participaciones, coste FIFO, valor, plusvalía latente, peso y lotes con su fecha de compra (antigüedad).',
  entrada: z.object({ cartera: cartera.optional(), isin: z.string().optional().describe('Solo este producto') }),
  servicios: [...TODOS],
  porCartera: 'obligatoria',
  async ejecutar(e, ctx) {
    if (!(await ctx.datos.movimientos(ctx.cartera!.id))) return posicionesDeInforme(e, ctx);
    const c = await cargarCartera(ctx);
    const r = new Registro('posiciones');
    const lista = c.val.posiciones.filter((p) => !e.isin || p.isin === e.isin);
    if (e.isin && !lista.length) throw new ErrorHerramienta('no_encontrada', `La cartera no tiene posición en ${e.isin}.`);
    const avisos = [c.avisoPrecios, ...avisoServicio(ctx)];
    const datos = lista.map((p) => {
      const ev = c.evidenciaPosicion(p.isin);
      const ficha = c.productos[p.isin]!;
      if (ficha.clasificacion_supuesta) avisos.push(`${p.nombre}: su clase y si cotiza se han deducido del nombre (supuesto).`);
      return {
        isin: p.isin, nombre: p.nombre, clase: p.clase, tipo: ficha.tipo, cotiza: ficha.cotiza,
        traspasable: ficha.tipo === 'fondo',
        participaciones: r.participaciones(`${p.isin}.part`, `Participaciones de ${p.nombre}`, p.unidades, ev),
        precio: p.precio.toString(), fechaPrecio: p.fechaPrecio,
        valor: r.eur(`${p.isin}.valor`, `Valor de ${p.nombre}`, p.valor, ev, 'participaciones × último precio'),
        coste: r.eur(`${p.isin}.coste`, `Coste FIFO de ${p.nombre}`, p.coste, [...ev, norma(NORMA_FIFO)]),
        latente: r.eur(`${p.isin}.latente`, `Plusvalía latente de ${p.nombre}`, p.latente, [...ev, norma(NORMA_FIFO)], 'valor − coste'),
        peso: r.pct(`${p.isin}.peso`, `Peso de ${p.nombre}`, p.peso, [c.todas]),
        // Rentabilidad sobre lo invertido que sigue en la cartera (coste FIFO), sin tener en cuenta el tiempo: la de la cartera entera, con TIR, la da `rentabilidad`.
        rentabilidad: p.coste.gt(0)
          ? r.pct(`${p.isin}.rentabilidad`, `Rentabilidad de ${p.nombre} sobre lo invertido`, p.latente.div(p.coste), [...ev, norma(NORMA_FIFO)], 'plusvalía latente ÷ coste FIFO')
          : null,
        lotes: (c.st.lotes.get(p.isin) ?? []).filter((l) => l.unidades.gt('1e-9')).map((l) => ({
          fechaAdquisicion: l.fechaAdquisicion,
          participaciones: l.unidades.toDecimalPlaces(6).toString(),
          coste: r.eur(`${p.isin}.lote.${l.fila}.${l.fechaAdquisicion}.coste`, `Coste del lote de ${p.nombre} del ${fechaEs(l.fechaAdquisicion)}`, l.coste, [excel(c.fichero, l.filasOrigen), norma(NORMA_FIFO)]),
          filas: l.filasOrigen,
          ...(l.perdidaPendiente.isZero() ? {} : { perdidaPendiente: l.perdidaPendiente.toDecimalPlaces(2).toFixed(2) }),
        })),
      };
    });
    return { datos: { fechaDatos: c.st.fechaUltimoMovimiento, posiciones: datos }, cifras: r.cifras, avisos: [...new Set(avisos)] };
  },
});

/** La clase de cada posición de un informe: por su grupo o por su ISIN. Si alguna no se sabe, null (no se reparte a medias). */
async function claseDePosicion(p: { grupo: string | null; isin?: string }, ctx: ContextoResuelto) {
  const porGrupo = claseDeGrupo(p.grupo);
  if (porGrupo) return porGrupo;
  return p.isin ? ((await ctx.datos.productos())[p.isin]?.clase ?? null) : null;
}

async function clasesDeInforme(u: { valor: string; fichero: string; posiciones?: { grupo: string | null; isin?: string; valor: string; pagina: number }[] }, ctx: ContextoResuelto) {
  if (!u.posiciones?.length) return null;
  const importe = Object.fromEntries(CLASES.map((c) => [c, CERO])) as Record<(typeof CLASES)[number], Decimal>;
  const paginas = new Set<number>();
  for (const p of u.posiciones) {
    const c = await claseDePosicion(p, ctx);
    if (!c) return null;
    importe[c] = importe[c].add(D(p.valor));
    paginas.add(p.pagina);
  }
  return { importe, ev: [...paginas].map((pg) => pdf(u.fichero, pg)) };
}

/** Cartera sin extracto de movimientos: las posiciones tal como las da el informe del banco (ya cuadradas con su total). */
async function posicionesDeInforme(e: { isin?: string }, ctx: ContextoResuelto) {
  const k = ctx.cartera!;
  const u = (await ctx.datos.valoraciones(k.id)).at(-1);
  if (!u?.posiciones?.length) {
    throw new ErrorHerramienta('no_encontrada', `De la ${k.nombre} solo hay la valoración del informe, sin el detalle de posiciones ni movimientos. Usa resumen_cartera.`);
  }
  if (e.isin && !u.posiciones.some((p) => p.isin)) throw new ErrorHerramienta('no_encontrada', `El informe de la ${k.nombre} no trae ISIN: pide las posiciones sin filtrar.`);
  if (e.isin && !u.posiciones.some((p) => p.isin === e.isin)) throw new ErrorHerramienta('no_encontrada', `En el informe de la ${k.nombre} no hay ningún producto con el ISIN ${e.isin}.`);
  const r = new Registro('posiciones');
  const avisos = [
    `Posiciones según el informe del banco a ${fechaEs(u.fecha)}: sin coste ni plusvalía latente, porque el informe no trae movimientos.`,
    ...avisoServicio(ctx),
  ];
  const clases = await Promise.all(u.posiciones.map((p) => claseDePosicion(p, ctx)));
  const datos = u.posiciones.flatMap((p, i) => {
    if (e.isin && p.isin !== e.isin) return [];
    const ev = [pdf(u.fichero, p.pagina)];
    if (p.nombreSupuesto) avisos.push(`El nombre «${p.producto}» no estaba en su línea del PDF (p. ${p.pagina}): se ha tomado del texto de la página (supuesto).`);
    return [{
      producto: p.producto, grupo: p.grupo, fechaValor: p.fecha, divisa: p.divisa,
      ...(p.isin ? { isin: p.isin } : {}), ...(clases[i] ? { clase: clases[i] } : {}),
      valor: r.eur(`${k.id}.${i}.valor`, `Valor de ${p.producto}`, p.valor, ev),
      peso: r.pctDirecto(`${k.id}.${i}.peso`, `Peso de ${p.producto} en la ${k.nombre}`, p.pesoPct, ev),
      ...(p.rentAnioPct ? { rentabilidadAnioPct: r.pctDirecto(`${k.id}.${i}.rent_anio`, `Rentabilidad del año de ${p.producto} según el informe`, p.rentAnioPct, ev) } : {}),
    }];
  });
  const total = r.eur(`${k.id}.valor`, `Valor de la ${k.nombre}`, u.valor, [pdf(u.fichero, u.pagina)], 'total del informe; las posiciones suman lo mismo');
  // El informe agrupa por tipo de producto (cuentas, depósitos, fondos…), no por clase de activo: se suman sus grupos tal cual.
  const grupos = new Map<string, { valor: Decimal; paginas: Set<number> }>();
  for (const p of u.posiciones) {
    const g = grupos.get(p.grupo ?? 'Sin grupo') ?? { valor: CERO, paginas: new Set<number>() };
    g.valor = g.valor.add(D(p.valor));
    g.paginas.add(p.pagina);
    grupos.set(p.grupo ?? 'Sin grupo', g);
  }
  const porGrupo = [...grupos].map(([grupo, g], i) => ({
    grupo,
    valor: r.eur(`${k.id}.grupo.${i}.valor`, `${grupo} en la ${k.nombre}`, g.valor, [...g.paginas].map((pg) => pdf(u.fichero, pg)), 'suma de sus posiciones en el informe'),
    peso: r.pct(`${k.id}.grupo.${i}.peso`, `Peso de ${grupo} en la ${k.nombre}`, g.valor.div(D(u.valor)), [pdf(u.fichero, u.pagina)], 'suma del grupo ÷ total del informe'),
  }));
  return { datos: { fechaDatos: u.fecha, fuente: 'informe de cartera del banco', valorTotal: total, porGrupo, posiciones: datos }, cifras: r.cifras, avisos: [...new Set(avisos)] };
}

export const movimientos = definir({
  nombre: 'movimientos',
  descripcion: 'Movimientos del extracto filtrados por fechas, tipo o producto, con sus totales. Para preguntas como "¿cuánto he aportado este año?".',
  entrada: z.object({
    cartera: cartera.optional(),
    desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('AAAA-MM-DD, incluida'),
    hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('AAAA-MM-DD, incluida'),
    tipo: z.enum(TIPOS_MOVIMIENTO as [string, ...string[]]).optional(),
    isin: z.string().optional(),
  }),
  servicios: [...TODOS],
  porCartera: 'obligatoria',
  async ejecutar(e, ctx) {
    const c = await cargarCartera(ctx);
    const r = new Registro('movimientos');
    const sel = c.movs.filter((m) => (!e.desde || m.fecha >= e.desde) && (!e.hasta || m.fecha <= e.hasta) && (!e.tipo || m.tipo === e.tipo) && (!e.isin || m.isin === e.isin));
    const MAX = 60;
    // Cada movimiento que se enseña, con su fila: así «14/12: traspaso de 2.000,00 €» cita esa fila y no el total.
    for (const m of sel.slice(0, MAX)) r.eur(`fila.${m.fila}`, `${m.tipo} del ${m.fecha.split('-').reverse().join('/')}${m.producto ? ` (${m.producto})` : ''}`, D(m.importe).abs(), [excel(c.fichero, [m.fila])]);
    const porTipo = new Map<string, { n: number; importe: Decimal; filas: number[] }>();
    for (const m of sel) {
      const t = porTipo.get(m.tipo) ?? { n: 0, importe: CERO, filas: [] };
      t.n++;
      t.importe = t.importe.add(D(m.importe));
      t.filas.push(m.fila);
      porTipo.set(m.tipo, t);
    }
    const totales = Object.fromEntries(
      [...porTipo].map(([tipo, t]) => [tipo, { numero: t.n, importe: r.eur(`total.${idDeTipo(tipo)}`, `Total de ${tipo.toLowerCase()} en el periodo`, t.importe, [excel(c.fichero, t.filas)]) }]),
    );
    return {
      datos: {
        filtro: e, numero: sel.length, totales,
        movimientos: sel.slice(0, MAX).map((m) => ({ fila: m.fila, fecha: m.fecha, tipo: m.tipo, isin: m.isin, producto: m.producto, participaciones: m.participaciones, precio: m.precio, importe: m.importe, comision: m.comision, retencion: m.retencion })),
        ...(sel.length > MAX ? { truncado: `Se muestran ${MAX} de ${sel.length}; afina el filtro.` } : {}),
      },
      cifras: r.cifras,
      avisos: avisoServicio(ctx),
    };
  },
});

export const rentabilidad = definir({
  nombre: 'rentabilidad',
  descripcion:
    'Rentabilidad del cliente: la de su dinero (TIR, ponderada por dinero: cuenta cuándo aportó y retiró) y la de sus productos (TWR, ponderada por tiempo: no depende de cuándo entró el dinero; es la que se compara con un fondo, un índice o el modelo), anuales y del periodo, por año, y el momento: en euros, lo que le dio o le quitó aportar cuando aportó (lo que tiene menos lo que tendría si cada euro, con sus fechas, hubiera rendido lo de sus productos). También el resultado sobre lo aportado. Si la cartera solo tiene informe, da la rentabilidad del año que publica el banco.',
  entrada: z.object({ cartera: cartera.optional() }),
  servicios: [...TODOS],
  porCartera: 'obligatoria',
  async ejecutar(_e, ctx) {
    const r = new Registro('rentabilidad');
    const movs = await ctx.datos.movimientos(ctx.cartera!.id);
    if (!movs) {
      const u = (await ctx.datos.valoraciones(ctx.cartera!.id)).at(-1);
      if (!u?.rentAnioPct) throw new ErrorHerramienta('no_encontrada', 'No hay datos de rentabilidad de esta cartera.');
      return {
        datos: { fuente: 'informe del banco', fecha: u.fecha, rentabilidadAnioPct: r.pctDirecto('anio', 'Rentabilidad del año según el informe', u.rentAnioPct, [pdf(u.fichero, u.pagina)]) },
        cifras: r.cifras,
        avisos: ['Es la cifra que publica el banco; Hedge no tiene los movimientos de esta cartera para recalcularla.', ...avisoServicio(ctx)],
      };
    }
    const c = await cargarCartera(ctx);
    const flujos = flujosCliente(c.movs, c.st, c.val.total);
    const tir = tirAnual(flujos);
    const desde = flujos[0]!.fecha;
    const hasta = c.st.fechaUltimoMovimiento;
    const ev = [c.todas];
    const datos: Record<string, unknown> = {
      desde, hasta, dias: r.dias('dias', 'Días desde la primera aportación', diasEntre(desde, hasta), [c.aportaciones]),
      resultado: r.eur('resultado', 'Resultado (valor − aportado neto)', c.val.ganancia, ev),
      ...(c.val.aportadoNeto.gt(0) ? { sobreAportado: r.pct('sobre_aportado', 'Resultado sobre lo aportado neto', c.val.ganancia.div(c.val.aportadoNeto), ev, 'resultado ÷ aportado neto (no tiene en cuenta cuándo se aportó)') } : {}),
    };
    if (tir) {
      datos.tirAnual = r.pct('tir_anual', 'TIR anualizada', tir, ev, 'TIR de los ingresos, retiradas y el valor final (como XIRR de Excel)');
      datos.tirPeriodo = r.pct('tir_periodo', 'TIR del periodo (sin anualizar)', tasaDelPeriodo(tir, desde, hasta), ev);
    }
    const t = rentabilidadTiempo(c.movs, c.productos);
    if (t) {
      const tramos = 'encadena lo que rindió la cartera entre cada aportación o retirada y la siguiente (TWR)';
      datos.productos = {
        periodo: r.pct('twr_periodo', 'Rentabilidad de sus productos en el periodo (TWR, sin anualizar)', t.twr, ev, tramos),
        anual: r.pct('twr_anual', 'Rentabilidad de sus productos, anualizada (TWR)', t.twrAnual, ev, `${tramos}, pasada a un año`),
        ...(t.porAnio.length > 1 ? { porAnio: t.porAnio.map((a) => ({ anio: a.anio, desde: a.desde, hasta: a.hasta, rentabilidad: r.pct(`twr.${a.anio}`, `Rentabilidad de sus productos en ${a.anio} (TWR)`, a.twr, ev, tramos) })) } : {}),
      };
      datos.momento = {
        euros: r.eur('momento', 'Lo que le dio (o quitó) el momento de aportar y retirar', t.momento, [c.todas, c.aportaciones], 'valor final − lo que tendría si cada aportación y retirada, en su fecha, hubiera rendido la TWR anual'),
        conLaDeSusProductos: r.eur('con_sus_productos', 'Lo que tendría si cada euro, en sus fechas, hubiera rendido lo de sus productos', t.conLaDeSusProductos, [c.aportaciones], 'cada aportación y retirada crecida a la TWR anual hasta el último día'),
        valorFinal: r.eur('valor_final', 'Valor de la cartera el último día', t.valorFinal, ev),
      };
    }
    return {
      datos, cifras: r.cifras,
      avisos: [
        c.avisoPrecios,
        ...(t ? ['La de sus productos (TWR) encadena tramos entre aportaciones; entre una operación y otra se usa el precio de la última, así que el reparto entre tramos es aproximado. El momento dice lo que pasó, no qué hacer: nadie sabe de antemano cuándo es buen momento.'] : []),
        ...(diasEntre(desde, hasta) < 365 ? ['El periodo es menor de un año: la TIR anualizada extrapola y conviene leer la del periodo.'] : []),
        ...avisoServicio(ctx),
      ],
    };
  },
});

/** Valor y aportado a fin de cada mes: para ver cómo ha ido, en una línea. */
export const evolucion = definir({
  nombre: 'evolucion',
  descripcion:
    'Cómo ha ido la cartera: valor y aportado neto a fin de cada mes desde la primera aportación, y el último día con datos. Para un gráfico o para «¿cómo he ido?». El extracto solo trae precios de operaciones: entre una y otra, el valor no se mueve.',
  entrada: z.object({ cartera: cartera.optional() }),
  servicios: [...TODOS],
  porCartera: 'obligatoria',
  async ejecutar(_e, ctx) {
    if (!(await ctx.datos.movimientos(ctx.cartera!.id))) {
      throw new ErrorHerramienta('no_encontrada', `De la ${ctx.cartera!.nombre} solo hay la foto del informe del banco: sin movimientos no se puede ver cómo ha ido.`);
    }
    const c = await cargarCartera(ctx);
    const desde = [...c.movs].sort((a, b) => (a.fecha < b.fecha ? -1 : 1))[0]!.fecha;
    const r = new Registro('evolucion');
    const puntos = evolucionMotor(c.movs, c.productos, fechasDeCierre(desde, c.st.fechaUltimoMovimiento)).map((p) => {
      const ev = [excel(c.fichero, p.filas)];
      return {
        fecha: p.fecha,
        valor: r.eur(`${p.fecha}.valor`, `Valor de la cartera el ${fechaEs(p.fecha)}`, p.valor, ev, 'movimientos hasta ese día, al último precio conocido entonces'),
        aportado: r.eur(`${p.fecha}.aportado`, `Aportado neto hasta el ${fechaEs(p.fecha)}`, p.aportado, ev, 'ingresos − retiradas hasta ese día'),
      };
    });
    return {
      datos: { desde, hasta: c.st.fechaUltimoMovimiento, puntos },
      cifras: r.cifras,
      avisos: ['Cada punto usa el último precio conocido hasta ese día, que es el de la última operación de cada producto: no es la cotización diaria.', ...avisoServicio(ctx)],
    };
  },
});

/** «2026-10-30» → «2026-T4». */
export const trimestreDe = (iso: string) => `${iso.slice(0, 4)}-T${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}`;
/** «2026-T4» → «4.º trimestre de 2026». */
export const nombreTrimestre = (t: string) => `${t.slice(-1)}.º trimestre de ${t.slice(0, 4)}`;

/** Cómo le ha ido a la cartera en un trimestre o entre dos fechas: para «¿cómo me ha ido este trimestre?» y el informe. */
export const periodo = definir({
  nombre: 'periodo',
  descripcion:
    'Cómo ha ido la cartera en un periodo (un trimestre o entre dos fechas): valor al principio y al final, lo aportado o retirado dentro, el resultado (lo que ganó o perdió, sin contar lo aportado), la rentabilidad del periodo de su dinero (TIR) y de sus productos (TWR) y, si aportó, lo que le dio o quitó el momento. Por defecto, el trimestre de los últimos datos.',
  entrada: z.object({
    cartera: cartera.optional(),
    trimestre: z.string().regex(/^\d{4}-T[1-4]$/).optional().describe('AAAA-T1 … AAAA-T4'),
    desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('AAAA-MM-DD, incluida (en lugar del trimestre)'),
    hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('AAAA-MM-DD, incluida'),
  }),
  servicios: [...TODOS],
  porCartera: 'obligatoria',
  async ejecutar(e, ctx) {
    if (!(await ctx.datos.movimientos(ctx.cartera!.id))) {
      throw new ErrorHerramienta('no_encontrada', `De la ${ctx.cartera!.nombre} solo hay la foto del informe del banco: sin movimientos no se puede calcular un periodo.`);
    }
    const c = await cargarCartera(ctx);
    const t = e.trimestre ?? (e.desde || e.hasta ? null : trimestreDe(c.st.fechaUltimoMovimiento));
    const dias = t ? diasDelTrimestre(Number(t.slice(0, 4)), Number(t.slice(-1)) as 1 | 2 | 3 | 4) : null;
    const primero = [...c.movs].sort((a, b) => (a.fecha < b.fecha ? -1 : 1))[0]!.fecha;
    const desde = dias?.desde ?? e.desde ?? primero;
    const hasta = dias?.hasta ?? e.hasta ?? c.st.fechaUltimoMovimiento;
    let p;
    try {
      p = periodoMotor(c.movs, c.productos, desde, hasta);
    } catch (err) {
      throw new ErrorHerramienta('no_encontrada', err instanceof Error ? err.message : String(err));
    }
    const r = new Registro('periodo');
    const evIni = p.filasInicio.length ? [excel(c.fichero, p.filasInicio)] : [];
    const evFin = [excel(c.fichero, p.filasFinal)];
    const evPer = p.filasPeriodo.length ? [excel(c.fichero, p.filasPeriodo)] : evFin;
    const datos: Record<string, unknown> = {
      ...(t ? { trimestre: t, nombre: nombreTrimestre(t) } : {}),
      desde: p.desde, hasta: p.hasta, incompleto: p.incompleto,
      valorInicial: r.eur('inicial', `Valor el ${fechaEs(diaAnterior(p.desde))}`, p.inicial, evIni.length ? evIni : evFin, 'movimientos hasta ese día, al último precio conocido entonces'),
      valorFinal: r.eur('final', `Valor el ${fechaEs(p.hasta)}`, p.final, evFin, 'movimientos hasta ese día, al último precio conocido entonces'),
      aportado: r.eur('aportado', 'Aportado neto en el periodo (lo que entró menos lo que salió)', p.aportado, evPer),
      resultado: r.eur('resultado', 'Resultado del periodo (lo que ganó o perdió la cartera)', p.resultado, [...evIni, ...evFin], 'valor final − valor inicial − aportado en el periodo'),
      movimientos: p.filasPeriodo.length,
    };
    if (p.tasa) datos.rentabilidad = r.pct('tir_periodo', 'Rentabilidad del periodo (TIR, sin anualizar)', p.tasa, [...evIni, ...evFin], 'TIR del valor inicial, las aportaciones y retiradas del periodo y el valor final');
    const tw = rentabilidadTiempo(c.movs, c.productos, { desde: p.desde, hasta: p.hasta });
    if (tw) {
      datos.productos = r.pct('twr_periodo', 'Rentabilidad de sus productos en el periodo (TWR)', tw.twr, [...evIni, ...evFin], 'encadena lo que rindió la cartera entre cada aportación o retirada y la siguiente');
      if (p.aportado.abs().gt(0)) datos.momento = r.eur('momento', 'Lo que le dio (o quitó) el momento de aportar en el periodo', tw.momento, [...evIni, ...evFin], 'valor final − lo que tendría si cada aportación, en su fecha, hubiera rendido lo de sus productos');
    }
    const avisos = [
      'Cada valor usa el último precio conocido hasta ese día, que es el de la última operación de cada producto: no es la cotización del día.',
      ...(p.incompleto ? [`El periodo aún no ha terminado en los datos: llega hasta el ${fechaEs(p.hasta)}, el último día del extracto.`] : []),
      ...avisoServicio(ctx),
    ];
    return { datos, cifras: r.cifras, avisos };
  },
});

export const fiscalidad = definir({
  nombre: 'fiscalidad',
  descripcion:
    'Ganancias y pérdidas realizadas de un año: ventas con sus lotes FIFO, regla de recompra, traspasos (no tributan), dividendos, cupones e intereses, comisiones deducibles, retenciones reales frente a las esperadas y cuota estimada del ahorro de esta cartera.',
  entrada: z.object({ cartera: cartera.optional(), anio: z.number().int().min(2000).max(2100).optional().describe('Por defecto, el año de los últimos datos') }),
  servicios: [...TODOS],
  porCartera: 'obligatoria',
  control: 'fiscalidad',
  async ejecutar(e, ctx) {
    const c = await cargarCartera(ctx);
    const anio = e.anio ?? Number(c.st.fechaUltimoMovimiento.slice(0, 4));
    const rf = resumenFiscal(c.st, anio);
    const r = new Registro('fiscalidad');
    const avisos: string[] = [];
    const ventas = rf.ventas.map((v) => {
      const p = c.productos[v.isin]!;
      const ev = [excel(c.fichero, v.fuente.filas), norma(v.fuente.norma ?? NORMA_FIFO)];
      const esperada = p.tipo === 'fondo' && v.resultado.gt(0) ? v.resultado.mul(TIPO_RETENCION) : CERO;
      const id = `venta.${v.fila}`;
      const fila: Record<string, unknown> = {
        fila: v.fila, fecha: v.fecha, isin: v.isin, producto: p.nombre, tipo: p.tipo,
        resultado: r.eur(`${id}.resultado`, `Resultado de la venta de ${p.nombre} (${fechaEs(v.fecha)})`, v.resultado, ev, 'valor de transmisión − coste FIFO'),
        computable: r.eur(`${id}.computable`, 'Parte que cuenta este año', v.computable, ev),
        retencion: r.eur(`${id}.retencion`, 'Retención practicada', v.retencion, [excel(c.fichero, [v.fila])]),
      };
      if (!v.noComputable.isZero()) {
        fila.noComputable = r.eur(`${id}.no_computable`, 'Pérdida diferida por la regla de recompra', v.noComputable.neg(), [...ev, norma(normaRecompra(p.cotiza))]);
        avisos.push(`La pérdida de ${p.nombre} del ${fechaEs(v.fecha)} no se puede compensar todavía: hay compras del mismo producto dentro del plazo de la regla de recompra, ${normaRecompra(p.cotiza)}. Se podrá usar cuando se vendan esas participaciones.`);
      }
      if (!r2eq(esperada, v.retencion)) {
        fila.retencionEsperada = r.eur(`${id}.retencion_esperada`, 'Retención esperada (19 % de la ganancia en fondos)', esperada, [...ev, norma('RIRPF art. 90')]);
        avisos.push(`La retención de la venta del ${fechaEs(v.fecha)} (fila ${v.fila}) no coincide con el 19 % de la ganancia FIFO: conviene revisarla con el gestor.`);
      }
      if (p.tipo !== 'fondo' && v.resultado.gt(0)) avisos.push(`${p.nombre} es un ${p.tipo.toUpperCase()}: su ganancia no lleva retención y se declara en la renta de ${anio}.`);
      return fila;
    });
    const traspasos = c.st.traspasos.filter((t) => t.fecha.startsWith(`${anio}-`)).map((t) => ({
      fecha: t.fecha, origen: c.productos[t.isinOrigen]?.nombre ?? t.isinOrigen, destino: c.productos[t.isinDestino]?.nombre ?? t.isinDestino,
      valor: r.eur(`traspaso.${t.filaSalida}.valor`, 'Importe traspasado', t.valor, [excel(c.fichero, [t.filaSalida, t.filaEntrada])]),
      gananciaAplazada: r.eur(`traspaso.${t.filaSalida}.aplazada`, 'Ganancia o pérdida aplazada (no tributa)', t.gananciaAplazada, [excel(c.fichero, [t.filaSalida, t.filaEntrada]), norma(NORMA_TRASPASO)]),
    }));
    const rendimientos = rf.rendimientos.map((x) => {
      const nombre = x.isin ? (c.productos[x.isin]?.nombre ?? x.isin) : (c.movs.find((m) => m.fila === x.fila)?.producto ?? x.tipo);
      const ev = [excel(c.fichero, [x.fila]), norma(NORMA_RENDIMIENTOS)];
      const id = `rendimiento.${x.fila}`;
      const esperada = r2(x.bruto.mul(TIPO_RETENCION));
      if (!r2eq(esperada, x.retencion)) avisos.push(`La retención del ${x.tipo.toLowerCase()} del ${fechaEs(x.fecha)} (fila ${x.fila}) no es el 19 %: si es extranjero, parte puede recuperarse como deducción por doble imposición.`);
      return {
        fila: x.fila, fecha: x.fecha, tipo: x.tipo, producto: nombre,
        bruto: r.eur(`${id}.bruto`, `${x.tipo} de ${nombre} (${fechaEs(x.fecha)}), en bruto`, x.bruto, ev),
        retencion: r.eur(`${id}.retencion`, `Retención del ${x.tipo.toLowerCase()}`, x.retencion, ev),
      };
    });
    const evRend = [excel(c.fichero, rf.filasRendimientos), norma(NORMA_RENDIMIENTOS)];
    const todas = excel(c.fichero, [...rf.ventas.flatMap((v) => v.fuente.filas), ...rf.filasRendimientos]);
    const tramos = norma(NORMA_TRAMOS);
    const hayRendimientos = rendimientos.length > 0 || !rf.gastosDeducibles.isZero();
    const datos = {
      anio, ventas, traspasos,
      saldo: r.eur('saldo', `Saldo de ganancias y pérdidas de ${anio}`, rf.saldo, [excel(c.fichero, rf.ventas.flatMap((v) => v.fuente.filas))]),
      ...(hayRendimientos ? {
        rendimientos,
        ...(rf.gastosDeducibles.isZero() ? {} : { gastosDeducibles: r.eur('gastos_deducibles', 'Comisiones de custodia y administración que se restan', rf.gastosDeducibles.neg(), [...evRend, norma(NORMA_GASTOS)]) }),
        rendimientoNeto: r.eur('rendimiento_neto', `Rendimientos del capital mobiliario de ${anio}, netos de gastos`, rf.rendimientoNeto, evRend, 'dividendos + cupones + intereses − comisiones de custodia'),
      } : {}),
      ...(rf.gastosNoDeducibles.isZero() ? {} : { gastosNoDeducibles: r.eur('gastos_no_deducibles', 'Comisiones que no se pueden restar', rf.gastosNoDeducibles, [excel(c.fichero, c.st.gastos.filter((g) => !g.deducible && g.fecha.startsWith(`${anio}-`)).map((g) => g.fila)), norma(NORMA_GASTOS)]) }),
      ...(rf.compensado.isZero() ? {} : { compensado: r.eur('compensado', 'Saldo negativo compensado con el otro bloque (máximo 25 %)', rf.compensado, [todas, norma(NORMA_COMPENSACION)]) }),
      ...(rf.negativoPendiente.isZero() ? {} : { negativoPendiente: r.eur('negativo_pendiente', 'Saldo negativo que se puede compensar en los cuatro años siguientes', rf.negativoPendiente.neg(), [todas, norma(NORMA_COMPENSACION)]) }),
      base: r.eur('base', 'Base del ahorro de esta cartera', rf.base, [todas]),
      cuota: r.eur('cuota', 'Cuota estimada del ahorro', rf.cuota, [todas, tramos], 'escala del ahorro 19-30 % sobre la base'),
      retenciones: r.eur('retenciones', 'Retenciones ya practicadas', rf.retenciones, [todas]),
      diferencial: r.eur('diferencial', rf.diferencial.gte(0) ? 'Pendiente de pagar en la renta' : 'A devolver en la renta', rf.diferencial.abs(), [todas, tramos], 'cuota − retenciones'),
      ...(rf.perdidasPendientes.isZero() ? {} : { perdidasPendientes: r.eur('pendientes', 'Pérdidas diferidas que esperan a futuras ventas', rf.perdidasPendientes.neg(), [todas]) }),
    };
    if (!ventas.length) avisos.push(`No hay ventas en ${anio}: no hay ganancias ni pérdidas realizadas en esta cartera.`);
    if (!rf.gastosNoDeducibles.isZero()) avisos.push(`Hay comisiones (gestión, asesoramiento o intereses deudores) que la ley no deja restar de los rendimientos (${NORMA_GASTOS}): ver gastosNoDeducibles.`);
    avisos.push('Estimación solo con esta cartera: la cuota real depende de las demás rentas del ahorro del cliente y de pérdidas de años anteriores.');
    return { datos, cifras: r.cifras, avisos: [...new Set([...avisos, ...avisoServicio(ctx)])] };
  },
});

const r2eq = (a: Decimal, b: Decimal) => a.toDecimalPlaces(2).sub(b.toDecimalPlaces(2)).abs().lte('0.01');

export const compararConModelo = definir({
  nombre: 'comparar_con_modelo',
  descripcion:
    'Compara el reparto por clase de activo con la cartera modelo que el comité del banco publica para el perfil del cliente: pesos, desvío en puntos y fecha del comité.',
  entrada: z.object({ cartera: cartera.optional() }),
  // En una no asesorada, compararla con la cartera modelo del perfil sería una recomendación personalizada (MiFID II).
  servicios: ['asesorada', 'discrecional'],
  porCartera: 'obligatoria',
  async ejecutar(_e, ctx) {
    const c = await cargarCartera(ctx);
    const modelo = await ctx.datos.carteraModelo(ctx.ficha.perfil);
    if (!modelo) throw new ErrorHerramienta('no_encontrada', `No hay cartera modelo para el perfil ${ctx.ficha.perfil}.`);
    const r = new Registro('modelo');
    const evM = pdf(modelo.fichero, modelo.pagina);
    const clases = CLASES.map((cl) => {
      const tu = c.val.porClase[cl].mul(100);
      const obj = D(modelo.pesos[cl]);
      return {
        clase: cl,
        cartera: r.pct(`${cl}.cartera`, `Peso actual en ${cl.replace('_', ' ')}`, c.val.porClase[cl], [c.todas]),
        modelo: r.pctDirecto(`${cl}.modelo`, `Peso de la cartera modelo en ${cl.replace('_', ' ')}`, obj, [evM]),
        desvio: r.pp(`${cl}.desvio`, `Desvío en ${cl.replace('_', ' ')}`, tu.sub(obj), [c.todas, evM], 'peso actual − peso modelo'),
        importeHastaModelo: r.eur(`${cl}.importe`, `Importe para llegar al modelo en ${cl.replace('_', ' ')}`, obj.div(100).mul(c.val.total).sub(c.val.total.mul(c.val.porClase[cl])), [c.todas, evM], '(peso modelo − peso actual) × valor total'),
      };
    });
    const mayor = [...clases].sort((a, b) => Math.abs(Number(b.desvio)) - Math.abs(Number(a.desvio)))[0]!;
    const avisos = [c.avisoPrecios, ...avisoServicio(ctx)];
    if (ctx.cartera!.servicio === 'discrecional') avisos.push('Es una cartera discrecional: las decisiones las toma el gestor dentro del mandato. Explica, no propongas cambios.');
    if (c.val.posiciones.some((p) => c.productos[p.isin]?.clasificacion_supuesta)) avisos.push('Algún producto tiene la clase de activo deducida del nombre (supuesto).');
    return {
      datos: { perfil: ctx.ficha.perfil, comite: modelo.comite, clases, mayorDesvio: mayor.clase },
      cifras: r.cifras, avisos: [...new Set(avisos)],
    };
  },
});
