import { type Cajon, cajonEnFichero, cajonEnMemoria, type FormaFichero } from '../almacen';
import { normalizar } from './intencion';

/**
 * Las preguntas que Hedge aprende. El modelo propone, el código decide y se guarda (como los formatos de banco, §7d):
 *
 * 1. El enrutador (`enrutador.ts`) lleva una pregunta escrita a una respuesta fija: queda apuntada como **propuesta**, con
 *    cuántas veces se ha hecho. La misma pregunta otra vez no vuelve a llamar al enrutador.
 * 2. Una persona de la entidad la **aprueba** o la **descarta** (en Fuentes). Aprobada, esa pregunta se contesta con la
 *    respuesta fija sin ningún modelo, aunque no haya credenciales. Descartada, va directa al modelo grande.
 *
 * Se compara la pregunta normalizada entera (sin tildes ni signos): nada de parecidos. Una frase aprendida vale para todos los
 * clientes a los que les sirva esa respuesta fija (el servicio y el canal se miran cada vez).
 */
export type Para = 'cliente' | 'gestora';
export type EstadoFrase = 'propuesta' | 'aprobada' | 'descartada';

export interface FraseAprendida {
  /** La pregunta normalizada: la clave. */
  frase: string;
  para: Para;
  plantilla: string;
  estado: EstadoFrase;
  /** Cuántas veces ha llegado. */
  veces: number;
  /** Cómo la escribió la primera persona, para que quien la revise la lea bien. */
  ejemplo: string;
  /** Quién la propuso (el modelo del enrutador). */
  modelo: string;
  primera: string;
  ultima: string;
  decidida?: string;
}

interface Fichero {
  version: 1;
  frases: FraseAprendida[];
}

const clave = (para: Para, frase: string) => `${para}|${frase}`;
const FORMA: FormaFichero<FraseAprendida> = {
  leer: (j) => (j as Fichero).frases,
  escribir: (frases): Fichero => ({ version: 1, frases }),
  clave: (f) => clave(f.para, f.frase),
};

/**
 * Las reglas de las frases aprendidas, sobre un cajón (src/almacen): en memoria para tests y evals, en un fichero para
 * la CLI y la web en local, en Postgres para la web desplegada. Cada cambio es de una vez: dos instancias no se pisan.
 */
export class FrasesAprendidas {
  private readonly cajon: Cajon<FraseAprendida>;

  /** Una ruta: en ese fichero. Null: solo en memoria (tests y evals). O el cajón donde guardarlas. */
  constructor(donde: string | null | Cajon<FraseAprendida> = null) {
    this.cajon = donde === null ? cajonEnMemoria() : typeof donde === 'string' ? cajonEnFichero(donde, FORMA) : donde;
  }

  async todas(): Promise<FraseAprendida[]> {
    return (await this.cajon.todos()).sort((a, b) => b.veces - a.veces || a.frase.localeCompare(b.frase));
  }

  async buscar(para: Para, pregunta: string): Promise<FraseAprendida | null> {
    return this.cajon.leer(clave(para, normalizar(pregunta)));
  }

  /** La respuesta fija de una pregunta aprobada, si vale para quien pregunta. */
  async aprobada(para: Para, pregunta: string, vale: (plantilla: string) => boolean): Promise<string | null> {
    const f = await this.buscar(para, pregunta);
    return f?.estado === 'aprobada' && vale(f.plantilla) ? f.plantilla : null;
  }

  /**
   * Apunta lo que eligió el enrutador (o una vez más, si ya estaba). Lo que la gestora ya decidió (aprobada o descartada) no
   * se vuelve a proponer: si a este cliente no le vale la aprobada y el enrutador elige otra, cuenta una vez más y la
   * aprobada sigue como la dejó ella (decisión 100; en la base, un cliente tampoco podría cambiarla).
   */
  async apuntar(para: Para, pregunta: string, plantilla: string, modelo: string, ahora = new Date().toISOString()): Promise<FraseAprendida> {
    const frase = normalizar(pregunta);
    const f = await this.cajon.cambiar(clave(para, frase), (ya) =>
      ya && (ya.plantilla === plantilla || ya.estado === 'descartada' || ya.estado === 'aprobada')
        ? { ...ya, veces: ya.veces + 1, ultima: ahora }
        : { frase, para, plantilla, estado: 'propuesta', veces: 1, ejemplo: pregunta.trim(), modelo, primera: ahora, ultima: ahora });
    return f!;
  }

  /** Una vez más una pregunta ya conocida (aprobada o propuesta) sin preguntar a ningún modelo. */
  async contar(f: FraseAprendida, ahora = new Date().toISOString()): Promise<void> {
    await this.cajon.cambiar(clave(f.para, f.frase), (ya) => ({ ...(ya ?? f), veces: (ya ?? f).veces + 1, ultima: ahora }));
  }

  async decidir(para: Para, frase: string, estado: Exclude<EstadoFrase, 'propuesta'>, ahora = new Date().toISOString()): Promise<FraseAprendida | null> {
    return this.cajon.cambiar(clave(para, frase), (f) => (f ? { ...f, estado, decidida: ahora } : null));
  }
}
