/**
 * La base de datos, vista desde el código: a cuál se conecta y cómo se aplican las migraciones.
 * De momento solo la usa `pnpm base` (la base local, con Docker) y sus tests. La web no la usa todavía (fase 3).
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';

/** La base local que levanta `pnpm base arrancar`. La contraseña es de prueba y solo vale en este ordenador. */
export const BASE_LOCAL = 'postgres://postgres:faro-local@127.0.0.1:54329/postgres';

export type Sql = postgres.Sql;

/** La dirección de la base: `FARO_BASE_URL`, o la local. */
export function direccionBase(env: Record<string, string | undefined> = process.env): string {
  return env.FARO_BASE_URL?.trim() || BASE_LOCAL;
}

/**
 * La dirección con la que entra la web (el rol `faro_app`): `FARO_BASE_URL_APP` si la hay, o la de `FARO_BASE_URL`.
 * Desplegada, la web entra **como** `faro_app`, con su propia contraseña: no tiene las credenciales de quien puede
 * saltarse las políticas. En local, con la de `postgres`, se pone en ese papel al conectar.
 */
export function direccionApp(env: Record<string, string | undefined> = process.env): string {
  return env.FARO_BASE_URL_APP?.trim() || direccionBase(env);
}

/** Si la dirección es de este ordenador. Lo que borra (aplicar desde cero) solo se hace en una base local. */
export function esLocal(direccion: string): boolean {
  try {
    const host = new URL(direccion).hostname.replace(/^\[|\]$/g, '');
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

/** La dirección sin la contraseña, para enseñarla. */
export function sinClave(direccion: string): string {
  try {
    const u = new URL(direccion);
    if (u.password) u.password = '***';
    return u.toString();
  } catch {
    return '(dirección que no se entiende)';
  }
}

/** Una conexión. Sin sentencias preparadas: así vale también detrás de un repartidor de conexiones por transacción. */
export function conectar(direccion: string = direccionBase(), op: { max?: number; como?: string } = {}): Sql {
  return postgres(direccion, {
    max: op.max ?? 4, prepare: false, onnotice: () => {}, idle_timeout: 5, connect_timeout: 10,
    // Si ya entra como ese rol (en el repartidor de Supabase el usuario es «rol.proyecto»), no hace falta cambiar de papel.
    ...(op.como && !entraComo(direccion, op.como) ? { connection: { options: `-c role=${op.como}` } } : {}),
  });
}

/** Si la dirección ya entra con ese usuario. */
export function entraComo(direccion: string, rol: string): boolean {
  try {
    const u = decodeURIComponent(new URL(direccion).username);
    return u === rol || u.startsWith(`${rol}.`);
  } catch {
    return false;
  }
}

export interface Migracion {
  /** La marca de tiempo del nombre del fichero: 20261214100000. */
  version: string;
  nombre: string;
  ruta: string;
  sql: string;
  huella: string;
}

/** Las migraciones de una carpeta, en orden. El nombre es `<14 cifras>_<nombre>.sql`. */
export function leerMigraciones(carpeta: string): Migracion[] {
  return readdirSync(carpeta).filter((f) => f.endsWith('.sql')).sort().map((f) => {
    const m = f.match(/^(\d{14})_([a-z0-9_]+)\.sql$/);
    if (!m) throw new Error(`La migración «${f}» no se llama <14 cifras>_<nombre>.sql.`);
    const sql = readFileSync(join(carpeta, f), 'utf8');
    return { version: m[1]!, nombre: m[2]!, ruta: join(carpeta, f), sql, huella: createHash('sha256').update(sql).digest('hex') };
  });
}

export interface Aplicada { version: string; nombre: string; estado: 'aplicada' | 'ya_estaba' }

/**
 * Cuáles están ya aplicadas, según el apunte de Supabase (`supabase_migrations.schema_migrations`). Una migración
 * aplicada desde el panel o por el conector de Supabase queda apuntada con otra marca de tiempo y el mismo nombre:
 * también cuenta como aplicada.
 */
export async function migracionesPendientes(sql: Sql, migraciones: Migracion[]): Promise<Migracion[]> {
  const hay = (await sql<{ hay: boolean }[]>`select to_regclass('supabase_migrations.schema_migrations') is not null as hay`)[0]?.hay;
  if (!hay) return migraciones;
  const filas = await sql<{ version: string; name: string | null }[]>`select version, name from supabase_migrations.schema_migrations`;
  const versiones = new Set(filas.map((r) => r.version));
  const nombres = new Set(filas.map((r) => r.name).filter(Boolean));
  return migraciones.filter((m) => !versiones.has(m.version) && !nombres.has(m.nombre));
}

/**
 * Aplica las que falten, cada una en su transacción, y las apunta donde las apunta Supabase.
 * Una que falla no deja nada a medias y para las siguientes.
 */
export async function aplicarMigraciones(sql: Sql, migraciones: Migracion[]): Promise<Aplicada[]> {
  await sql.unsafe(`
    create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (version text primary key, name text, statements text[]);
  `);
  const pendientes = new Set((await migracionesPendientes(sql, migraciones)).map((m) => m.version));
  const out: Aplicada[] = [];
  for (const m of migraciones) {
    if (!pendientes.has(m.version)) {
      out.push({ version: m.version, nombre: m.nombre, estado: 'ya_estaba' });
      continue;
    }
    try {
      await sql.begin(async (t) => {
        await t.unsafe(m.sql);
        await t`insert into supabase_migrations.schema_migrations (version, name, statements) values (${m.version}, ${m.nombre}, ${[m.sql]})`;
      });
    } catch (e) {
      throw new Error(`La migración ${m.version}_${m.nombre} no se ha aplicado: ${(e as Error).message}`, { cause: e });
    }
    out.push({ version: m.version, nombre: m.nombre, estado: 'aplicada' });
  }
  return out;
}

/**
 * Lo que un proyecto de Supabase ya trae y la imagen local no: la tabla de Storage (supabase/local/antes.sql).
 * La crea el administrador de la imagen (supabase_admin, con la misma contraseña local), porque el esquema es suyo.
 */
export async function prepararLocal(direccion: string, raiz: string): Promise<void> {
  if (!esLocal(direccion)) throw new Error('La preparación local solo se hace en una base de este ordenador.');
  const u = new URL(direccion);
  u.username = 'supabase_admin';
  const admin = conectar(u.toString(), { max: 1 });
  try {
    await admin.file(join(raiz, 'supabase/local/antes.sql'));
  } finally {
    await admin.end({ timeout: 2 });
  }
}

/**
 * Una base nueva y vacía en el servidor local, para los tests: se borra si existía y se crea otra vez, con lo que un
 * proyecto de Supabase ya trae. Devuelve su dirección. Así los tests aplican las migraciones desde cero cada vez y no
 * tocan la base local con la que se trabaja.
 */
export async function crearBaseDePruebas(nombre: string, direccion: string = BASE_LOCAL, raiz: string = process.cwd()): Promise<string> {
  if (!esLocal(direccion)) throw new Error('Una base de pruebas solo se crea en este ordenador.');
  if (!/^[a-z][a-z0-9_]{2,40}$/.test(nombre) || nombre === 'postgres') throw new Error(`«${nombre}» no vale como nombre de una base de pruebas.`);
  const sql = conectar(direccion, { max: 1 });
  try {
    await sql.unsafe(`drop database if exists ${nombre} with (force)`);
    await sql.unsafe(`create database ${nombre}`);
  } finally {
    await sql.end({ timeout: 2 });
  }
  const u = new URL(direccion);
  u.pathname = `/${nombre}`;
  await prepararLocal(u.toString(), raiz);
  return u.toString();
}

/** Si hay una base que contesta en esa dirección. */
export async function baseContesta(direccion: string = direccionBase()): Promise<boolean> {
  const sql = postgres(direccion, { max: 1, prepare: false, onnotice: () => {}, connect_timeout: 3 });
  try {
    await sql`select 1`;
    return true;
  } catch {
    return false;
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

/** Los esquemas de Hedge. */
export const ESQUEMAS = ['bronze', 'silver', 'ref', 'sec', 'gold', 'agent', 'plataforma'] as const;

/**
 * Deja la base como recién creada: sin los esquemas de Hedge, sin sus funciones y sin el apunte de migraciones.
 * Borra todo lo que hay: solo en una base local.
 */
export async function vaciarBaseLocal(sql: Sql, direccion: string): Promise<void> {
  if (!esLocal(direccion)) throw new Error(`Vaciar la base solo se hace en una base local, y ${sinClave(direccion)} no lo es.`);
  await sql.unsafe(`
    drop schema if exists ${ESQUEMAS.join(', ')} cascade;
    drop schema if exists supabase_migrations cascade;
    do $$
    declare f record;
    begin
      for f in select p.oid::regprocedure as firma from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname like 'faro\\_%' loop
        execute format('drop function %s cascade', f.firma);
      end loop;
    end $$;
    do $$ begin if to_regclass('storage.buckets') is not null then delete from storage.buckets where id = 'ficheros'; end if; end $$;
  `);
  // El rol de la web se queda si tiene permisos sobre algo; sin esquemas ya no los tiene.
  await sql.unsafe(`
    do $$ begin
      if exists (select 1 from pg_roles where rolname = 'faro_app') then
        drop owned by faro_app;
        -- Si otra base de este servidor aún lo usa (la de pruebas), el rol se queda: la migración lo acepta ya creado.
        begin drop role faro_app; exception when dependent_objects_still_exist then null; end;
      end if;
    end $$;`);
}
