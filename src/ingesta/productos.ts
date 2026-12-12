import type { Producto } from '../motor';

export interface FichaProducto extends Producto {
  /** La ficha se ha deducido del nombre: hay que confirmarla antes de fiarse de la regla de recompra. */
  clasificacion_supuesta?: boolean;
}

export type Catalogo = Record<string, FichaProducto>;

/** Palabra completa, también con tildes (\b de JavaScript no trata "é" como letra). */
const palabras = (alternativas: string) => new RegExp(`(?<![\\p{L}\\d])(${alternativas})(?![\\p{L}\\d])`, 'iu');
const RENTA_FIJA = palabras('bond|bonos?|renta fija|fixed income|treasury|gov|government|aggregate|credit|cr[eé]dito|money market|monetario|s[eé]curit[eé]|corto plazo|short[- ]term|deuda');
const ORO = palabras('gold|oro|xetra-gold');
const ALTERNATIVOS = palabras('alternativ[oe]s?|hedge fund|retorno absoluto|absolute return|market neutral|long[/ ]short|commodity|commodities|materias primas');

/**
 * Ficha de un ISIN que no está en el catálogo, deducida de su nombre y de cómo se opera:
 * ETF/ETC (o con comisión de mercado) cotizan; el resto se trata como fondo no cotizado.
 */
export function clasificarProducto(nombre: string, conComision: boolean): FichaProducto {
  const tipo: Producto['tipo'] = /\bETC\b/i.test(nombre) ? 'etc' : /\bETF\b/i.test(nombre) || /\b(xetra|bme|euronext)\b/i.test(nombre) ? 'etf' : conComision ? 'etf' : 'fondo';
  const clase: Producto['clase'] = ORO.test(nombre) ? 'oro' : RENTA_FIJA.test(nombre) ? 'renta_fija' : ALTERNATIVOS.test(nombre) ? 'alternativos' : 'renta_variable';
  return { nombre: nombre.replace(/\s*\((xetra|bme|euronext)[^)]*\)\s*$/i, '').trim(), tipo, cotiza: tipo !== 'fondo', clase, clasificacion_supuesta: true };
}
