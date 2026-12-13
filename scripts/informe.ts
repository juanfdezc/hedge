import { writeFile } from 'node:fs/promises';
import { DatosLocales } from '../src/herramientas';
import { fuentesInforme, informePdf, prepararInforme } from '../src/informe';

/**
 * El informe de un cliente en PDF, sin modelo. Uso:
 *   pnpm informe <cliente> [--trimestre 2026-T3] [--gestora] [--salida fichero.pdf]
 */
const args = process.argv.slice(2);
const opcion = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const cliente = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.match(/^--(trimestre|salida|nombre)$/)) ?? 'lucia-m';
const datos = await DatosLocales.crear();
const inf = await prepararInforme({ datos, cliente }, {
  trimestre: opcion('trimestre'), para: args.includes('--gestora') ? 'gestora' : 'cliente', nombre: opcion('nombre'),
});
const salida = opcion('salida') ?? `informe-${cliente}${inf.trimestre ? `-${inf.trimestre}` : ''}.pdf`;
await writeFile(salida, await informePdf(inf, { fuentes: await fuentesInforme() }));
console.error(`${salida}: ${inf.secciones.length} secciones, ${inf.notas.length} notas.`);
