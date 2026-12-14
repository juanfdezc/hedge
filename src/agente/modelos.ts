/**
 * Qué modelo contesta en el chat y cuánto cuesta. El modelo y el esfuerzo se cambian por variable de entorno
 * (`FARO_MODELO`, `FARO_ESFUERZO`) sin tocar el código: así se compara Opus con Sonnet en los evals y se elige
 * en el despliegue. Los precios sirven para el informe de los evals y para el presupuesto diario (los topes).
 */

/** El modelo del chat si nadie dice otro. */
export const MODELO = 'claude-opus-5-5';

export const ESFUERZOS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Esfuerzo = (typeof ESFUERZOS)[number];
/** El esfuerzo si nadie dice otro: el punto de partida para un agente con herramientas, en Opus 5.5 y en Sonnet 5.5. */
export const ESFUERZO: Esfuerzo = 'medium';

/** Dólares por millón de tokens. La caché escrita es la de 5 minutos (1,25 veces la entrada). */
export interface PrecioModelo {
  entrada: number;
  salida: number;
  cacheLeida: number;
  cacheEscrita: number;
}

/**
 * Precios de la API de Anthropic a 03/11/2026. Un modelo que no está aquí se puede usar, pero su coste no se calcula (para
 * el presupuesto diario cuenta como el más caro). El de Haiku (el enrutador) es el de peticiones de hasta 100.000 tokens;
 * no usa caché y esos dos precios van por lo alto.
 */
export const PRECIOS: Record<string, PrecioModelo> = {
  'claude-haiku-5-5': { entrada: 0.1, salida: 0.5, cacheLeida: 0.1, cacheEscrita: 0.125 },
  'claude-opus-5-5': { entrada: 4, salida: 20, cacheLeida: 0.2, cacheEscrita: 5 },
  'claude-sonnet-5-5': { entrada: 2, salida: 10, cacheLeida: 0.1, cacheEscrita: 2.5 },
};

export interface Uso {
  entrada: number;
  salida: number;
  cacheLeida: number;
  cacheEscrita: number;
}

type Entorno = Record<string, string | undefined>;

/** El modelo del chat: `FARO_MODELO` o el de por defecto. Un valor que no es un identificador de Claude es un error claro. */
export function modeloChat(env: Entorno = process.env): string {
  const m = env.FARO_MODELO?.trim();
  if (!m) return MODELO;
  if (!/^claude-[a-z0-9-]+$/.test(m)) throw new Error(`FARO_MODELO no es un modelo de Claude: «${m}». Por ejemplo, claude-opus-5-5 o claude-sonnet-5-5.`);
  return m;
}

/** El esfuerzo del chat: `FARO_ESFUERZO` o el de por defecto. */
export function esfuerzoChat(env: Entorno = process.env): Esfuerzo {
  const e = env.FARO_ESFUERZO?.trim();
  if (!e) return ESFUERZO;
  if (!(ESFUERZOS as readonly string[]).includes(e)) throw new Error(`FARO_ESFUERZO tiene que ser uno de: ${ESFUERZOS.join(', ')}. Es «${e}».`);
  return e as Esfuerzo;
}

/** Lo que cuestan esos tokens con ese modelo, en dólares; null si no se conoce su precio. */
export function costeUso(uso: Uso, modelo: string): number | null {
  const p = PRECIOS[modelo];
  if (!p) return null;
  return (uso.entrada * p.entrada + uso.salida * p.salida + uso.cacheLeida * p.cacheLeida + uso.cacheEscrita * p.cacheEscrita) / 1e6;
}
