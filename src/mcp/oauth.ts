/**
 * La parte de OAuth que es del servidor de Hedge (decisión 90): publicar los metadatos del recurso protegido (RFC 9728)
 * y decir en cada 401 dónde están. Quién emite los tokens (el servidor de autorización, decisión D4: Supabase Auth o uno
 * propio) espera el sí del usuario; hasta entonces, se entra con un token de /conectar.
 */
export interface MetadatosRecurso {
  resource: string;
  authorization_servers: string[];
  bearer_methods_supported: ['header'];
  resource_name: string;
  resource_documentation?: string;
}

const RUTA_MCP = '/api/mcp';

/** La dirección pública, sin barra final, si es https (o localhost, para probar). */
function publica(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

/** Los metadatos, o null si falta el emisor o la dirección pública (FARO_OAUTH_EMISOR, FARO_URL_PUBLICA). */
export function metadatosRecurso(env: Record<string, string | undefined>): MetadatosRecurso | null {
  const base = publica(env.FARO_URL_PUBLICA);
  const emisor = publica(env.FARO_OAUTH_EMISOR);
  if (!base || !emisor) return null;
  return {
    resource: `${base}${RUTA_MCP}`,
    authorization_servers: [emisor],
    bearer_methods_supported: ['header'],
    resource_name: 'Hedge',
    resource_documentation: `${base}/conectar`,
  };
}

/** Dónde están los metadatos, para la cabecera WWW-Authenticate de cada 401 (RFC 9728 §5.1). */
export function direccionMetadatos(env: Record<string, string | undefined>): string | null {
  const base = publica(env.FARO_URL_PUBLICA);
  return metadatosRecurso(env) && base ? `${base}/.well-known/oauth-protected-resource${RUTA_MCP}` : null;
}
