import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

/**
 * Usuarios de la demo. El cliente de cada conversación sale de aquí (cookie firmada), nunca del cuerpo de la petición:
 * es lo que en producción haría la autenticación del banco.
 */
export const USUARIOS = {
  'lucia-m': { rol: 'cliente', nombre: 'Lucía M.', iniciales: 'LM', detalle: 'Una cartera asesorada · Excel de movimientos' },
  'pablo-r': { rol: 'cliente', nombre: 'Pablo R.', iniciales: 'PR', detalle: 'Una cartera no asesorada · Excel inventado' },
  'cliente-b': { rol: 'cliente', nombre: 'Cliente B', iniciales: 'B', detalle: 'Asesorada, discrecional y no asesorada · informe PDF' },
  'marta-r': { rol: 'gestor', nombre: 'Marta R.', iniciales: 'MR', detalle: 'Gestora de los tres clientes' },
} as const;
export type Alias = keyof typeof USUARIOS;

export interface Sesion {
  usuario: Alias;
  rol: 'cliente' | 'gestor';
  /** Identifica la conversación del chat. */
  id: string;
}

const COOKIE = 'faro_sesion';
// Sin FARO_SESION_SECRETO (desarrollo), cada arranque del servidor invalida las sesiones anteriores.
const g = globalThis as typeof globalThis & { __faroSecreto?: Buffer };
const secreto = () => (process.env.FARO_SESION_SECRETO ? Buffer.from(process.env.FARO_SESION_SECRETO) : (g.__faroSecreto ??= randomBytes(32)));
const firmar = (s: string) => createHmac('sha256', secreto()).update(s).digest('base64url');

export function codificar(usuario: Alias): string {
  const cuerpo = Buffer.from(JSON.stringify({ u: usuario, id: randomBytes(12).toString('base64url') })).toString('base64url');
  return `${cuerpo}.${firmar(cuerpo)}`;
}

export function decodificar(valor: string | undefined): Sesion | null {
  if (!valor) return null;
  const [cuerpo, firma] = valor.split('.');
  if (!cuerpo || !firma) return null;
  const esperada = Buffer.from(firmar(cuerpo));
  const recibida = Buffer.from(firma);
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) return null;
  try {
    const { u, id } = JSON.parse(Buffer.from(cuerpo, 'base64url').toString()) as { u: string; id: string };
    if (!(u in USUARIOS)) return null;
    return { usuario: u as Alias, rol: USUARIOS[u as Alias].rol, id };
  } catch {
    return null;
  }
}

export async function leerSesion(): Promise<Sesion | null> {
  return decodificar((await cookies()).get(COOKIE)?.value);
}

export async function abrirSesion(usuario: Alias) {
  (await cookies()).set(COOKIE, codificar(usuario), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' });
}

export async function cerrarSesion() {
  (await cookies()).delete(COOKIE);
}
