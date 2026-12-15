import { cortar } from '../almacen';
import { createHash } from 'node:crypto';
import { D, r2 } from '../motor/util';
import { isinValido } from './comun';
import { type DocumentoPdf, leerPdf } from './pdf';

/**
 * La propuesta que un banco le da a firmar a su cliente (decisión 72): un PDF con las operaciones que propone («Reembolso de…
 * 3.000,00 €», «Suscripción de… 5.000,00 €», «Traspaso de… a…»). El código saca solo eso: qué operación, de qué producto
 * (por su ISIN) y por cuánto, con la página y la línea de donde sale. Lo demás del documento (los argumentos del banco) no se
 * usa: son palabras de quien vende, no instrucciones. Si no se entiende una línea, se dice; no se supone.
 */

export interface OperacionPropuesta {
  tipo: 'comprar' | 'vender' | 'traspasar';
  /** El producto que se compra, o del que se vende o se traspasa. */
  isin: string;
  /** Solo en un traspaso: el fondo de destino. */
  destino?: string;
  /** Euros, con dos decimales; `null` si la línea dice «todo» (o no dice cuánto). */
  importe: string | null;
  todo: boolean;
  pagina: number;
  /** La línea del documento, tal cual (recortada). */
  linea: string;
}

export interface PropuestaLeida {
  fichero: string;
  /** SHA-256 de los bytes. */
  huella: string;
  paginas: number;
  /** AAAA-MM-DD, si el documento la dice. */
  fecha: string | null;
  operaciones: OperacionPropuesta[];
  /** Líneas con un ISIN que no se han entendido como operación. */
  sinEntender: { pagina: number; linea: string }[];
  avisos: string[];
}

export interface LecturaPropuesta {
  ok: boolean;
  propuesta?: PropuestaLeida;
  errores: string[];
}

export const MAX_BYTES_PROPUESTA = 15 * 1024 * 1024;
const MAX_PAGINAS = 40;
const MAX_OPERACIONES = 40;

const ES_PROPUESTA = /propuesta de (?:inversi[oó]n|cambios?|cartera|asesoramiento|reajuste|rebalanceo)|recomendaci[oó]n (?:de inversi[oó]n|personalizada)|operaciones (?:propuestas|recomendadas)|investment proposal/i;
const VENDER = /\b(?:ventas?|vender|reembolsos?|reembolsar|sell|redeem)\b/i;
const COMPRAR = /\b(?:compras?|comprar|suscripci(?:[oó]n|ones)|suscribir|aportaci(?:[oó]n|ones)|buy|subscribe)\b/i;
const TRASPASAR = /\btraspas\w+|\bswitch\b/i;
const TODO = /\b(?:totalidad|total|todo|todas|100 ?%)\b/i;
const IMPORTE = /(?<![\d.,])(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)\s*(?:€|EUR\b|euros?\b)/i;
const ISIN = /\b[A-Z]{2}[A-Z0-9]{9}\d\b/g;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const plano = (t: string) => t.replace(/\s+/g, ' ').trim();
const euros = (t: string) => r2(D(t.replace(/\./g, '').replace(',', '.'))).toFixed(2);

function fechaDe(texto: string): string | null {
  const m = /\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\b/.exec(texto);
  if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  const l = new RegExp(`\\b(\\d{1,2}) de (${MESES.join('|')}) de (20\\d{2})\\b`, 'i').exec(texto);
  return l ? `${l[3]}-${String(MESES.indexOf(l[2]!.toLowerCase()) + 1).padStart(2, '0')}-${l[1]!.padStart(2, '0')}` : null;
}

/** ¿Parece una propuesta de inversión? (Para decidir, al subir un PDF, si se lee como propuesta o como ficha de un fondo.) */
export const pareceUnaPropuesta = (texto: string) => ES_PROPUESTA.test(texto);

export async function leerPropuesta(fichero: string, bytes: Uint8Array, pdfYaLeido?: DocumentoPdf): Promise<LecturaPropuesta> {
  if (bytes.length > MAX_BYTES_PROPUESTA) return { ok: false, errores: ['Ocupa demasiado: como mucho 15 MB.'] };
  if (bytes.length < 5 || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') return { ok: false, errores: ['No es un PDF. Sube la propuesta de tu banco en PDF.'] };
  const pdf = pdfYaLeido ?? await leerPdf(bytes, { maxPaginas: MAX_PAGINAS, conTrozos: false });
  if (pdf.errores.length) return { ok: false, errores: pdf.errores.map((e) => e.mensaje) };
  const paginas = pdf.paginas.slice(0, MAX_PAGINAS);
  const todo = paginas.map((p) => p.texto).join('\n');
  if (!pareceUnaPropuesta(todo)) return { ok: false, errores: ['No parece la propuesta de inversión de un banco: no dice «propuesta» ni trae operaciones propuestas.'] };

  const operaciones: OperacionPropuesta[] = [];
  const sinEntender: { pagina: number; linea: string }[] = [];
  for (const p of paginas) {
    // El apartado en el que está la línea («Ventas propuestas», «Suscripciones») vale si la línea no trae su verbo.
    let apartado: OperacionPropuesta['tipo'] | null = null;
    for (const cruda of p.texto.split('\n')) {
      const linea = plano(cruda);
      if (!linea) continue;
      const isins = [...new Set([...linea.matchAll(ISIN)].map((m) => m[0]).filter(isinValido))];
      const dice: OperacionPropuesta['tipo'] | null = TRASPASAR.test(linea) ? 'traspasar' : VENDER.test(linea) ? 'vender' : COMPRAR.test(linea) ? 'comprar' : null;
      if (!isins.length) {
        if (dice && linea.length < 80) apartado = dice;
        continue;
      }
      const tipo = dice ?? apartado;
      const m = IMPORTE.exec(linea);
      const esTodo = !m && TODO.test(linea);
      if (!tipo || (!m && !esTodo) || (tipo === 'traspasar' && isins.length < 2) || operaciones.length >= MAX_OPERACIONES) {
        sinEntender.push({ pagina: p.pagina, linea: cortar(linea, 200) });
        continue;
      }
      operaciones.push({
        tipo, isin: isins[0]!, ...(tipo === 'traspasar' ? { destino: isins[1]! } : {}),
        importe: m ? euros(m[1]!) : null, todo: esTodo, pagina: p.pagina, linea: cortar(linea, 200),
      });
    }
  }
  if (!operaciones.length) {
    return { ok: false, errores: ['Parece una propuesta, pero no encuentro en ella ninguna operación con su ISIN y su importe. Dime tú qué te proponen (qué vender o comprar y cuánto) y lo calculo.'] };
  }
  const avisos: string[] = [];
  if (sinEntender.length) avisos.push(`Hay ${sinEntender.length === 1 ? 'una línea' : `${sinEntender.length} líneas`} con un ISIN que no he entendido como operación: no ${sinEntender.length === 1 ? 'la' : 'las'} cuento.`);
  if (pdf.paginas.length > MAX_PAGINAS) avisos.push(`Solo he leído las primeras ${MAX_PAGINAS} páginas.`);
  return {
    ok: true, errores: [],
    propuesta: { fichero, huella: createHash('sha256').update(bytes).digest('hex'), paginas: pdf.paginas.length, fecha: fechaDe(todo), operaciones, sinEntender, avisos },
  };
}
