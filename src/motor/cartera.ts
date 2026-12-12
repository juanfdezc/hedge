import Decimal from 'decimal.js';
import type { Estado, Lote, Movimiento, Producto, TramoConsumido, VentaRealizada } from './tipos';
import { CERO, D, sumarMeses } from './util';

const EPS = D('1e-9');

export const NORMA_FIFO = 'LIRPF art. 37.2 (FIFO entre valores homogéneos)';
export const NORMA_TRASPASO = 'LIRPF art. 94.1.a (traspaso entre IIC sin tributar)';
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
export function procesarMovimientos(movs: Movimiento[], productos: Record<string, Producto>): Estado {
  const orden = [...movs].sort((a, b) => (a.fecha === b.fecha ? a.fila - b.fila : a.fecha < b.fecha ? -1 : 1));
  const st: Estado = {
    efectivo: CERO,
    lotes: new Map(),
    ventas: [],
    traspasos: [],
    aportaciones: CERO,
    retiradas: CERO,
    comisiones: CERO,
    ultimoPrecio: new Map(),
    fechaUltimoMovimiento: orden.at(-1)?.fecha ?? '',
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
  // Pérdidas no computadas que deben asignarse a compras futuras (por fila de compra).
  const pendientesFuturas = new Map<number, PendienteFutura[]>();
  let salidaPendiente: { mov: Movimiento; salientes: Lote[]; coste: Decimal } | null = null;

  for (const m of orden) {
    const importe = D(m.importe);
    const comision = D(m.comision);
    const retencion = D(m.retencion);
    st.comisiones = st.comisiones.add(comision);
    if (m.isin && m.precio) st.ultimoPrecio.set(m.isin, { precio: D(m.precio), fecha: m.fecha, fila: m.fila });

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
        if (resultado.lt(0)) {
          // Regla de recompra: unidades homogéneas compradas dentro del plazo antes o después de la venta.
          const meses = plazoRecompraMeses(prod);
          const desde = sumarMeses(m.fecha, -meses);
          const hasta = sumarMeses(m.fecha, meses);
          const porUnidad = resultado.div(unidades);
          let restante = unidades;
          for (const l of lotesDe(isin)) {
            if (restante.lte(EPS)) break;
            if (l.fechaAdquisicion < desde || l.fechaAdquisicion > m.fecha || l.fila === m.fila) continue;
            const q = Decimal.min(restante, l.unidades);
            l.perdidaPendiente = l.perdidaPendiente.add(porUnidad.mul(q));
            perdidaNoComputable = perdidaNoComputable.add(porUnidad.mul(q));
            filasRecompra.push(l.fila);
            restante = restante.sub(q);
          }
          for (const f of orden) {
            if (restante.lte(EPS)) break;
            if (f.tipo !== 'Compra' || f.isin !== isin || f.fecha <= m.fecha || f.fecha > hasta) continue;
            const q = Decimal.min(restante, D(f.participaciones!));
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
      case 'Traspaso salida': {
        const isin = m.isin!;
        const consumo = consumirFIFO(lotesDe(isin), D(m.participaciones!));
        salidaPendiente = { mov: m, salientes: consumo.salientes, coste: consumo.coste };
        break;
      }
      case 'Traspaso entrada': {
        if (!salidaPendiente) throw new Error(`Traspaso de entrada sin salida previa (fila ${m.fila})`);
        const isin = m.isin!;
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
        st.traspasos.push({
          filaSalida: salidaPendiente.mov.fila, filaEntrada: m.fila, fecha: m.fecha,
          isinOrigen: salidaPendiente.mov.isin!, isinDestino: isin, valor,
          costeHeredado: salidaPendiente.coste, gananciaAplazada: valor.sub(salidaPendiente.coste),
        });
        salidaPendiente = null;
        break;
      }
    }
  }
  return st;
}
