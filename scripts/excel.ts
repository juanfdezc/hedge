import { writeFile } from 'node:fs/promises';
import { DatosLocales } from '../src/herramientas';
import { carteraExcel } from '../src/informe';

/**
 * La cartera de un cliente en Excel, sin modelo. Uso:
 *   pnpm excel <cliente> [--gestora] [--nombre "Lucía M."] [--hoy AAAA-MM-DD] [--salida fichero.xlsx]
 */
const args = process.argv.slice(2);
const opcion = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const cliente = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.match(/^--(salida|nombre|hoy)$/)) ?? 'lucia-m';
const datos = await DatosLocales.crear();
const res = await carteraExcel({ datos, cliente, hoy: opcion('hoy') }, { para: args.includes('--gestora') ? 'gestora' : 'cliente', nombre: opcion('nombre') });
const salida = opcion('salida') ?? res.nombreFichero;
await writeFile(salida, res.buffer);
console.error(`${salida}: ${res.hojas.join(', ')}.`);
