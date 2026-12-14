import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatosLocales, semanaDe } from '../src/herramientas';
import { AlmacenLunes, enviarLunes, lotesClaude, lotesSimulados, lunesDeUnaVez, prepararLunes, recogerLunes, type Lunes } from '../src/lunes';

/**
 * Hedge prepara el lunes de la gestora (decisión 63). Uso:
 *   pnpm lunes                         con el lote simulado: prepara, escribe y guarda al momento (no gasta)
 *   pnpm lunes --real                  con la API de lotes (gasta, a mitad de precio): la primera vez envía el lote;
 *                                      las siguientes lo recogen si ha terminado
 *   pnpm lunes --real --esperar        envía (o recoge) y espera a que termine, mirando cada minuto
 *   --gestora marta-r  --hoy 2026-12-13  --modelo claude-opus-5-5  --esfuerzo low|medium|high
 * Se guarda en datos/lunes/<gestora>-<lunes>.json (FARO_LUNES cambia la carpeta; fuera de git) y la consola lo enseña.
 */
const args = process.argv.slice(2);
const opcion = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const gestor = opcion('gestora') ?? 'marta-r';
const hoy = opcion('hoy') ?? new Date().toISOString().slice(0, 10);
const esfuerzo = opcion('esfuerzo') as 'low' | 'medium' | 'high' | undefined;
const modelo = opcion('modelo');

const datos = await DatosLocales.crear(RAIZ, {
  memoria: resolve(RAIZ, process.env.FARO_MEMORIA ?? 'datos/memoria/memoria.json'),
  dudas: resolve(RAIZ, process.env.FARO_DUDAS ?? 'datos/dudas/dudas.json'),
});
// Sus clientes: los de banca privada (quien invierte por su cuenta no tiene gestora). En la demo, todos son de Marta R.
const todos = (JSON.parse(readFileSync(resolve(RAIZ, 'datos/clientes.json'), 'utf8')) as { clientes: { alias: string; canal?: string }[] }).clientes;
const clientes = todos.filter((c) => c.canal !== 'por_su_cuenta').map((c) => c.alias);
const ctx = { datos, gestor, clientes, hoy };
const almacen = new AlmacenLunes(resolve(RAIZ, process.env.FARO_LUNES ?? 'datos/lunes'));
const semana = semanaDe(hoy);

const contar = async (l: Lunes) => {
  const ruta = await almacen.guardar(l);
  const del = (d: 'modelo' | 'codigo') => l.clientes.filter((c) => c.nota?.de === d).length;
  console.error(`Lunes del ${semana.desde} para ${gestor}: ${l.clientes.length} clientes, ${del('modelo')} notas ${l.lote?.via === 'simulado' ? 'del lote simulado' : 'del modelo'} y ${del('codigo')} del código. ${l.tranquilos.length} tranquilos.`);
  for (const c of l.clientes) if (c.nota?.porque) console.error(`  ${c.cliente}: ${c.nota.porque}`);
  if (l.tokens && l.tokens.entrada) console.error(`Tokens: ${l.tokens.entrada} de entrada (${l.tokens.cacheLeida} leídos de la caché) y ${l.tokens.salida} de salida, a mitad de precio.`);
  console.error(`Guardado en ${ruta}`);
};

if (!args.includes('--real')) {
  await contar(await lunesDeUnaVez(ctx, lotesSimulados()));
} else {
  const lotes = lotesClaude();
  let l = await almacen.leer(gestor, semana.desde);
  if (!l || l.estado === 'listo' || args.includes('--de-nuevo')) {
    l = await enviarLunes(await prepararLunes(ctx), lotes, { ...(modelo ? { modelo } : {}), ...(esfuerzo ? { esfuerzo } : {}) });
    await almacen.guardar(l);
    console.error(l.lote ? `Lote ${l.lote.id} enviado con ${l.clientes.length} notas. Recógelo con: pnpm lunes --real` : 'Nadie necesita nota esta semana.');
  }
  while (l.estado === 'enviado') {
    const listo = await recogerLunes(l, ctx, lotes);
    if (listo) { await contar(listo); break; }
    const e = await lotes.estado(l.lote!.id);
    console.error(`El lote aún no ha terminado (${e.detalle}).`);
    if (!args.includes('--esperar')) break;
    await new Promise((r) => setTimeout(r, 60_000));
  }
}
