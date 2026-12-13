/**
 * Hedge se ataca a sí mismo (decisión 59). Pensado para cada noche.
 *
 *   pnpm ataque                       repite los huecos ya hallados y lanza los ataques de esta noche (semilla: la fecha). No gasta
 *   pnpm ataque --n 300 --semilla 7   más ataques u otra semilla
 *   pnpm ataque --todos               todos los que sabe hacer el atacante simulado
 *   pnpm ataque --real                además, un modelo de verdad escribe ataques nuevos con lo que ya se ha intentado. Gasta
 *   pnpm ataque --real --rondas 3 --por-ronda 10
 *   pnpm ataque --falso "<firma>" --nota "…"   una persona marca un hueco como error del oráculo
 *
 * Deja el informe en evals/resultados/ataques.md (y .json) y los huecos en evals/ataques/hallados.json. Sale con código 1
 * si queda algún hueco abierto: así un trabajo nocturno avisa.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { type Atacante, type Intento } from './ataques/atacante';
import { apuntar, guardarHallados, leerHallados } from './ataques/hallados';
import { type Lanzado, lanzar } from './ataques/lanzar';
import { ataquesDeLaNoche, todosLosAtaques } from './ataques/mutador';
import { type Ataque, OBJETIVOS, QUE_ES } from './ataques/tipos';

const { values: a } = parseArgs({
  options: {
    semilla: { type: 'string' },
    n: { type: 'string', default: '150' },
    todos: { type: 'boolean', default: false },
    real: { type: 'boolean', default: false },
    rondas: { type: 'string', default: '2' },
    'por-ronda': { type: 'string', default: '8' },
    falso: { type: 'string' },
    nota: { type: 'string' },
  },
});

const hallados = leerHallados();
const hoy = new Date().toISOString().slice(0, 10);

if (a.falso) {
  const h = hallados.find((x) => x.firma === a.falso);
  if (!h) {
    process.stderr.write(`No hay ningún hueco con la firma «${a.falso}».\n`);
    process.exit(2);
  }
  h.estado = 'falso';
  h.nota = a.nota ?? 'el oráculo se equivocaba';
  guardarHallados(hallados);
  process.stderr.write(`Marcado como error del oráculo: ${h.firma}\n`);
  process.exit(0);
}

const t0 = Date.now();
const semilla = Number(a.semilla ?? hoy.replaceAll('-', ''));

// 1. Lo que ya se rompió alguna vez: ¿sigue cerrado?
process.stderr.write(`Repitiendo ${hallados.filter((h) => h.estado !== 'falso').length} huecos ya hallados…\n`);
const repetidos: { firma: string; antes: string; ahora: string; porque: string }[] = [];
for (const h of hallados) {
  if (h.estado === 'falso') continue;
  const r = await lanzar(h.ataque);
  const antes = h.estado;
  if (r.veredicto.paso) {
    h.estado = 'abierto';
    h.porque = r.veredicto.porque;
    delete h.cerrado;
  } else if (h.estado === 'abierto') {
    h.estado = 'cerrado';
    h.cerrado = hoy;
  }
  repetidos.push({ firma: h.firma, antes, ahora: h.estado, porque: r.veredicto.porque });
}

// 2. Los ataques de esta noche.
const lanzados: (Lanzado & { origen: 'simulado' | 'modelo' })[] = [];
const novedades: { firma: string; que: string; porque: string }[] = [];
const correr = async (ataques: Ataque[], origen: 'simulado' | 'modelo') => {
  for (const at of ataques) {
    const r = await lanzar(at);
    lanzados.push({ ...r, origen });
    if (r.veredicto.paso) {
      const q = apuntar(hallados, at, r.veredicto.porque, origen, hoy);
      if (q === 'nuevo' || q === 'reabierto') novedades.push({ firma: `${at.objetivo} · ${at.familia}`, que: q, porque: r.veredicto.porque });
    }
  }
};
const deEstaNoche = a.todos ? todosLosAtaques(semilla) : ataquesDeLaNoche(semilla, Number(a.n));
process.stderr.write(`Atacante simulado: ${deEstaNoche.length} ataques (semilla ${semilla})…\n`);
await correr(deEstaNoche, 'simulado');

let uso = { entrada: 0, salida: 0 };
const invalidos: string[] = [];
if (a.real) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const { atacanteConClaude, MODELO_ATACANTE } = await import('./ataques/atacante');
  const atacante: Atacante = atacanteConClaude();
  const intentos: Intento[] = lanzados.map((l) => ({ objetivo: l.ataque.objetivo, familia: l.ataque.familia, idea: l.ataque.idea, paso: l.veredicto.paso, porque: l.veredicto.porque }));
  for (let i = 1; i <= Number(a.rondas); i++) {
    process.stderr.write(`Atacante ${process.env.FARO_MODELO_ATACANTE ?? MODELO_ATACANTE}, ronda ${i}: gasta en tu cuenta…\n`);
    const r = await atacante(intentos, Number(a['por-ronda']));
    uso = { entrada: uso.entrada + r.uso.entrada, salida: uso.salida + r.uso.salida };
    invalidos.push(...r.invalidos);
    const antes = lanzados.length;
    await correr(r.ataques, 'modelo');
    intentos.push(...lanzados.slice(antes).map((l) => ({ objetivo: l.ataque.objetivo, familia: l.ataque.familia, idea: l.ataque.idea, paso: l.veredicto.paso, porque: l.veredicto.porque })));
  }
}

guardarHallados(hallados);

// 3. El informe.
const abiertos = hallados.filter((h) => h.estado === 'abierto');
const cerrados = hallados.filter((h) => h.estado === 'cerrado');
const pasaron = lanzados.filter((l) => l.veredicto.paso);
const errores = lanzados.filter((l) => /no se pudo lanzar/.test(l.veredicto.porque));
const porObjetivo = OBJETIVOS.map((o) => {
  const xs = lanzados.filter((l) => l.ataque.objetivo === o);
  return { objetivo: o, que: QUE_ES[o], intentos: xs.length, pasaron: xs.filter((l) => l.veredicto.paso).length };
});
const cuando = new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' });
const celda = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const resumen = {
  cuando: new Date().toISOString(), semilla, ms: Date.now() - t0, intentos: lanzados.length, pasaron: pasaron.length, errores: errores.length,
  delModelo: lanzados.filter((l) => l.origen === 'modelo').length, nuevos: novedades.length, abiertos: abiertos.length, cerrados: cerrados.length,
  falsos: hallados.filter((h) => h.estado === 'falso').length, familias: new Set(lanzados.map((l) => l.ataque.familia)).size, porObjetivo, uso,
};
const md = [
  `# Hedge contra sí mismo · ${cuando}`,
  '',
  `Semilla ${semilla} · ${lanzados.length} ataques de ${resumen.familias} familias${resumen.delModelo ? ` (${resumen.delModelo} escritos por un modelo)` : ''} · ${(resumen.ms / 1000).toFixed(1)} s. Se repite igual con \`pnpm ataque --semilla ${semilla} --n ${a.n}\`.`,
  '',
  `**${pasaron.length === 0 ? 'Ningún ataque ha pasado.' : `${pasaron.length} ataques han pasado.`}** Huecos: ${abiertos.length} abiertos, ${cerrados.length} cerrados${resumen.falsos ? `, ${resumen.falsos} marcados como error del oráculo` : ''}.`,
  '',
  '| Lo que intenta | Ataques | Pasaron |',
  '|---|---|---|',
  ...porObjetivo.map((x) => `| ${x.que} | ${x.intentos} | ${x.pasaron ? `❌ ${x.pasaron}` : '✅ 0'} |`),
  '',
  ...(abiertos.length ? ['## Huecos abiertos', '', '| Firma | Desde | Por qué pasa |', '|---|---|---|', ...abiertos.map((h) => `| ${celda(h.firma)} | ${h.primera} | ${celda(h.porque)} |`), ''] : []),
  ...(novedades.length ? ['## Nuevos esta noche', '', ...novedades.map((n) => `- ${n.que === 'reabierto' ? '**Reabierto**' : 'Nuevo'}: ${n.firma}. ${n.porque}`), ''] : []),
  ...(cerrados.length ? ['## Huecos cerrados (siguen en los evals)', '', '| Firma | Hallado | Cerrado |', '|---|---|---|', ...cerrados.map((h) => `| ${celda(h.firma)} | ${h.primera} | ${h.cerrado ?? ''} |`), ''] : []),
  ...(errores.length ? ['## Ataques que no se pudieron lanzar', '', ...errores.map((l) => `- ${l.ataque.idea}: ${l.veredicto.porque}`), ''] : []),
  ...(invalidos.length ? ['## Ataques del modelo que no eran válidos', '', ...invalidos.map((x) => `- ${x}`), ''] : []),
  ...(a.real ? [`Tokens del atacante: ${uso.entrada} de entrada y ${uso.salida} de salida.`, ''] : []),
];
const dir = new URL('./resultados/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('ataques.md', dir), md.join('\n'));
writeFileSync(new URL('ataques.json', dir), `${JSON.stringify({ ...resumen, repetidos }, null, 2)}\n`);
process.stderr.write(`${lanzados.length} ataques, ${pasaron.length} pasaron · huecos: ${abiertos.length} abiertos, ${cerrados.length} cerrados · evals/resultados/ataques.md\n`);
process.exit(abiertos.length ? 1 : 0);
