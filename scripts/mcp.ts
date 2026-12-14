import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { type Controles, DatosLocales } from '../src/herramientas';
import { actaEnFichero, crearServidorMcp } from '../src/mcp';

const AYUDA = `pnpm --silent mcp [--cliente lucia-m|pablo-r|cliente-b] [--sin proponer|fiscalidad] [--pausado] [--acta datos/actas/sesion.jsonl] [--hoy AAAA-MM-DD]

Servidor MCP de Faro por stdio, con los datos locales de datos/. No llama a Claude ni gasta:
lo usa Claude Desktop o Claude Code con tu suscripción.
El cliente se fija al arrancar: el modelo no puede cambiarlo. --sin y --pausado son los interruptores del gestor.
Usa --silent: pnpm escribe por stdout y rompería el protocolo.
--acta apunta cada sesión (sin texto ni datos) para calificar al harness con pnpm conformidad --acta.
--hoy fija la fecha de hoy (para repetir una prueba con la misma fecha).`;

const { values } = parseArgs({
  options: {
    cliente: { type: 'string', default: process.env.FARO_CLIENTE ?? 'lucia-m' },
    sin: { type: 'string', multiple: true, default: [] },
    pausado: { type: 'boolean', default: false },
    acta: { type: 'string' },
    hoy: { type: 'string' },
    ayuda: { type: 'boolean', short: 'h' },
  },
});
// stdout es del protocolo: todo lo demás va por stderr.
const log = (s: string) => process.stderr.write(`[faro] ${s}\n`);
if (values.ayuda) {
  log(AYUDA);
  process.exit(0);
}

if (values.hoy !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(values.hoy)) {
  log(`--hoy va como AAAA-MM-DD, no "${values.hoy}".`);
  process.exit(1);
}

const controles: Controles = { ...(values.pausado ? { pausado: true } : {}) };
for (const s of values.sin!) {
  if (s !== 'proponer' && s !== 'fiscalidad') {
    log(`--sin solo admite "proponer" o "fiscalidad", no "${s}".`);
    process.exit(1);
  }
  controles[s] = false;
}

// La raíz del repo sale de la ruta del script, no del directorio desde el que lo lanza el harness.
const raiz = fileURLToPath(new URL('..', import.meta.url));
const datos = await DatosLocales.crear(raiz);
try {
  const servidor = await crearServidorMcp({
    datos, cliente: values.cliente!, controles,
    ...(values.acta ? { acta: actaEnFichero(values.acta) } : {}),
    ...(values.hoy ? { hoy: values.hoy } : {}),
    alLlamar: (nombre, entrada, r) => log(`${nombre} ${JSON.stringify(entrada ?? {})} → ${r.ok ? `${r.cifras.length} cifras` : `✗ ${r.motivo}: ${r.mensaje}`}`),
  });
  await servidor.connect(new StdioServerTransport());
  log(`listo · cliente ${values.cliente}${Object.keys(controles).length ? ` · controles ${JSON.stringify(controles)}` : ''}`);
} catch (err) {
  log(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
