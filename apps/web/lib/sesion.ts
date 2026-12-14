import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { DIAS_SESION, ESPACIO_DEMO, firmarSesion, leerSesionFirmada, secretoDeSesion } from 'faro/plataforma';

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

export function decodificar(valor: string | undefined): Sesion | null {
  const s = leerSesionFirmada(secreto(), valor);
  // El único espacio que existe es el de la demo: una sesión de otro no entra en ninguna parte.
  if (!s || s.espacio !== ESPACIO_DEMO) return null;
  // El papel lo dice el espacio (quién es esa persona en él), no la cookie.
  const us = usuario(s.persona);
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
