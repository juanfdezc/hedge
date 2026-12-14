import { type Cajon, cajonEnMemoria } from '../almacen';

export interface VisitasCliente {
  /** La última vez que abrió su página (ISO). */
  ultima: string;
  /** Por sesión, la visita anterior a la que empezó con ella (null: era la primera). Las últimas sesiones nada más. */
  sesiones: Record<string, string | null>;
}

const MAX_SESIONES = 20;

/**
 * Cuándo abrió cada cliente su página, para «Mientras no mirabas»: lo que cuenta es la visita **anterior** a esta sesión,
 * y recargar la página no la cambia. Sobre un cajón con el cliente como clave; cada apunte, de una vez.
 */
export class Visitas {
  constructor(private readonly cajon: Cajon<VisitasCliente> = cajonEnMemoria(), private readonly ahora: () => Date = () => new Date()) {}

  /** La visita anterior a esta sesión. La primera vez que la sesión abre la página, la fija y apunta la de ahora. */
  async inicio(sesion: string, cliente: string): Promise<string | null> {
    const v = await this.cajon.cambiar(cliente, (ya) => {
      if (ya && sesion in ya.sesiones) return ya;
      const sesiones = Object.fromEntries([...Object.entries(ya?.sesiones ?? {}), [sesion, ya?.ultima ?? null] as const].slice(-MAX_SESIONES));
      return { ultima: this.ahora().toISOString(), sesiones };
    });
    return v?.sesiones[sesion] ?? null;
  }
}
