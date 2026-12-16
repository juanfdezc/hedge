import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import type { ConfigSupabaseAuth } from 'faro/mcp/supabase-oauth';
import { secretoDeSesion } from 'faro/plataforma';

/**
 * OAuth con Supabase Auth en la web (decisión D4): la configuración y las dos cookies cortas del permiso.
 * - `faro_volver`: adónde volver después de /entrar cuando un asistente pide permiso y aún no se ha elegido quién es.
 * - `faro_oauth`: el usuario anónimo de Supabase con el que se aprueba esa petición (su token no sale del servidor).
 * Las dos firmadas con el secreto de la sesión, solo por HTTP, y valen diez minutos.
 */
const g = globalThis as typeof globalThis & { __faroSecreto?: Buffer };
// El mismo secreto que la sesión (lib/sesion.ts): en producción, FARO_SESION_SECRETO.
export const secreto = () => secretoDeSesion(process.env, () => (g.__faroSecreto ??= randomBytes(32)));

/** La configuración, o null si OAuth no está encendido: hace falta el emisor (FARO_OAUTH_EMISOR) y la clave de servicio. */
export function configOauth(): ConfigSupabaseAuth | null {
  const emisor = process.env.FARO_OAUTH_EMISOR?.trim();
  const apikey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return emisor && apikey ? { emisor, apikey } : null;
}

const MINUTOS = 10;
const VOLVER = 'faro_volver';
const PERMISO = 'faro_oauth';
const opciones = (ruta: string) => ({ httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: ruta, maxAge: MINUTOS * 60 });

function firmar(dato: object): string {
  const cuerpo = Buffer.from(JSON.stringify({ ...dato, hasta: Date.now() + MINUTOS * 60_000 })).toString('base64url');
  return `${cuerpo}.${createHmac('sha256', secreto()).update(`oauth.${cuerpo}`).digest('base64url')}`;
}

function leer<T>(valor: string | undefined): T | null {
  if (!valor) return null;
  const [cuerpo, firma] = valor.split('.');
  if (!cuerpo || !firma) return null;
  const buena = createHmac('sha256', secreto()).update(`oauth.${cuerpo}`).digest();
  const dada = Buffer.from(firma, 'base64url');
  if (dada.length !== buena.length || !timingSafeEqual(dada, buena)) return null;
  try {
    const d = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8')) as T & { hasta: number };
    return d.hasta > Date.now() ? d : null;
  } catch {
    return null;
  }
}

/** Una petición de autorización de Supabase: un id corto, sin nada raro. */
export const idAutorizacion = (x: unknown) => (typeof x === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(x) ? x : null);
export const rutaConsentir = (id: string) => `/oauth/consentir?authorization_id=${encodeURIComponent(id)}`;

export async function guardarVolver(id: string) {
  (await cookies()).set(VOLVER, firmar({ id }), opciones('/'));
}

/** Adónde volver tras /entrar, si hay una petición de un asistente esperando (y la olvida). */
export async function tomarVolver(): Promise<string | null> {
  const c = await cookies();
  const v = leer<{ id: string }>(c.get(VOLVER)?.value);
  if (c.get(VOLVER)) c.delete(VOLVER);
  const id = idAutorizacion(v?.id);
  return id ? rutaConsentir(id) : null;
}

/** ¿Hay un asistente esperando a que se elija quién es? (para decirlo en /entrar). */
export async function hayVolver(): Promise<boolean> {
  return !!leer<{ id: string }>((await cookies()).get(VOLVER)?.value);
}

export interface PermisoEnCurso {
  id: string;
  usuario: string;
  jwt: string;
  espacio: string;
  persona: string;
}

export async function guardarPermiso(p: PermisoEnCurso) {
  (await cookies()).set(PERMISO, firmar(p), opciones('/oauth'));
}

/** El permiso en curso para esa petición, de esa persona en ese espacio; si es de otra, no vale. */
export async function leerPermiso(id: string, quien: { espacio: string; persona: string }): Promise<PermisoEnCurso | null> {
  const p = leer<PermisoEnCurso>((await cookies()).get(PERMISO)?.value);
  return p && p.id === id && p.espacio === quien.espacio && p.persona === quien.persona ? p : null;
}

/**
 * El permiso en curso para esa petición, sea de quien sea: para cambiar de persona sin perder la petición. Supabase ata
 * la petición al primer usuario anónimo que la miró, así que al elegir otra persona se reutiliza ese mismo (decisión 102).
 */
export async function permisoDeLaPeticion(id: string): Promise<PermisoEnCurso | null> {
  const p = leer<PermisoEnCurso>((await cookies()).get(PERMISO)?.value);
  return p && p.id === id ? p : null;
}

export async function olvidarPermiso() {
  (await cookies()).delete({ name: PERMISO, path: '/oauth' });
}
