import { createHmac } from 'node:crypto';

/**
 * OAuth con Supabase Auth (decisión D4): Supabase emite los tokens y Hedge solo da el permiso y los comprueba.
 *
 * 1. Un asistente (ChatGPT, Claude…) lee los metadatos del recurso (`oauth.ts`), se registra en Supabase Auth y manda a
 *    la persona a su página de autorización, que redirige a la de Hedge (`/oauth/consentir?authorization_id=…`).
 * 2. Allí la persona elige quién es en su espacio y lo permite: Hedge crea un usuario anónimo de Supabase, aprueba con él
 *    y apunta el permiso como un acceso más de esa persona (`huellaOauth`), que se ve y se retira en /conectar.
 * 3. Cada petición al MCP trae el token de Supabase: se pregunta a Supabase si vale (`verificarTokenSupabase`) y la
 *    huella del usuario dice el espacio y la persona. La huella es la misma aunque el token se renueve cada hora.
 *
 * Todo por la API de Supabase Auth, con `fetch`: en los tests, uno de mentira.
 */
export interface ConfigSupabaseAuth {
  /** El emisor: https://<ref>.supabase.co/auth/v1 (FARO_OAUTH_EMISOR). */
  emisor: string;
  /** Una clave de la API de Supabase para las llamadas de Auth (la de servicio, que ya tiene la web). */
  apikey: string;
  fetch?: typeof fetch;
}

/** La huella con la que un usuario de Supabase queda apuntado como acceso: firmada, para que nadie la calcule por fuera. */
export const huellaOauth = (secreto: Buffer | string, usuario: string) => createHmac('sha256', secreto).update(`oauth:${usuario}`).digest('hex');

/** Un JWT: tres trozos en base64url y una cabecera JSON. Los tokens de Hedge empiezan por «hedge_». */
export const pareceJwt = (token: string) => /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);

/** Lo que dice un JWT por dentro, sin comprobar la firma (eso lo hace Supabase al contestar). */
function cargaJwt(token: string): Record<string, unknown> | null {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const sinBarra = (s: string) => s.replace(/\/+$/, '');

/**
 * ¿Es un token de OAuth bueno de este proyecto? Supabase lo comprueba (firma, caducidad, sesión viva: `GET /user`); aquí
 * se mira además que lo emitió este proyecto y que es de OAuth (lleva `client_id`), no una sesión cualquiera.
 * Devuelve el usuario y el asistente, o null.
 */
export function verificarTokenSupabase(c: ConfigSupabaseAuth): (token: string) => Promise<{ usuario: string; asistente: string } | null> {
  const f = c.fetch ?? fetch;
  const emisor = sinBarra(c.emisor);
  return async (token) => {
    if (!pareceJwt(token)) return null;
    const carga = cargaJwt(token);
    if (!carga || carga.iss !== emisor || typeof carga.client_id !== 'string' || typeof carga.sub !== 'string') return null;
    try {
      const r = await f(`${emisor}/user`, { headers: { apikey: c.apikey, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5_000) });
      if (!r.ok) return null;
      const u = (await r.json()) as { id?: unknown };
      return u.id === carga.sub ? { usuario: carga.sub, asistente: carga.client_id } : null;
    } catch {
      return null;
    }
  };
}

export interface DetallesAutorizacion {
  id: string;
  asistente: { id: string; nombre: string; web: string | null };
  /** Adónde vuelve la persona al terminar (sin el código). */
  vuelta: string;
}

/** Lo que pasa con una petición de autorización: hay que preguntar, o ya está decidida y se vuelve al asistente. */
export type Autorizacion = { pedir: DetallesAutorizacion } | { volver: string };

async function llamar<T>(c: ConfigSupabaseAuth, metodo: 'GET' | 'POST', ruta: string, jwt: string | null, cuerpo?: unknown): Promise<T> {
  const r = await (c.fetch ?? fetch)(`${sinBarra(c.emisor)}${ruta}`, {
    method: metodo,
    headers: { apikey: c.apikey, ...(jwt ? { authorization: `Bearer ${jwt}` } : {}), ...(cuerpo ? { 'content-type': 'application/json' } : {}) },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
    signal: AbortSignal.timeout(5_000),
  });
  const texto = await r.text();
  if (!r.ok) {
    let m = texto.slice(0, 200);
    try {
      const j = JSON.parse(texto) as { msg?: string; message?: string; error_description?: string };
      m = j.msg ?? j.message ?? j.error_description ?? m;
    } catch {}
    throw new Error(`Supabase Auth dice ${r.status}: ${m}`);
  }
  return JSON.parse(texto) as T;
}

/**
 * Un usuario anónimo de Supabase para dar un permiso: Hedge no tiene cuentas, tiene personas en un espacio. Necesita las
 * altas anónimas encendidas en el proyecto. Devuelve su id y su token de sesión (solo para aprobar; no sale del servidor).
 */
export async function usuarioAnonimo(c: ConfigSupabaseAuth): Promise<{ usuario: string; jwt: string }> {
  const r = await llamar<{ access_token?: string; user?: { id?: string } }>(c, 'POST', '/signup', null, { data: { de: 'hedge' } });
  if (!r.access_token || !r.user?.id) throw new Error('Supabase Auth no ha dado un usuario anónimo: ¿están encendidas las altas anónimas?');
  return { usuario: r.user.id, jwt: r.access_token };
}

const ID_AUTORIZACION = /^[A-Za-z0-9_-]{8,128}$/;

/** Los detalles de una petición de autorización, vistos por ese usuario. */
export async function verAutorizacion(c: ConfigSupabaseAuth, jwt: string, id: string): Promise<Autorizacion> {
  if (!ID_AUTORIZACION.test(id)) throw new Error('La petición de autorización no es válida.');
  const d = await llamar<{ redirect_url?: string; authorization_id?: string; redirect_uri?: string; client?: { id?: string; name?: string; uri?: string } }>(
    c, 'GET', `/oauth/authorizations/${encodeURIComponent(id)}`, jwt,
  );
  if (d.redirect_url) return { volver: d.redirect_url };
  return {
    pedir: {
      id: d.authorization_id ?? id,
      asistente: { id: d.client?.id ?? '', nombre: (d.client?.name ?? '').trim() || 'Un asistente', web: d.client?.uri || null },
      vuelta: d.redirect_uri ?? '',
    },
  };
}

/** Aprueba o deniega: devuelve adónde mandar a la persona (al asistente, con el código o con el error). */
export async function decidirAutorizacion(c: ConfigSupabaseAuth, jwt: string, id: string, decision: 'approve' | 'deny'): Promise<string> {
  if (!ID_AUTORIZACION.test(id)) throw new Error('La petición de autorización no es válida.');
  const r = await llamar<{ redirect_url?: string }>(c, 'POST', `/oauth/authorizations/${encodeURIComponent(id)}/consent`, jwt, { action: decision });
  if (!r.redirect_url) throw new Error('Supabase Auth no ha dicho adónde volver.');
  return r.redirect_url;
}
