import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { DIAS_SESION, ESPACIO_DEMO, firmarSesion, leerSesionFirmada, type Persona, type Rol, secretoDeSesion } from 'faro/plataforma';
import { sistema } from './servidor';

/**
 * Quién entra. El cliente de cada conversación sale de la sesión (cookie firmada), nunca del cuerpo de la petición, y su
 * papel, del espacio (faro/plataforma): es lo que en producción haría la autenticación del banco.
 */
export type { Rol } from 'faro/plataforma';
export type Usuario = Persona;

/**
 * Quién es quién en el espacio, tal como está ahora: se pide una vez por petición (dentro de una página, React lo recuerda)
 * y después se consulta sin esperar: `dir.usuario(alias)`, `dir.clientesDe(gestora)`.
 */
export const directorio = cache(async () => (await sistema()).personas.directorio());

export type Alias = string;
/** La página de cada uno. */
export const inicioDe = (rol: Rol) => (rol === 'gestor' ? '/gestor' : rol === 'cumplimiento' ? '/cumplimiento' : '/cliente');

export interface Sesion {
  /** En qué espacio está (docs/plataforma.md §4). Hoy solo existe el de la demo. */
  espacio: string;
  /** Quién es dentro de ese espacio: el alias del cliente, de la gestora o de cumplimiento. */
  usuario: Alias;
  rol: Rol;
  /** Identifica la conversación del chat. */
  id: string;
}

const COOKIE = 'faro_sesion';
// Sin FARO_SESION_SECRETO (solo en local), cada arranque del servidor invalida las sesiones anteriores. En producción es
// obligatorio: con varias instancias, todas tienen que firmar con el mismo.
const g = globalThis as typeof globalThis & { __faroSecreto?: Buffer };
const secreto = () => secretoDeSesion(process.env, () => (g.__faroSecreto ??= randomBytes(32)));

export const codificar = (usuario: Alias, espacio: string = ESPACIO_DEMO): string => firmarSesion(secreto(), { persona: usuario, espacio });

export async function decodificar(valor: string | undefined): Promise<Sesion | null> {
  const s = leerSesionFirmada(secreto(), valor);
  // El único espacio que existe es el de la demo: una sesión de otro no entra en ninguna parte.
  if (!s || s.espacio !== ESPACIO_DEMO) return null;
  // El papel lo dice el espacio (quién es esa persona en él), no la cookie.
  const us = await (await sistema()).personas.persona(s.persona);
  return us ? { espacio: s.espacio, usuario: s.persona, rol: us.rol, id: s.id } : null;
}

export async function leerSesion(): Promise<Sesion | null> {
  return decodificar((await cookies()).get(COOKIE)?.value);
}

export async function abrirSesion(usuario: Alias) {
  (await cookies()).set(COOKIE, codificar(usuario), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: DIAS_SESION * 86_400 });
}

export async function cerrarSesion() {
  (await cookies()).delete(COOKIE);
}
