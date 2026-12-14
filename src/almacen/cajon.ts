import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Un cajón de documentos JSON con clave. Es la puerta por la que Hedge guarda lo que no viene del banco: lo que aprende,
 * lo que escribe, lo que comparte… Cada almacén pone encima sus reglas y debajo hay un cajón: en memoria o en un fichero
 * (tests, evals y CLI) o en Postgres (la web). Las reglas se escriben una vez y valen para todos (docs/plataforma.md §7).
 *
 * El contrato (tests/contrato/cajon.ts) vale para cualquier implementación:
 * - lo que se lee es una copia: cambiarla no cambia lo guardado;
 * - `todos()` los da en el orden en que se crearon; `todos({ cliente: 'lucia-m' })`, solo los que tienen ese campo con ese
 *   texto (así no se trae un cajón entero para quedarse con lo de una persona); `todos({ estado: ['nuevo', 'visto'] })`, los
 *   que tienen uno de esos textos; y `todos(donde, { ultimos: 50 })`, solo los 50 creados más tarde (en su orden);
 * - `cambiar` lee, cambia y guarda de una vez: nadie más escribe esa clave entre medias;
 * - `crear` da la clave siguiente (`hilo-1`, `hilo-2`…) y guarda de una vez: dos a la vez no reciben la misma.
 *
 * En Postgres, `leer` y `todos` dan solo lo que puede ver quien ha entrado (las políticas de la tabla). Por eso un
 * almacén no numera contando lo que ve: pide la clave con `crear`, que cuenta también lo que no ve.
 */
export interface Cajon<T> {
  leer(clave: string): Promise<T | null>;
  /**
   * Todos, en el orden en que se crearon. Con `donde`, solo los que tienen cada uno de esos campos (de primer nivel) con ese
   * texto (o con uno de los de su lista). Con `ultimos`, solo esos últimos creados.
   */
  todos(donde?: Donde, op?: OpcionesTodos): Promise<T[]>;
  /**
   * `f` recibe el documento (null si no existe) y devuelve el nuevo, o null para quitarlo. Devuelve lo que queda guardado.
   * `f` tiene que ser pura y rápida: con Postgres corre dentro de una transacción y se puede repetir.
   */
  cambiar(clave: string, f: (actual: T | null) => T | null): Promise<T | null>;
  /**
   * Crea un documento con una clave nueva: `prefijo` y el número siguiente al mayor que haya con ese prefijo
   * (`acta-` → `acta-1`, `acta-2`…). `f` recibe la clave y devuelve el documento. Devuelve lo guardado.
   * El prefijo: letras minúsculas, cifras y guiones, y acaba en guion.
   */
  crear(prefijo: string, f: (clave: string) => T): Promise<T>;
}

/**
 * Qué documentos se piden: campo de primer nivel → el texto que tiene que valer, o la lista de los que valen. Varios
 * campos: todos a la vez. Una lista vacía no deja pasar ninguno.
 */
export type Donde = Readonly<Record<string, string | readonly string[]>>;

/** Cuántos: `ultimos`, los creados más tarde (un número entero de 1 en adelante). */
export interface OpcionesTodos {
  ultimos?: number;
}

/** El `ultimos` de unas opciones, comprobado; sin él, null. */
export function ultimosDe(op: OpcionesTodos | undefined): number | null {
  if (op?.ultimos === undefined) return null;
  if (!Number.isInteger(op.ultimos) || op.ultimos < 1) throw new Error('«ultimos» tiene que ser un número entero de 1 en adelante.');
  return op.ultimos;
}

/** ¿Vale este valor para lo que pide un campo de `Donde`? */
export function valeEn(valor: unknown, pide: string | readonly string[]): boolean {
  return typeof valor === 'string' && (typeof pide === 'string' ? valor === pide : pide.includes(valor));
}

/** Un campo de `Donde` bien escrito (va dentro de una consulta: no puede ser cualquier cosa). */
export const CAMPO_DONDE = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;

/** Los pares de un `Donde`, comprobados: el nombre del campo y un texto (o una lista de textos). */
export function paresDe(donde: Donde | undefined): [string, string | readonly string[]][] {
  const pares = Object.entries(donde ?? {});
  for (const [campo, vale] of pares) {
    if (!CAMPO_DONDE.test(campo)) throw new Error(`«${campo}» no vale como campo para buscar en un cajón.`);
    const textos = Array.isArray(vale) ? vale : [vale];
    if (!textos.every((x) => typeof x === 'string')) throw new Error(`En un cajón se busca por un texto: «${campo}» no lo es.`);
  }
  return pares;
}

/** Un prefijo de `crear` bien escrito: `hilo-`, `obj-`, `acta-`. */
export const PREFIJO_CLAVE = /^[a-z][a-z0-9-]{0,30}-$/;

/** El número siguiente al mayor de las claves `prefijo<número>`. */
export function siguienteNumero(claves: Iterable<string>, prefijo: string): number {
  let mayor = 0;
  for (const k of claves) {
    if (!k.startsWith(prefijo)) continue;
    const resto = k.slice(prefijo.length);
    if (/^[0-9]{1,15}$/.test(resto)) mayor = Math.max(mayor, Number(resto));
  }
  return mayor + 1;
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

/**
 * Varios cajones en un mismo fichero JSON: un objeto con una lista por cajón (`{version: 1, objetivos: […], notas: […]}`).
 * Lo demás del objeto (la versión) se conserva. Sin ruta, solo en el proceso. `semilla`: lo de partida si el fichero
 * aún no existe; `vacio`: el objeto de un fichero nuevo, sin listas.
 */
export function cajonesEnFichero(ruta: string | null, op: { semilla?: () => Record<string, unknown>; vacio?: Record<string, unknown> } = {}) {
  let objeto: Record<string, unknown> | null = null;
  const mapas = new Map<string, Map<string, unknown>>();
  const cargar = () => (objeto ??= copia(ruta && existsSync(ruta) ? (JSON.parse(readFileSync(ruta, 'utf8')) as Record<string, unknown>) : op.semilla?.() ?? op.vacio ?? {}));
  const guardar = () => {
    if (!ruta) return;
    const o = cargar();
    for (const [lista, m] of mapas) o[lista] = [...m.values()];
    mkdirSync(dirname(ruta), { recursive: true });
    writeFileSync(ruta, `${JSON.stringify(o, null, 1)}\n`);
  };
  return {
    /** El cajón de una de las listas del fichero. `clave`: la de cada documento. */
    cajon<T>(lista: string, clave: (doc: T) => string): Cajon<T> {
      const mapa = () => {
        let m = mapas.get(lista);
        if (!m) {
          m = new Map(((cargar()[lista] as T[] | undefined) ?? []).map((d) => [clave(d), copia(d)]));
          mapas.set(lista, m);
        }
        return m as Map<string, T>;
      };
      return cajonCon(mapa, guardar);
    },
  };
}

function cajonCon<T>(mapa: Map<string, T> | (() => Map<string, T>), guardar: (m: Map<string, T>) => void): Cajon<T> {
  const m = () => (typeof mapa === 'function' ? mapa() : mapa);
  return {
    async leer(clave) {
      const d = m().get(clave);
      return d === undefined ? null : copia(d);
    },
    async todos(donde, op) {
      const pares = paresDe(donde);
      const ultimos = ultimosDe(op);
      const docs = [...m().values()];
      const quedan = pares.length ? docs.filter((d) => pares.every(([campo, vale]) => valeEn((d as Record<string, unknown> | null)?.[campo], vale))) : docs;
      return (ultimos === null ? quedan : quedan.slice(-ultimos)).map(copia);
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
    // Igual: se mira el número y se guarda sin esperar a nada entre medias.
    async crear(prefijo, f) {
      if (!PREFIJO_CLAVE.test(prefijo)) throw new Error(`«${prefijo}» no vale como prefijo de una clave.`);
      const docs = m();
      const clave = `${prefijo}${siguienteNumero(docs.keys(), prefijo)}`;
      const nuevo = copia(f(clave));
      docs.set(clave, nuevo);
      guardar(docs);
      return copia(nuevo);
    },
  };
}
