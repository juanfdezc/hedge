import Decimal from 'decimal.js';
import { z } from 'zod';
import {
  CERO, D, type Estado, type Movimiento, NORMA_FIFO, type Producto, NORMA_TRAMOS, NORMA_TRASPASO, procesarMovimientos, r2, resumenFiscal,
  simularTraspaso, simularVenta, valorar,
} from '../motor';
import { cargarCartera, fechaEs } from './cartera';
import { excel, norma, pdf, Registro, supuesto } from './cifras';
import { avisoServicio } from './consulta';
import { CLASES, type ContextoResuelto, definir, ErrorHerramienta, type Evidencia } from './tipos';
import { evaluarIdoneidad } from './idoneidad';

export const esquemaOperacion = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('venta'),
    isin: z.string(),
    participaciones: z.number().positive().optional(),
    importe: z.number().positive().optional().describe('Euros a obtener, antes de impuestos'),
    todo: z.boolean().optional(),
  }),
  z.object({
    tipo: z.literal('traspaso'),
    isin: z.string().describe('Fondo de origen'),
    destino: z.string().describe('ISIN del fondo de destino'),
    participaciones: z.number().positive().optional(),
    importe: z.number().positive().optional(),
    todo: z.boolean().optional(),
  }),
  z.object({
    tipo: z.literal('aportacion'),
    importe: z.number().positive(),
    isin: z.string().optional().describe('Si se indica, se invierte en este producto; si no, queda en efectivo'),
  }),
  z.object({ tipo: z.literal('retirada'), importe: z.number().positive() }),
]);
export type OperacionSimulada = z.infer<typeof esquemaOperacion>;

const FILA_SIMULADA = 900_001;
const PARTICIPACIONES = 6;

/** Distancia a la cartera modelo: la mitad de la suma de desvíos absolutos = % de la cartera que habría que mover. */
const distancia = (porClase: Record<string, Decimal>, modelo: Record<string, number>) =>
  CLASES.reduce((s, cl) => s.add(porClase[cl]!.mul(100).sub(modelo[cl]!).abs()), CERO).div(2);

/**
 * Simula una lista de operaciones en orden. Cada operación se añade como movimiento ficticio a los del extracto
 * y se vuelve a pasar todo por el motor: FIFO, traspasos y regla de recompra son exactamente los de la cartera real.
 */
/** Una compra con el efectivo que ya hay en la cartera. No está en el esquema público: la usa `antes_de_firmar` (decisión 72). */
export type OperacionInterna = OperacionSimulada | { tipo: 'compra'; isin: string; importe: number };

export async function simular(ctx: ContextoResuelto, ops: OperacionInterna[], prefijo: string, extra: Record<string, Producto & { clasificacion_supuesta?: boolean }> = {}) {
  const c = await cargarCartera(ctx);
  const r = new Registro(prefijo);
  const avisos: string[] = [c.avisoPrecios];
  const fecha = c.st.fechaUltimoMovimiento;
  const anio = Number(fecha.slice(0, 4));
  const ficticios: Movimiento[] = [];
  let st: Estado = c.st;
  // `extra`: productos que no están en el catálogo del banco (un fondo cuya ficha ha subido el cliente).
  const productos: Record<string, Producto & { clasificacion_supuesta?: boolean }> = { ...extra, ...c.productos };
  const detalle: Record<string, unknown>[] = [];
  const evBase: Evidencia[] = [c.todas, supuesto(`Operación hipotética a ${fechaEs(fecha)} con los últimos precios del extracto.`)];

  const ficha = (isin: string) => {
    const p = productos[isin];
    if (!p) throw new ErrorHerramienta('no_encontrada', `${isin} no está en el catálogo de productos.`);
    return p;
  };
  const disponibles = (isin: string) => (st.lotes.get(isin) ?? []).reduce((s, l) => s.add(l.unidades), CERO);
  const precioDe = (isin: string) => st.ultimoPrecio.get(isin)?.precio;
  const unidadesDe = (op: { isin: string; participaciones?: number; importe?: number; todo?: boolean }) => {
    const hay = disponibles(op.isin);
    if (hay.lte('1e-9')) throw new ErrorHerramienta('entrada_invalida', `La cartera no tiene participaciones de ${ficha(op.isin).nombre}.`);
    const precio = precioDe(op.isin)!;
    const pedidas = [op.todo, op.participaciones !== undefined, op.importe !== undefined].filter(Boolean).length;
    if (pedidas !== 1) throw new ErrorHerramienta('entrada_invalida', 'Indica una sola de estas: participaciones, importe o todo.');
    const u = op.todo ? hay : op.participaciones !== undefined ? D(op.participaciones) : D(op.importe!).div(precio).toDecimalPlaces(PARTICIPACIONES, Decimal.ROUND_UP);
    if (u.gt(hay.add('1e-6'))) {
      throw new ErrorHerramienta('entrada_invalida', `Solo hay ${hay.toDecimalPlaces(PARTICIPACIONES)} participaciones de ${ficha(op.isin).nombre} (valen ${r2(hay.mul(precio)).toFixed(2)} €).`);
    }
    return Decimal.min(u, hay);
  };
  const añadir = (m: Omit<Movimiento, 'fila' | 'fecha' | 'comision' | 'retencion'> & Partial<Pick<Movimiento, 'comision' | 'retencion'>>) => {
    ficticios.push({ fila: FILA_SIMULADA + ficticios.length, fecha, comision: '0', retencion: '0', ...m });
    st = procesarMovimientos([...c.movs, ...ficticios], productos);
  };

  for (const [i, op] of ops.entries()) {
    const id = `op${i + 1}`;
    switch (op.tipo) {
      case 'venta': {
        const p = ficha(op.isin);
        const u = unidadesDe(op);
        const s = simularVenta(st, productos, op.isin, { unidades: u });
        const ev = [excel(c.fichero, s.fuente.filas), norma(s.fuente.norma ?? NORMA_FIFO), ...evBase.slice(1)];
        detalle.push({
          tipo: 'venta', isin: op.isin, producto: p.nombre,
          participaciones: r.participaciones(`${id}.part`, `Participaciones vendidas de ${p.nombre}`, u, ev),
          valorTransmision: r.eur(`${id}.transmision`, 'Importe de la venta (menos comisión)', s.valorTransmision, ev),
          coste: r.eur(`${id}.coste`, 'Coste FIFO de lo vendido', s.valorAdquisicion, ev),
          resultado: r.eur(`${id}.resultado`, `Ganancia o pérdida de vender ${p.nombre}`, s.resultado, ev, 'importe − coste FIFO'),
          retencion: r.eur(`${id}.retencion`, 'Retención al vender', s.retencion, [...ev, norma('RIRPF art. 90')]),
          ...(s.perdidaLiberada.isZero() ? {} : { perdidaLiberada: r.eur(`${id}.liberada`, 'Pérdida diferida de antes que esta venta permite compensar', s.perdidaLiberada.neg(), ev) }),
          ...(s.perdidaNoComputable.isZero() ? {} : { perdidaNoComputable: r.eur(`${id}.no_computable`, 'Pérdida que no podría compensarse este año', s.perdidaNoComputable.neg(), ev) }),
        });
        if (s.aviso) avisos.push(s.aviso);
        if (p.tipo !== 'fondo') avisos.push(`${p.nombre} es un ${p.tipo.toUpperCase()}: no se puede traspasar sin tributar y no tiene retención; la ganancia se declara en la renta.`);
        else if (s.resultado.gt(0)) avisos.push(`${p.nombre} es un fondo: si en vez de venderlo se traspasa a otro fondo, no tributa hoy: ${NORMA_TRASPASO}.`);
        const precio = precioDe(op.isin)!;
        añadir({
          tipo: 'Venta', isin: op.isin, producto: p.nombre, participaciones: u.toString(), precio: precio.toString(),
          importe: r2(u.mul(precio)).toFixed(2), comision: s.valorTransmision.sub(r2(u.mul(precio))).neg().toFixed(2), retencion: r2(s.retencion).toFixed(2),
        });
        break;
      }
      case 'traspaso': {
        const po = ficha(op.isin);
        const pd = ficha(op.destino);
        if (po.tipo !== 'fondo' || pd.tipo !== 'fondo') {
          throw new ErrorHerramienta('entrada_invalida', `Solo se puede traspasar entre fondos: ${NORMA_TRASPASO}. ${po.tipo !== 'fondo' ? po.nombre : pd.nombre} es un ${(po.tipo !== 'fondo' ? po.tipo : pd.tipo).toUpperCase()}: habría que vender y tributar.`);
        }
        if (op.isin === op.destino) throw new ErrorHerramienta('entrada_invalida', 'El fondo de origen y el de destino son el mismo.');
        const u = unidadesDe(op);
        const precioO = precioDe(op.isin)!;
        const importe = r2(u.mul(precioO));
        const s = simularTraspaso(st, productos, op.isin, op.destino, importe, u);
        let precioD = precioDe(op.destino);
        if (!precioD) {
          precioD = D(1);
          avisos.push(`${pd.nombre} no está en la cartera y el extracto no trae su precio: se valora por el importe traspasado.`);
        }
        const ev = [excel(c.fichero, s.fuente.filas), norma(NORMA_TRASPASO), ...evBase.slice(1)];
        detalle.push({
          tipo: 'traspaso', origen: po.nombre, destino: pd.nombre,
          importe: r.eur(`${id}.importe`, `Importe traspasado de ${po.nombre} a ${pd.nombre}`, importe, ev),
          impuestos: r.eur(`${id}.impuestos`, 'Impuestos del traspaso', CERO, [norma(NORMA_TRASPASO)]),
          costeHeredado: r.eur(`${id}.coste`, 'Coste fiscal que hereda el fondo destino', s.costeHeredado, ev),
          gananciaAplazada: r.eur(`${id}.aplazada`, 'Ganancia que se aplaza (no tributa hoy)', s.gananciaAplazada, ev, 'importe − coste heredado'),
        });
        const entrada = importe.div(precioD).toDecimalPlaces(PARTICIPACIONES);
        ficticios.push({ fila: FILA_SIMULADA + ficticios.length, fecha, tipo: 'Traspaso salida', isin: op.isin, producto: po.nombre, participaciones: u.toString(), precio: precioO.toString(), importe: importe.toFixed(2), comision: '0', retencion: '0' });
        añadir({ tipo: 'Traspaso entrada', isin: op.destino, producto: pd.nombre, participaciones: entrada.toString(), precio: precioD.toString(), importe: importe.toFixed(2) });
        break;
      }
      case 'aportacion': {
        const imp = D(op.importe);
        añadir({ tipo: 'Ingreso', isin: null, producto: 'Aportación', participaciones: null, precio: null, importe: imp.toFixed(2) });
        const fila: Record<string, unknown> = { tipo: 'aportacion', importe: r.eur(`${id}.importe`, 'Aportación', imp, [supuesto('Importe indicado en la simulación.')]) };
        if (op.isin) {
          const p = ficha(op.isin);
          let precio = precioDe(op.isin);
          if (!precio) {
            precio = D(1);
            avisos.push(`${p.nombre} no está en la cartera y el extracto no trae su precio: se valora por el importe invertido.`);
          }
          const comision = p.tipo === 'fondo' ? CERO : D(2);
          const u = p.tipo === 'fondo' ? imp.div(precio).toDecimalPlaces(PARTICIPACIONES, Decimal.ROUND_DOWN) : imp.sub(comision).div(precio).floor();
          if (u.lte(0)) throw new ErrorHerramienta('entrada_invalida', `Con ${imp.toFixed(2)} € no llega para una participación de ${p.nombre}.`);
          const coste = r2(u.mul(precio));
          añadir({ tipo: 'Compra', isin: op.isin, producto: p.nombre, participaciones: u.toString(), precio: precio.toString(), importe: coste.toFixed(2), comision: comision.toFixed(2) });
          fila.producto = p.nombre;
          fila.invertido = r.eur(`${id}.invertido`, `Invertido en ${p.nombre}`, coste, [supuesto('Compra hipotética al último precio conocido.')]);
        }
        detalle.push(fila);
        break;
      }
      case 'compra': {
        const p = ficha(op.isin);
        const imp = D(op.importe);
        if (imp.gt(st.efectivo.add('0.005'))) {
          throw new ErrorHerramienta('entrada_invalida', `Solo hay ${r2(st.efectivo).toFixed(2)} € en efectivo: para comprar ${imp.toFixed(2)} € de ${p.nombre} antes habría que vender o traspasar algo, o traer dinero nuevo.`);
        }
        let precio = precioDe(op.isin);
        if (!precio) {
          precio = D(1);
          avisos.push(`${p.nombre} no está en la cartera y el extracto no trae su precio: se valora por el importe invertido.`);
        }
        const comision = p.tipo === 'fondo' ? CERO : D(2);
        const u = p.tipo === 'fondo' ? imp.div(precio).toDecimalPlaces(PARTICIPACIONES, Decimal.ROUND_DOWN) : imp.sub(comision).div(precio).floor();
        if (u.lte(0)) throw new ErrorHerramienta('entrada_invalida', `Con ${imp.toFixed(2)} € no llega para una participación de ${p.nombre}.`);
        const coste = r2(u.mul(precio));
        añadir({ tipo: 'Compra', isin: op.isin, producto: p.nombre, participaciones: u.toString(), precio: precio.toString(), importe: coste.toFixed(2), comision: comision.toFixed(2) });
        detalle.push({ tipo: 'compra', isin: op.isin, producto: p.nombre, invertido: r.eur(`${id}.invertido`, `Invertido en ${p.nombre}`, coste, [supuesto('Compra hipotética con el efectivo de la cartera.')]) });
        break;
      }
      case 'retirada': {
        const imp = D(op.importe);
        if (imp.gt(st.efectivo)) {
          throw new ErrorHerramienta('entrada_invalida', `Solo hay ${r2(st.efectivo).toFixed(2)} € en efectivo: para retirar ${imp.toFixed(2)} € antes habría que vender o reembolsar algo.`);
        }
        añadir({ tipo: 'Retirada', isin: null, producto: 'Retirada', participaciones: null, precio: null, importe: imp.toFixed(2) });
        detalle.push({ tipo: 'retirada', importe: r.eur(`${id}.importe`, 'Retirada', imp, [supuesto('Importe indicado en la simulación.')]) });
        break;
      }
    }
  }

  const antes = resumenFiscal(c.st, anio);
  const despues = resumenFiscal(st, anio);
  const valDespues = valorar(st, productos);
  const evTramos = [c.todas, norma(NORMA_TRAMOS), ...evBase.slice(1)];
  const total: Record<string, unknown> = {
    impuestoAdicional: r.eur('impuesto_adicional', `Cuánto sube la cuota del ahorro de ${anio}`, despues.cuota.sub(antes.cuota), evTramos, 'cuota con las operaciones − cuota sin ellas'),
    retenciones: r.eur('retenciones', 'Retenciones de estas operaciones', despues.retenciones.sub(antes.retenciones), evTramos),
    efectivoFinal: r.eur('efectivo_final', 'Efectivo después de las operaciones', valDespues.efectivo, evBase),
    valorFinal: r.eur('valor_final', 'Valor de la cartera después (sin las retenciones, que son un pago a cuenta del IRPF)', valDespues.total, evBase),
    pesos: CLASES.map((cl) => ({
      clase: cl,
      antes: r.pct(`peso.${cl}.antes`, `Peso en ${cl.replace('_', ' ')} hoy`, c.val.porClase[cl], [c.todas]),
      despues: r.pct(`peso.${cl}.despues`, `Peso en ${cl.replace('_', ' ')} después`, valDespues.porClase[cl], evBase),
    })),
  };
  // El producto con más peso después de las operaciones (para la idoneidad: concentración).
  const mayor = [...valDespues.posiciones].sort((a, b) => b.peso.cmp(a.peso))[0];
  if (mayor) total.mayorPosicion = { isin: mayor.isin, nombre: mayor.nombre, peso: r.pct('mayor_posicion', `Peso de ${mayor.nombre} después`, mayor.peso, evBase) };
  // La distancia a la cartera modelo solo se da donde comparar con ella no es recomendar (no en una no asesorada).
  if (ctx.cartera!.servicio !== 'no_asesorada') {
    const modelo = await ctx.datos.carteraModelo(ctx.ficha.perfil);
    if (modelo) {
      const evM = pdf(modelo.fichero, modelo.pagina);
      total.distanciaModelo = {
        perfil: ctx.ficha.perfil, comite: modelo.comite,
        antes: r.pct('distancia.antes', 'Parte de la cartera fuera del modelo hoy', distancia(c.val.porClase, modelo.pesos).div(100), [c.todas, evM], 'mitad de la suma de desvíos por clase'),
        despues: r.pct('distancia.despues', 'Parte de la cartera fuera del modelo después', distancia(valDespues.porClase, modelo.pesos).div(100), [...evBase, evM], 'mitad de la suma de desvíos por clase'),
      };
    }
  }
  avisos.push('Simulación: no se ha ejecutado nada. Hedge nunca opera; cualquier orden la da el cliente o su gestor.');
  const destinos = ops.flatMap((o) => (o.tipo === 'traspaso' ? [o.destino] : o.tipo === 'compra' ? [o.isin] : o.tipo === 'aportacion' && o.isin ? [o.isin] : []))
    .map((isin) => ({ isin, nombre: productos[isin]?.nombre ?? isin, clase: productos[isin]?.clase ?? null, supuesto: !!productos[isin]?.clasificacion_supuesta }));
  return { datos: { fecha, operaciones: detalle, total, movimientosFicticios: ficticios.length }, cifras: r.cifras, avisos: [...new Set([...avisos, ...avisoServicio(ctx)])], destinos };
}

export const simularOperacion = definir({
  nombre: 'simular_operacion',
  descripcion:
    '¿Y si vendo, traspaso, aporto o retiro? Calcula, sin ejecutar nada, el resultado fiscal FIFO, la retención, cuánto sube el IRPF del año, la regla de recompra y los pesos por clase antes y después. Admite varias operaciones en orden.',
  entrada: z.object({ cartera: z.string().optional().describe('Id de la cartera'), operaciones: z.array(esquemaOperacion).min(1).max(10) }),
  // En una discrecional las decisiones son del gestor: el cliente no opera sobre ella.
  servicios: ['asesorada', 'no_asesorada'],
  porCartera: 'obligatoria',
  control: 'fiscalidad',
  async ejecutar(e, ctx) {
    const { destinos, ...sim } = await simular(ctx, e.operaciones, 'simulacion');
    // En una asesorada, la simulación ya dice si como propuesta sería idónea (en una no asesorada eso sería recomendar).
    if (ctx.cartera!.servicio !== 'asesorada') return sim;
    const idoneidad = await evaluarIdoneidad(ctx, sim.datos, destinos);
    return { ...sim, datos: { ...sim.datos, idoneidad } };
  },
});
