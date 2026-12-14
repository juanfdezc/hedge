import type { Cajon } from '../almacen';

/** Guarda el original de lo subido (para el recibo y el visor): en memoria, en disco o en Storage. */
export type GuardarOriginal = (fichero: string, bytes: Uint8Array) => void | Promise<void>;

/**
 * Lo que sube una persona (la ficha de un fondo, la propuesta de su banco), sobre un cajón (src/almacen) con la clave
 * «dueño/id». Cada uno ve solo lo suyo, lo último subido va primero y hay un tope por persona: lo más antiguo se olvida.
 */
export class Subidos<T extends { id: string; dueno: string }> {
  constructor(private readonly cajon: Cajon<T>, private readonly max: number) {}

  private clave(x: { id: string; dueno: string }) {
    return `${x.dueno}/${x.id}`;
  }

  async poner(x: T): Promise<T> {
    // Volver a subir lo mismo lo pone el primero: se quita y se crea de nuevo (el cajón ordena por creación).
    await this.cajon.cambiar(this.clave(x), () => null);
    const puesto = (await this.cajon.cambiar(this.clave(x), () => x))!;
    for (const viejo of (await this.de(x.dueno)).slice(this.max)) await this.cajon.cambiar(this.clave(viejo), () => null);
    return puesto;
  }

  /** Los suyos, del más reciente al más antiguo. */
  async de(dueno: string): Promise<T[]> {
    return (await this.cajon.todos()).filter((x) => x.dueno === dueno).reverse();
  }
}
