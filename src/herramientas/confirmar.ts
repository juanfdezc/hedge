import type { Movimiento, TipoMovimiento } from '../motor';
import type { OperacionSimulada } from './simulacion';
import type { Datos } from './tipos';

/**
 * Lo que dice el dato, no un botón: cuando la entidad manda el siguiente extracto de un cliente, Faro mira qué movimientos
 * trae de nuevo y, si están las operaciones de una propuesta abierta, la da por hecha con sus filas como prueba.
 * Solo se confirman propuestas (las consultas no tienen operaciones). Si falta alguna operación, el hilo sigue abierto.
 */

const firma = (m: Movimiento) => [m.fecha, m.tipo, m.isin ?? '', m.importe, m.participaciones ?? ''].join('|');

/** Movimientos de `ahora` que no estaban en `antes` (como multiconjunto: dos filas iguales cuentan dos veces). */
export function movimientosNuevos(antes: Movimiento[], ahora: Movimiento[]): Movimiento[] {
  const quedan = new Map<string, number>();
  for (const m of antes) quedan.set(firma(m), (quedan.get(firma(m)) ?? 0) + 1);
  return ahora.filter((m) => {
    const n = quedan.get(firma(m)) ?? 0;
    if (n > 0) {
      quedan.set(firma(m), n - 1);
      return false;
    }
    return true;
  });
}

/** Las filas del extracto que reflejan cada operación, o null si alguna no aparece. No se exigen los mismos importes: el gestor puede ajustarlos. */
export function filasDeOperaciones(ops: OperacionSimulada[], nuevos: Movimiento[]): number[] | null {
  const usados = new Set<Movimiento>();
  const buscar = (tipo: TipoMovimiento, isin?: string) => {
    const m = nuevos.find((x) => !usados.has(x) && x.tipo === tipo && (!isin || x.isin === isin));
    if (m) usados.add(m);
    return m;
  };
  const filas: number[] = [];
  for (const op of ops) {
    const encontrados =
      op.tipo === 'venta' ? [buscar('Venta', op.isin)]
      : op.tipo === 'traspaso' ? [buscar('Traspaso salida', op.isin), buscar('Traspaso entrada', op.destino)]
      : op.tipo === 'aportacion' ? [buscar('Ingreso'), ...(op.isin ? [buscar('Compra', op.isin)] : [])]
      : [buscar('Retirada')];
    if (encontrados.some((m) => !m)) return null;
    filas.push(...encontrados.map((m) => m!.fila));
  }
  return filas.sort((a, b) => a - b);
}

/** Confirma las propuestas abiertas del cliente que ya trae el extracto nuevo. Devuelve los hilos confirmados. */
export async function confirmarConExtracto(datos: Datos, cliente: string, fichero: string, nuevos: Movimiento[]): Promise<string[]> {
  if (!nuevos.length) return [];
  const confirmados: string[] = [];
  for (const h of await datos.hilos({ cliente })) {
    if (h.tipo !== 'propuesta' || h.estado === 'confirmado' || !h.propuesta) continue;
    const filas = filasDeOperaciones(h.propuesta.operaciones as OperacionSimulada[], nuevos);
    if (!filas) continue;
    const texto = `Ya se ve en tu cartera: el extracto «${fichero}» que ha mandado el banco trae lo que propusiste (${filas.length === 1 ? 'fila' : 'filas'} ${filas.join(', ')}).`;
    if (await datos.confirmarHilo(h.id, { texto, fichero, filas })) confirmados.push(h.id);
  }
  return confirmados;
}
