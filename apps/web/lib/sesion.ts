import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

/**
 * Usuarios de la demo. El cliente de cada conversación sale de aquí (cookie firmada), nunca del cuerpo de la petición:
 * es lo que en producción haría la autenticación del banco.
 */
/** Quién entra: el cliente, su gestora o cumplimiento normativo, que revisa lo que Hedge ha dicho y no habla con nadie (decisión 75). */
export type Rol = 'cliente' | 'gestor' | 'cumplimiento';

export interface Usuario {
  rol: Rol;
  nombre: string;
  iniciales: string;
  detalle: string;
  /** El gestor del cliente. Sin gestor: invierte por su cuenta (un neobanco o un bróker que le ofrece Faro). */
  gestor?: string;
}

const DEMO: Record<string, Usuario> = {
  'lucia-m': { rol: 'cliente', nombre: 'Lucía M.', iniciales: 'LM', detalle: 'Una cartera asesorada · Excel de movimientos', gestor: 'marta-r' },
  'pablo-r': { rol: 'cliente', nombre: 'Pablo R.', iniciales: 'PR', detalle: 'Una cartera no asesorada · Excel inventado', gestor: 'marta-r' },
  'cliente-b': { rol: 'cliente', nombre: 'Cliente B', iniciales: 'B', detalle: 'Asesorada, discrecional y no asesorada · informe PDF', gestor: 'marta-r' },
  'carmen-v': { rol: 'cliente', nombre: 'Carmen V.', iniciales: 'CV', detalle: 'Asesorada en Orvenza y una cuenta en otro banco · dos extractos', gestor: 'marta-r' },
  'diego-s': { rol: 'cliente', nombre: 'Diego S.', iniciales: 'DS', detalle: 'Por su cuenta, sin gestor · CSV de su neobanco' },
  'marta-r': { rol: 'gestor', nombre: 'Marta R.', iniciales: 'MR', detalle: 'Gestora de los clientes' },
  'ines-c': { rol: 'cumplimiento', nombre: 'Inés C.', iniciales: 'IC', detalle: 'Cumplimiento normativo de la entidad' },
};
// Los clientes que llegan por las fuentes de la entidad (datos/entrada) viven en memoria, como su cartera (lib/servidor.ts).
const g0 = globalThis as typeof globalThis & { __faroAltas?: Map<string, Usuario> };
const altas = (g0.__faroAltas ??= new Map());

/** Usuarios de la demo más los clientes que ha pasado la entidad en esta ejecución. */
export const usuarios = (): Record<string, Usuario> => ({ ...DEMO, ...Object.fromEntries(altas) });
export const usuario = (alias: string): Usuario | undefined => DEMO[alias] ?? altas.get(alias);
export const clientes = () => Object.entries(usuarios()).filter(([, u]) => u.rol === 'cliente').map(([a]) => a);
/** Los clientes de un gestor: solo los suyos. Los que invierten por su cuenta no son de nadie. */
export const clientesDe = (gestor: string) => clientes().filter((a) => usuario(a)?.gestor === gestor);
export function registrarCliente(alias: string, nombre: string, detalle: string) {
  const iniciales = nombre.split(/\s+/).map((p) => p[0]).join('').replace(/[^\p{L}]/gu, '').slice(0, 2).toUpperCase() || '?';
  // La carpeta de la entidad es la de la banca privada de la demo: sus clientes son de su gestora.
  altas.set(alias, { rol: 'cliente', nombre, iniciales, detalle, gestor: 'marta-r' });
}
export type Alias = string;
/** La página de cada uno. */
export const inicioDe = (rol: Rol) => (rol === 'gestor' ? '/gestor' : rol === 'cumplimiento' ? '/cumplimiento' : '/cliente');

export interface Sesion {
  usuario: Alias;
  rol: Rol;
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
    const us = usuario(u);
    if (!us) return null;
    return { usuario: u, rol: us.rol, id };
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
