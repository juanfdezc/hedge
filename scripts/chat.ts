import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { llamarConSdk, nuevaConversacion, responder } from '../src/agente';
import { DatosLocales, type Evidencia } from '../src/herramientas';

const AYUDA = `pnpm chat [--cliente lucia-m|pablo-r|cliente-b] [--esfuerzo low|medium|high] [--pregunta "…"]

Habla con Faro en la terminal, con los datos locales de datos/.
Necesita credenciales de Claude: ANTHROPIC_API_KEY en .env, o \`ant auth login\`.
Con --pregunta responde una sola vez y sale. Escribe "salir" para terminar.`;

const { values } = parseArgs({
  options: {
    cliente: { type: 'string', default: 'lucia-m' },
    esfuerzo: { type: 'string', default: 'medium' },
    pregunta: { type: 'string' },
    ayuda: { type: 'boolean', short: 'h' },
  },
});
if (values.ayuda) {
  console.log(AYUDA);
  process.exit(0);
}
if (existsSync('.env')) process.loadEnvFile('.env');

const gris = (s: string) => `\x1b[90m${s}\x1b[0m`;
const ambar = (s: string) => `\x1b[33m${s}\x1b[0m`;
const fuente = (e: Evidencia) =>
  e.tipo === 'excel' ? `${e.fichero} · fila${e.filas.length > 1 ? 's' : ''} ${resumirFilas(e.filas)}`
  : e.tipo === 'pdf' ? `${e.fichero} · p. ${e.pagina}`
  : e.tipo === 'norma' ? e.texto
  : `supuesto: ${e.texto}`;
function resumirFilas(f: number[]) {
  return f.length > 6 ? `${f.slice(0, 3).join(', ')} … ${f.at(-1)} (${f.length})` : f.join(', ');
}

const datos = await DatosLocales.crear();
const ficha = await datos.cliente(values.cliente!);
if (!ficha) {
  console.error(`No existe el cliente "${values.cliente}". Prueba con lucia-m, pablo-r o cliente-b.`);
  process.exit(1);
}
const conv = nuevaConversacion();
const llamar = llamarConSdk();
const hoy = new Date().toISOString().slice(0, 10);

async function preguntar(texto: string) {
  process.stdout.write('\nFaro: ');
  const r = await responder(conv, texto, {
    datos, cliente: ficha!.alias, llamar, hoy, esfuerzo: values.esfuerzo as 'low' | 'medium' | 'high',
    alEvento(e) {
      if (e.tipo === 'texto') process.stdout.write(e.delta);
      if (e.tipo === 'herramienta') process.stdout.write(gris(`\n  ↳ ${e.nombre} ${JSON.stringify(e.entrada)}`));
      if (e.tipo === 'resultado') process.stdout.write(gris(e.ok ? `  ✓ ${e.cifras.length} cifras\n` : `  ✗ ${e.mensaje}\n`));
      if (e.tipo === 'reescribiendo') process.stdout.write(ambar(`\n\n  ↺ El auditor bloquea ${e.huerfanos.join(', ')}: no salen de ninguna herramienta. Reescribiendo…\n\nFaro: `));
    },
  });
  if (r.traza.bloqueada) process.stdout.write(`\n${r.texto}`);
  console.log('\n');
  for (const c of r.cifrasCitadas) console.log(gris(`  [${c.valor} ${c.unidad}] ${c.etiqueta} ← ${c.evidencias.map(fuente).join(' · ')}`));
  const u = r.traza.uso;
  console.log(gris(`  ${r.traza.llamadas.length} herramientas · ${r.traza.vueltas} vueltas · ${r.traza.reescrituras} reescrituras · ${u.entrada}+${u.cacheLeida} caché / ${u.salida} tokens · ${(r.traza.ms / 1000).toFixed(1)} s`));
}

try {
  if (values.pregunta) {
    await preguntar(values.pregunta);
  } else {
    console.log(gris(`Faro · cliente ${ficha.alias} (${ficha.carteras.map((k) => `${k.id}: ${k.servicio}`).join(', ')}) · "salir" para terminar`));
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    while (true) {
      const q = (await rl.question('\nTú: ')).trim();
      if (!q) continue;
      if (/^(salir|exit|quit)$/i.test(q)) break;
      await preguntar(q);
    }
    rl.close();
  }
} catch (err) {
  const m = err instanceof Error ? err.message : String(err);
  if (/api.?key|auth|credential|401/i.test(m)) console.error('\nFaltan credenciales de Claude: pon ANTHROPIC_API_KEY en .env o ejecuta `ant auth login`.');
  else console.error(`\nError: ${m}`);
  process.exit(1);
}
