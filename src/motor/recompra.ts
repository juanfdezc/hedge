import Decimal from 'decimal.js';
import { normaRecompra, plazoRecompraMeses } from './cartera';
import type { Estado, Producto } from './tipos';
import { CERO, sumarMeses } from './util';

/**
 * El semáforo de recompra (LIRPF art. 33.5.f y g). Una pérdida no se puede restar el año de la venta si se compran valores
 * homogéneos dentro del plazo anterior o posterior: 2 meses si cotiza, 1 año si no. La pérdida no desaparece: se suma al coste
 * de lo recomprado y cuenta cuando se venda. Aquí no se calcula ningún impuesto: solo las fechas y lo que está en juego, con
 * la misma cuenta que hace `procesarMovimientos` al encontrarse la compra.
 */

/** Por debajo de medio céntimo no hay nada en juego. */
const MINIMO = new Decimal('0.005');

/** Una venta con pérdidas y el plazo en que una compra del mismo valor la aplaza. */
export interface VentanaRecompra {
  isin: string;
  filaVenta: number;
  fechaVenta: string;
  /** 2 si cotiza, 12 si no. */
  meses: number;
  /** Último día en que una compra todavía aplaza la pérdida (incluido). */
  hasta: string;
  /** Primer día en que comprar ya no la toca. */
  libreDesde: string;
  /** La pérdida de la venta (negativa). */
  perdida: Decimal;
  /** Lo que ya no cuenta este año por compras de antes o de después (negativo o cero). */
  yaAplazada: Decimal;
  /** Lo que una compra hecha dentro del plazo todavía aplazaría (negativo o cero). */
  enJuego: Decimal;
  /** Participaciones que, compradas dentro del plazo, aplazarían todo lo que queda en juego. */
  unidadesEnJuego: Decimal;
  /** Pérdida por participación vendida (negativa). */
  porUnidad: Decimal;
  /** Hoy está dentro del plazo y queda algo en juego. */
  abierta: boolean;
  norma: string;
}

const diaSiguiente = (fecha: string) => {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Las ventas con pérdidas del extracto, con su plazo de recompra y lo que queda en juego a día de `hoy`. */
export function ventanasRecompra(st: Estado, productos: Record<string, Producto>, hoy: string): VentanaRecompra[] {
  const fuera: VentanaRecompra[] = [];
  for (const v of st.ventas) {
    if (!v.resultado.lt(0)) continue;
    const prod = productos[v.isin];
    if (!prod) continue;
    const meses = plazoRecompraMeses(prod);
    const hasta = sumarMeses(v.fecha, meses);
    const enJuego = v.resultado.sub(v.perdidaNoComputable);
    const porUnidad = v.resultado.div(v.unidades);
    fuera.push({
      isin: v.isin, filaVenta: v.fila, fechaVenta: v.fecha, meses, hasta, libreDesde: diaSiguiente(hasta),
      perdida: v.resultado, yaAplazada: v.perdidaNoComputable, enJuego,
      unidadesEnJuego: enJuego.abs().lt(MINIMO) ? CERO : enJuego.div(porUnidad),
      porUnidad,
      abierta: hoy <= hasta && enJuego.abs().gte(MINIMO),
      norma: normaRecompra(prod.cotiza),
    });
  }
  return fuera.sort((a, b) => (a.hasta === b.hasta ? a.filaVenta - b.filaVenta : a.hasta < b.hasta ? -1 : 1));
}

/** Lo que aplazaría comprar `unidades` del valor mientras la ventana está abierta (negativo o cero). */
export function perdidaQueAplaza(v: VentanaRecompra, unidades: Decimal.Value): Decimal {
  if (!v.abierta) return CERO;
  return v.porUnidad.mul(Decimal.min(new Decimal(unidades), v.unidadesEnJuego));
}

/** Participaciones compradas hace menos del plazo: si se vende una parte con pérdidas, la de esas no cuenta este año. */
export interface LotesRecientes {
  isin: string;
  meses: number;
  /** Todas las participaciones que tiene. */
  unidades: Decimal;
  /** Las compradas dentro del plazo. */
  recientes: Decimal;
  /** Último día en que venderlas con pérdidas dejando alguna de las recientes aplaza la pérdida (incluido). */
  hasta: string;
  libreDesde: string;
  /** Filas de las compras recientes. */
  filas: number[];
  norma: string;
}

/**
 * Lo que tiene comprado dentro del plazo, por valor. Si vende todo, no queda nada recomprado y la pérdida cuenta (salvo que
 * vuelva a comprar después); si vende una parte, las recientes que se queda aplazan la pérdida de otras tantas.
 */
export function lotesRecientes(st: Estado, productos: Record<string, Producto>, hoy: string): LotesRecientes[] {
  const fuera: LotesRecientes[] = [];
  for (const [isin, lotes] of st.lotes) {
    const prod = productos[isin];
    const vivos = lotes.filter((l) => l.unidades.gt(0));
    if (!prod || !vivos.length) continue;
    const meses = plazoRecompraMeses(prod);
    const desde = sumarMeses(hoy, -meses);
    const rec = vivos.filter((l) => l.fechaAdquisicion >= desde && l.fechaAdquisicion <= hoy);
    if (!rec.length) continue;
    const ultima = rec.reduce((m, l) => (l.fechaAdquisicion > m ? l.fechaAdquisicion : m), rec[0]!.fechaAdquisicion);
    const hasta = sumarMeses(ultima, meses);
    fuera.push({
      isin, meses,
      unidades: vivos.reduce((s, l) => s.add(l.unidades), CERO),
      recientes: rec.reduce((s, l) => s.add(l.unidades), CERO),
      hasta, libreDesde: diaSiguiente(hasta), filas: [...new Set(rec.flatMap((l) => l.filasOrigen))].sort((a, b) => a - b),
      norma: normaRecompra(prod.cotiza),
    });
  }
  return fuera;
}
