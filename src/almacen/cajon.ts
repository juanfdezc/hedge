import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Un cajón de documentos JSON con clave. Es la puerta por la que Hedge guarda lo que no viene del banco: lo que aprende,
 * lo que escribe, lo que comparte… Cada almacén pone encima sus reglas y debajo hay un cajón: en memoria o en un fichero
 * (tests, evals y CLI) o en Postgres (la web). Las reglas se escriben una vez y valen para todos (docs/plataforma.md §7).
 *
 * El contrato (tests/contrato/cajon.ts) vale para cualquier implementación:
 * - lo que se lee es una copia: cambiarla no cambia lo guardado;
 * - `todos()` los da en el orden en que se crearon;
 * - `cambiar` lee, cambia y guarda de una vez: nadie más escribe esa clave entre medias.
 */
export interface Cajon<T> {
  leer(clave: string): Promise<T | null>;
  todos(): Promise<T[]>;
  /**
   * `f` recibe el documento (null si no existe) y devuelve el nuevo, o null para quitarlo. Devuelve lo que queda guardado.
   * `f` tiene que ser pura y rápida: con Postgres corre dentro de una transacción y se puede repetir.
   */
  cambiar(clave: string, f: (actual: T | null) => T | null): Promise<T | null>;
}

const copia = <T>(x: T): T => structuredClone(x);

/**
 * En memoria: tests, evals y lo que no tiene que sobrevivir al proceso. `inicial`, lo de partida (clave → documento).
 * `max`: como mucho tantos; al pasarse se va el que se creó primero (para que la memoria del proceso no crezca sin fin).
 */
export function cajonEnMemoria<T>(inicial: Iterable<[string, T]> = [], op: { max?: number } = {}): Cajon<T> {
  return cajonCon(new Map([...inicial].map(([k, v]) => [k, copia(v)])), (m) => {
    while (op.max !== undefined && m.size > op.max) m.delete(m.keys().next().value!);
  });
}

/** Cómo es el fichero de un cajón: los ficheros que ya existen (y los de la demo, en git) conservan su forma. */
export interface FormaFichero<T> {
  /** Del JSON del fichero, los documentos en orden. */
  leer(json: unknown): T[];
  /** De los documentos, el JSON que se escribe. */
  escribir(docs: T[]): unknown;
  /** La clave de un documento. */
  clave(doc: T): string;
}

/**
 * En un fichero JSON: se lee la primera vez que hace falta y se escribe entero en cada cambio. Vale para un solo
 * proceso (la CLI, los tests, la web en local). `semilla`: lo de partida si el fichero aún no existe (la demo).
 */
export function cajonEnFichero<T>(ruta: string, forma: FormaFichero<T>, semilla?: () => T[]): Cajon<T> {
  let docs: Map<string, T> | null = null;
  const cargar = () => {
    if (docs) return docs;
    const lista = existsSync(ruta) ? forma.leer(JSON.parse(readFileSync(ruta, 'utf8'))) : semilla?.() ?? [];
    docs = new Map(lista.map((d) => [forma.clave(d), copia(d)]));
    return docs;
  };
  const guardar = (m: Map<string, T>) => {
    mkdirSync(dirname(ruta), { recursive: true });
    writeFileSync(ruta, `${JSON.stringify(forma.escribir([...m.values()]), null, 1)}\n`);
  };
  return cajonCon(cargar, guardar);
}

function cajonCon<T>(mapa: Map<string, T> | (() => Map<string, T>), guardar: (m: Map<string, T>) => void): Cajon<T> {
  const m = () => (typeof mapa === 'function' ? mapa() : mapa);
  return {
    async leer(clave) {
      const d = m().get(clave);
      return d === undefined ? null : copia(d);
    },
    async todos() {
      return [...m().values()].map(copia);
    },
    // Sin ningún `await` entre leer y escribir: dentro de un proceso, nadie se cuela.
    async cambiar(clave, f) {
      const docs = m();
      const actual = docs.get(clave);
      const nuevo = f(actual === undefined ? null : copia(actual));
      if (nuevo === null) {
        if (actual === undefined) return null;
        docs.delete(clave);
      } else docs.set(clave, copia(nuevo));
      guardar(docs);
      return nuevo === null ? null : copia(nuevo);
    },
  };
}
