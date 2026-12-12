import type Decimal from 'decimal.js';
import type { Catalogo } from '../ingesta/productos';
import { type Estado, type Movimiento, procesarMovimientos, type Valoracion, valorar } from '../motor';
import { excel, supuesto } from './cifras';
import { type ContextoResuelto, ErrorHerramienta, type Evidencia } from './tipos';

export interface CarteraCargada {
  fichero: string;
  movs: Movimiento[];
  productos: Catalogo;
  st: Estado;
  val: Valoracion;
  /** Todas las filas: el efectivo y el total dependen de todas. */
  todas: Evidencia;
  /** Filas de ingresos y retiradas: lo aportado. */
  aportaciones: Evidencia;
  /** Aviso sobre los precios: el extracto no trae cotizaciones de hoy. */
  avisoPrecios: string;
  /** Evidencias de una posición: compras de sus lotes y fila del último precio. */
  evidenciaPosicion(isin: string): Evidencia[];
}

const cache = new WeakMap<ContextoResuelto['datos'], Map<string, Promise<CarteraCargada>>>();

/** Movimientos de la cartera pasados por el motor. Se calcula una vez por cartera y fuente de datos. */
export function cargarCartera(ctx: ContextoResuelto): Promise<CarteraCargada> {
  const k = ctx.cartera;
  if (!k) throw new ErrorHerramienta('entrada_invalida', 'Indica la cartera.');
  let porCartera = cache.get(ctx.datos);
  if (!porCartera) cache.set(ctx.datos, (porCartera = new Map()));
  let p = porCartera.get(k.id);
  if (!p) {
    p = (async () => {
      const m = await ctx.datos.movimientos(k.id);
      if (!m) {
        throw new ErrorHerramienta('no_encontrada', `De la ${k.nombre} solo hay la valoración del informe, sin el detalle de posiciones ni movimientos. Usa resumen_cartera.`);
      }
      const productos = await ctx.datos.productos();
      const st = procesarMovimientos(m.movimientos, productos);
      const val = valorar(st, productos);
      const filasDe = (pred: (x: Movimiento) => boolean) => m.movimientos.filter(pred).map((x) => x.fila);
      return {
        fichero: m.fichero, movs: m.movimientos, productos, st, val,
        todas: excel(m.fichero, filasDe(() => true)),
        aportaciones: excel(m.fichero, [
          ...filasDe((x) => x.tipo === 'Ingreso' || x.tipo === 'Retirada' || x.tipo === 'Posición inicial'),
          ...st.traspasosExternos.map((t) => t.fila),
        ].sort((x, y) => x - y)),
        avisoPrecios: `Valorado al precio de la última operación de cada producto (datos hasta el ${fechaEs(st.fechaUltimoMovimiento)}): el extracto no trae cotizaciones de hoy.`,
        evidenciaPosicion(isin: string) {
          const lotes = st.lotes.get(isin) ?? [];
          const ref = st.ultimoPrecio.get(isin);
          const ev: Evidencia[] = [excel(m.fichero, [...lotes.flatMap((l) => l.filasOrigen), ...(ref ? [ref.fila] : [])])];
          if (productos[isin]?.clasificacion_supuesta) ev.push(supuesto(`${isin} no está en el catálogo del banco: su clase y si cotiza se han deducido del nombre.`));
          return ev;
        },
      };
    })();
    porCartera.set(k.id, p);
    p.catch(() => porCartera!.delete(k.id));
  }
  return p;
}

export const fechaEs = (iso: string) => iso.split('-').reverse().join('/');

export const suma = (xs: Decimal[], cero: Decimal) => xs.reduce((s, x) => s.add(x), cero);
