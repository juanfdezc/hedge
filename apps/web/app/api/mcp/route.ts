import { crearManejadorMcp, leerOrigenes, leerTokens } from 'faro/mcp/http';
import { direccionMetadatos } from 'faro/mcp/oauth';
import { huellaOauth, verificarTokenSupabase } from 'faro/mcp/supabase-oauth';
import { accesoMcpDe } from 'faro/plataforma';
import { configOauth, secreto } from '@/lib/oauth';
import { datos, enPostgres, hedgeDe, plataforma } from '@/lib/servidor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Hedge por MCP desde la web, sin estado en el proceso (decisión 90).
 * - Con Postgres, cada persona crea sus tokens en /conectar: el token dice el espacio y la persona (un cliente o una
 *   gestora), y la sesión vive en la base, así que cualquier instancia contesta cualquier petición.
 * - Además, o en ficheros, los tokens de FARO_MCP_TOKENS (alias:token,…), del espacio de la demo.
 */
/** Lo que necesita un cliente para traer un documento desde su asistente (decisión 95): dónde está la web y con qué se firma el enlace. */
const subida = (req: Request) => ({ subida: { base: process.env.FARO_URL_PUBLICA?.trim() || new URL(req.url).origin, secreto: secreto() } });

const g = globalThis as typeof globalThis & { __faroMcp?: Promise<(req: Request) => Promise<Response>> };

function manejador() {
  return (g.__faroMcp ??= (async () => {
    const tokens = leerTokens(process.env.FARO_MCP_TOKENS);
    const c = configOauth();
    const oauth = c ? verificarTokenSupabase(c) : null;
    const demo = () => plataforma().then((p) => p.espacioDemo());
    for (const acceso of Object.values(tokens)) {
      acceso.controles = async () => (await hedgeDe(acceso.cliente!, await demo())).controles.de(acceso.cliente!);
      // Con Postgres, cada llamada entra como el cliente del token y la sesión vive en la base.
      if (enPostgres()) {
        acceso.datos = async () => (await hedgeDe(acceso.cliente!, await demo())).datos;
        acceso.sesiones = (await hedgeDe(acceso.cliente!, await demo())).sesionesMcp;
      }
    }
    return crearManejadorMcp({
      ...(enPostgres() ? {} : { datos: await datos() }),
      tokens,
      ...(enPostgres() ? { accesos: async (huella: string, req: Request) => accesoMcpDe(await plataforma(), huella, subida(req)) } : {}),
      // Con OAuth (decisión D4), un token de Supabase Auth: Supabase dice si vale y el permiso dado en /oauth/permiso, quién es.
      ...(enPostgres() && oauth ? {
        identificar: async (token: string, req: Request) => {
          const v = await oauth(token);
          if (!v) return null;
          const huella = huellaOauth(secreto(), v.usuario);
          const acceso = await accesoMcpDe(await plataforma(), huella, subida(req));
          return acceso ? { huella, acceso } : null;
        },
      } : {}),
      origenes: leerOrigenes(process.env.FARO_MCP_ORIGENES),
      // Con OAuth configurado (FARO_OAUTH_EMISOR y FARO_URL_PUBLICA), cada 401 dice dónde están los metadatos (RFC 9728).
      ...(direccionMetadatos(process.env) ? { metadatosRecurso: direccionMetadatos(process.env)! } : {}),
      alLlamar: (persona, nombre, _entrada, r) => console.info(`[mcp] ${persona} · ${nombre} · ${r.ok ? 'ok' : `no: ${r.mensaje}`}`),
    });
  })());
}

async function atender(req: Request) {
  if (!enPostgres() && !Object.keys(leerTokens(process.env.FARO_MCP_TOKENS)).length) {
    return Response.json(
      { jsonrpc: '2.0', error: { code: -32000, message: 'El MCP de la web está apagado: con la base (FARO_DATOS=postgres) cada persona crea su token en /conectar; sin ella, pon FARO_MCP_TOKENS (alias:token,…) en el .env.' }, id: null },
      { status: 503 },
    );
  }
  return (await manejador())(req);
}

export { atender as GET, atender as POST, atender as DELETE };
