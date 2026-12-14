import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { DIAS_SESION, firmarSesion, firmarVisita, leerSesionFirmada, leerVisitaFirmada, type Persona, type Rol, secretoDeSesion } from 'faro/plataforma';
import { plataforma, sistema } from './servidor';

/**
 * Quién entra. El cliente de cada conversación sale de la sesión (cookie firmada), nunca del cuerpo de la petición, y su
 * papel, del espacio (faro/plataforma): es lo que en producción haría la autenticación del banco.
 *
 * Dos cookies, las dos firmadas:
 * - la **visita** (`faro_visita`): en qué espacio está quien llega a la demo. Con espacios por visitante, el suyo; sobrevive
 *   a salir y a cambiar de persona, y caduca con su espacio;
 * - la **sesión** (`faro_sesion`): quién es dentro de ese espacio.
 */
export type { Rol } from 'faro/plataforma';
export type Usuario = Persona;

/**
 * Quién es quién en el espacio de quien pide, tal como está ahora: se pide una vez por petición (dentro de una página, React
 * lo recuerda) y después se consulta sin esperar: `dir.usuario(alias)`, `dir.clientesDe(gestora)`.
 */
export const directorio = cache(async () => (await sistema()).personas.directorio());

export type Alias = string;
/** La página de cada uno. */
export const inicioDe = (rol: Rol) => (rol === 'gestor' ? '/gestor' : rol === 'cumplimiento' ? '/cumplimiento' : '/cliente');

export interface Sesion {
  /** En qué espacio está (docs/plataforma.md §4): el de la demo o, con espacios por visitante, el suyo. */
  espacio: string;
  /** Quién es dentro de ese espacio: el alias del cliente, de la gestora o de cumplimiento. */
  usuario: Alias;
  rol: Rol;
  /** Identifica la conversación del chat. */
  id: string;
}

const COOKIE = 'faro_sesion';
const VISITA = 'faro_visita';
// Sin FARO_SESION_SECRETO (solo en local), cada arranque del servidor invalida las sesiones anteriores. En producción es
// obligatorio: con varias instancias, todas tienen que firmar con el mismo.
const g = globalThis as typeof globalThis & { __faroSecreto?: Buffer };
const secreto = () => secretoDeSesion(process.env, () => (g.__faroSecreto ??= randomBytes(32)));

export const codificar = (usuario: Alias, espacio: string): string => firmarSesion(secreto(), { persona: usuario, espacio });

/** ¿Puede alguien estar en este espacio? Con un solo espacio, solo en el de la demo; con espacios por visitante, si vive. */
async function espacioValido(espacio: string): Promise<boolean> {
  const p = await plataforma();
  if (p.espacios === 'uno') return espacio === (await p.espacioDemo());
  return (await p.espacioVivo(espacio)) !== null;
}

export async function decodificar(valor: string | undefined): Promise<Sesion | null> {
  const s = leerSesionFirmada(secreto(), valor);
  if (!s || !(await espacioValido(s.espacio))) return null;
  // El papel lo dice el espacio (quién es esa persona en él), no la cookie.
  const us = await (await plataforma()).para({ espacio: s.espacio, persona: null }).personas.persona(s.persona).catch(() => null);
  return us ? { espacio: s.espacio, usuario: s.persona, rol: us.rol, id: s.id } : null;
}

export const leerSesion = cache(async (): Promise<Sesion | null> => decodificar((await cookies()).get(COOKIE)?.value));

/** El espacio de la visita, si sigue vivo (aunque aún no haya elegido quién es). */
export const leerVisita = cache(async (): Promise<{ espacio: string; hasta: string } | null> => {
  const v = leerVisitaFirmada(secreto(), (await cookies()).get(VISITA)?.value);
  return v && (await espacioValido(v.espacio)) ? v : null;
});

const opciones = (segundos: number) => ({ httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/', maxAge: Math.max(60, Math.floor(segundos)) });
const segundosHasta = (hasta: string | null | undefined) =>
  Math.min(DIAS_SESION * 86_400, hasta && hasta !== 'siempre' ? (Date.parse(hasta) - Date.now()) / 1000 : Infinity);

/** Apunta en qué espacio está la visita: hasta que caduque su espacio. */
export async function guardarVisita(espacio: string, hasta: string | null) {
  (await cookies()).set(VISITA, firmarVisita(secreto(), { espacio, hasta: hasta === 'siempre' ? null : hasta }), opciones(segundosHasta(hasta)));
}

/** Empezar de cero: la próxima vez que entre, recibe un espacio nuevo. El de ahora caduca solo. */
export async function olvidarVisita() {
  const c = await cookies();
  c.delete(VISITA);
  c.delete(COOKIE);
}

export async function abrirSesion(usuario: Alias, espacio: string, hasta: string | null) {
  (await cookies()).set(COOKIE, codificar(usuario, espacio), opciones(segundosHasta(hasta)));
}

export async function cerrarSesion() {
  (await cookies()).delete(COOKIE);
}
