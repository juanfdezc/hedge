/**
 * El turno entero, de una vez (docs/plataforma.md §12, decisión 88). Cuando Hedge ha contestado, antes de decírselo a quien
 * pregunta, se guarda todo lo que deja ese turno: la conversación, el recibo, el apunte de cumplimiento y los trabajos que
 * quedan para después. En Postgres va en una sola transacción: o todo o nada. Si el proceso muere a mitad, no queda una
 * respuesta sin su apunte ni un recibo de una conversación que no existe.
 *
 * Los topes de gasto quedan fuera a propósito: se cuentan antes de gastar, y lo gastado no se devuelve si el turno falla.
 */
import type { Recibo } from '../agente/recibo';
import type { RegistroCumplimiento } from '../agente/cumplimiento';
import type { Cierre, Conversaciones, Turno } from './conversaciones';
import type { Trabajo } from './trabajos';
import type { Turnos } from './turnos';

export interface CierreTurno {
  /** Lo que vio la persona y lo que se consultó: para enseñárselo al volver y recordar de qué se habló. */
  cierre: Cierre;
  /** El recibo de la respuesta (para «Repetir la cuenta»), con la pregunta que lo originó. */
  recibo?: { recibo: Recibo; pregunta: string | null };
  /** El apunte para cumplimiento (decisión 75). */
  cumplimiento?: Parameters<RegistroCumplimiento['apuntarRespuesta']>[0];
  /** Lo que queda para la cola de trabajos (escribir una fija…). */
  trabajos?: Trabajo[];
}

/** Lo que hace falta para cerrar un turno: las conversaciones, los recibos, el registro de cumplimiento y la cola. */
export interface DondeCerrar {
  conversaciones: Conversaciones;
  turnos: Turnos;
  cumplimiento: RegistroCumplimiento;
  encolar(trabajos: Trabajo[]): Promise<void>;
}

/** Cierra el turno, en este orden: primero la conversación (si la cesión ya no era suya, nada más). False si no era suya. */
export async function cerrarTurnoEn(d: DondeCerrar, turno: Pick<Turno, 'id' | 'por' | 'conv' | 'abierta'>, c: CierreTurno): Promise<boolean> {
  if (!(await d.conversaciones.cerrar(turno, c.cierre))) return false;
  if (c.recibo) await d.turnos.guardar(c.recibo.recibo, c.recibo.pregunta);
  if (c.cumplimiento) await d.cumplimiento.apuntarRespuesta(c.cumplimiento);
  if (c.trabajos?.length) await d.encolar(c.trabajos);
  return true;
}

/** Cierra un turno: true si quedó guardado entero; false si la cesión se había perdido (no se guardó nada). */
export type CerrarTurno = (turno: Turno, c: CierreTurno) => Promise<boolean>;
