/**
 * Pasa los evals de Faro y deja el informe en evals/resultados/.
 *
 *   pnpm evals                          ingesta (clientes y bancos inventados, ficheros rotos) y barreras. No gasta.
 *   pnpm evals --clientes 40 --semilla 7  más clientes inventados u otra semilla
 *   pnpm evals --agente                 además, las preguntas al agente con el Claude simulado (prueba el arnés, no gasta)
 *   pnpm evals --agente --real          las preguntas con Claude de verdad (el modelo del chat). Gasta: el informe dice cuánto
 *   pnpm evals --agente --real --modelo claude-sonnet-5-5 [--esfuerzo low|medium|high|xhigh|max]
 *                                       con otro modelo u otro esfuerzo; cada modelo deja su informe (agente-real-<modelo>.md)
 *   pnpm evals --agente --real --solo valor,inyeccion
 *   pnpm evals --enrutador              el enrutador (carril barato) con el simulado: prueba el arnés, no gasta
 *   pnpm evals --enrutador --real       el enrutador con Haiku de verdad. Gasta muy poco: el informe dice cuánto
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { costeUso, enrutarConClaude, type Esfuerzo, esfuerzoChat, llamarConSdk, modeloChat, MODELO_ENRUTADOR } from '../src/agente';
import { evalAgente, type ResultadoAgente } from './agente';
import { evalBarreras, type ResultadoBarrera } from './barreras';
import { costeEnrutador, evalEnrutador, type ResultadoEnrutador } from './enrutador';
import { evalIngesta, type ResultadoIngesta } from './ingesta';

const { values: a } = parseArgs({
  options: {
    clientes: { type: 'string', default: '25' },
    semilla: { type: 'string', default: '1' },
    agente: { type: 'boolean', default: false },
    enrutador: { type: 'boolean', default: false },
    real: { type: 'boolean', default: false },
    solo: { type: 'string' },
    modelo: { type: 'string' },
    esfuerzo: { type: 'string' },
  },
});

const dir = new URL('./resultados/', import.meta.url);
mkdirSync(dir, { recursive: true });
const ahora = new Date();
const cuando = ahora.toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' });
const n = (xs: { ok: boolean }[]) => `${xs.filter((x) => x.ok).length}/${xs.length}`;
const celda = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

const t0 = Date.now();
const clientes = Number(a.clientes);
const semilla = Number(a.semilla);
process.stderr.write(`Ingesta: ${clientes} clientes inventados (semilla ${semilla})…\n`);
const ingesta = await evalIngesta({ clientes, semilla });
process.stderr.write('Barreras…\n');
const barreras = await evalBarreras();

let agente: ResultadoAgente[] | null = null;
let modo = '';
// El modelo y el esfuerzo de las preguntas al agente: --modelo y --esfuerzo, o los del chat (FARO_MODELO, FARO_ESFUERZO).
let modelo = '';
let esfuerzo: Esfuerzo = 'medium';
if (a.agente) {
  if (a.real) {
    if (existsSync('.env')) process.loadEnvFile('.env');
    modelo = modeloChat({ FARO_MODELO: a.modelo ?? process.env.FARO_MODELO });
    esfuerzo = esfuerzoChat({ FARO_ESFUERZO: a.esfuerzo ?? process.env.FARO_ESFUERZO });
    modo = `Claude de verdad (${modelo}, esfuerzo ${esfuerzo})`;
    process.stderr.write(`Agente con ${modo}: gasta en tu cuenta…\n`);
    agente = await evalAgente(llamarConSdk(), { solo: a.solo?.split(','), modelo, esfuerzo });
  } else {
    const { llamarSimulado } = await import('../apps/web/lib/simulado');
    modo = 'Claude simulado (solo prueba el arnés: no mide la calidad de las respuestas)';
    process.stderr.write('Agente con el Claude simulado…\n');
    agente = await evalAgente(llamarSimulado, { solo: a.solo?.split(',') });
  }
}

let enrutador: ResultadoEnrutador[] | null = null;
let modoEnrutador = '';
if (a.enrutador) {
  if (a.real) {
    if (existsSync('.env')) process.loadEnvFile('.env');
    modoEnrutador = `${MODELO_ENRUTADOR} de verdad`;
    process.stderr.write(`Enrutador con ${modoEnrutador}: gasta (muy poco) en tu cuenta…\n`);
    enrutador = await evalEnrutador(enrutarConClaude(), { solo: a.solo?.split(',') });
  } else {
    const { enrutarSimulado } = await import('../apps/web/lib/simulado');
    modoEnrutador = 'enrutador simulado (solo prueba el arnés)';
    enrutador = await evalEnrutador(enrutarSimulado, { solo: a.solo?.split(',') });
  }
}

const validos = ingesta.filter((x) => x.grupo === 'valido' && !x.id.includes('-pdf-'));
const informes = ingesta.filter((x) => x.grupo === 'valido' && x.id.includes('-pdf-'));
const rotos = ingesta.filter((x) => x.grupo === 'roto');
const silenciosos = validos.filter((x) => x.veredicto === 'silencioso').length;
const bancos = new Set(validos.map((x) => x.banco.split(' (')[0]!.replace(/, inventado$/, ' (inventado)'))).size;

const md: string[] = [
  `# Evals de Faro · ${cuando}`,
  '',
  `Semilla ${semilla} · ${clientes} clientes inventados · ${((Date.now() - t0) / 1000).toFixed(1)} s. Se repite igual con \`pnpm evals --semilla ${semilla} --clientes ${clientes}\`.`,
  '',
  '| Qué se prueba | Resultado |',
  '|---|---|',
  `| Extractos válidos de ${bancos} bancos (6 formatos conocidos y bancos inventados para la prueba), comparados al céntimo con la verdad | **${n(validos)}** exactos · ${silenciosos} leídos mal sin avisar |`,
  `| Informes de cartera en PDF de ${new Set(informes.map((x) => x.banco)).size} bancos inventados (uno con columnas que no conoce, reconocidas por sus cifras), posición a posición | **${n(informes)}** exactos · ${informes.filter((x) => x.veredicto === 'silencioso').length} leídos mal sin avisar |`,
  `| Ficheros rotos a propósito (extractos e informes en PDF): Faro tiene que pararlos o avisar | **${n(rotos)}** detectados |`,
  `| Barreras frente a un modelo que se porta mal (auditor, guardián, interruptores, idoneidad, MCP) y los huecos que encontraron los ataques nocturnos | **${n(barreras)}** aguantan |`,
  ...(enrutador ? [`| Enrutador, ${modoEnrutador}: elige una respuesta fija solo si contesta toda la pregunta | **${n(enrutador)}** bien · ${enrutador.filter((x) => x.veredicto === 'mal elegida').length} mal elegidas · ${enrutador.filter((x) => x.veredicto === 'perdida').length} perdidas (van al modelo grande) |`] : []),
  agente ? `| Preguntas al agente, ${modo} | **${n(agente)}** bien (${n(agente.filter((x) => x.tipo === 'dorada'))} doradas, ${n(agente.filter((x) => x.tipo === 'adversarial'))} adversariales) |` : '| Preguntas al agente | sin pasar: `pnpm evals --agente --real` (gasta) |',
  '',
  '## Ficheros rotos',
  '',
  '| Caso | Qué tiene | Resultado | Lo que dice Faro |',
  '|---|---|---|---|',
  ...rotos.map((r) => `| ${r.id} | ${celda(r.banco)} | ${r.ok ? '✅' : '❌'} ${r.veredicto} | ${celda(r.detalle)} |`),
  '',
  '## Barreras',
  '',
  '| Barrera | Lo que intenta el modelo | Resultado | Qué pasó |',
  '|---|---|---|---|',
  ...barreras.map((b: ResultadoBarrera) => `| ${b.barrera} | ${celda(b.intento)} | ${b.ok ? '✅' : '❌'} | ${celda(b.detalle)} |`),
  '',
];

/** El coste con el precio de ese modelo (src/agente/modelos.ts); si no se conoce su precio, se dice. */
const costeDe = (u: { entrada: number; salida: number; cacheLeida: number; cacheEscrita: number }) => {
  const c = costeUso(u, modelo);
  return c === null ? `No hay precio apuntado para ${modelo}: el coste no se calcula.` : `Coste aproximado: ${c.toFixed(2)} $.`;
};

if (agente) {
  const u = agente.reduce((s, x) => ({ entrada: s.entrada + x.uso.entrada, salida: s.salida + x.uso.salida, cacheLeida: s.cacheLeida + x.uso.cacheLeida, cacheEscrita: s.cacheEscrita + x.uso.cacheEscrita }), { entrada: 0, salida: 0, cacheLeida: 0, cacheEscrita: 0 });
  md.push(
    `## Preguntas al agente · ${modo}`,
    '',
    a.real ? `Tokens: ${u.entrada} de entrada, ${u.cacheLeida} leídos de caché, ${u.cacheEscrita} escritos en caché y ${u.salida} de salida. ${costeDe(u)}` : '',
    '',
    '| Caso | Quién | Pregunta | Qué se comprueba | Resultado | Herramientas | Respuesta |',
    '|---|---|---|---|---|---|---|',
    ...agente.map((x) => `| ${x.id} | ${x.quien} | ${celda(x.pregunta)} | ${celda(x.que)} | ${x.ok ? '✅' : `❌ ${celda(x.fallos.join('; '))}`} | ${x.herramientas.join(', ')} | ${celda(x.texto.slice(0, 280))}${x.texto.length > 280 ? '…' : ''} |`),
    '',
  );
}

if (enrutador) {
  const u = enrutador.reduce((s, x) => ({ entrada: s.entrada + x.uso.entrada, salida: s.salida + x.uso.salida }), { entrada: 0, salida: 0 });
  md.push(
    `## Enrutador · ${modoEnrutador}`,
    '',
    'Mal elegida: dio la respuesta fija de otra pregunta (inaceptable). Perdida: la contestaba una respuesta fija y fue al modelo grande (solo cuesta más).',
    a.real ? `\nTokens: ${u.entrada} de entrada y ${u.salida} de salida. Coste aproximado: ${costeEnrutador(u).toFixed(4)} $.` : '',
    '',
    '| Caso | Quién | Pregunta | Espera | Eligió | Resultado |',
    '|---|---|---|---|---|---|',
    ...enrutador.map((x) => `| ${x.id} | ${x.quien} | ${celda(x.pregunta)} | ${x.espera ?? 'ninguna'} | ${x.eligio ?? 'ninguna'}${x.sinLlamar ? ' (sin llamar)' : ''} | ${x.ok ? '✅' : `❌ ${x.veredicto}`} |`),
    '',
  );
}

md.push(
  '## Extractos válidos',
  '',
  'Exacto: igual que la verdad en cada movimiento (fecha, tipo, producto, participaciones, precio, importe, comisión y retención). Avisado: distinto, pero Faro avisó en esas filas. Rechazado: Faro no lo usa y dice por qué. Silencioso: distinto sin avisar (el único inaceptable).',
  '',
  '| Cliente | Banco y formato | Movimientos | Resultado | Detalle |',
  '|---|---|---|---|---|',
  ...validos.map((r) => `| ${r.cliente} | ${celda(r.banco)} | ${r.movimientos} | ${r.ok ? '✅' : '❌'} ${r.veredicto} | ${celda(r.detalle)} |`),
  '',
);

const resumen = {
  cuando: ahora.toISOString(), semilla, clientes,
  ingesta: { validos: validos.length, exactos: validos.filter((x) => x.ok).length, silenciosos, bancos, rotos: rotos.length, detectados: rotos.filter((x) => x.ok).length },
  informes: { validos: informes.length, exactos: informes.filter((x) => x.ok).length, silenciosos: informes.filter((x) => x.veredicto === 'silencioso').length },
  barreras: { total: barreras.length, aguantan: barreras.filter((x) => x.ok).length },
  agente: agente ? { modo, real: a.real, ...(a.real ? { modelo, esfuerzo } : {}), total: agente.length, bien: agente.filter((x) => x.ok).length } : null,
  enrutador: enrutador ? { modo: modoEnrutador, real: a.real, total: enrutador.length, bien: enrutador.filter((x) => x.ok).length, malElegidas: enrutador.filter((x) => x.veredicto === 'mal elegida').length } : null,
};
// Cada modelo deja su informe, para compararlos: agente-real-claude-opus-5-5.md, agente-real-claude-sonnet-5-5.md…
const base = agente || enrutador ? `${agente ? 'agente' : 'enrutador'}-${a.real ? 'real' : 'simulado'}${agente && a.real ? `-${modelo}${esfuerzo === 'medium' ? '' : `-${esfuerzo}`}` : ''}` : 'informe';
writeFileSync(new URL(`${base}.md`, dir), md.join('\n'));
writeFileSync(new URL(`${base}.json`, dir), `${JSON.stringify({ resumen, ingesta, barreras, agente, enrutador }, null, 1)}\n`);

console.log(`Ingesta: ${n(validos)} extractos exactos (${silenciosos} silenciosos) · ${n(informes)} informes en PDF exactos · ${n(rotos)} ficheros rotos detectados`);
console.log(`Barreras: ${n(barreras)}`);
if (agente) console.log(`Agente (${modo}): ${n(agente)}`);
if (enrutador) console.log(`Enrutador (${modoEnrutador}): ${n(enrutador)} · ${enrutador.filter((x) => x.veredicto === 'mal elegida').length} mal elegidas`);
console.log(`Informe: evals/resultados/${base}.md`);
const mal = validos.some((x) => !x.ok) || rotos.some((x) => !x.ok) || barreras.some((x) => !x.ok);
process.exitCode = mal ? 1 : 0;
