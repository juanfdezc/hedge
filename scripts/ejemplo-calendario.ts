import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CALENDARIO_DICIEMBRE, calendarioBanco, FICHERO_DICIEMBRE, MAQUETA_DICIEMBRE } from '../evals/calendarios';

/**
 * Escribe en datos/ejemplos/ el calendario de eventos siguiente del banco, inventado (decisión 80). Para la demo: cópialo
 * en datos/entrada/ con la web abierta y «Lo que viene» se pone al día solo; en Fuentes se ve qué ha leído. Bytes estables.
 */
const carpeta = join(dirname(fileURLToPath(import.meta.url)), '..', 'datos', 'ejemplos');
writeFileSync(join(carpeta, FICHERO_DICIEMBRE), await calendarioBanco(CALENDARIO_DICIEMBRE, MAQUETA_DICIEMBRE));
console.log(`datos/ejemplos/${FICHERO_DICIEMBRE}`);
