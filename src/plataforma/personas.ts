import { type Cajon, cajonEnMemoria } from '../almacen';

/** Quién entra: el cliente, su gestora o cumplimiento normativo, que revisa lo que Hedge ha dicho y no habla con nadie (decisión 75). */
export type Rol = 'cliente' | 'gestor' | 'cumplimiento';

/** Una persona de un espacio: lo que la web necesita saber de ella para dejarla entrar y llamarla por su nombre. */
export interface Persona {
  rol: Rol;
  nombre: string;
  iniciales: string;
  detalle: string;
  /** El gestor del cliente. Sin gestor: invierte por su cuenta (un neobanco o un bróker que le ofrece Hedge). */
  gestor?: string;
}

/** Las iniciales de un nombre («Ana P.» → «AP»). */
export const inicialesDe = (nombre: string) => nombre.split(/\s+/).map((p) => p[0] ?? '').join('').replace(/[^\p{L}]/gu, '').slice(0, 2).toUpperCase() || '?';

/**
 * Quién es quién en un espacio, tal como estaba al pedirlo: se pide una vez por petición y después se consulta sin esperar.
 * Es una foto: un alta posterior no aparece en ella.
 */
export class Directorio {
  private readonly porAlias: Map<string, Persona>;

  constructor(personas: Iterable<readonly [string, Persona]>) {
    this.porAlias = new Map(personas);
  }

  usuario(alias: string): Persona | undefined {
    return this.porAlias.get(alias);
  }

  /** Todas, en el orden en que entraron en el espacio. */
  todas(): [string, Persona][] {
    return [...this.porAlias];
  }

  clientes(): string[] {
    return this.todas().filter(([, p]) => p.rol === 'cliente').map(([a]) => a);
  }

  /** Los clientes de un gestor: solo los suyos. Los que invierten por su cuenta no son de nadie. */
  clientesDe(gestor: string): string[] {
    return this.todas().filter(([, p]) => p.rol === 'cliente' && p.gestor === gestor).map(([a]) => a);
  }

  /** El nombre con el que se le llama; si no está, su alias. */
  nombre(alias: string): string {
    return this.porAlias.get(alias)?.nombre ?? alias;
  }
}

const ALIAS = /^[a-z0-9][a-z0-9-]{0,59}$/;

/** Como se guarda: la persona con su alias (los documentos de un cajón se leen sin su clave). */
export type PersonaGuardada = Persona & { alias: string };

const sinAlias = ({ alias: _, ...p }: PersonaGuardada): Persona => p;

/** Las personas de un espacio (docs/plataforma.md §4). El papel de cada una sale de aquí, nunca de la cookie. */
export class Personas {
  constructor(private readonly cajon: Cajon<PersonaGuardada> = cajonEnMemoria()) {}

  /** Con las personas de partida (las de la demo; en un espacio nuevo, las que cree quien lo abre). */
  static con(personas: Iterable<readonly [string, Persona]>): Personas {
    return new Personas(cajonEnMemoria([...personas].map(([alias, p]) => [alias, { ...p, alias }] as [string, PersonaGuardada])));
  }

  async directorio(): Promise<Directorio> {
    return new Directorio((await this.cajon.todos()).map((p) => [p.alias, sinAlias(p)] as const));
  }

  async persona(alias: string): Promise<Persona | null> {
    const p = await this.cajon.leer(alias);
    return p ? sinAlias(p) : null;
  }

  /**
   * Da de alta a una persona. Si el alias ya es de alguien, no la pisa (nadie cambia de papel porque llegue un fichero con
   * su alias) y devuelve false.
   */
  async alta(alias: string, p: Persona): Promise<boolean> {
    if (!ALIAS.test(alias)) throw new Error(`Alias no válido: ${alias}`);
    let nueva = false;
    await this.cajon.cambiar(alias, (ya) => {
      nueva = !ya;
      return ya ?? { ...p, alias };
    });
    return nueva;
  }
}
