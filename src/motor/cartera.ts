import Decimal from 'decimal.js';
import { CON_UNIDADES, type Estado, type Lote, type Movimiento, type Producto, RENDIMIENTOS, type TramoConsumido, type VentaRealizada } from './tipos';
import { CERO, D, sumarMeses } from './util';

const EPS = D('1e-9');

export const NORMA_FIFO = 'LIRPF art. 37.2 (FIFO entre valores homogéneos)';
export const NORMA_TRASPASO = 'LIRPF art. 94.1.a (traspaso entre IIC sin tributar)';
export const NORMA_RENDIMIENTOS = 'LIRPF art. 25.1 y 25.2 (rendimientos del capital mobiliario)';
export const NORMA_GASTOS = 'LIRPF art. 26.1.a (gastos de administración y depósito de valores)';
export const NORMA_DESDOBLAMIENTO = 'LIRPF art. 37.1.a (el coste se reparte entre las participaciones antiguas y las nuevas)';

/**
 * Solo los gastos de administración y depósito de valores se restan de los rendimientos (LIRPF art. 26.1.a).
 * La ley excluye expresamente la gestión discrecional de carteras, y el asesoramiento tampoco es depósito.
 */
export const gastoDeducible = (concepto: string) =>
  !/gesti[oó]n|management|asesor|advis/i.test(concepto) && /custodia|dep[oó]sito|administraci|mantenimiento|custody|safekeeping|cobro|dividend/i.test(concepto);

/**
 * Empareja cada traspaso de salida con su entrada dentro de un mes, soportando varios traspasos simultáneos:
 * prioriza la primera entrada no reclamada del mismo importe (hasta 0,05 €) y, si no coincide, la primera disponible (FIFO).
 * Una salida o una entrada sin pareja es un traspaso desde o hacia otra entidad.
 */
export function emparejarTraspasos(orden: Movimiento[]): Map<number, number> {
  const pares = new Map<number, number>();
  const usadas = new Set<number>();
  for (let i = 0; i < orden.length; i++) {
    const m = orden[i]!;
    if (m.tipo !== 'Traspaso salida') continue;
    const limite = sumarMeses(m.fecha, 1);
    const impSalida = D(m.importe);
    let mejor: Movimiento | null = null;
    for (let j = i + 1; j < orden.length; j++) {
      const n = orden[j]!;
      if (n.fecha > limite) break;
      if (n.tipo !== 'Traspaso entrada' || usadas.has(n.fila)) continue;
      if (D(n.importe).sub(impSalida).abs().lte('0.05')) {
        mejor = n;
        break;
      }
      if (!mejor) mejor = n;
    }
    if (mejor) {
      pares.set(m.fila, mejor.fila);
      usadas.add(mejor.fila);
    }
  }
  return pares;
}

export const normaRecompra = (cotiza: boolean) =>
  cotiza ? 'LIRPF art. 33.5.f (recompra en 2 meses, valores cotizados)' : 'LIRPF art. 33.5.g (recompra en 1 año, valores no cotizados)';

/** Plazo de la regla de recompra en meses según si el valor cotiza. */
export const plazoRecompraMeses = (p: Producto) => (p.cotiza ? 2 : 12);

export function clonarLotes(lotes: Map<string, Lote[]>): Map<string, Lote[]> {
  const copia = new Map<string, Lote[]>();
  for (const [isin, ls] of lotes) copia.set(isin, ls.map((l) => ({ ...l, filasOrigen: [...l.filasOrigen] })));
  return copia;
}

export interface Consumo {
  tramos: TramoConsumido[];
  coste: Decimal;
  perdidaLiberada: Decimal;
  /** Lotes (parciales) que salen, con su coste, fecha y pérdida pendiente: los necesita un traspaso. */
  salientes: Lote[];
}

/** Saca `unidades` de los lotes de un ISIN en orden FIFO. Modifica la lista. */
export function consumirFIFO(lotes: Lote[], unidades: Decimal): Consumo {
  let resto = unidades;
  const tramos: TramoConsumido[] = [];
  const salientes: Lote[] = [];
  let coste = CERO;
  let perdidaLiberada = CERO;
  while (resto.gt(EPS)) {
    const l = lotes[0];
    if (!l) throw new Error(`No hay participaciones suficientes: faltan ${resto.toString()}`);
    const q = Decimal.min(resto, l.unidades);
    const parte = q.div(l.unidades);
    const c = l.coste.mul(parte);
    const p = l.perdidaPendiente.mul(parte);
    tramos.push({ fila: l.fila, fechaAdquisicion: l.fechaAdquisicion, unidades: q, coste: c });
    salientes.push({ ...l, unidades: q, coste: c, perdidaPendiente: p, filasOrigen: [...l.filasOrigen] });
    coste = coste.add(c);
    perdidaLiberada = perdidaLiberada.add(p);
    l.unidades = l.unidades.sub(q);
    l.coste = l.coste.sub(c);
    l.perdidaPendiente = l.perdidaPendiente.sub(p);
    resto = resto.sub(q);
    if (l.unidades.lte(EPS)) lotes.shift();
  }
  return { tramos, coste, perdidaLiberada, salientes };
}

interface PendienteFutura {
  filaCompra: number;
  unidades: Decimal;
  perdidaPorUnidad: Decimal;
}

/**
 * Recorre los movimientos en orden y construye el estado de la cartera:
 * lotes FIFO, ventas con su resultado fiscal, traspasos con coste heredado y efectivo.
 */
export function procesarMovimientos(
  movs: Movimiento[],
  productos: Record<string, Producto>,
  op: { pares?: Map<number, number> } = {},
): Estado {
  const orden = [...movs].sort((a, b) => (a.fecha === b.fecha ? a.fila - b.fila : a.fecha < b.fecha ? -1 : 1));
  const st: Estado = {
    efectivo: CERO,
    lotes: new Map(),
    ventas: [],
    traspasos: [],
    traspasosExternos: [],
    rendimientos: [],
    gastos: [],
    aportaciones: CERO,
    retiradas: CERO,
    comisiones: CERO,
    ultimoPrecio: new Map(),
    fechaUltimoMovimiento: orden.at(-1)?.fecha ?? '',
    enTransito: CERO,
  };
  const lotesDe = (isin: string) => {
    let ls = st.lotes.get(isin);
    if (!ls) st.lotes.set(isin, (ls = []));
    return ls;
  };
  const producto = (isin: string) => {
    const p = productos[isin];
    if (!p) throw new Error(`Producto sin ficha: ${isin}`);
    return p;
  };
  // Pérdidas no computadas que deben asignarse a compras futuras (por fila de compra), y participaciones ya comprometidas.
  const pendientesFuturas = new Map<number, PendienteFutura[]>();
  const comprometidasLote = new WeakMap<Lote, Decimal>();
  const comprometidasFuturas = new Map<number, Decimal>();
  const salidasPendientes = new Map<number, { mov: Movimiento; salientes: Lote[]; coste: Decimal }>();
  const pares = op.pares ?? emparejarTraspasos(orden);
  const entradasEmparejadas = new Set(pares.values());

  for (const m of orden) {
    const importe = D(m.importe);
    const comision = D(m.comision);
    const retencion = D(m.retencion);
    st.comisiones = st.comisiones.add(comision);
    // En un dividendo el "precio" es lo que paga cada acción: no es un precio de la participación.
    if (m.isin && m.precio && CON_UNIDADES.has(m.tipo)) st.ultimoPrecio.set(m.isin, { precio: D(m.precio), fecha: m.fecha, fila: m.fila });
    if (RENDIMIENTOS.has(m.tipo)) {
      st.efectivo = st.efectivo.add(importe).sub(retencion).sub(comision);
      st.rendimientos.push({ fila: m.fila, fecha: m.fecha, tipo: m.tipo, isin: m.isin, bruto: importe, retencion });
      if (comision.gt(0)) st.gastos.push({ fila: m.fila, fecha: m.fecha, importe: comision, concepto: `Comisión de cobro (${m.tipo.toLowerCase()})`, deducible: true });
      continue;
    }

    switch (m.tipo) {
      case 'Ingreso':
        st.efectivo = st.efectivo.add(importe);
        st.aportaciones = st.aportaciones.add(importe);
        break;
      case 'Retirada':
        st.efectivo = st.efectivo.sub(importe);
        st.retiradas = st.retiradas.add(importe);
        break;
      case 'Compra': {
        const isin = m.isin!;
        st.efectivo = st.efectivo.sub(importe.add(comision));
        const unidades = D(m.participaciones!);
        let pendiente = CERO;
        for (const pf of pendientesFuturas.get(m.fila) ?? []) pendiente = pendiente.add(pf.perdidaPorUnidad.mul(pf.unidades));
        lotesDe(isin).push({
          isin, unidades, coste: importe.add(comision), fechaAdquisicion: m.fecha, fila: m.fila,
          filasOrigen: [m.fila], perdidaPendiente: pendiente,
        });
        break;
      }
      case 'Venta': {
        const isin = m.isin!;
        const prod = producto(isin);
        const unidades = D(m.participaciones!);
        const consumo = consumirFIFO(lotesDe(isin), unidades);
        const valorTransmision = importe.sub(comision);
        const resultado = valorTransmision.sub(consumo.coste);
        st.efectivo = st.efectivo.add(importe.sub(comision).sub(retencion));
        let perdidaNoComputable = CERO;
        const filasRecompra: number[] = [];
        if (resultado.lt(0) && unidades.gt(EPS)) {
          // Regla de recompra (LIRPF art. 33.5.f y g): unidades homogéneas compradas dentro del plazo antes o después de la venta.
          const meses = plazoRecompraMeses(prod);
          const desde = sumarMeses(m.fecha, -meses);
          const hasta = sumarMeses(m.fecha, meses);
          const porUnidad = resultado.div(unidades);
          let restante = unidades;
          for (const l of lotesDe(isin)) {
            if (restante.lte(EPS)) break;
            if (l.fechaAdquisicion < desde || l.fechaAdquisicion > m.fecha || l.fila === m.fila) continue;
            const yaUsadas = comprometidasLote.get(l) ?? CERO;
            const disponible = l.unidades.sub(yaUsadas);
            if (disponible.lte(EPS)) continue;
            const q = Decimal.min(restante, disponible);
            comprometidasLote.set(l, yaUsadas.add(q));
            l.perdidaPendiente = l.perdidaPendiente.add(porUnidad.mul(q));
            perdidaNoComputable = perdidaNoComputable.add(porUnidad.mul(q));
            filasRecompra.push(l.fila);
            restante = restante.sub(q);
          }
          for (const f of orden) {
            if (restante.lte(EPS)) break;
            if (f.tipo !== 'Compra' || f.isin !== isin || f.fecha < m.fecha || (f.fecha === m.fecha && f.fila <= m.fila) || f.fecha > hasta) continue;
            const yaUsadas = comprometidasFuturas.get(f.fila) ?? CERO;
            const disponible = D(f.participaciones!).sub(yaUsadas);
            if (disponible.lte(EPS)) continue;
            const q = Decimal.min(restante, disponible);
            comprometidasFuturas.set(f.fila, yaUsadas.add(q));
            const lista = pendientesFuturas.get(f.fila) ?? [];
            lista.push({ filaCompra: f.fila, unidades: q, perdidaPorUnidad: porUnidad });
            pendientesFuturas.set(f.fila, lista);
            perdidaNoComputable = perdidaNoComputable.add(porUnidad.mul(q));
            filasRecompra.push(f.fila);
            restante = restante.sub(q);
          }
        }
        const venta: VentaRealizada = {
          fila: m.fila, fecha: m.fecha, isin, unidades, valorTransmision, valorAdquisicion: consumo.coste,
          resultado, retencion, tramos: consumo.tramos, perdidaNoComputable, perdidaLiberada: consumo.perdidaLiberada,
          fuente: {
            filas: [m.fila, ...consumo.tramos.map((t) => t.fila), ...filasRecompra],
            norma: perdidaNoComputable.isZero() ? NORMA_FIFO : `${NORMA_FIFO}; ${normaRecompra(prod.cotiza)}`,
          },
        };
        st.ventas.push(venta);
        break;
      }
      case 'Posición inicial':
        // Sin historia: un lote con el coste que da el banco (o el valor, si no lo da) y la fecha del extracto.
        lotesDe(m.isin!).push({
          isin: m.isin!, unidades: D(m.participaciones!), coste: importe, fechaAdquisicion: m.fecha, fila: m.fila, filasOrigen: [m.fila], perdidaPendiente: CERO,
        });
        st.aportaciones = st.aportaciones.add(importe);
        break;
      case 'Comisión':
        st.efectivo = st.efectivo.sub(importe);
        st.comisiones = st.comisiones.add(importe);
        st.gastos.push({ fila: m.fila, fecha: m.fecha, importe, concepto: m.producto, deducible: gastoDeducible(m.producto) });
        break;
      case 'Desdoblamiento': {
        // Desdoblamiento o ampliación liberada: más participaciones con el mismo coste y la misma antigüedad.
        const isin = m.isin!;
        const ls = lotesDe(isin);
        const antes = ls.reduce((s, l) => s.add(l.unidades), CERO);
        if (antes.lte(EPS)) throw new Error(`Desdoblamiento de ${isin} sin participaciones (fila ${m.fila})`);
        const factor = antes.add(D(m.participaciones!)).div(antes);
        for (const l of ls) l.unidades = l.unidades.mul(factor);
        const ref = st.ultimoPrecio.get(isin);
        if (m.precio) st.ultimoPrecio.set(isin, { precio: D(m.precio), fecha: m.fecha, fila: m.fila });
        else if (ref) st.ultimoPrecio.set(isin, { precio: ref.precio.div(factor), fecha: m.fecha, fila: m.fila });
        break;
      }
      case 'Traspaso salida': {
        const isin = m.isin!;
        const consumo = consumirFIFO(lotesDe(isin), D(m.participaciones!));
        const filaEntrada = pares.get(m.fila);
        if (filaEntrada !== undefined) {
          salidasPendientes.set(filaEntrada, { mov: m, salientes: consumo.salientes, coste: consumo.coste });
          st.enTransito = (st.enTransito ?? CERO).add(importe);
        } else {
          // A otra entidad: el patrimonio sale de esta cuenta sin tributar (el coste fiscal viaja con él).
          st.traspasosExternos.push({ fila: m.fila, fecha: m.fecha, isin, sentido: 'salida', valor: importe });
          st.retiradas = st.retiradas.add(importe);
        }
        break;
      }
      case 'Traspaso entrada': {
        const isin = m.isin!;
        if (!entradasEmparejadas.has(m.fila)) {
          // Desde otra entidad: sin el coste fiscal de origen, Faro toma el valor traspasado (el importador lo avisa).
          lotesDe(isin).push({
            isin, unidades: D(m.participaciones!), coste: importe, fechaAdquisicion: m.fecha, fila: m.fila, filasOrigen: [m.fila], perdidaPendiente: CERO,
          });
          st.traspasosExternos.push({ fila: m.fila, fecha: m.fecha, isin, sentido: 'entrada', valor: importe });
          st.aportaciones = st.aportaciones.add(importe);
          break;
        }
        const salidaPendiente = salidasPendientes.get(m.fila);
        if (!salidaPendiente) throw new Error(`Traspaso de entrada sin salida previa (fila ${m.fila})`);
        salidasPendientes.delete(m.fila);
        const nuevas = D(m.participaciones!);
        const totalSalida = salidaPendiente.salientes.reduce((s, l) => s.add(l.unidades), CERO);
        // Cada lote de origen pasa al fondo destino conservando su coste y su fecha de adquisición.
        for (const l of salidaPendiente.salientes) {
          lotesDe(isin).push({
            isin, unidades: nuevas.mul(l.unidades).div(totalSalida), coste: l.coste, fechaAdquisicion: l.fechaAdquisicion,
            fila: m.fila, filasOrigen: [...l.filasOrigen, salidaPendiente.mov.fila, m.fila], perdidaPendiente: l.perdidaPendiente,
          });
        }
        lotesDe(isin).sort((a, b) => (a.fechaAdquisicion < b.fechaAdquisicion ? -1 : a.fechaAdquisicion > b.fechaAdquisicion ? 1 : a.fila - b.fila));
        const valor = D(salidaPendiente.mov.importe);
        st.enTransito = Decimal.max((st.enTransito ?? CERO).sub(valor), CERO);
        st.traspasos.push({
          filaSalida: salidaPendiente.mov.fila, filaEntrada: m.fila, fecha: m.fecha,
          isinOrigen: salidaPendiente.mov.isin!, isinDestino: isin, valor,
          costeHeredado: salidaPendiente.coste, gananciaAplazada: valor.sub(salidaPendiente.coste),
        });
        break;
      }
    }
  }
  return st;
}
