import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Un diario: solo se añade, en orden, y no se cambia lo escrito. Para lo que tiene que quedar como pasó: el registro de
 * cumplimiento (encadenado), las dudas de los clientes, el acta de un asistente por MCP.
 *
 * El contrato (tests/contrato/diario.ts):
 * - `anadir` decide la línea nueva viendo la última y cuántas hay, de una vez: dos que añaden a la vez no se pisan ni
 *   ven la misma «última» (así una cadena de huellas no se rompe con dos instancias);
 * - `todas()` las da en el orden en que entraron; lo que se lee es una copia.
 */
export interface Diario<T> {
  /** `f` tiene que ser pura y rápida: con Postgres corre con el diario bloqueado. Devuelve la línea añadida. */
  anadir(f: (ultima: T | null, cuantas: number) => T): Promise<T>;
  todas(): Promise<T[]>;
}

const copia = <T>(x: T): T => structuredClone(x);

export interface OpcionesDiario {
  /** Como mucho las últimas tantas (para ver tendencias, no un archivo). Un diario que tiene que quedar entero no lo pone. */
  max?: number;
}

export function diarioEnMemoria<T>(inicial: T[] = [], op: OpcionesDiario = {}): Diario<T> {
  return diarioCon(inicial.map(copia), () => {}, op);
}

/**
 * En un fichero, una línea JSON por apunte (JSONL): añadir es escribir al final, y se nota si alguien toca lo de antes.
 * Con `max` el fichero se reescribe al pasarse. Vale para un solo proceso.
 */
export function diarioEnFichero<T>(ruta: string, op: OpcionesDiario = {}): Diario<T> {
  let lineas: T[] | null = null;
  const cargar = () => (lineas ??= existsSync(ruta) ? readFileSync(ruta, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as T) : []);
  return diarioCon(cargar, (todas, nueva, recortado) => {
    mkdirSync(dirname(ruta), { recursive: true });
    if (recortado) writeFileSync(ruta, todas.map((l) => `${JSON.stringify(l)}\n`).join(''));
    else appendFileSync(ruta, `${JSON.stringify(nueva)}\n`);
  }, op);
}

function diarioCon<T>(lista: T[] | (() => T[]), guardar: (todas: T[], nueva: T, recortado: boolean) => void, op: OpcionesDiario): Diario<T> {
  const l = () => (typeof lista === 'function' ? lista() : lista);
  return {
    // Sin ningún `await` entre mirar la última y escribir: dentro de un proceso, nadie se cuela.
    async anadir(f) {
      const todas = l();
      const ultima = todas.at(-1);
      const nueva = copia(f(ultima === undefined ? null : copia(ultima), todas.length));
      todas.push(nueva);
      const recortado = op.max !== undefined && todas.length > op.max;
      if (recortado) todas.splice(0, todas.length - op.max!);
      guardar(todas, nueva, recortado);
      return copia(nueva);
    },
    async todas() {
      return l().map(copia);
    },
  };
}
