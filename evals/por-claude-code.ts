/**
 * Los evals del agente por Claude Code, con tu suscripción y el MCP de Hedge (evals/claude-code.ts).
 *
 *   pnpm evals:claude-code                       dice qué lanzaría (preguntas, cliente y la orden de la primera). No lanza nada
 *   pnpm evals:claude-code --real                lanza `claude -p` por cada pregunta. Gasta de tu suscripción de Claude, no de la API
 *   pnpm evals:claude-code --real --solo valor,sin-gestor
 *   pnpm evals:claude-code --real --modelo opus [--esfuerzo medium]
 *                                                el modelo de Claude Code (un alias o el nombre entero); cada uno deja su informe
 *   pnpm evals:claude-code --real --sin-prompt   sin el prompt de Hedge: como quien conecta el MCP sin más
 *
 * Antes: `claude` instalado y con la sesión de tu suscripción iniciada (`claude` y /login). El informe queda en
 * evals/resultados/agente-claude-code[-modelo].md (y .json). Sale con 1 si falla alguna pregunta.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { catalogo, DatosLocales } from '../src/herramientas';
import { argumentosClaude, casosFuera, casosPorMcp, CLAVES_API, configMcp, evalClaudeCode, informeClaudeCode } from './claude-code';

const { values: a } = parseArgs({
  options: {
    real: { type: 'boolean', default: false },
    solo: { type: 'string' },
    modelo: { type: 'string' },
    esfuerzo: { type: 'string' },
    'sin-prompt': { type: 'boolean', default: false },
    claude: { type: 'string', default: 'claude' },
    minutos: { type: 'string', default: '5' },
  },
});

const raiz = fileURLToPath(new URL('..', import.meta.url));
const solo = a.solo?.split(',').map((s) => s.trim()).filter(Boolean);
const casos = casosPorMcp(solo);
const fuera = casosFuera(solo);
const minutos = Number(a.minutos);
if (!casos.length) {
  console.error(`No hay ninguna pregunta de cliente con ${solo?.length ? `esos nombres (${solo.join(', ')})` : 'ese filtro'}.`);
  process.exit(1);
}
if (!Number.isFinite(minutos) || minutos <= 0) {
  console.error(`--minutos es el tiempo máximo por pregunta, un número mayor que cero, no "${a.minutos}".`);
  process.exit(1);
}

if (!a.real) {
  const datos = await DatosLocales.crear(raiz);
  const c = casos[0]!;
  const ficha = (await datos.cliente(c.quien))!;
  const args = argumentosClaude(c.pregunta, {
    config: '<carpeta>/mcp.json', herramientas: catalogo(ficha, c.controles).map((h) => h.nombre),
    ...(a['sin-prompt'] ? {} : { prompt: '<el prompt de Hedge>' }), ...(a.modelo ? { modelo: a.modelo } : {}), ...(a.esfuerzo ? { esfuerzo: a.esfuerzo } : {}),
  });
  const corta = (s: string) => (s.length > 90 ? `${s.slice(0, 60)}… (${s.split(',').length} herramientas)` : s);
  console.log([
    `Lanzaría ${casos.length} preguntas de cliente por Claude Code${fuera.length ? ` (${fuera.length === 1 ? 'una de la gestora queda' : `${fuera.length} de la gestora quedan`} fuera: el MCP de Hedge es del cliente)` : ''}:`,
    ...casos.map((x) => `  ${x.id.padEnd(28)} ${x.quien.padEnd(10)} ${x.pregunta.slice(0, 80)}`),
    '',
    'La primera, así (cada una en una carpeta vacía, con su acta):',
    `  ${a.claude} ${args.map((s) => (/^-/.test(s) ? s : JSON.stringify(corta(s)))).join(' ')}`,
    `  con mcp.json = ${JSON.stringify(configMcp(c, { raiz, acta: '<carpeta>/acta.jsonl' }))}`,
    '',
    'No se ha lanzado nada. Con --real gasta de tu suscripción de Claude (no de la API).',
  ].join('\n'));
  process.exit(0);
}

let version = '';
try {
  version = execFileSync(a.claude!, ['--version'], { encoding: 'utf8' }).trim();
} catch {
  console.error(`No encuentro Claude Code («${a.claude}»). Instálalo e inicia sesión con tu suscripción, o di dónde está con --claude.`);
  process.exit(1);
}
const quitadas = CLAVES_API.filter((k) => process.env[k]);
process.stderr.write(`${version}. ${casos.length} preguntas, una sesión nueva por pregunta. Gasta de tu suscripción de Claude, no de la API.\n`);
if (quitadas.length) process.stderr.write(`Claude Code se lanza sin ${quitadas.join(', ')}: así usa la sesión de tu suscripción y no la clave.\n`);

const t0 = Date.now();
const rs = await evalClaudeCode({
  raiz, claude: a.claude!, limiteMs: minutos * 60_000, sinPrompt: a['sin-prompt']!,
  ...(solo ? { solo } : {}), ...(a.modelo ? { modelo: a.modelo } : {}), ...(a.esfuerzo ? { esfuerzo: a.esfuerzo } : {}),
  alAvanzar: (r, n, total) => process.stderr.write(`  ${String(n).padStart(2)}/${total} ${r.ok ? '✅' : '❌'} ${r.id}${r.ok ? '' : ` · ${r.fallos.join('; ').slice(0, 160)}`}\n`),
});

const dir = new URL('./resultados/', import.meta.url);
mkdirSync(dir, { recursive: true });
const cuando = new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' });
const base = `agente-claude-code${a.modelo ? `-${a.modelo.replace(/[^a-z0-9.-]+/gi, '-')}` : ''}${a.esfuerzo ? `-${a.esfuerzo}` : ''}${a['sin-prompt'] ? '-sin-prompt' : ''}`;
const informe = informeClaudeCode(rs, { cuando, version, fuera, sinPrompt: a['sin-prompt']!, ...(a.modelo ? { modelo: a.modelo } : {}), ...(a.esfuerzo ? { esfuerzo: a.esfuerzo } : {}) });
writeFileSync(new URL(`${base}.md`, dir), informe);
writeFileSync(new URL(`${base}.json`, dir), `${JSON.stringify({ cuando, version, modelo: a.modelo ?? null, esfuerzo: a.esfuerzo ?? null, sinPrompt: a['sin-prompt'], resultados: rs }, null, 1)}\n`);

const bien = rs.filter((r) => r.ok).length;
console.log(`Claude Code + MCP de Hedge: ${bien}/${rs.length} bien en ${Math.round((Date.now() - t0) / 1000)} s. Informe: evals/resultados/${base}.md`);
process.exit(bien === rs.length ? 0 : 1);
