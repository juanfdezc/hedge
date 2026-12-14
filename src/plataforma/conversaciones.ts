import { randomUUID } from 'node:crypto';
import { type Conversacion, nuevaConversacion } from '../agente/bucle';
import { type Cajon, cajonEnMemoria } from '../almacen';

/** Cuánto dura como mucho un turno tomado: si el proceso muere a mitad, pasado ese tiempo otro lo puede tomar. */
export const CESION_MS = 5 * 60_000;

export interface ConversacionGuardada {
  /** La conversación tal como quedó tras el último turno que terminó bien. */
  conv: Conversacion;
  /** Quién la tiene tomada y hasta cuándo: una pregunta a la vez. */
  tomada?: { por: string; hasta: string };
  /** Hedge ya ha intentado abrirla con «Mientras no mirabas»: como mucho una vez. */
  abierta?: boolean;
}

/** Un turno: la conversación para trabajar con ella, y cómo cerrarlo. */
export interface Turno {
  /** Una copia: lo que el turno le haga no queda guardado hasta `guardar()`. */
  readonly conv: Conversacion;
  /** Hedge ya intentó abrir esta conversación. Se puede poner a true: queda guardado al cerrar el turno, salga como salga. */
  abierta: boolean;
  /** El turno ha terminado bien: guarda la conversación y la suelta. False si la cesión se perdió (tardó demasiado y otro la tomó). */
  guardar(): Promise<boolean>;
  /** El turno no ha llegado a nada (o ha fallado): la conversación queda como estaba, y se suelta. */
  soltar(): Promise<void>;
}

// Lo guardado es JSON, como en Postgres: lo que no sobrevive a JSON no sobrevive aquí tampoco, en ningún cajón.
const comoJson = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/**
 * Las conversaciones del chat, sobre un cajón (src/almacen) con la sesión como clave. La web no guarda ninguna en su
 * memoria: cada pregunta **toma** la conversación (nadie más puede mientras), trabaja con una copia y al final la
 * **guarda** entera o la **suelta** sin tocar. Así dos instancias no se pisan y un turno que falla no deja nada a medias.
 */
export class Conversaciones {
  constructor(
    private readonly cajon: Cajon<ConversacionGuardada> = cajonEnMemoria(),
    private readonly op: { cesionMs?: number; ahora?: () => Date } = {},
  ) {}

  private ahora() {
    return (this.op.ahora ?? (() => new Date()))();
  }

  /** Toma la conversación para un turno. Null si otra pregunta la tiene tomada. */
  async tomar(id: string): Promise<Turno | null> {
    const por = randomUUID();
    const ahora = this.ahora();
    const hasta = new Date(ahora.getTime() + (this.op.cesionMs ?? CESION_MS)).toISOString();
    let mia = false;
    const doc = await this.cajon.cambiar(id, (d) => {
      mia = !d?.tomada || d.tomada.hasta <= ahora.toISOString();
      return mia ? { ...(d ?? { conv: nuevaConversacion() }), tomada: { por, hasta } } : d;
    });
    if (!mia || !doc) return null;
    const cajon = this.cajon;
    let cerrado = false;
    const cerrar = async (conv: Conversacion | null, abierta: boolean) => {
      if (cerrado) return false;
      cerrado = true;
      let hecho = false;
      await cajon.cambiar(id, (d) => {
        // Solo quien la tomó la cierra: si la cesión caducó y otro la tiene, este turno llega tarde y no pisa nada.
        hecho = d?.tomada?.por === por;
        if (!d || !hecho) return d;
        const { tomada: _, ...resto } = d;
        return { ...resto, ...(conv ? { conv: comoJson(conv) } : {}), ...(abierta || d.abierta ? { abierta: true } : {}) };
      });
      return hecho;
    };
    const turno: Turno = {
      conv: comoJson(doc.conv),
      abierta: !!doc.abierta,
      guardar: () => cerrar(turno.conv, turno.abierta),
      soltar: async () => void (await cerrar(null, turno.abierta)),
    };
    return turno;
  }

  /** La conversación como quedó guardada (sin tomarla): para mirar, no para cambiar. */
  async leer(id: string): Promise<Conversacion | null> {
    return (await this.cajon.leer(id))?.conv ?? null;
  }

  /**
   * Un cambio pequeño fuera de un turno (el cliente ha tocado una palabra del glosario). Se aplica sobre lo guardado, de
   * una vez; si hay un turno en marcha, su guardado lo pisará: por eso solo vale para lo que no importa perder.
   */
  async retocar(id: string, f: (conv: Conversacion) => void): Promise<void> {
    await this.cajon.cambiar(id, (d) => {
      if (d) f(d.conv);
      return d;
    });
  }

  /** Empieza una conversación nueva: la de antes se olvida (y si había un turno en marcha, ya no podrá guardarla). */
  async borrar(id: string): Promise<void> {
    await this.cajon.cambiar(id, () => null);
  }
}
