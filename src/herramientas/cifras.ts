import Decimal from 'decimal.js';
import { r2 } from '../motor';
import type { Cifra, Evidencia, OrigenMemoria } from './tipos';

/**
 * Apunta cada cifra en el momento de calcularla, con su evidencia, y devuelve el texto
 * que va en los datos de la herramienta. Así los datos y la lista del auditor no pueden divergir.
 */
export class Registro {
  readonly cifras: Cifra[] = [];
  constructor(private prefijo: string) {}

  private apuntar(id: string, etiqueta: string, valor: string, unidad: Cifra['unidad'], evidencias: Evidencia[], calculo?: string) {
    this.cifras.push({ id: `${this.prefijo}.${id}`, etiqueta, valor, unidad, evidencias, ...(calculo ? { calculo } : {}) });
    return valor;
  }

  /** Una cifra ya calculada y guardada (la hoja de un acta): se apunta tal cual estaba, sin volver a redondear. */
  guardada(id: string, c: Pick<Cifra, 'etiqueta' | 'valor' | 'unidad' | 'calculo'>, ev: Evidencia[]) {
    return this.apuntar(id, c.etiqueta, c.valor, c.unidad, ev, c.calculo);
  }

  /** Euros con dos decimales. */
  eur(id: string, etiqueta: string, v: Decimal.Value, ev: Evidencia[], calculo?: string) {
    return this.apuntar(id, etiqueta, r2(new Decimal(v)).toFixed(2), 'EUR', ev, calculo);
  }

  /** Porcentaje con un decimal a partir de una fracción (0,789 → "78.9"). */
  pct(id: string, etiqueta: string, fraccion: Decimal.Value, ev: Evidencia[], calculo?: string) {
    return this.apuntar(id, etiqueta, new Decimal(fraccion).mul(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1), '%', ev, calculo);
  }

  /** Porcentaje que ya viene en % (p. ej. del informe o del comité). */
  pctDirecto(id: string, etiqueta: string, v: Decimal.Value, ev: Evidencia[], calculo?: string) {
    return this.apuntar(id, etiqueta, new Decimal(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toString(), '%', ev, calculo);
  }

  /** Porcentaje que ya viene en %, con los decimales fijos que se enseñan (costes de un KID: 0,10 %). */
  pctDec(id: string, etiqueta: string, v: Decimal.Value, decimales: number, ev: Evidencia[], calculo?: string) {
    return this.apuntar(id, etiqueta, new Decimal(v).toDecimalPlaces(decimales, Decimal.ROUND_HALF_UP).toFixed(decimales), '%', ev, calculo);
  }

  /** Puntos porcentuales con un decimal. */
  pp(id: string, etiqueta: string, v: Decimal.Value, ev: Evidencia[], calculo?: string) {
    return this.apuntar(id, etiqueta, new Decimal(v).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1), 'pp', ev, calculo);
  }

  participaciones(id: string, etiqueta: string, v: Decimal.Value, ev: Evidencia[]) {
    return this.apuntar(id, etiqueta, new Decimal(v).toDecimalPlaces(6).toString(), 'participaciones', ev);
  }

  /** Un nivel de mercado en su unidad (105 $ el barril, 159 yenes por dólar): tal cual, sin redondear. */
  nivel(id: string, etiqueta: string, v: Decimal.Value, ev: Evidencia[], calculo?: string) {
    return this.apuntar(id, etiqueta, new Decimal(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toString(), 'nivel', ev, calculo);
  }

  dias(id: string, etiqueta: string, v: number, ev: Evidencia[], calculo?: string) {
    return this.apuntar(id, etiqueta, String(v), 'dias', ev, calculo);
  }
}

/** La fuente en una línea, como la ve el cliente: "Movimientos.xlsx · filas 3, 7", "Informe.pdf · p. 7"… */
export function textoEvidencia(e: Evidencia): string {
  if (e.tipo === 'excel') {
    const f = e.filas.length > 6 ? `${e.filas.slice(0, 3).join(', ')} … ${e.filas.at(-1)} (${e.filas.length})` : e.filas.join(', ');
    return `${e.fichero} · fila${e.filas.length > 1 ? 's' : ''} ${f}`;
  }
  if (e.tipo === 'pdf') return `${e.fichero} · p. ${e.pagina}`;
  if (e.tipo === 'publico') return `${e.organismo}: ${e.texto}`;
  if (e.tipo === 'apuntado') return `apuntado por ${e.quien === 'cliente' ? 'el cliente' : e.quien === 'gestora' ? 'su gestora' : 'la entidad'}: ${e.texto}`;
  return e.tipo === 'norma' ? e.texto : e.tipo === 'entidad' ? `dato de la entidad: ${e.texto}` : `supuesto: ${e.texto}`;
}

export const excel = (fichero: string, filas: number[]): Evidencia => ({ tipo: 'excel', fichero, filas: [...new Set(filas)].sort((a, b) => a - b) });
export const pdf = (fichero: string, pagina: number): Evidencia => ({ tipo: 'pdf', fichero, pagina });
export const norma = (texto: string): Evidencia => ({ tipo: 'norma', texto });
export const supuesto = (texto: string): Evidencia => ({ tipo: 'supuesto', texto });
export const entidad = (texto: string): Evidencia => ({ tipo: 'entidad', texto });
export const apuntado = (quien: OrigenMemoria, texto: string): Evidencia => ({ tipo: 'apuntado', quien, texto });
