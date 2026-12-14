/**
 * Una puerta por petición (docs/plataforma.md §12, decisión 88). La web pide a la plataforma lo de **un espacio como una
 * persona** (`para`) y con eso contesta: los datos, las conversaciones, los recibos, el registro de cumplimiento… No
 * guarda nada en su proceso. Dónde vive cada cosa lo decide la plataforma:
 *
 * - en ficheros (`plataformaEnFicheros`): una sola instancia, los ficheros de `datos/` y el estado en su memoria; es lo
 *   de siempre, para probar en este ordenador sin base;
 * - en Postgres (`plataformaEnPostgres`, en `faro/plataforma/postgres`): las instancias que hagan falta, cada petición en
 *   su transacción, y la base decide qué ve cada persona.
 *
 * Las dos dan la misma forma, así la web no sabe cuál tiene detrás.
 */
import { resolve } from 'node:path';
import { FrasesAprendidas } from '../agente/aprendidas';
import { RegistroCumplimiento } from '../agente/cumplimiento';
import { PlantillasEscritas } from '../agente/escritas';
import { Sellos } from '../agente/sello';
import type { Diario } from '../almacen';
import { CarpetaEntidad, type EstadoCarpeta, type Novedad, type OpcionesFuentes } from '../herramientas/fuentes';
import { DatosLocales } from '../herramientas/datos-locales';
import type { Datos } from '../herramientas/tipos';
import { AlmacenLunes } from '../lunes';
import type { Conversaciones, Turno } from './conversaciones';
import type { ControlesGestora } from './controles';
import type { Quien } from './entrada';
import { estadoEnMemoria, type NovedadApuntada } from './estado';
import { inicialesDe, type Persona, type Personas } from './personas';
import type { Limites, Topes } from './topes';
import { type CierreTurno, cerrarTurnoEn } from './turno';
import type { Turnos } from './turnos';
import type { Visitas } from './visitas';

/** Lo de un espacio, como una persona (o como el sistema, con `persona: null`). Uno por petición. */
export interface Hedge {
  readonly quien: Quien;
  readonly datos: Datos;
  readonly personas: Personas;
  readonly conversaciones: Conversaciones;
  readonly controles: ControlesGestora;
  readonly turnos: Turnos;
  readonly visitas: Visitas;
  readonly novedades: Diario<NovedadApuntada>;
  readonly frases: FrasesAprendidas;
  /** Lo que haya que escribir como fija va a la cola de trabajos (en Postgres) y sale con el turno. */
  readonly escritas: PlantillasEscritas;
  readonly sellos: Sellos;
  readonly lunes: AlmacenLunes;
  readonly cumplimiento: RegistroCumplimiento;
  /** Lo que se sabe de la carpeta de la entidad (Fuentes y la consola): qué ha entrado y qué no. Solo lo ve la entidad. */
  carpeta(): Promise<EstadoCarpeta | null>;
  /**
   * Cierra un turno: la conversación, el recibo, el apunte de cumplimiento y lo que haya quedado para la cola, de una vez.
   * False si la cesión ya no era de ese turno (entonces no se guarda nada).
   */
  cerrarTurno(turno: Turno, c: CierreTurno): Promise<boolean>;
}

export interface Plataforma {
  readonly modo: 'ficheros' | 'postgres';
  /** El espacio de la demo (hasta la fase 5, todos entran ahí). En Postgres, la plantilla o el de `FARO_ESPACIO`. */
  espacioDemo(): Promise<string>;
  para(quien: Quien): Hedge;
  /** Los topes de gasto: de toda la plataforma, no de un espacio. */
  readonly topes: Topes;
  /**
   * Pone al día lo que la entidad ha dejado en su carpeta: los clientes nuevos entran en el directorio (de la gestora que
   * se diga) y cada fichero queda como novedad. En ficheros lo hace la web al pedir los datos; en Postgres, `pnpm trabajos`.
   */
  sincronizar?(): Promise<Novedad[]>;
  cerrar?(): Promise<void>;
}

/** Lo que hace falta para dar de alta a quien llega en la carpeta de la entidad: es cliente de esa gestora. */
export async function apuntarLlegados(h: Pick<Hedge, 'personas' | 'novedades'>, llegados: Novedad[], gestora: string, ahora: () => Date = () => new Date()): Promise<void> {
  for (const n of llegados) {
    // A quien ya está, no lo pisa (nadie cambia de papel porque llegue un fichero con su alias).
    const p: Persona = { rol: 'cliente', nombre: n.nombre, iniciales: inicialesDe(n.nombre), detalle: `Datos de la entidad · ${n.fichero}`, gestor: gestora };
    await h.personas.alta(n.alias, p);
    await h.novedades.anadir(() => ({ ...n, cuando: ahora().toISOString() }));
  }
}

export interface OpcionesFicheros {
  raiz: string;
  /** Las personas de partida (las de la demo). */
  personas?: Iterable<readonly [string, Persona]>;
  limites?: Limites;
  /** Dónde guarda cada cosa, relativo a la raíz. Sin ellas, las de siempre (las variables FARO_… de la web). */
  rutas?: Partial<Record<'memoria' | 'dudas' | 'empresas' | 'actas' | 'frases' | 'escritas' | 'sellos' | 'cumplimiento' | 'lunes' | 'entrada' | 'formatos', string>>;
  /** La carpeta de la entidad: cómo lee lo que no entiende (un modelo que propone el formato). */
  fuentes?: OpcionesFuentes;
  /** La gestora de los clientes que llegan por la carpeta. */
  gestora?: string;
}

const RUTAS = {
  memoria: 'datos/memoria/memoria.json', dudas: 'datos/dudas/dudas.jsonl', empresas: 'datos/empresas/aprendidas.json', actas: 'datos/reuniones/actas.json',
  frases: 'datos/frases/aprendidas.json', escritas: 'datos/plantillas/escritas.json', sellos: 'datos/sellos/sellos.json',
  cumplimiento: 'datos/cumplimiento/registro.jsonl', lunes: 'datos/lunes', entrada: 'datos/entrada', formatos: 'datos/formatos',
};

/**
 * Todo en este proceso: los ficheros de `datos/` y el estado de la web en su memoria. Una sola instancia: lo que la web
 * recuerda (conversaciones, visitas) se pierde al reiniciar. Las conversaciones siguen siendo de cada persona: la clase
 * no deja leer las de otra.
 */
export async function plataformaEnFicheros(op: OpcionesFicheros): Promise<Plataforma> {
  const r = (k: keyof typeof RUTAS) => resolve(op.raiz, op.rutas?.[k] ?? RUTAS[k]);
  const datos = await DatosLocales.crear(op.raiz, { memoria: r('memoria'), dudas: r('dudas'), empresas: r('empresas'), actas: r('actas') });
  const web = estadoEnMemoria({ ...(op.personas ? { personas: op.personas } : {}), ...(op.limites ? { limites: op.limites } : {}) });
  const frases = new FrasesAprendidas(r('frases'));
  const escritas = new PlantillasEscritas(r('escritas'));
  const sellos = new Sellos(r('sellos'));
  const lunes = new AlmacenLunes(r('lunes'));
  const cumplimiento = new RegistroCumplimiento(r('cumplimiento'));
  const { FormatosLocales } = await import('../ingesta/mapeo-asistido');
  const carpeta = new CarpetaEntidad(r('entrada'), { formatos: new FormatosLocales(r('formatos')), ...op.fuentes });
  const comun = { datos, ...web, frases, escritas, sellos, lunes, cumplimiento };
  return {
    modo: 'ficheros',
    espacioDemo: async () => 'demo',
    topes: web.topes,
    para: (quien) => ({
      quien, ...comun,
      carpeta: async () => carpeta.foto(),
      // En ficheros no hay cola: lo que haya que escribir como fija se escribe aquí, en segundo plano.
      cerrarTurno: (turno, c) => cerrarTurnoEn({
        ...comun,
        encolar: async (w) => {
          if (w.length) throw new Error('En ficheros no hay cola de trabajos.');
        },
      }, turno, c),
    }),
    async sincronizar() {
      const llegados = await carpeta.sincronizar(datos);
      await apuntarLlegados(comun, llegados, op.gestora ?? 'marta-r');
      return llegados;
    },
  };
}
