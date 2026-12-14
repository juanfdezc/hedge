/**
 * Entrar a la base como lo hace la web (docs/plataforma.md §6): con el rol `faro_app`, que no puede saltarse las
 * políticas, y diciendo en cada transacción a qué espacio se entra y como quién. Lo que se lea o se escriba dentro
 * es solo lo que esa persona puede ver en ese espacio; fuera de la transacción no queda nada puesto.
 */
import type postgres from 'postgres';
import type { Sql } from './base';

export type Tx = postgres.TransactionSql;

/** Quién entra: un espacio y una persona. Sin persona, el sistema (una página sin sesión, un trabajo). */
export interface Quien {
  espacio: string;
  persona: string | null;
}

/** Una forma de abrir transacciones ya dentro de un espacio. Quien la recibe no puede elegir otro. */
export interface Entrada {
  /** El espacio al que entra; null si es de la plataforma (los topes, que son de todos). */
  readonly espacio: string | null;
  readonly persona: string | null;
  /** Corre `f` en una transacción: todo lo que haga se guarda junto o no se guarda. */
  tx<R>(f: (t: Tx) => Promise<R>): Promise<R>;
}

const comprobados = new WeakMap<Sql, Promise<void>>();

/**
 * La tercera barrera solo vale si la conexión no puede saltarse las políticas. Se comprueba una vez por conexión:
 * con un rol que se las salta (el dueño de la base, el del servicio), la web no entra.
 */
export function comprobarRol(sql: Sql): Promise<void> {
  let p = comprobados.get(sql);
  if (!p) {
    p = (async () => {
      const [r] = await sql<{ rol: string; salta: boolean }[]>`select current_user as rol, (rolsuper or rolbypassrls) as salta from pg_roles where rolname = current_user`;
      if (!r || r.salta) {
        throw new Error(`La conexión entra como «${r?.rol ?? '?'}», un rol que se salta las políticas de la base. La web tiene que entrar como faro_app.`);
      }
    })();
    comprobados.set(sql, p);
    p.catch(() => comprobados.delete(sql));
  }
  return p;
}

/** Entra a un espacio como una persona (o como el sistema) en cada transacción. */
export function entradaA(sql: Sql, quien: Quien): Entrada {
  return {
    espacio: quien.espacio,
    persona: quien.persona,
    async tx<R>(f: (t: Tx) => Promise<R>): Promise<R> {
      await comprobarRol(sql);
      return sql.begin(async (t) => {
        if (quien.persona === null) await t`select plataforma.entrar_sistema(${quien.espacio})`;
        else await t`select plataforma.entrar(${quien.espacio}, ${quien.persona})`;
        return f(t);
      }) as Promise<R>;
    },
  };
}

/** Sin espacio: para lo que es de toda la plataforma (los contadores de los topes). No ve nada de ningún cliente. */
export function entradaDePlataforma(sql: Sql): Entrada {
  return {
    espacio: null,
    persona: null,
    async tx<R>(f: (t: Tx) => Promise<R>): Promise<R> {
      await comprobarRol(sql);
      return sql.begin((t) => f(t)) as Promise<R>;
    },
  };
}

/** Dentro de una transacción ya abierta (y ya entrada): lo que se haga se guarda con ella. Para el turno entero (fase 4). */
export function entradaEn(t: Tx, quien: Quien): Entrada {
  return { espacio: quien.espacio, persona: quien.persona, tx: (f) => f(t) };
}
