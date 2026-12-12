import { createHash } from 'node:crypto';
import { normalizar } from './comun';

/**
 * Productos que llegan sin ISIN (algunos bancos solo dan el nombre o el ticker). Se identifican sin modelo:
 * 1. por otra fila del mismo fichero que sí trae el ISIN (mismo ticker o mismo nombre);
 * 2. por el catálogo, si el nombre coincide o uno contiene al otro y solo hay un candidato;
 * 3. si no, con un identificador propio de Faro, estable: el mismo nombre da siempre el mismo.
 * Nunca se adivina entre dos candidatos (p. ej. la clase Acc y la Dist del mismo fondo).
 */

/** Prefijo de los identificadores de Faro: QZ es un código de país reservado para uso privado (ISO 3166), ningún ISIN real lo lleva. */
export const PREFIJO_SINTETICO = 'QZ';
export const esSintetico = (isin: string) => isin.startsWith(PREFIJO_SINTETICO);

/** Dígito de control de un ISIN (Luhn sobre los dígitos, con las letras como 10-35). */
function digitoControl(sin: string): number {
  const digitos = [...sin].map((c) => (c >= 'A' ? String(c.charCodeAt(0) - 55) : c)).join('');
  let suma = 0;
  for (let i = 0; i < digitos.length; i++) {
    let n = Number(digitos[digitos.length - 1 - i]);
    if (i % 2 === 0) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    suma += n;
  }
  return (10 - (suma % 10)) % 10;
}

/** Identificador con forma de ISIN (pasa la validación y cabe en ref.productos), derivado del nombre o del ticker. */
export function identificadorSintetico(clave: string): string {
  const h = BigInt(`0x${createHash('sha256').update(normalizar(clave).replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16)}`);
  const cuerpo = PREFIJO_SINTETICO + h.toString(36).toUpperCase().padStart(9, '0').slice(-9);
  return cuerpo + digitoControl(cuerpo);
}

const VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'the', 'of', 'and', 'fi', 'fund', 'fondo', 'class', 'clase', 'ucits', 'sicav', 'plc', 'sa', 'inc', 'ltd']);
export const palabrasDe = (s: string) =>
  new Set(normalizar(s).replace(/[^a-z0-9]+/g, ' ').split(' ').filter((t) => t && !VACIAS.has(t)));

const contiene = (a: Set<string>, b: Set<string>) => [...b].every((t) => a.has(t));

export interface Identificado {
  isin: string;
  como: 'fichero' | 'catalogo' | 'sintetico' | 'ambiguo';
  /** Nombre con el que se ha casado (catálogo o fila del fichero). */
  nombre?: string;
  candidatos?: string[];
}

/** Busca el ISIN de un nombre entre productos conocidos ({isin, nombre}). */
export function buscarPorNombre(nombre: string, conocidos: { isin: string; nombre: string }[]): { isin: string; nombre: string } | { ambiguos: string[] } | null {
  const exacto = conocidos.filter((c) => normalizar(c.nombre) === normalizar(nombre));
  if (new Set(exacto.map((c) => c.isin)).size === 1) return exacto[0]!;
  const p = palabrasDe(nombre);
  if (p.size < 2) return null;
  const encajan = conocidos.filter((c) => {
    const q = palabrasDe(c.nombre);
    return q.size >= 2 && (contiene(q, p) || contiene(p, q));
  });
  const isins = [...new Set(encajan.map((c) => c.isin))];
  if (isins.length === 1) return encajan[0]!;
  return isins.length > 1 ? { ambiguos: isins } : null;
}

/**
 * Identifica un producto sin ISIN. `delFichero` son los productos con ISIN del mismo extracto (con su ticker, si hay);
 * `catalogo`, los productos que Faro ya conoce.
 */
export function identificar(
  nombre: string, ticker: string | null,
  delFichero: { isin: string; nombre: string; ticker: string | null }[],
  catalogo: { isin: string; nombre: string }[],
): Identificado {
  if (ticker) {
    const t = delFichero.find((x) => x.ticker && x.ticker.toUpperCase() === ticker.toUpperCase());
    if (t) return { isin: t.isin, como: 'fichero', nombre: t.nombre };
  }
  for (const [lista, como] of [[delFichero, 'fichero'], [catalogo, 'catalogo']] as const) {
    const r = buscarPorNombre(nombre, lista);
    if (r && 'isin' in r) return { isin: r.isin, como, nombre: r.nombre };
    if (r) return { isin: identificadorSintetico(ticker || nombre), como: 'ambiguo', candidatos: r.ambiguos };
  }
  return { isin: identificadorSintetico(ticker || nombre), como: 'sintetico' };
}
