import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DatosLocales } from '../src/herramientas';
import { actaEnFichero } from '../src/mcp/acta';
import { crearManejadorMcp, leerOrigenes, leerTokens } from '../src/mcp/http';
import { servirEnNode } from '../src/mcp/nodo';

const AYUDA = `pnpm mcp:http [--puerto 3333] [--host 127.0.0.1]

Servidor MCP de Faro por Streamable HTTP en http://<host>:<puerto>/mcp, con los datos locales de datos/.
Cada token da acceso a un cliente. Se configuran en FARO_MCP_TOKENS (en .env o en el entorno):
  FARO_MCP_TOKENS=lucia-m:<token>,pablo-r:<token>
Un token se genera con: openssl rand -hex 24
FARO_MCP_ORIGENES=https://… deja llamar a esos orígenes de navegador (los demás reciben 403).
FARO_MCP_ACTA=datos/actas/http.jsonl apunta cada sesión para calificar al harness (pnpm conformidad --acta).`;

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
  if (!cliente || !(await datos.cliente(cliente))) {
    console.error(`FARO_MCP_TOKENS: no existe el cliente "${cliente}".`);
    process.exit(1);
  }
}

const manejador = crearManejadorMcp({
  datos, tokens, origenes: leerOrigenes(process.env.FARO_MCP_ORIGENES),
  ...(process.env.FARO_MCP_ACTA ? { acta: actaEnFichero(process.env.FARO_MCP_ACTA) } : {}),
  alLlamar: (cliente, nombre, entrada, r) => console.log(`[${cliente}] ${nombre} ${JSON.stringify(entrada ?? {})} → ${r.ok ? `${r.cifras.length} cifras` : `✗ ${r.motivo}`}`),
});

servirEnNode(manejador, { alFallar: (err) => console.error(err) }).listen(Number(values.puerto), values.host, () => {
  console.log(`Faro MCP en http://${values.host}:${values.puerto}/mcp · clientes: ${[...new Set(Object.values(tokens).map((a) => a.cliente))].join(', ')}`);
});
