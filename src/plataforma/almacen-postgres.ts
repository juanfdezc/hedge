/**
 * El cajón y el diario (src/almacen), en Postgres. Son las dos únicas puertas por las que Hedge guarda lo suyo, así
 * que con estas dos todos los almacenes (hilos, memoria, actas, lo aprendido, cumplimiento…) valen con las instancias
 * que haya. Pasan el mismo contrato que los de memoria y fichero (tests/contrato/).
 *
 * Cada operación es una transacción dentro de un espacio y como una persona (entrada.ts): lo que se lee es lo que las
 * políticas de la tabla le dejan ver, y un cambio que no le dejan hacer es un error, no un cambio a medias.
 */
import { type Cajon, type Diario, type OpcionesDiario, paresDe, PREFIJO_CLAVE, siguienteNumero, ultimosDe } from '../almacen';
import type { Entrada, Tx } from './entrada';

/** Un cambio que la base no ha dejado hacer a quien ha entrado. */
export class SinPermiso extends Error {
  constructor(tabla: string, que: string) {
    super(`No se puede ${que} en ${tabla}: no es de quien ha entrado, o no le toca.`);
    this.name = 'SinPermiso';
  }
}

/** Un documento que Postgres no puede guardar tal cual. */
export class DocumentoNoGuardable extends Error {
  constructor(tabla: string, porque: string) {
    super(`${tabla}: el documento no se puede guardar (${porque}).`);
    this.name = 'DocumentoNoGuardable';
  }
}

const NOMBRE = /^[a-z][a-z0-9_]{0,62}$/;

/** `agent.hilos` → sus dos partes y su nombre entre comillas, comprobado: va dentro de una consulta. */
function tablaDe(tabla: string) {
  const [esquema, nombre, ...mas] = tabla.split('.');
  if (!esquema || !nombre || mas.length || !NOMBRE.test(esquema) || !NOMBRE.test(nombre)) throw new Error(`«${tabla}» no es el nombre de una tabla (esquema.tabla).`);
  return { esquema, nombre, sql: `"${esquema}"."${nombre}"` };
}

/** El JSON de un documento, como lo guarda Postgres. Lo que no es JSON (undefined) se va, como al escribirlo en un fichero. */
function jsonDe(tabla: string, doc: unknown): string {
  const json = JSON.stringify(doc);
  if (json === undefined) throw new DocumentoNoGuardable(tabla, 'no es un objeto');
  return json;
}

const codigo = (e: unknown) => (e as { code?: string })?.code;
const denegado = (e: unknown) => codigo(e) === '42501';
/**
 * Postgres no guarda en un JSON un carácter nulo ni medio emoji (22P05 y 22P02). El texto de fuera se limpia al entrar
 * (src/almacen/texto.ts); si aun así llega uno, es un error claro y no se guarda nada.
 */
function traducir(tabla: string, e: unknown): never {
  if (codigo(e) === '22P05' || codigo(e) === '22P02') throw new DocumentoNoGuardable(tabla, 'lleva un carácter nulo o medio emoji');
  throw e;
}

export interface OpcionesCajonPostgres {
  /** La tabla no lleva espacio (plataforma.consumo): es de toda la plataforma. */
  sinEspacio?: boolean;
  /** El campo del documento que dice de quién es (el de la columna `dueno` de la tabla): buscar por él usa su índice. */
  dueno?: string;
}

/**
 * Un cajón sobre una tabla creada con `plataforma.crear_cajon` (espacio_id, clave, doc, orden).
 * - `cambiar` bloquea la clave (exista o no) mientras dura: dos a la vez van uno detrás de otro;
 * - si `f` devuelve lo mismo que recibió, no se escribe nada (mirar no pide permiso de escritura);
 * - `crear` pide el número a la base, que cuenta también lo que quien entra no ve.
 */
export function cajonEnPostgres<T>(entrada: Entrada, tabla: string, op: OpcionesCajonPostgres = {}): Cajon<T> {
  const t0 = tablaDe(tabla);
  const sinEspacio = op.sinEspacio === true;
  if (sinEspacio !== (entrada.espacio === null)) throw new Error(`${tabla}: ${sinEspacio ? 'es de toda la plataforma y no se entra a un espacio' : 'hace falta entrar a un espacio'}.`);
  const suyo = sinEspacio ? 'true' : 'espacio_id = (select plataforma.espacio_actual())';
  // Cada documento va dos veces: `doc` (jsonb) para las políticas de la tabla y `escrito` (json), que es el texto exacto
  // que se devuelve: jsonb no conserva el orden de las claves de un objeto, y un fichero sí.
  const columnas = sinEspacio ? '(clave, doc, escrito)' : '(espacio_id, clave, doc, escrito)';
  const valores = sinEspacio ? '($1, ($2::text)::jsonb, ($2::text)::json)' : '((select plataforma.espacio_actual()), $1, ($2::text)::jsonb, ($2::text)::json)';
  const DOC = 'coalesce(escrito, doc::json) as doc';

  // Sin `for update`: bloquear la fila pediría permiso de escritura a quien solo mira. De que dos no cambien la misma
  // clave a la vez se encarga el cerrojo de abajo, que toman todos los que cambian un cajón.
  const leerEn = async (t: Tx, clave: string): Promise<T | null> => {
    const filas = await t.unsafe<{ doc: T }[]>(`select ${DOC} from ${t0.sql} where ${suyo} and clave = $1`, [clave]);
    return filas[0]?.doc ?? null;
  };
  const bloquear = (t: Tx, que: string) => t.unsafe('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`${tabla}|${entrada.espacio ?? ''}|${que}`]);
  const insertar = async (t: Tx, clave: string, json: string) => {
    try {
      await t.unsafe(`insert into ${t0.sql} ${columnas} values ${valores}`, [clave, json]);
    } catch (e) {
      // La política no deja crearlo, o la clave ya es de otro al que no se ve.
      if (denegado(e) || codigo(e) === '23505') throw new SinPermiso(tabla, 'crear ese documento');
      traducir(tabla, e);
    }
  };

  return {
    leer: (clave) => entrada.tx((t) => leerEn(t, clave)),

    todos: async (donde, opciones) => {
      // El campo que dice de quién es el documento tiene su columna y su índice (`dueno`): por ahí se entra. La igualdad
      // sobre `doc` es la que manda (el mismo texto, y que sea un texto), para que valga lo mismo que en memoria.
      const pares = paresDe(donde);
      const ultimos = ultimosDe(opciones);
      const cond = pares.map(([campo, vale], i) => {
        const n = `$${i + 1}`;
        if (typeof vale === 'string') return `${campo === op.dueno ? `dueno = ${n} and ` : ''}doc->'${campo}' = to_jsonb(${n}::text)`;
        return `${campo === op.dueno ? `dueno = any(${n}::text[]) and ` : ''}jsonb_typeof(doc->'${campo}') = 'string' and doc->>'${campo}' = any(${n}::text[])`;
      });
      const donde_ = [suyo, ...cond].join(' and ');
      // Los últimos: se piden del final hacia atrás y se dan en su orden.
      const consulta = ultimos === null
        ? `select ${DOC} from ${t0.sql} where ${donde_} order by orden`
        : `select doc from (select ${DOC}, orden from ${t0.sql} where ${donde_} order by orden desc limit ${ultimos}) u order by orden`;
      return entrada.tx(async (t) => (await t.unsafe<{ doc: T }[]>(consulta, pares.map(([, vale]) => (typeof vale === 'string' ? vale : [...vale])))).map((f) => f.doc));
    },

    cambiar: (clave, f) => entrada.tx(async (t) => {
      await bloquear(t, `clave|${clave}`);
      const actual = await leerEn(t, clave);
      const antes = actual === null ? null : JSON.stringify(actual);
      const nuevo = f(actual);
      if (nuevo === null) {
        if (actual === null) return null;
        const r = await t.unsafe(`delete from ${t0.sql} where ${suyo} and clave = $1`, [clave]);
        if (r.count !== 1) throw new SinPermiso(tabla, 'quitar ese documento');
        return null;
      }
      const json = jsonDe(tabla, nuevo);
      if (json === antes) return JSON.parse(json) as T;
      if (actual === null) await insertar(t, clave, json);
      else {
        let r;
        try {
          r = await t.unsafe(`update ${t0.sql} set doc = ($2::text)::jsonb, escrito = ($2::text)::json, cambiado_en = now() where ${suyo} and clave = $1`, [clave, json]);
        } catch (e) {
          if (denegado(e)) throw new SinPermiso(tabla, 'cambiar ese documento');
          traducir(tabla, e);
        }
        if (r.count !== 1) throw new SinPermiso(tabla, 'cambiar ese documento');
      }
      return JSON.parse(json) as T;
    }),

    crear: (prefijo, f) => entrada.tx(async (t) => {
      if (!PREFIJO_CLAVE.test(prefijo)) throw new Error(`«${prefijo}» no vale como prefijo de una clave.`);
      let n: number;
      if (sinEspacio) {
        await bloquear(t, `prefijo|${prefijo}`);
        n = siguienteNumero((await t.unsafe<{ clave: string }[]>(`select clave from ${t0.sql} where clave like $1`, [`${prefijo}%`])).map((x) => x.clave), prefijo);
      } else {
        n = Number((await t.unsafe<{ n: string }[]>('select plataforma.cajon_siguiente($1, $2, $3) as n', [t0.esquema, t0.nombre, prefijo]))[0]!.n);
      }
      const clave = `${prefijo}${n}`;
      const json = jsonDe(tabla, f(clave));
      await insertar(t, clave, json);
      return JSON.parse(json) as T;
    }),
  };
}

/**
 * Un diario sobre una tabla creada con `plataforma.crear_diario` (espacio_id, n, apunte): solo se añade.
 * `anadir` deja el diario bloqueado mientras decide la línea nueva (plataforma.diario_cola): nadie más ve la misma
 * «última», aunque quien añade no pueda leer el diario (un cliente apunta en cumplimiento y no lo lee).
 * Con `max`, se leen las últimas tantas; en la base no se borra ninguna.
 */
export function diarioEnPostgres<T>(entrada: Entrada, tabla: string, op: OpcionesDiario = {}): Diario<T> {
  const t0 = tablaDe(tabla);
  if (entrada.espacio === null) throw new Error(`${tabla}: hace falta entrar a un espacio.`);
  const suyo = 'espacio_id = (select plataforma.espacio_actual())';
  const APUNTE = 'coalesce(escrito, apunte::json) as apunte';
  return {
    anadir: (f) => entrada.tx(async (t) => {
      try {
        const [cola] = await t.unsafe<{ ultima: T | null; cuantas: string }[]>('select ultima, cuantas from plataforma.diario_cola($1, $2)', [t0.esquema, t0.nombre]);
        const cuantas = Number(cola!.cuantas);
        const json = jsonDe(tabla, f(cola!.ultima ?? null, op.max === undefined ? cuantas : Math.min(cuantas, op.max)));
        await t.unsafe(`insert into ${t0.sql} (espacio_id, apunte, escrito) values ((select plataforma.espacio_actual()), ($1::text)::jsonb, ($1::text)::json)`, [json]);
        return JSON.parse(json) as T;
      } catch (e) {
        if (denegado(e)) throw new SinPermiso(tabla, 'añadir esa línea');
        traducir(tabla, e);
      }
    }),

    todas: () => entrada.tx(async (t) => {
      if (op.max === undefined) return (await t.unsafe<{ apunte: T }[]>(`select ${APUNTE} from ${t0.sql} where ${suyo} order by n`)).map((x) => x.apunte);
      const ultimas = await t.unsafe<{ apunte: T }[]>(`select ${APUNTE} from ${t0.sql} where ${suyo} order by n desc limit $1`, [op.max]);
      return ultimas.map((x) => x.apunte).reverse();
    }),
  };
}
