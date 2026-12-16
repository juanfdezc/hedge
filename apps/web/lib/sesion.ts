import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { DIAS_SESION, firmarSesion, firmarVisita, leerSesionFirmada, leerVisitaFirmada, type Persona, type Rol, secretoDeSesion } from 'faro/plataforma';
import { plataforma, sistema } from './servidor';

/**
 * Quién entra. El cliente de cada conversación sale de la sesión (cookie firmada), nunca del cuerpo de la petición, y su
 * papel, del espacio (faro/plataforma): es lo que en producción haría la autenticación del banco.
 *
 * Tres cookies, las tres firmadas:
 * - la de **tus datos** (`faro_tus_datos`): el espacio de quien prueba Hedge con sus datos (decisión 93), vacío al abrirse;
 *   sobrevive a salir y a cambiar de persona, y caduca con su espacio;
 * - la de los **ejemplos** (`faro_visita`): el espacio de «ver un ejemplo», una copia de la plantilla con Lucía y los demás;
 * - la **sesión** (`faro_sesion`): quién es dentro de uno de esos espacios.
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
/** Las dos visitas: tus datos (un espacio vacío) y los ejemplos (una copia de la plantilla). */
export type ClaseVisita = 'tuyo' | 'ejemplo';
// La de los ejemplos conserva el nombre de antes: una visita anterior a la decisión 93 era una copia de la plantilla.
const VISITAS: Record<ClaseVisita, string> = { tuyo: 'faro_tus_datos', ejemplo: 'faro_visita' };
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

/** El espacio de una visita (tus datos, si no se dice), si sigue vivo (aunque aún no haya elegido quién es). */
export const leerVisita = cache(async (clase: ClaseVisita = 'tuyo'): Promise<{ espacio: string; hasta: string } | null> => {
  const v = leerVisitaFirmada(secreto(), (await cookies()).get(VISITAS[clase])?.value);
  return v && (await espacioValido(v.espacio)) ? v : null;
});

const opciones = (segundos: number) => ({ httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/', maxAge: Math.max(60, Math.floor(segundos)) });
const segundosHasta = (hasta: string | null | undefined) =>
  Math.min(DIAS_SESION * 86_400, hasta && hasta !== 'siempre' ? (Date.parse(hasta) - Date.now()) / 1000 : Infinity);

/**
 * Una marca anónima de este navegador (`faro_navegador`): solo sirve para contar sus espacios de prueba del día. Sin ella, el
 * límite de «5 al día» se contaba para todos los visitantes juntos y, con cinco aperturas, nadie más podía entrar. No lleva
 * datos: un número al azar. Se pone al abrir un espacio, que siempre es en una acción o una ruta (donde se pueden escribir
 * cookies).
 */
export async function marcaDelNavegador(): Promise<string> {
  const c = await cookies();
  const ya = c.get('faro_navegador')?.value;
  if (ya && /^[\w-]{16,40}$/.test(ya)) return ya;
  const nueva = randomBytes(16).toString('base64url');
  c.set('faro_navegador', nueva, opciones(365 * 86_400));
  return nueva;
}

/** Apunta en qué espacio está una visita: hasta que caduque su espacio. */
export async function guardarVisita(clase: ClaseVisita, espacio: string, hasta: string | null) {
  (await cookies()).set(VISITAS[clase], firmarVisita(secreto(), { espacio, hasta: hasta === 'siempre' ? null : hasta }), opciones(segundosHasta(hasta)));
}

/**
 * Olvida una visita: la próxima vez recibe un espacio nuevo. Si la sesión era de ese espacio, también se cierra. El
 * espacio de antes caduca solo (o se cierra ya, con «Borrar mis datos ahora»).
 */
export async function olvidarVisita(clase: ClaseVisita) {
  const c = await cookies();
  const v = leerVisitaFirmada(secreto(), c.get(VISITAS[clase])?.value);
  const s = leerSesionFirmada(secreto(), c.get(COOKIE)?.value);
  c.delete(VISITAS[clase]);
  if (!v || !s || s.espacio === v.espacio) c.delete(COOKIE);
}

export async function abrirSesion(usuario: Alias, espacio: string, hasta: string | null) {
  (await cookies()).set(COOKIE, codificar(usuario, espacio), opciones(segundosHasta(hasta)));
}

/**
 * Quien usa su espacio lo mantiene vivo (decisión 102): con la fecha nueva del espacio, su sesión y la visita que apunta
 * a ese espacio duran también hasta entonces (como mucho, `DIAS_SESION`). Solo en una ruta o una acción.
 */
export async function renovarCookies(usuario: Alias, espacio: string, hasta: string) {
  const c = await cookies();
  c.set(COOKIE, codificar(usuario, espacio), opciones(segundosHasta(hasta)));
  for (const clase of Object.keys(VISITAS) as ClaseVisita[]) {
    const v = leerVisitaFirmada(secreto(), c.get(VISITAS[clase])?.value);
    if (v?.espacio === espacio) await guardarVisita(clase, espacio, hasta);
  }
}

export async function cerrarSesion() {
  (await cookies()).delete(COOKIE);
}

/**
 * El nombre de la entidad en la cabecera: la de la demo en los ejemplos; con tus datos, ninguna (tu extracto puede ser de
 * cualquier banco, decisión 93).
 */
export async function titularDe(espacio: string): Promise<string> {
  return (await leerVisita('tuyo'))?.espacio === espacio ? 'Tus datos' : 'Orvenza Banca Privada';
}
