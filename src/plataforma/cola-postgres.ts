/**
 * La cola de trabajos sobre Postgres (`plataforma.trabajos`). Encolar lo hace la web, como `faro_app`, dentro de la
 * transacción del turno; tomar y cerrar, el servicio de trabajos (`faro_tomar_trabajo` y `faro_cerrar_trabajo`, solo
 * `service_role`). Dos trabajadores nunca toman el mismo (`for update skip locked`).
 */
import { hostname } from 'node:os';
import type { Sql } from './base';
import type { Tx } from './entrada';
import type { FinTrabajo, Hacer, Trabajo, TrabajoTomado } from './trabajos';

/** Encola dentro de una transacción ya entrada a un espacio: los trabajos son de ese espacio. */
export async function encolarEn(t: Tx, trabajos: Trabajo[]): Promise<void> {
  for (const w of trabajos) {
    await t.unsafe(`insert into plataforma.trabajos (espacio_id, tipo, carga) values (plataforma.espacio_actual(), $1, ($2::text)::jsonb)`, [w.tipo, JSON.stringify(w.carga)]);
  }
}

/** El servicio de trabajos: toma, cierra y hace. `sql` entra con un rol que puede llamar a las funciones del servicio. */
export function colaDeServicio(sql: Sql, op: { quien?: string; minutos?: number; maxIntentos?: number } = {}) {
  const quien = op.quien ?? `trabajador-${hostname()}-${process.pid}`;
  const comoServicio = <R>(f: (t: Tx) => Promise<R>) => sql.begin(async (t) => {
    await t`set local role service_role`;
    return f(t);
  }) as Promise<R>;

  const tomar = (): Promise<TrabajoTomado | null> => comoServicio(async (t) => {
    const [f] = await t<{ id: string | null; espacio_id: string | null; tipo: string; carga: Record<string, unknown>; intentos: number }[]>`
      select id, espacio_id, tipo, carga, intentos from public.faro_tomar_trabajo(${quien}, ${op.minutos ?? 10})`;
    return f?.id ? { id: f.id, espacio: f.espacio_id, tipo: f.tipo, carga: f.carga, intentos: f.intentos } : null;
  });

  const cerrar = (id: string, error?: string): Promise<FinTrabajo> => comoServicio(async (t) => {
    const [f] = await t<{ r: FinTrabajo }[]>`select public.faro_cerrar_trabajo(${id}::uuid, ${quien}, ${error ?? null}, ${op.maxIntentos ?? 5}) as r`;
    return f!.r;
  });

  return {
    quien,
    tomar,
    cerrar,
    /** Toma uno y lo hace. Null si no había ninguno disponible. */
    async unaVez(hacer: Record<string, Hacer>): Promise<{ id: string; tipo: string; fin: FinTrabajo; error?: string } | null> {
      const w = await tomar();
      if (!w) return null;
      let error: string | undefined;
      try {
        const f = hacer[w.tipo];
        if (!f) throw new Error(`No sé hacer «${w.tipo}».`);
        await f(w);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      return { id: w.id, tipo: w.tipo, fin: await cerrar(w.id, error), ...(error ? { error } : {}) };
    },
  };
}
