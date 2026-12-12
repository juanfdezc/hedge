/**
 * Genera el corpus de extractos de bancos inventados (datos/corpus/): los 77 movimientos de Lucía escritos como
 * los exportarían entidades distintas. Todos tienen que dar exactamente los mismos movimientos (tests/corpus.test.ts).
 * Los formatos están en evals/bancos.ts, que también usa el eval de ingesta con clientes inventados.
 *
 *   pnpm corpus
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Producto } from '../src/motor';
import { bancaMediterranea, bancoAtlantico, banqueLumiere, brokerNeo, cuentaDigital, iberaPosiciones, type Mov, northbridge, type Titular } from '../evals/bancos';

const raiz = new URL('../', import.meta.url);
const { movimientos } = JSON.parse(readFileSync(new URL('datos/lucia/movimientos.json', raiz), 'utf8')) as { movimientos: Mov[] };
const { productos } = JSON.parse(readFileSync(new URL('datos/productos.json', raiz), 'utf8')) as { productos: Record<string, Producto> };
const dir = new URL('datos/corpus/', raiz);
mkdirSync(dir, { recursive: true });

const lucia: Titular = { nombre: 'Lucía M. (cliente ficticia)', perfil: 'Moderado', servicio: 'Asesoramiento' };
const ficheros: [string, Uint8Array][] = [
  ['banco-atlantico.csv', bancoAtlantico(movimientos, lucia)],
  ['northbridge-securities.xlsx', await northbridge(movimientos)],
  ['banca-mediterranea.xlsx', await bancaMediterranea(movimientos, lucia)],
  ['cuenta-digital.csv', cuentaDigital(movimientos)],
  ['broker-neo-sin-isin.csv', brokerNeo(movimientos)],
  ['ibera-posiciones.xlsx', await iberaPosiciones(movimientos, productos)],
  ['banque-lumiere-fr.csv', banqueLumiere(movimientos)],
];
for (const [nombre, bytes] of ficheros) writeFileSync(new URL(nombre, dir), bytes);
console.log('Corpus generado en datos/corpus/');
