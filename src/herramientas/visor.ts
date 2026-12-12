import { leerTabla, type Valor } from '../ingesta/tabla';
import type { Documento } from './tipos';

/** Una hoja del extracto lista para enseñarla como en Excel: letras de columna, número de fila y las filas citadas marcadas. */
export interface HojaVisor {
  nombre: string;
  columnas: string[];
  filas: { n: number; celdas: { texto: string; formula?: string }[]; citada: boolean }[];
  /** La hoja de la que salen las filas citadas. */
  principal: boolean;
  /** Se han dejado fuera filas por tamaño (solo pasa en ficheros muy grandes). */
  recortada: boolean;
}

const MAX_FILAS = 3000;
const MAX_COLUMNAS = 40;

/** Lee el original y devuelve sus hojas tal cual. No calcula nada: es para ver de dónde sale una cifra. */
export async function hojasParaVisor(doc: Documento, citadas: number[]): Promise<HojaVisor[]> {
  if (doc.tipo === 'pdf') throw new Error('Un PDF se enseña como PDF, no como tabla.');
  const tabla = await leerTabla(doc.bytes);
  const marcadas = new Set(citadas);
  // La hoja principal es la que tiene las filas citadas; si no se sabe, la más larga (la de movimientos).
  const larga = tabla.hojas.reduce((a, h, i) => (h.ultimaFila > tabla.hojas[a]!.ultimaFila ? i : a), 0);
  return tabla.hojas.map((h, i) => {
    let ancho = 0;
    for (const f of h.filas.values()) for (const c of f.keys()) ancho = Math.max(ancho, c);
    ancho = Math.min(ancho, MAX_COLUMNAS);
    const ultima = Math.min(h.ultimaFila, MAX_FILAS);
    const filas: HojaVisor['filas'] = [];
    for (let n = 1; n <= ultima; n++) {
      const f = h.filas.get(n);
      const celdas = Array.from({ length: ancho }, (_, j) => {
        const c = f?.get(j + 1);
        if (!c) return { texto: '' };
        return { texto: c.sinResultado ? '' : texto(c.valor), ...(c.formula ? { formula: c.formula } : {}) };
      });
      filas.push({ n, celdas, citada: i === larga && marcadas.has(n) });
    }
    return { nombre: h.nombre, columnas: Array.from({ length: ancho }, (_, j) => letra(j + 1)), filas, principal: i === larga, recortada: h.ultimaFila > MAX_FILAS };
  });
}

/** 1 → A, 27 → AA. */
export function letra(n: number): string {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/** Como lo enseñaría Excel en España: fechas dd/mm/aaaa y números con coma decimal, sin redondear. */
function texto(v: Valor): string {
  if (v === null) return '';
  if (v instanceof Date) return `${String(v.getUTCDate()).padStart(2, '0')}/${String(v.getUTCMonth() + 1).padStart(2, '0')}/${v.getUTCFullYear()}`;
  if (typeof v === 'number') return v.toLocaleString('es-ES', { maximumFractionDigits: 10, useGrouping: true });
  if (typeof v === 'boolean') return v ? 'VERDADERO' : 'FALSO';
  return v;
}
