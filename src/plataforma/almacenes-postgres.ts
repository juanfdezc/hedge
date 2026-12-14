/**
 * Cada almacén de Hedge, sobre su tabla de Postgres (docs/plataforma.md §5). Aquí está, una sola vez, en qué tabla va
 * cada uno. Las reglas de cada almacén son las de siempre (su clase); debajo hay un cajón o un diario de Postgres,
 * dentro de un espacio y como una persona: lo que le devuelven es lo que esa persona puede ver.
 */
import { type Apunte, FrasesAprendidas, type FraseAprendida, type PlantillaEscrita, PlantillasEscritas, RegistroCumplimiento, type Sello, Sellos } from '../agente';
import {
  type ActaReunion, ActasEnCajon, type Compromiso, type Duda, DudasLocal, type EmpresaAprendida, EmpresasAprendidas, type FondoSubido, FondosSubidosLocal,
  type Hilo, Hilos, MAX_DUDAS, MemoriaEnCajones, type Nota, type Objetivo, type PropuestaSubida, PropuestasSubidasLocal, type Vigia,
} from '../herramientas';
import type { GuardarOriginal } from '../herramientas/subidos';
import { type FormatoGuardado, FormatosEnCajon } from '../ingesta/mapeo-asistido';
import { AlmacenLunes, type Lunes } from '../lunes';
import type { Apuntar, LineaActa } from '../mcp/acta';
import { cajonEnPostgres, diarioEnPostgres } from './almacen-postgres';
import type { Sql } from './base';
import { type ConversacionGuardada, Conversaciones } from './conversaciones';
import { ControlesGestora } from './controles';
import { type Ejemplo, Ejemplos } from './ejemplos';
import { type Entrada, entradaDePlataforma } from './entrada';
import { MAX_NOVEDADES, type NovedadApuntada } from './estado';
import { type PersonaGuardada, Personas } from './personas';
import { type Limites, Topes } from './topes';
import { type TurnoGuardado, Turnos } from './turnos';
import { Visitas, type VisitasCliente } from './visitas';
import type { Controles, EstadoCarpeta } from '../herramientas';
import { type SesionMcp, SesionesMcp } from '../mcp/sesiones';

/** En qué tabla va cada almacén. Los nombres son los de `supabase/migrations/`. */
export const TABLAS = {
  hilos: 'agent.hilos', objetivos: 'agent.objetivos', vigias: 'agent.vigias', compromisos: 'agent.compromisos', notas: 'agent.notas',
  actas: 'agent.actas', dudas: 'agent.dudas', fondosSubidos: 'agent.fondos_subidos', propuestasSubidas: 'agent.propuestas_subidas',
  empresasAprendidas: 'ref.empresas_aprendidas', formatos: 'ref.formatos', frases: 'agent.frases', escritas: 'agent.escritas',
  compartidas: 'agent.compartidas', lunes: 'agent.lunes', cumplimiento: 'agent.cumplimiento', mcpActas: 'agent.mcp_actas', mcpSesiones: 'agent.mcp_evidencias',
  personas: 'sec.personas', controles: 'sec.controles', conversaciones: 'agent.conversaciones', turnos: 'agent.turnos', carpeta: 'agent.carpeta',
  visitas: 'agent.visitas', novedades: 'agent.novedades', consumo: 'plataforma.consumo', ejemplos: 'agent.ejemplos',
} as const;

/**
 * Los almacenes de un espacio, vistos por quien ha entrado. Cada uno se arma cuando se pide: no cuesta nada tener a mano
 * los que no se usan. `guardarOriginal`: dónde va el fichero de lo que alguien sube (los originales no van en un cajón).
 */
export function almacenesEn(e: Entrada, op: { guardarOriginal?: (fichero: string, bytes: Uint8Array, categoria: 'fondo' | 'propuesta') => void | Promise<void>; ahora?: () => Date } = {}) {
  const original = (categoria: 'fondo' | 'propuesta'): GuardarOriginal | undefined => (op.guardarOriginal ? (f, b) => op.guardarOriginal!(f, b, categoria) : undefined);
  // `dueno`: el campo que en la tabla dice de quién es cada documento (el `p_dueno` de su `crear_cajon`).
  const cajon = <T>(tabla: string, dueno?: string) => cajonEnPostgres<T>(e, tabla, dueno ? { dueno } : {});
  const ahora = op.ahora;
  return {
    // Lo que usan las herramientas (la puerta de datos).
    hilos: () => new Hilos(cajon<Hilo>(TABLAS.hilos, 'cliente'), ahora),
    memoria: () => new MemoriaEnCajones({
      objetivos: cajon<Objetivo>(TABLAS.objetivos, 'cliente'), vigias: cajon<Vigia>(TABLAS.vigias, 'cliente'), compromisos: cajon<Compromiso>(TABLAS.compromisos, 'cliente'),
      notas: cajon<Nota>(TABLAS.notas, 'gestor'),
    }, ahora),
    actas: () => new ActasEnCajon(cajon<ActaReunion>(TABLAS.actas, 'cliente'), ahora),
    dudas: () => new DudasLocal(diarioEnPostgres<Duda>(e, TABLAS.dudas, { max: MAX_DUDAS })),
    fondosSubidos: () => new FondosSubidosLocal(original('fondo'), cajon<FondoSubido>(TABLAS.fondosSubidos, 'dueno')),
    propuestasSubidas: () => new PropuestasSubidasLocal(original('propuesta'), cajon<PropuestaSubida>(TABLAS.propuestasSubidas, 'dueno')),
    empresasAprendidas: () => new EmpresasAprendidas(cajon<EmpresaAprendida>(TABLAS.empresasAprendidas)),
    formatos: () => new FormatosEnCajon(cajon<FormatoGuardado>(TABLAS.formatos)),
    // Lo que usa el agente.
    frases: () => new FrasesAprendidas(cajon<FraseAprendida>(TABLAS.frases)),
    escritas: () => new PlantillasEscritas(cajon<PlantillaEscrita>(TABLAS.escritas)),
    sellos: () => new Sellos(cajon<Sello>(TABLAS.compartidas, 'cliente'), ahora),
    lunes: () => new AlmacenLunes(cajon<Lunes>(TABLAS.lunes)),
    cumplimiento: () => new RegistroCumplimiento(diarioEnPostgres<Apunte>(e, TABLAS.cumplimiento), ahora),
    /** El acta de un asistente por MCP: una línea por lo que pide. */
    mcpActa: (): Apuntar => {
      const diario = diarioEnPostgres<LineaActa>(e, TABLAS.mcpActas);
      return async (l) => void (await diario.anadir(() => l));
    },
    mcpActas: () => diarioEnPostgres<LineaActa>(e, TABLAS.mcpActas),
    // El estado de la web.
    personas: () => new Personas(cajon<PersonaGuardada>(TABLAS.personas)),
    controles: () => new ControlesGestora(cajon<Controles>(TABLAS.controles)),
    conversaciones: () => new Conversaciones(cajon<ConversacionGuardada>(TABLAS.conversaciones, 'persona'), ahora ? { ahora } : {}),
    turnos: () => new Turnos(cajon<TurnoGuardado>(TABLAS.turnos), ahora),
    visitas: () => new Visitas(cajon<VisitasCliente>(TABLAS.visitas), ahora),
    novedades: () => diarioEnPostgres<NovedadApuntada>(e, TABLAS.novedades, { max: MAX_NOVEDADES }),
    /** Lo que se sabe de la carpeta de la entidad (lo escribe el trabajador; la web lo enseña). */
    carpeta: () => cajon<EstadoCarpeta>(TABLAS.carpeta),
    /** Los clientes de ejemplo que ha subido el visitante (los escribe el sistema). */
    ejemplos: () => new Ejemplos(cajon<Ejemplo>(TABLAS.ejemplos)),
    /** Las sesiones del MCP de quien entra: solo las lee y las cambia esa persona (decisión 90). */
    sesionesMcp: () => new SesionesMcp(cajon<SesionMcp>(TABLAS.mcpSesiones)),
  };
}
export type AlmacenesPostgres = ReturnType<typeof almacenesEn>;

/** Los topes de gasto: contadores de toda la plataforma, sin espacio (el tope del día es de todos los visitantes). */
export function topesEn(sql: Sql, limites?: Limites, ahora?: () => Date): Topes {
  return new Topes(cajonEnPostgres(entradaDePlataforma(sql), TABLAS.consumo, { sinEspacio: true }), limites, ahora);
}

/**
 * Abre una respuesta compartida por enlace: quien lo abre no tiene sesión ni sabe de qué espacio es. Solo con el secreto
 * entero; devuelve el documento y su espacio, o null. Si está vigente lo dice `Sellos.ver` sobre lo devuelto.
 */
export async function abrirCompartida(sql: Sql, id: string): Promise<{ espacio: string; sello: Sello } | null> {
  if (!/^[A-Za-z0-9_-]{22}$/.test(id)) return null;
  const [f] = await sql<{ espacio_id: string | null; doc: Sello | null }[]>`select espacio_id, doc from plataforma.abrir_compartida(${id})`;
  return f?.espacio_id && f.doc ? { espacio: f.espacio_id, sello: f.doc } : null;
}
