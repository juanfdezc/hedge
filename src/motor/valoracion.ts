import Decimal from 'decimal.js';
import type { Estado, Producto } from './tipos';
import { CERO, r2 } from './util';

export interface Posicion {
  isin: string;
  nombre: string;
  clase: Producto['clase'];
  unidades: Decimal;
  coste: Decimal;
  precio: Decimal;
  /** Fecha del precio: el extracto solo trae el precio de cada operación. */
  fechaPrecio: string;
  valor: Decimal;
  latente: Decimal;
  peso: Decimal;
}

export interface Valoracion {
  posiciones: Posicion[];
  invertido: Decimal;
  efectivo: Decimal;
  total: Decimal;
  /** Total menos lo aportado neto (aportaciones - retiradas). */
  ganancia: Decimal;
  aportadoNeto: Decimal;
  porClase: Record<Producto['clase'], Decimal>;
  /** Euros en cada clase: la suma de sus posiciones (la liquidez es el efectivo). No sale de multiplicar el peso por el total. */
  importePorClase: Record<Producto['clase'], Decimal>;
}

/** Valora la cartera al último precio conocido de cada producto. Cada posición se redondea a céntimos, como en el banco. */
export function valorar(st: Estado, productos: Record<string, Producto>): Valoracion {
  const posiciones: Posicion[] = [];
  for (const [isin, lotes] of st.lotes) {
    const unidades = lotes.reduce((s, l) => s.add(l.unidades), CERO);
    if (unidades.lte('1e-9')) continue;
    const ref = st.ultimoPrecio.get(isin)!;
    const coste = lotes.reduce((s, l) => s.add(l.coste), CERO);
    const valor = r2(unidades.mul(ref.precio));
    const p = productos[isin]!;
    posiciones.push({ isin, nombre: p.nombre, clase: p.clase, unidades, coste, precio: ref.precio, fechaPrecio: ref.fecha, valor, latente: valor.sub(coste), peso: CERO });
  }
  const invertido = posiciones.reduce((s, p) => s.add(p.valor), CERO);
  const total = invertido.add(st.efectivo).add(st.enTransito ?? CERO);
  const porClase: Record<Producto['clase'], Decimal> = { renta_variable: CERO, renta_fija: CERO, oro: CERO, alternativos: CERO, liquidez: total.gt(0) ? st.efectivo.div(total) : CERO };
  const importePorClase: Record<Producto['clase'], Decimal> = { renta_variable: CERO, renta_fija: CERO, oro: CERO, alternativos: CERO, liquidez: st.efectivo };
  for (const p of posiciones) {
    p.peso = total.gt(0) ? p.valor.div(total) : CERO;
    porClase[p.clase] = porClase[p.clase].add(p.peso);
    importePorClase[p.clase] = importePorClase[p.clase].add(p.valor);
  }
  posiciones.sort((a, b) => b.valor.cmp(a.valor));
  const aportadoNeto = st.aportaciones.sub(st.retiradas);
  return { posiciones, invertido, efectivo: st.efectivo, total, ganancia: total.sub(aportadoNeto), aportadoNeto, porClase, importePorClase };
}
