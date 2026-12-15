import { randomUUID } from 'node:crypto';
import { type Conversacion, nuevaConversacion } from '../agente/bucle';
import { type Cajon, cajonEnMemoria } from '../almacen';
import { cortar, textoLimpio } from '../almacen/texto';
import type { Historial, RecuerdoConversacion } from '../herramientas/tipos';

/**
 * Cuánto dura un turno tomado sin renovar: si el proceso muere a mitad, pasado ese tiempo otro lo puede tomar. Mientras
 * responde, quien lo tiene lo renueva cada `RENOVAR_MS` (`mantenerTurno`): una respuesta larga no lo pierde y una
 * instancia caída deja la conversación libre en un minuto como mucho, no en cinco.
 */
export const CESION_MS = 60_000;
/** Cada cuánto se renueva la cesión mientras se responde: un tercio de la cesión, para aguantar una renovación que falle. */
export const RENOVAR_MS = 20_000;
/**
 * Una conversación sin tocar más de tanto tiempo se archiva sola al preguntar de nuevo: la siguiente pregunta empieza
 * otra (y Hedge puede abrirla con «Mientras no mirabas»). Desde otro dispositivo el mismo día, se sigue donde se dejó.
 */
export const INACTIVA_MS = 12 * 3_600_000;
/** Lo que se guarda de lo que vio la persona, para enseñarle la conversación otra vez: los últimos tantos turnos. */
export const MAX_VISTOS = 200;
/** Lo que se recuerda de cada conversación: las últimas tantas preguntas. */
export const MAX_PREGUNTAS_RECORDADAS = 20;

/** Un turno tal como lo vio la persona (la web decide su forma): para enseñarle la conversación al volver. */
export interface Visto {
  cuando: string;
  pregunta: string | null;
  /** Hedge abrió la conversación sin que se le preguntara («Mientras no mirabas»). */
  apertura?: boolean;
  /** Lo que se pintó: la respuesta con sus cifras marcadas, sus fuentes y su recibo; o el aviso de la gestora. */
  vista: unknown;
}

/** De qué se habló, sin números: lo escribe el código en cada turno (docs/plataforma.md §8b). */
export interface Temas {
  preguntas: string[];
  consultas: string[];
  pendiente: string | null;
}

export interface ConversacionGuardada {
  /** La clave en el cajón. */
  id: string;
  /** De quién es: el alias del cliente o de la gestora. Nadie más la lee (lo dice la base). */
  persona: string;
  creada: string;
  /** La última vez que se guardó un turno. */
  cambiada: string;
  /** La primera pregunta, sin números: así se reconoce en la lista. */
  titulo: string | null;
  /** Cuándo pasó a la lista (con «Nueva conversación» o por inactividad). Sin ella, es la que está en marcha. */
  archivada?: string;
  /** La conversación tal como quedó tras el último turno que terminó bien. */
  conv: Conversacion;
  vistos: Visto[];
  temas: Temas;
  /** Quién la tiene tomada y hasta cuándo: una pregunta a la vez. */
  tomada?: { por: string; hasta: string };
  /** Hedge ya ha intentado abrirla con «Mientras no mirabas»: como mucho una vez. */
  abierta?: boolean;
}

/** Una conversación en la lista de la persona. */
export interface ConversacionEnLista {
  id: string;
  titulo: string | null;
  creada: string;
  cambiada: string;
  archivada: string | null;
  turnos: number;
}

/** Un turno: la conversación para trabajar con ella, y cómo cerrarlo. */
export interface Turno {
  /** Qué conversación es. */
  readonly id: string;
  /** Quién la ha tomado (una marca al azar): solo él la cierra. */
  readonly por: string;
  /** Una copia: lo que el turno le haga no queda guardado hasta `guardar()`. */
  readonly conv: Conversacion;
  /** Hedge ya intentó abrir esta conversación. Se puede poner a true: queda guardado al cerrar el turno, salga como salga. */
  abierta: boolean;
  /** El turno ha terminado bien: guarda la conversación y la suelta. False si la cesión se perdió (tardó demasiado y otro la tomó). */
  guardar(cierre?: Cierre): Promise<boolean>;
  /** El turno no ha llegado a nada (o ha fallado): la conversación queda como estaba, y se suelta. */
  soltar(): Promise<void>;
  /** Alarga la cesión otro `CESION_MS` desde ahora. False si ya no es de este turno (o el turno ya se cerró). */
  renovar(): Promise<boolean>;
}

/**
 * Renueva la cesión de un turno cada `cada` ms hasta que se llama a lo que devuelve (en el `finally` de quien responde).
 * Si una renovación dice que ya no es suya, avisa con `alPerder` y deja de renovar: el turno llegará tarde al guardar y no
 * pisará nada. Un fallo al renovar (la base no contesta) no para nada: se reintenta en la siguiente.
 */
export function mantenerTurno(turno: Pick<Turno, 'renovar'>, op: { cada?: number; alPerder?: () => void } = {}): () => void {
  let parado = false;
  const reloj = setInterval(() => {
    turno.renovar().then((sigue) => {
      if (!sigue && !parado) {
        parar();
        op.alPerder?.();
      }
    }, () => {});
  }, op.cada ?? RENOVAR_MS);
  reloj.unref?.();
  const parar = () => {
    parado = true;
    clearInterval(reloj);
  };
  return parar;
}

/** Lo que el turno deja, además de la conversación: lo que vio la persona y lo que consultó. */
export interface Cierre {
  visto?: Visto;
  /** Las herramientas que miró (para recordar de qué se habló). */
  consultas?: string[];
}

// Lo guardado es JSON, como en Postgres: lo que no sobrevive a JSON no sobrevive aquí tampoco, en ningún cajón.
const comoJson = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/**
 * Un texto sin números, para recordar de qué se habló (nunca las cifras: decisión 88). Los números se cambian por «…»:
 * «¿vendo 3.000 € del S&P 500?» → «¿vendo … del S&P …?».
 */
export function sinNumeros(texto: string): string {
  return textoLimpio(texto)
    .replace(/[+−-]?\d+(?:[.,  ]\d+)*(?:\s*(?:%|€|(?:euros?|eur|mil|k|millones|millón)(?!\p{L})))*/giu, '…')
    .replace(/(?:…\s*){2,}/g, '… ')
    .replace(/\s+/g, ' ')
    .trim();
}

const temasVacios = (): Temas => ({ preguntas: [], consultas: [], pendiente: null });

/** Los temas tras un turno: su pregunta (sin números) y sus consultas, y lo que quedó ofrecido. */
export function temasTras(t: Temas, pregunta: string | null, consultas: readonly string[], conv: Conversacion): Temas {
  const p = pregunta ? cortar(sinNumeros(pregunta), 200) : '';
  return {
    preguntas: p ? [...t.preguntas, p].slice(-MAX_PREGUNTAS_RECORDADAS) : t.preguntas,
    consultas: [...new Set([...t.consultas, ...consultas])],
    pendiente: conv.oferta ?? (conv.pendiente ? 'cita' : null),
  };
}

/** Palabras que no dicen de qué se habló: no cuentan al buscar. */
const VACIAS = new Set(['que', 'los', 'las', 'del', 'con', 'por', 'para', 'una', 'uno', 'unos', 'unas', 'mis', 'tus', 'sus', 'como', 'cuanto', 'cuanta', 'esta', 'este', 'eso', 'esto', 'hay', 'tengo', 'tiene', 'hablamos', 'dijiste', 'pregunte', 'otro', 'dia']);
const palabras = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}&]+/u).filter((w) => w.length >= 3 && !VACIAS.has(w));

/**
 * Las conversaciones, sobre un cajón (src/almacen). Cada una es de una persona, que tiene **la que está en marcha** y las
 * anteriores, en su lista (docs/plataforma.md §8b). La web no guarda ninguna en su memoria: cada pregunta **toma** la que
 * está en marcha (nadie más puede mientras), trabaja con una copia y al final la **guarda** entera o la **suelta** sin
 * tocar. Así dos instancias no se pisan y un turno que falla no deja nada a medias.
 *
 * En Postgres, la base solo deja leer a cada persona las suyas (ni su gestora ni cumplimiento). En memoria lo comprueba
 * esta clase: una conversación de otra persona no existe.
 */
/** El número de una clave `conv-<n>`: el cajón los da en orden. */
function numeroDe(id: string): number {
  const n = Number(id.slice(id.lastIndexOf('-') + 1));
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

export class Conversaciones implements Historial {
  constructor(
    private readonly cajon: Cajon<ConversacionGuardada> = cajonEnMemoria(),
    private readonly op: { cesionMs?: number; inactivaMs?: number; ahora?: () => Date } = {},
  ) {}

  private ahora() {
    return (this.op.ahora ?? (() => new Date()))();
  }

  private async todas(persona: string): Promise<ConversacionGuardada[]> {
    return this.cajon.todos({ persona });
  }

  /** La de esa persona, o null si no es suya (o no existe). */
  private async suya(persona: string, id: string): Promise<ConversacionGuardada | null> {
    const c = await this.cajon.leer(id);
    return c && c.persona === persona ? c : null;
  }

  /** La que está en marcha: la más reciente sin archivar. Null si no hay (o se quedó parada y la siguiente pregunta empezará otra). */
  async actual(persona: string): Promise<ConversacionGuardada | null> {
    const c = (await this.todas(persona)).filter((x) => !x.archivada).sort((a, b) => (a.cambiada < b.cambiada ? 1 : a.cambiada > b.cambiada ? -1 : 0))[0] ?? null;
    if (!c) return null;
    return this.parada(c) ? null : c;
  }

  private parada(c: ConversacionGuardada): boolean {
    return c.conv.mensajes.length > 0 && this.ahora().getTime() - Date.parse(c.cambiada) > (this.op.inactivaMs ?? INACTIVA_MS);
  }

  /**
   * Toma la conversación en marcha de esa persona para un turno (si no hay, empieza una). Null si otra pregunta la tiene
   * tomada. Una que lleva parada más de `INACTIVA_MS` pasa a la lista y se empieza otra.
   */
  async tomar(persona: string): Promise<Turno | null> {
    const enMarcha = (await this.todas(persona)).filter((x) => !x.archivada).sort((a, b) => (a.cambiada < b.cambiada ? 1 : -1));
    for (const c of enMarcha) {
      // Las paradas (y si por una carrera hubiera dos en marcha, la más vieja) pasan a la lista.
      if (c !== enMarcha[0] || this.parada(c)) await this.archivar(persona, c.id);
    }
    const viva = enMarcha[0] && !this.parada(enMarcha[0]) ? enMarcha[0] : null;
    if (viva) return this.tomarId(persona, viva.id);
    // No había ninguna: se empieza. Si otra pregunta de la misma persona (otra pestaña, otra instancia) ha empezado otra a
    // la vez, se queda la de número más bajo: la otra se borra vacía y su pregunta pide la que queda (que estará tomada: 409).
    const mia = await this.empezar(persona);
    const turno = await this.tomarId(persona, mia.id);
    const antes = (await this.todas(persona)).filter((x) => !x.archivada && x.id !== mia.id && numeroDe(x.id) < numeroDe(mia.id) && !x.conv.mensajes.length && !x.vistos.length);
    if (!antes.length) return turno;
    await this.cajon.cambiar(mia.id, (d) => (d && d.persona === persona && !d.conv.mensajes.length && !d.vistos.length ? null : d));
    return this.tomarId(persona, antes.sort((a, b) => numeroDe(a.id) - numeroDe(b.id))[0]!.id);
  }

  private empezar(persona: string): Promise<ConversacionGuardada> {
    const ahora = this.ahora().toISOString();
    return this.cajon.crear('conv-', (id) => ({ id, persona, creada: ahora, cambiada: ahora, titulo: null, conv: nuevaConversacion(), vistos: [], temas: temasVacios() }));
  }

  private async tomarId(persona: string, id: string): Promise<Turno | null> {
    const por = randomUUID();
    const ahora = this.ahora();
    const cesion = this.op.cesionMs ?? CESION_MS;
    const hasta = new Date(ahora.getTime() + cesion).toISOString();
    let mia = false;
    const doc = await this.cajon.cambiar(id, (d) => {
      mia = !!d && d.persona === persona && (!d.tomada || d.tomada.hasta <= ahora.toISOString());
      return mia ? { ...d!, tomada: { por, hasta } } : d;
    });
    if (!mia || !doc) return null;
    let cerrado = false;
    const turno: Turno = {
      id, por,
      conv: comoJson(doc.conv),
      abierta: !!doc.abierta,
      guardar: async (cierre) => {
        if (cerrado) return false;
        cerrado = true;
        return this.cerrar(turno, cierre ?? {});
      },
      soltar: async () => {
        if (cerrado) return;
        cerrado = true;
        await this.cerrar(turno, null);
      },
      renovar: async () => {
        if (cerrado) return false;
        const nueva = new Date(this.ahora().getTime() + cesion).toISOString();
        let sigue = false;
        await this.cajon.cambiar(id, (d) => {
          // Solo la alarga quien la tiene: si caducó y otro la tomó, este turno ya no la recupera.
          sigue = d?.tomada?.por === por;
          return sigue ? { ...d!, tomada: { por, hasta: nueva } } : d;
        });
        return sigue && !cerrado;
      },
    };
    return turno;
  }

  /**
   * Cierra un turno tomado por esta u otra instancia de `Conversaciones` (la del turno entero, que escribe en la misma
   * transacción que el recibo y el apunte de cumplimiento). Con `cierre`, guarda; con null, suelta. False si la cesión
   * ya no era de ese turno.
   */
  async cerrar(turno: Pick<Turno, 'id' | 'por' | 'conv' | 'abierta'>, cierre: Cierre | null): Promise<boolean> {
    let hecho = false;
    const ahora = this.ahora().toISOString();
    await this.cajon.cambiar(turno.id, (d) => {
      // Solo quien la tomó la cierra: si la cesión caducó y otro la tiene, este turno llega tarde y no pisa nada.
      hecho = d?.tomada?.por === turno.por;
      if (!d || !hecho) return d;
      const { tomada: _, ...resto } = d;
      const abierta = turno.abierta || d.abierta ? { abierta: true } : {};
      if (!cierre) return { ...resto, ...abierta };
      const conv = comoJson(turno.conv);
      const pregunta = cierre.visto?.pregunta ?? null;
      return {
        ...resto, ...abierta, conv, cambiada: ahora,
        titulo: resto.titulo ?? (pregunta ? cortar(sinNumeros(pregunta), 120) || null : null),
        vistos: cierre.visto ? [...resto.vistos, comoJson(cierre.visto)].slice(-MAX_VISTOS) : resto.vistos,
        temas: temasTras(resto.temas, pregunta, cierre.consultas ?? [], conv),
      };
    });
    return hecho;
  }

  /** Una conversación de esa persona, para enseñarla (sin tomarla). Null si no es suya. */
  async ver(persona: string, id: string): Promise<ConversacionGuardada | null> {
    return this.suya(persona, id);
  }

  /** La conversación (lo que lee el modelo) como quedó guardada: para mirar, no para cambiar. */
  async leer(persona: string, id: string): Promise<Conversacion | null> {
    return (await this.suya(persona, id))?.conv ?? null;
  }

  /** Las conversaciones de esa persona, de la más reciente a la más antigua. */
  async lista(persona: string): Promise<ConversacionEnLista[]> {
    const actual = await this.actual(persona);
    return (await this.todas(persona))
      .filter((c) => c.conv.mensajes.length > 0 || c.vistos.length > 0)
      .sort((a, b) => (a.cambiada < b.cambiada ? 1 : -1))
      .map((c) => ({ id: c.id, titulo: c.titulo, creada: c.creada, cambiada: c.cambiada, archivada: c.archivada ?? (actual?.id === c.id ? null : c.cambiada), turnos: c.vistos.length }));
  }

  /**
   * Un cambio pequeño fuera de un turno (el cliente ha tocado una palabra del glosario, o se le ha enseñado un aviso). Se
   * aplica sobre lo guardado, de una vez; si hay un turno en marcha, su guardado lo pisará: solo vale para lo que no
   * importa perder.
   */
  async retocar(persona: string, id: string, f: (c: ConversacionGuardada) => void): Promise<void> {
    await this.cajon.cambiar(id, (d) => {
      if (d && d.persona === persona) f(d);
      return d;
    });
  }

  /** Pasa a la lista. Si había un turno en marcha, aún puede guardarla (queda en la lista con su último turno). */
  async archivar(persona: string, id: string): Promise<void> {
    const cuando = this.ahora().toISOString();
    await this.cajon.cambiar(id, (d) => (d && d.persona === persona && !d.archivada ? { ...d, archivada: cuando } : d));
  }

  /** «Nueva conversación»: la que está en marcha pasa a la lista; la siguiente pregunta empieza otra. */
  async nueva(persona: string): Promise<void> {
    for (const c of await this.todas(persona)) if (!c.archivada && (c.conv.mensajes.length || c.vistos.length)) await this.archivar(persona, c.id);
  }

  /** Vuelve a una conversación de la lista: pasa a estar en marcha y la que lo estaba, a la lista. False si no es suya. */
  async seguir(persona: string, id: string): Promise<boolean> {
    const c = await this.suya(persona, id);
    if (!c) return false;
    await this.nueva(persona);
    // Se marca como cambiada ahora: si no, una vieja estaría «parada» y la siguiente pregunta la volvería a archivar.
    const ahora = this.ahora().toISOString();
    await this.cajon.cambiar(id, (d) => {
      if (!d || d.persona !== persona) return d;
      const { archivada: _, ...resto } = d;
      return { ...resto, cambiada: ahora };
    });
    return true;
  }

  /** Borra una conversación suya: su texto y lo que se recordaba de ella. El registro de cumplimiento no se toca. */
  async borrar(persona: string, id: string): Promise<boolean> {
    let era = false;
    await this.cajon.cambiar(id, (d) => {
      era = !!d && d.persona === persona;
      return era ? null : d;
    });
    return era;
  }

  /** Historial: de qué se habló en las anteriores (no la que está en marcha), sin números. */
  async anteriores(persona: string, op: { buscar?: string; max?: number } = {}): Promise<RecuerdoConversacion[]> {
    const actual = await this.actual(persona);
    const buscadas = op.buscar ? palabras(op.buscar) : [];
    return (await this.todas(persona))
      .filter((c) => c.id !== actual?.id && c.temas.preguntas.length > 0)
      .filter((c) => {
        if (!buscadas.length) return true;
        const en = new Set(palabras([c.titulo ?? '', ...c.temas.preguntas, ...c.temas.consultas.map((x) => x.replace(/_/g, ' '))].join(' ')));
        return buscadas.some((w) => [...en].some((x) => x.startsWith(w.slice(0, 6)) || w.startsWith(x.slice(0, 6))));
      })
      .sort((a, b) => (a.cambiada < b.cambiada ? 1 : -1))
      .slice(0, op.max ?? 10)
      .map((c) => ({
        id: c.id, desde: c.creada.slice(0, 10), hasta: c.cambiada.slice(0, 10), titulo: c.titulo,
        preguntas: c.temas.preguntas, consultas: c.temas.consultas, pendiente: c.temas.pendiente,
      }));
  }
}
