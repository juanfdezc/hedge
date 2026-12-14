import type { Recibo } from '../agente/recibo';
import { type Cajon, cajonEnMemoria } from '../almacen';

export interface TurnoGuardado {
  recibo: Recibo;
  /** La pregunta tal como se hizo (un saludo de entrada no tiene). */
  pregunta: string | null;
  cuando: string;
}

/** En memoria, como mucho los últimos tantos recibos (en Postgres caducan con su espacio). */
export const MAX_TURNOS_EN_MEMORIA = 2000;

/**
 * El recibo de cada respuesta (decisión 57) y su pregunta, por la huella del recibo: con él se repite la cuenta desde el
 * chat, se comparte por enlace y la gestora la comparte con su cliente. Sobre un cajón.
 */
export class Turnos {
  constructor(private readonly cajon: Cajon<TurnoGuardado> = cajonEnMemoria([], { max: MAX_TURNOS_EN_MEMORIA }), private readonly ahora: () => Date = () => new Date()) {}

  async guardar(recibo: Recibo, pregunta?: string | null): Promise<void> {
    // La misma respuesta otra vez (misma huella) conserva su pregunta si ahora llega sin ella.
    await this.cajon.cambiar(recibo.id, (ya) => ({ recibo, pregunta: pregunta || ya?.pregunta || null, cuando: this.ahora().toISOString() }));
  }

  async recibo(id: string): Promise<Recibo | null> {
    return (id ? await this.cajon.leer(id) : null)?.recibo ?? null;
  }

  async pregunta(id: string): Promise<string | null> {
    return (id ? await this.cajon.leer(id) : null)?.pregunta ?? null;
  }
}
