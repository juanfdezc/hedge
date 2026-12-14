/**
 * La plataforma sobre Postgres: cada petición entra a su espacio como su persona, y cada operación es una transacción
 * con las políticas de la base delante. La web no guarda nada; puede haber las instancias que hagan falta.
 */
import type { CarpetaEntidad, EstadoCarpeta, Novedad } from '../herramientas/fuentes';
import { almacenesEn, topesEn } from './almacenes-postgres';
import type { Sql } from './base';
import { DatosPostgres, escrituraEn } from './datos-postgres';
import { entradaA, type Quien } from './entrada';
import { apuntarLlegados, type Hedge, type Plataforma } from './hedge';
import type { Originales } from './originales';
import type { Limites } from './topes';
import type { Trabajo } from './trabajos';
import { cerrarTurnoEnPostgres } from './turno-postgres';

export interface OpcionesPostgres {
  /** La conexión de la web: el rol `faro_app`, que no puede saltarse las políticas. */
  app: Sql;
  originales?: Originales;
  limites?: Limites;
  /** El espacio de la demo. Sin él, la plantilla (lo dice la base). */
  espacio?: string;
  /** La carpeta de la entidad y quien escribe lo que llega (el servicio): solo el trabajador (`pnpm trabajos`), nunca la web. */
  carpeta?: { carpeta: CarpetaEntidad; servicio: Sql; gestora: string };
  ahora?: () => Date;
}

const CLAVE_CARPETA = 'estado';

export function plataformaEnPostgres(op: OpcionesPostgres): Plataforma {
  let restaurada = false;
  let demo: Promise<string> | null = null;
  const espacioDemo = () => (demo ??= op.espacio
    ? Promise.resolve(op.espacio)
    : op.app<{ id: string | null }[]>`select plataforma.espacio_de_la_demo() as id`.then(([f]) => {
      if (!f?.id) throw new Error('La base no tiene la plantilla de la demo: siémbrala (pnpm base sembrar).');
      return f.id;
    }).catch((e: unknown) => {
      demo = null;
      throw e;
    }));
  const ahora = op.ahora ? { ahora: op.ahora } : {};

  function para(quien: Quien): Hedge {
    const e = entradaA(op.app, quien);
    const a = almacenesEn(e, ahora);
    // Lo que el turno deja para la cola: sale con él, en su transacción.
    const pendientes: Trabajo[] = [];
    return {
      quien,
      datos: new DatosPostgres({ entrada: e, sistema: entradaA(op.app, { espacio: quien.espacio, persona: null }), ...(op.originales ? { originales: op.originales } : {}), ...ahora }),
      personas: a.personas(), conversaciones: a.conversaciones(), controles: a.controles(), turnos: a.turnos(), visitas: a.visitas(), novedades: a.novedades(),
      frases: a.frases(), escritas: a.escritas().conCola((w) => void pendientes.push(w)), sellos: a.sellos(), lunes: a.lunes(), cumplimiento: a.cumplimiento(),
      carpeta: () => a.carpeta().leer(CLAVE_CARPETA),
      cerrarTurno: (turno, c) => cerrarTurnoEnPostgres(op.app, quien, turno, { ...c, trabajos: [...(c.trabajos ?? []), ...pendientes.splice(0)] }, ahora),
    };
  }

  return {
    modo: 'postgres',
    espacioDemo,
    para,
    topes: topesEn(op.app, op.limites, op.ahora),
    ...(op.carpeta ? {
      async sincronizar(): Promise<Novedad[]> {
        const c = op.carpeta!;
        const espacio = await espacioDemo();
        // La carpeta la lee el sistema; lo que llega lo escribe el servicio por la puerta de la ingesta.
        const sistema = { espacio, persona: null };
        const datos = new DatosPostgres({ entrada: entradaA(op.app, sistema), escritura: escrituraEn(c.servicio), ...(op.originales ? { originales: op.originales } : {}), ...ahora });
        const guardada = almacenesEn(entradaA(op.app, sistema), ahora).carpeta();
        // Sigue donde lo dejó el trabajador anterior: lo ya leído no se vuelve a leer (ni se cuenta otra vez como novedad).
        if (!restaurada) {
          const f = await guardada.leer(CLAVE_CARPETA);
          if (f) c.carpeta.restaurar(f);
          restaurada = true;
        }
        const llegados = await c.carpeta.sincronizar(datos);
        await apuntarLlegados(para(sistema), llegados, c.gestora, op.ahora);
        const foto: EstadoCarpeta = c.carpeta.foto();
        await guardada.cambiar(CLAVE_CARPETA, () => foto);
        return llegados;
      },
    } : {}),
  };
}
