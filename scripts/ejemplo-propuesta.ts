import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FONDOS_INVENTADOS, kidEspanol, PROPUESTA_LUCIA, propuestaBanco } from '../evals/kids';

/**
 * Escribe en datos/ejemplos/ lo que hace falta para probar «Antes de firmar» en la web (decisión 72): la propuesta de
 * inversión inventada de un banco para Lucía M. y el KID del fondo que propone, que no está en el catálogo del banco.
 * Entra como Lucía, sube primero el KID con el clip del chat y después la propuesta. Los bytes son estables.
 */
const carpeta = join(dirname(fileURLToPath(import.meta.url)), '..', 'datos', 'ejemplos');
const ficheros: [string, Promise<Uint8Array>][] = [
  ['KID Northwind Global Quality.pdf', kidEspanol(FONDOS_INVENTADOS.calidad)],
  ['Propuesta de inversión para Lucía (Orvenza).pdf', propuestaBanco(PROPUESTA_LUCIA)],
];
for (const [nombre, bytes] of ficheros) {
  writeFileSync(join(carpeta, nombre), await bytes);
  console.log(`datos/ejemplos/${nombre}`);
}
