import { crearManejadorMcp, leerOrigenes, leerTokens } from 'faro/mcp/http';
import { datos, enPostgres, hedgeDe, plataforma } from '@/lib/servidor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Faro por MCP desde la web: el mismo servidor que `pnpm mcp:http`, con los tokens de FARO_MCP_TOKENS
 * (alias:token,…). Los interruptores son los de la consola del gestor y se leen en cada petición.
 */
const g = globalThis as typeof globalThis & { __faroMcp?: Promise<((req: Request) => Promise<Response>) | null> };

function manejador() {
  return (g.__faroMcp ??= (async () => {
    const tokens = leerTokens(process.env.FARO_MCP_TOKENS);
    if (!Object.keys(tokens).length) return null;
    // Los tokens de FARO_MCP_TOKENS son del espacio de la demo (los accesos por persona y espacio, en la fase 6).
    const demo = () => plataforma().then((p) => p.espacioDemo());
    for (const acceso of Object.values(tokens)) acceso.controles = async () => (await hedgeDe(acceso.cliente, await demo())).controles.de(acceso.cliente);
    return crearManejadorMcp({
      // Con Postgres, cada llamada entra como el cliente del token: ve lo que la base le deja ver, y al día.
      datos: enPostgres() ? async (cliente: string) => (await hedgeDe(cliente, await demo())).datos : await datos(),
      tokens,
      origenes: leerOrigenes(process.env.FARO_MCP_ORIGENES),
      alLlamar: (cliente, nombre, _entrada, r) => console.info(`[mcp] ${cliente} · ${nombre} · ${r.ok ? 'ok' : `no: ${r.mensaje}`}`),
    });
  })());
}

async function atender(req: Request) {
  const m = await manejador();
  if (!m) {
    return Response.json(
      { jsonrpc: '2.0', error: { code: -32000, message: 'El MCP de la web está apagado: pon FARO_MCP_TOKENS (alias:token,…) en el .env.' }, id: null },
      { status: 503 },
    );
  }
  return m(req);
}

export { atender as GET, atender as POST, atender as DELETE };
