import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import type { ReadableStream as WebStream } from 'node:stream/web';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DatosLocales } from '../src/herramientas';
import { crearManejadorMcp, leerTokens } from '../src/mcp/http';

const AYUDA = `pnpm mcp:http [--puerto 3333] [--host 127.0.0.1]

Servidor MCP de Faro por Streamable HTTP en http://<host>:<puerto>/mcp, con los datos locales de datos/.
Cada token da acceso a un cliente. Se configuran en FARO_MCP_TOKENS (en .env o en el entorno):
  FARO_MCP_TOKENS=lucia-m:<token>,pablo-r:<token>
Un token se genera con: openssl rand -hex 24`;

const { values } = parseArgs({
  options: {
    puerto: { type: 'string', default: '3333' },
    host: { type: 'string', default: '127.0.0.1' },
    ayuda: { type: 'boolean', short: 'h' },
  },
});
if (values.ayuda) {
  console.log(AYUDA);
  process.exit(0);
}

const raiz = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(`${raiz}.env`)) process.loadEnvFile(`${raiz}.env`);
const tokens = leerTokens(process.env.FARO_MCP_TOKENS);
if (!Object.keys(tokens).length) {
  console.error(`Falta FARO_MCP_TOKENS.\n\n${AYUDA}`);
  process.exit(1);
}
const datos = await DatosLocales.crear(raiz);
for (const { cliente } of Object.values(tokens)) {
  if (!(await datos.cliente(cliente))) {
    console.error(`FARO_MCP_TOKENS: no existe el cliente "${cliente}".`);
    process.exit(1);
  }
}

const manejador = crearManejadorMcp({
  datos, tokens,
  alLlamar: (cliente, nombre, entrada, r) => console.log(`[${cliente}] ${nombre} ${JSON.stringify(entrada ?? {})} → ${r.ok ? `${r.cifras.length} cifras` : `✗ ${r.motivo}`}`),
});

// Adaptador mínimo de Node a Request/Response: el manejador es el mismo que irá en Next.js.
createServer(async (req, res) => {
  try {
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/mcp') return void res.writeHead(404).end();
    const cabeceras = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) cabeceras.set(k, Array.isArray(v) ? v.join(', ') : v);
    const conCuerpo = req.method !== 'GET' && req.method !== 'HEAD';
    const r = await manejador(
      new Request(`http://${req.headers.host ?? 'localhost'}${req.url}`, {
        method: req.method!, headers: cabeceras, ...(conCuerpo ? { body: Readable.toWeb(req) as ReadableStream, duplex: 'half' } : {}),
      } as RequestInit),
    );
    res.writeHead(r.status, Object.fromEntries(r.headers));
    if (!r.body) return void res.end();
    const cuerpo = Readable.fromWeb(r.body as WebStream);
    res.on('close', () => cuerpo.destroy());
    cuerpo.pipe(res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}).listen(Number(values.puerto), values.host, () => {
  console.log(`Faro MCP en http://${values.host}:${values.puerto}/mcp · clientes: ${[...new Set(Object.values(tokens).map((a) => a.cliente))].join(', ')}`);
});
