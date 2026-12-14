import { type Cajon, cajonEnMemoria } from '../almacen';
import type { Controles } from '../herramientas/tipos';

const GENERAL = '*';

/**
 * Los interruptores de la gestora (proponer, fiscalidad, eventos, pausa) por cliente, y la pausa general, sobre un cajón.
 * Valen al momento en el chat y en el MCP porque se leen en cada petición: nadie los guarda en su memoria.
 */
export class ControlesGestora {
  constructor(private readonly cajon: Cajon<Controles> = cajonEnMemoria()) {}

  async pausaGeneral(): Promise<boolean> {
    return !!(await this.cajon.leer(GENERAL))?.pausado;
  }

  /** Solo los del cliente, sin la pausa general (para la consola). */
  async propios(cliente: string): Promise<Controles> {
    return (cliente === GENERAL ? null : await this.cajon.leer(cliente)) ?? {};
  }

  /** Los de un cliente, con la pausa general encima: lo que aplica el guardián. */
  async de(cliente: string): Promise<Controles> {
    const [c, general] = await Promise.all([this.propios(cliente), this.pausaGeneral()]);
    return general ? { ...c, pausado: true } : c;
  }

  async poner(cliente: string, c: Controles): Promise<void> {
    if (cliente === GENERAL) throw new Error('Cliente no válido.');
    await this.cajon.cambiar(cliente, () => c);
  }

  /** Cambia un interruptor de un cliente, de una vez (dos pestañas de la gestora no se pisan). */
  async cambiar(cliente: string, f: (c: Controles) => Controles): Promise<Controles> {
    if (cliente === GENERAL) throw new Error('Cliente no válido.');
    return (await this.cajon.cambiar(cliente, (c) => f(c ?? {})))!;
  }

  async ponerPausaGeneral(v: boolean): Promise<void> {
    await this.cajon.cambiar(GENERAL, () => (v ? { pausado: true } : null));
  }

  /** Da la vuelta a la pausa general, de una vez; devuelve cómo queda. */
  async alternarPausaGeneral(): Promise<boolean> {
    return !!(await this.cajon.cambiar(GENERAL, (g) => (g?.pausado ? null : { pausado: true })))?.pausado;
  }
}
