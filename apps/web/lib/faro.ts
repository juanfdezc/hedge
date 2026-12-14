import { ejecutarHerramienta, type ResultadoHerramienta } from 'faro/herramientas';
import { controlesDe, datos } from './servidor';

/**
 * Llama a una herramienta por el guardián. Con `deFaro` (por defecto) aplica los interruptores que el gestor tenga
 * puestos a ese cliente; el panel de la cartera no los aplica, porque enseña datos del banco, no respuestas de Faro.
 */
export async function herramienta(cliente: string, nombre: string, entrada: unknown = {}, deFaro = true): Promise<ResultadoHerramienta> {
  return ejecutarHerramienta(nombre, entrada, { datos: await datos(), cliente, controles: deFaro ? await controlesDe(cliente) : {} });
}

/** Los datos de una herramienta para el panel; si no se puede (servicio, sin movimientos…), null. */
export async function datosPanel<T>(cliente: string, nombre: string, entrada: unknown = {}): Promise<T | null> {
  const r = await herramienta(cliente, nombre, entrada, false);
  return r.ok ? (r.datos as T) : null;
}

/**
 * Lo mismo para la consola de la gestora: de cada cliente ve lo que está en su entidad. Lo que el cliente tiene en otra
 * (decisión 77) es suyo y aquí no existe.
 */
export async function datosEntidad<T>(cliente: string, nombre: string, entrada: unknown = {}): Promise<T | null> {
  const r = await ejecutarHerramienta(nombre, entrada, { datos: await datos(), cliente, controles: {}, soloDeLaEntidad: true });
  return r.ok ? (r.datos as T) : null;
}
