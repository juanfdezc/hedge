/**
 * Los clientes de ejemplo que sube un visitante (docs/plataforma.md §9, decisión 89). La web deja el fichero (por su
 * huella) y un trabajo; el trabajador lo lee en otro proceso (`leerAislado`) y, si se lee entero y cuadra, lo da de alta
 * en el espacio del visitante, como cliente de la gestora de la demo o como quien invierte por su cuenta. Lo que no
 * entra, se dice en palabras y con su fila. Sin modelo: lo que el diccionario no entiende no se adivina.
 */
import type { Cajon } from '../almacen/cajon';
import { cortar, textoLimpio } from '../almacen/texto';
import { PERFILES, type Perfil } from '../ingesta/comun';
import type { TipoSubido } from '../ingesta/seguridad';

/** Lo que pide la web al subir uno: quién es y cómo invierte. */
export interface FichaEjemplo {
  nombre: string;
  perfil: Perfil;
  /** Con la gestora de la demo, por tipo de servicio; o por su cuenta (sin gestor: todo no asesorado). */
  tipo: 'asesorada' | 'no_asesorada' | 'discrecional' | 'por_su_cuenta';
}
export const TIPOS_EJEMPLO = ['asesorada', 'no_asesorada', 'discrecional', 'por_su_cuenta'] as const;

export type EstadoEjemplo = 'esperando' | 'leyendo' | 'listo' | 'no_entra';

export interface Ejemplo {
  id: string;
  /** El nombre del fichero tal como lo subió (recortado), y lo que es por sus bytes. */
  fichero: string;
  tipoFichero: TipoSubido;
  sha256: string;
  bytes: number;
  ficha: FichaEjemplo;
  estado: EstadoEjemplo;
  creado: string;
  leido?: string;
  /** Si entró: con qué alias (para entrar como él). */
  alias?: string;
  /**
   * Un documento para un cliente que ya está (el MCP con tus datos, decisión 95): sus datos pasan a ser los de este
   * documento, como con un extracto nuevo de su banco. Sin él, es un cliente nuevo.
   */
  para?: string;
  /** Por dónde llegó, si no fue la web: el enlace de un solo uso o la copia de su asistente. */
  via_mcp?: 'enlace' | 'copia';
  /** Lo que se leyó: movimientos o posiciones, cuántas filas y cómo se entendió el formato. */
  contenido?: string | null;
  filas?: number;
  via?: string | null;
  errores: string[];
  avisos: string[];
}

/** Cuántos puede subir un visitante a su espacio. */
export const MAX_EJEMPLOS = 8;
/** El trabajo que lo lee. */
export const TRABAJO_INGERIR = 'ingerir_ejemplo';

/** Comprueba lo que manda el formulario. Devuelve la ficha o, en palabras, qué falta. */
export function fichaDeEjemplo(x: { nombre?: unknown; perfil?: unknown; tipo?: unknown }): FichaEjemplo | string {
  const nombre = typeof x.nombre === 'string' ? cortar(textoLimpio(x.nombre).replace(/\s+/g, ' ').trim(), 60) : '';
  if (nombre.length < 2) return 'Ponle un nombre (con dos letras basta).';
  if (!/\p{L}/u.test(nombre)) return 'El nombre tiene que llevar alguna letra.';
  const perfil = PERFILES.find((p) => p === x.perfil);
  if (!perfil) return 'Elige su perfil de riesgo.';
  const tipo = TIPOS_EJEMPLO.find((t) => t === x.tipo);
  if (!tipo) return 'Elige cómo invierte: con gestora (y qué servicio) o por su cuenta.';
  return { nombre, perfil, tipo };
}

/** Los ejemplos de un espacio, sobre su cajón (`agent.ejemplos`). Los escribe el sistema; los leen el sistema y la entidad. */
export class Ejemplos {
  constructor(private readonly cajon: Cajon<Ejemplo>) {}

  /** Los de este espacio, el último primero. */
  async todos(): Promise<Ejemplo[]> {
    return (await this.cajon.todos()).sort((a, b) => b.creado.localeCompare(a.creado));
  }

  uno(id: string): Promise<Ejemplo | null> {
    return this.cajon.leer(id);
  }

  /** Apunta uno nuevo, esperando a que lo lean. La clave la da el cajón. */
  nuevo(e: Omit<Ejemplo, 'id' | 'estado' | 'errores' | 'avisos'>): Promise<Ejemplo> {
    return this.cajon.crear('ejemplo-', (id) => ({ ...e, id, estado: 'esperando', errores: [], avisos: [] }));
  }

  /**
   * Apunta uno con una clave dada, solo si no existe ya (el enlace de un solo uso: su clave es la del enlace). Null si ya
   * existía: el enlace ya se usó. Comprobar y apuntar van de una vez: dos subidas a la vez con el mismo enlace, una gana.
   */
  async nuevoUnaVez(clave: string, e: Omit<Ejemplo, 'id' | 'estado' | 'errores' | 'avisos'>): Promise<Ejemplo | null> {
    let creado = false;
    const r = await this.cajon.cambiar(clave, (actual) => {
      if (actual) return actual;
      creado = true;
      return { ...e, id: clave, estado: 'esperando', errores: [], avisos: [] };
    });
    return creado ? r : null;
  }

  /** Cambia uno de una vez. Null si no está (y no lo crea). */
  cambiar(id: string, f: (e: Ejemplo) => Ejemplo): Promise<Ejemplo | null> {
    return this.cajon.cambiar(id, (e) => (e ? f(e) : null));
  }
}
