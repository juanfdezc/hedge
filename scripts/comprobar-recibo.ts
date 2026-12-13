import { readFileSync } from 'node:fs';
import { comprobarRecibo, type Recibo, rehacerFija, versionesActuales } from '../src/agente';
import { DatosLocales } from '../src/herramientas';

/**
 * Comprueba el recibo de una respuesta (decisión 57): repite sus consultas al motor con la misma entrada y el mismo día,
 * mira la huella de los ficheros del banco y vuelve a escribir el texto, sin modelo. Uso: pnpm recibo <recibo.json>
 * (el que se descarga desde el chat). Sale con código 1 si no cuadra.
 */
const fichero = process.argv[2];
if (!fichero) {
  console.error('Uso: pnpm recibo <recibo.json>');
  process.exit(2);
}
const r = JSON.parse(readFileSync(fichero, 'utf8')) as Recibo;
const datos = await DatosLocales.crear();
const c = await comprobarRecibo(r, datos, rehacerFija(datos));
const ahora = versionesActuales();
const quien = 'cliente' in r.quien ? `cliente ${r.quien.cliente}` : `gestora ${r.quien.gestor}`;
console.log(`Recibo ${r.id.slice(0, 12)} · ${quien} · ${r.hoy ?? 'sin día fijado'} · ${r.via}`);
console.log(`Hecho con el motor ${r.versiones.motor}${r.versiones.motor === ahora.motor ? '' : ` (ahora ${ahora.motor})`} y ${r.versiones.modelo}.`);
for (const f of c.fuentes) console.log(`  fichero   ${f.estado.padEnd(10)} ${f.fichero}`);
for (const [i, l] of c.llamadas.entries()) console.log(`  consulta  ${l.estado.padEnd(10)} ${l.nombre} ${JSON.stringify(r.llamadas[i]!.entrada)}${l.estadoCambia ? ' (lee lo que cambia con el uso)' : ''}`);
for (const x of c.cifras) console.log(`  cifra     ${x.estado.padEnd(10)} ${x.id}`);
console.log(`  texto     ${c.texto}`);
console.log(`\n${c.ok ? '✓' : '✗'} ${c.resumen}`);
process.exit(c.ok ? 0 : 1);
