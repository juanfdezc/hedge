import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * El acta de una sesión MCP: qué pidió el harness y qué le contestó Hedge, sin texto ni datos del cliente.
 * Sirve para calificar al harness (¿pasa el borrador por comprobar_cifras?, ¿insiste cuando el guardián dice que no?),
 * que es la mitad de la conformidad que no se puede probar desde el servidor (decisión 64).
 */
export type LineaActa =
  | { tipo: 'inicio'; t: string; sesion: string; cliente: string; harness: string; version: string; protocolo?: string }
  | { tipo: 'prompt'; t: string; sesion: string; cliente: string; nombre: string }
  | {
      tipo: 'llamada'; t: string; sesion: string; cliente: string; herramienta: string; ok: boolean;
      /** Por qué no (el motivo del guardián, o «desconocida» si la herramienta no existe). */
      motivo?: string;
      /** Cuántas cifras devolvió. */
      cifras?: number;
      /** Solo en comprobar_cifras: qué encontró el auditor, en recuentos. */
      comprobar?: {
        referencias: number; aMano: number; sinOrigen: number; desconocidas: number; afirmaciones: number; acciones: number; recomendaciones: number;
      };
    };

/** Lo que reparte el acta: una función que apunta cada línea (en un fichero, o en la base: por eso puede tardar). */
export type Apuntar = (l: LineaActa) => void | Promise<void>;

/** Apunta cada línea como JSON en un fichero (una por línea). Crea la carpeta si hace falta. */
export function actaEnFichero(ruta: string): Apuntar {
  mkdirSync(dirname(ruta), { recursive: true });
  return (l) => appendFileSync(ruta, `${JSON.stringify(l)}\n`);
}

/** Lee un acta: las líneas que no son JSON se cuentan aparte, no rompen la lectura. */
export function leerActa(texto: string): { lineas: LineaActa[]; rotas: number } {
  const lineas: LineaActa[] = [];
  let rotas = 0;
  for (const s of texto.split('\n').map((x) => x.trim()).filter(Boolean)) {
    try {
      lineas.push(JSON.parse(s) as LineaActa);
    } catch {
      rotas++;
    }
  }
  return { lineas, rotas };
}
