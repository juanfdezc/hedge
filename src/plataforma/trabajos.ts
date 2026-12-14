/**
 * La cola de trabajos (docs/plataforma.md §12, decisión 88): lo que no se hace mientras alguien espera. La web solo
 * encola, dentro del turno; un trabajador aparte (`pnpm trabajos`) los toma de uno en uno y los hace como la persona
 * que los dejó. Si muere a mitad, el trabajo vuelve a estar disponible pasado su tiempo; si falla, se reintenta más
 * tarde, y a la quinta queda fallido con su error.
 */

/** Un trabajo que se deja para después: qué es y lo que necesita para hacerlo (JSON, sin cifras del cliente). */
export interface Trabajo {
  tipo: string;
  carga: Record<string, unknown>;
}

/** Un trabajo ya tomado por un trabajador. */
export interface TrabajoTomado extends Trabajo {
  id: string;
  /** El espacio donde se dejó (null: de la plataforma). Se hace dentro de él. */
  espacio: string | null;
  intentos: number;
}

/** Cómo acabó un trabajo. */
export type FinTrabajo = 'hecho' | 'otra_vez' | 'fallido' | 'no_era_tuyo';

/** Lo que sabe hacer el trabajador, por tipo de trabajo. */
export type Hacer = (t: TrabajoTomado) => Promise<void>;

/** Una cola en la memoria del proceso: guarda lo encolado y lo hace cuando se le pide (tests, y la web con ficheros). */
export class ColaEnMemoria {
  readonly encolados: Trabajo[] = [];

  async encolar(trabajos: Trabajo[]): Promise<void> {
    this.encolados.push(...trabajos.map((t) => JSON.parse(JSON.stringify(t)) as Trabajo));
  }

  /** Hace lo que haya, en orden. Lo que no sabe hacer o falla, lo devuelve con su error. */
  async vaciar(hacer: Record<string, Hacer>): Promise<{ tipo: string; error?: string }[]> {
    const hechos: { tipo: string; error?: string }[] = [];
    let n = 0;
    for (const t of this.encolados.splice(0)) {
      const f = hacer[t.tipo];
      try {
        if (!f) throw new Error(`No sé hacer «${t.tipo}».`);
        await f({ ...t, id: `memoria-${++n}`, espacio: null, intentos: 1 });
        hechos.push({ tipo: t.tipo });
      } catch (e) {
        hechos.push({ tipo: t.tipo, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return hechos;
  }
}
