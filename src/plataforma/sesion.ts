import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** El espacio de la demo: el único que existe hasta que cada visitante tenga el suyo (docs/plataforma.md §4). */
export const ESPACIO_DEMO = 'demo';
/** Cuánto vale una sesión si no se dice otra cosa. */
export const DIAS_SESION = 7;

/**
 * Lo que va firmado en la cookie: en qué **espacio** está (la unidad de aislamiento: sus clientes, sus conversaciones, lo
 * que ha subido), quién es (**persona**: un cliente, una gestora o cumplimiento de ese espacio), qué conversación es la
 * suya (**id**) y hasta cuándo vale. El papel no va aquí: lo dice el espacio al leerla, no la cookie.
 */
export interface SesionFirmada {
  espacio: string;
  persona: string;
  id: string;
  /** Hasta cuándo vale (ISO). */
  hasta: string;
}

const NOMBRE = /^[a-z0-9][a-z0-9-]{0,59}$/;
const ID = /^[A-Za-z0-9_-]{16,32}$/;
// La versión va dentro de lo firmado: una cookie con otro formato no pasa por buena.
const VERSION = 'v2';

const firma = (secreto: Buffer, cuerpo: string) => createHmac('sha256', secreto).update(`${VERSION}.${cuerpo}`).digest('base64url');

/**
 * El secreto con el que se firman las sesiones. Con varias instancias tiene que ser el mismo en todas: en producción es
 * obligatorio ponerlo (FARO_SESION_SECRETO, 32 caracteres o más). En local, sin él, vale uno al azar que da `deRespaldo`
 * (uno por proceso: las sesiones caen al reiniciar).
 */
export function secretoDeSesion(env: Record<string, string | undefined>, deRespaldo: () => Buffer): Buffer {
  const s = env.FARO_SESION_SECRETO;
  if (s) {
    if (s.length < 32) throw new Error('FARO_SESION_SECRETO tiene que tener 32 caracteres o más.');
    return Buffer.from(s);
  }
  if (env.NODE_ENV === 'production') throw new Error('Falta FARO_SESION_SECRETO: en producción las sesiones se firman con un secreto fijo, el mismo en todas las instancias.');
  return deRespaldo();
}

/** Una sesión nueva, firmada, para poner en la cookie. */
export function firmarSesion(secreto: Buffer, s: { persona: string; espacio?: string; id?: string; dias?: number }, ahora: Date = new Date()): string {
  const espacio = s.espacio ?? ESPACIO_DEMO;
  const id = s.id ?? randomBytes(12).toString('base64url');
  if (!NOMBRE.test(espacio) || !NOMBRE.test(s.persona) || !ID.test(id)) throw new Error('Sesión no válida.');
  const hasta = new Date(ahora.getTime() + (s.dias ?? DIAS_SESION) * 86_400_000).toISOString();
  const cuerpo = Buffer.from(JSON.stringify({ e: espacio, u: s.persona, id, x: hasta })).toString('base64url');
  return `${cuerpo}.${firma(secreto, cuerpo)}`;
}

/** Lee una sesión de la cookie: null si no está firmada con este secreto, está mal formada o ha caducado. */
export function leerSesionFirmada(secreto: Buffer, valor: string | undefined | null, ahora: Date = new Date()): SesionFirmada | null {
  if (!valor || valor.length > 1024) return null;
  const [cuerpo, recibida, ...mas] = valor.split('.');
  if (!cuerpo || !recibida || mas.length) return null;
  const esperada = Buffer.from(firma(secreto, cuerpo));
  const dada = Buffer.from(recibida);
  if (esperada.length !== dada.length || !timingSafeEqual(esperada, dada)) return null;
  try {
    const { e, u, id, x } = JSON.parse(Buffer.from(cuerpo, 'base64url').toString()) as Record<string, unknown>;
    if (typeof e !== 'string' || typeof u !== 'string' || typeof id !== 'string' || typeof x !== 'string') return null;
    const caduca = Date.parse(x);
    if (!NOMBRE.test(e) || !NOMBRE.test(u) || !ID.test(id) || Number.isNaN(caduca) || caduca <= ahora.getTime()) return null;
    return { espacio: e, persona: u, id, hasta: x };
  } catch {
    return null;
  }
}

/**
 * La visita: en qué espacio está quien llega a la demo, aunque aún no haya elegido quién es. Va en otra cookie, firmada
 * igual: cambiar de persona (entrar como la gestora después de como un cliente) no cambia de espacio, y salir tampoco.
 */
export interface VisitaFirmada {
  espacio: string;
  /** Hasta cuándo vale (ISO): lo que dure el espacio. */
  hasta: string;
}

const VERSION_VISITA = 'visita-v1';
const firmaVisita = (secreto: Buffer, cuerpo: string) => createHmac('sha256', secreto).update(`${VERSION_VISITA}.${cuerpo}`).digest('base64url');

/** La visita firmada, para la cookie. `hasta`: lo que dure su espacio (como mucho, una semana). */
export function firmarVisita(secreto: Buffer, v: { espacio: string; hasta?: string | null }, ahora: Date = new Date()): string {
  if (!NOMBRE.test(v.espacio)) throw new Error('Visita no válida.');
  const topeMs = ahora.getTime() + DIAS_SESION * 86_400_000;
  const pedidoMs = v.hasta ? Date.parse(v.hasta) : Number.NaN;
  const hasta = new Date(!Number.isNaN(pedidoMs) && pedidoMs < topeMs ? pedidoMs : topeMs).toISOString();
  const cuerpo = Buffer.from(JSON.stringify({ e: v.espacio, x: hasta })).toString('base64url');
  return `${cuerpo}.${firmaVisita(secreto, cuerpo)}`;
}

/** Lee la visita: null si no está firmada con este secreto, está mal formada o ha caducado. */
export function leerVisitaFirmada(secreto: Buffer, valor: string | undefined | null, ahora: Date = new Date()): VisitaFirmada | null {
  if (!valor || valor.length > 512) return null;
  const [cuerpo, recibida, ...mas] = valor.split('.');
  if (!cuerpo || !recibida || mas.length) return null;
  const esperada = Buffer.from(firmaVisita(secreto, cuerpo));
  const dada = Buffer.from(recibida);
  if (esperada.length !== dada.length || !timingSafeEqual(esperada, dada)) return null;
  try {
    const { e, x } = JSON.parse(Buffer.from(cuerpo, 'base64url').toString()) as Record<string, unknown>;
    const caduca = typeof x === 'string' ? Date.parse(x) : Number.NaN;
    if (typeof e !== 'string' || typeof x !== 'string' || !NOMBRE.test(e) || Number.isNaN(caduca) || caduca <= ahora.getTime()) return null;
    return { espacio: e, hasta: x };
  } catch {
    return null;
  }
}
