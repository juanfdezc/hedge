import { metadatosRecurso } from 'faro/mcp/oauth';

export const dynamic = 'force-dynamic';

/**
 * Los metadatos del recurso protegido (RFC 9728) del MCP de la web, en la raíz y en /api/mcp: dicen a un asistente que
 * entra con OAuth a quién pedir el token. Solo si hay un servidor de autorización configurado (FARO_OAUTH_EMISOR, la
 * decisión D4: espera el sí del usuario) y la dirección pública de la web (FARO_URL_PUBLICA). Sin ellos, no existen.
 */
export async function GET() {
  const m = metadatosRecurso(process.env);
  if (!m) return Response.json({ error: 'Este servidor no tiene OAuth configurado: entra con un token de /conectar.' }, { status: 404 });
  return Response.json(m, { headers: { 'cache-control': 'public, max-age=300' } });
}
