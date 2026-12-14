import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aplicarMigraciones, BASE_LOCAL, baseContesta, conectar, crearBaseDePruebas, leerMigraciones, type Sql } from '../../src/plataforma/base';
import type { Originales } from '../../src/plataforma/originales';
import { PERSONAS_DEMO } from '../../src/plataforma/personas-demo';
import { sembrarPlantilla } from '../../src/plataforma/siembra';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** ¿Hay base local? Sin ella, los tests de Postgres se saltan (o fallan, con FARO_BASE_OBLIGATORIA=si). */
export async function hayBase(): Promise<boolean> {
  const hay = await baseContesta(BASE_LOCAL);
  if (!hay) {
    const aviso = 'No hay base local (pnpm base arrancar): los tests de la base de datos se saltan.';
    if (process.env.FARO_BASE_OBLIGATORIA === 'si') throw new Error(aviso);
    console.warn(aviso);
  }
  return hay;
}

export interface BaseDePruebas {
  direccion: string;
  /** Quien aplica las migraciones y siembra. */
  admin: Sql;
  /** La web: el rol faro_app, que no puede saltarse las políticas. */
  app: Sql;
  /** La plantilla (sembrada con la demo si se pidió). */
  plantilla: string;
  /** Una llamada a la puerta de la ingesta, como el servicio. */
  servicio<R>(funcion: string, p: unknown): Promise<R>;
  /** Un espacio nuevo y vacío; con `personas`, con las de la demo dentro (sin clientes ni datos). */
  espacioNuevo(op?: { personas?: boolean }): Promise<string>;
  cerrar(): Promise<void>;
}

/** Una base propia para un fichero de tests, con las migraciones desde cero. Cada fichero, la suya: van a la vez. */
export async function prepararBase(nombre: string, op: { sembrar?: boolean; originales?: Originales } = {}): Promise<BaseDePruebas> {
  const direccion = await crearBaseDePruebas(nombre, BASE_LOCAL, RAIZ);
  const admin = conectar(direccion, { max: 2 });
  const app = conectar(direccion, { max: 6, como: 'faro_app' });
  await aplicarMigraciones(admin, leerMigraciones(join(RAIZ, 'supabase/migrations')));
  if (op.sembrar) await sembrarPlantilla(admin, RAIZ, op.originales ? { originales: op.originales } : {});
  const plantilla = (await admin<{ id: string }[]>`select plataforma.plantilla() as id`)[0]!.id;
  const servicio = <R>(funcion: string, p: unknown): Promise<R> =>
    admin.begin(async (t) => {
      await t`set local role service_role`;
      const [fila] = await t.unsafe<{ r: R }[]>(`select public.${funcion}(($1::text)::jsonb) as r`, [JSON.stringify(p)]);
      return fila!.r;
    }) as Promise<R>;
  let n = 0;
  return {
    direccion, admin, app, plantilla, servicio,
    async espacioNuevo(o = {}) {
      const id = (await admin<{ id: string }[]>`
        insert into plataforma.espacios (clase, nombre, caduca_en) values ('demo', ${`Pruebas ${++n}`}, now() + interval '1 hour') returning id`)[0]!.id;
      if (o.personas) for (const [alias, p] of PERSONAS_DEMO) await servicio('faro_poner_persona', { espacio: id, alias, ...p });
      return id;
    },
    async cerrar() {
      await Promise.all([admin.end({ timeout: 2 }), app.end({ timeout: 2 })]);
    },
  };
}
