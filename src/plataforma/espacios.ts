/**
 * Los espacios de visitante (docs/plataforma.md §4, decisión 89): se abren desde la web (`Plataforma.abrirEspacio`) y los
 * borra el servicio cuando caducan. Borrar un espacio borra todo lo suyo (en cascada); un fichero que ya no conoce ningún
 * espacio se borra también, y su contenido, de donde esté (una carpeta en local, Storage en la nube).
 */
import type { Sql } from './base';
import { escrituraEn } from './datos-postgres';
import type { Originales } from './originales';

export interface Caducados {
  /** Cuántos espacios se han borrado. */
  espacios: number;
  /** Cuántos ficheros se han quedado sin nadie y se han borrado, con su contenido. */
  ficheros: number;
  /** Los que no se han podido borrar de donde estaban (se intentará otra vez: la huella ya no está en la base). */
  errores: string[];
}

/** Borra los espacios de visitante caducados. `servicio`: una conexión que puede ponerse en el papel del servicio. */
export async function caducarEspacios(servicio: Sql, op: { originales?: Originales; ahora?: Date } = {}): Promise<Caducados> {
  const r = await escrituraEn(servicio).hacer((llamar) =>
    llamar<{ espacios: number; huellas: string[] }>('faro_caducar_espacios', op.ahora ? { ahora: op.ahora.toISOString() } : {}));
  const errores: string[] = [];
  if (op.originales) {
    for (const h of r.huellas ?? []) {
      await op.originales.quitar(h).catch((e: unknown) => errores.push(`${h.slice(0, 12)}…: ${e instanceof Error ? e.message : String(e)}`));
    }
  }
  return { espacios: r.espacios, ficheros: (r.huellas ?? []).length, errores };
}
