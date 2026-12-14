/**
 * El proceso aparte que lee un fichero subido (`leerAislado`, en aislado.ts): lee la petición de su entrada, la lee con
 * el lector de siempre y escribe lo leído en su salida, en JSON. No abre conexiones ni lee el disco más que su código.
 */
import { leerAqui, type PeticionLectura } from './aislado';

const trozos: Buffer[] = [];
for await (const t of process.stdin) trozos.push(t as Buffer);
const peticion = JSON.parse(Buffer.concat(trozos).toString('utf8')) as PeticionLectura;
// Lo que el lector escriba por su cuenta (avisos de bibliotecas) va a la salida de errores: la otra es solo el resultado.
console.log = console.info = console.warn = (...a: unknown[]) => process.stderr.write(`${a.map(String).join(' ')}\n`);
const r = await leerAqui(peticion);
process.stdout.write(JSON.stringify(r), () => process.exit(0));
