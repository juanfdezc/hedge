/**
 * El turno entero sobre Postgres: una transacción que entra al espacio como la persona y guarda la conversación, el
 * recibo, el apunte de cumplimiento y los trabajos. Si la cesión ya no era suya o algo falla a mitad, no queda nada.
 */
import type { Sql } from './base';
import { encolarEn } from './cola-postgres';
import type { Turno } from './conversaciones';
import { almacenesEn } from './almacenes-postgres';
import { entradaA, entradaEn, type Quien } from './entrada';
import { type CierreTurno, cerrarTurnoEn } from './turno';

class CesionPerdida extends Error {}

export async function cerrarTurnoEnPostgres(sql: Sql, quien: Quien, turno: Pick<Turno, 'id' | 'por' | 'conv' | 'abierta'>, c: CierreTurno, op: { ahora?: () => Date } = {}): Promise<boolean> {
  try {
    return await entradaA(sql, quien).tx(async (t) => {
      const a = almacenesEn(entradaEn(t, quien), op);
      const ok = await cerrarTurnoEn({ conversaciones: a.conversaciones(), turnos: a.turnos(), cumplimiento: a.cumplimiento(), encolar: (w) => encolarEn(t, w) }, turno, c);
      // Sin cesión no se guarda nada: ni el recibo ni el apunte de una respuesta que no queda en la conversación.
      if (!ok) throw new CesionPerdida();
      return true;
    });
  } catch (e) {
    if (e instanceof CesionPerdida) return false;
    throw e;
  }
}
