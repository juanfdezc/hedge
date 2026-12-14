/**
 * pnpm publicos: baja el IPC del INE, los tipos de cambio del BCE y las reuniones de los bancos centrales a datos/ref (decisiones 67 y 80). No gasta: son datos
 * públicos y gratuitos. Hedge no los pide al responder: así cada respuesta se puede repetir con los mismos datos.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BANCOS_CENTRALES, type BancosCentrales, type IdBanco, LECTORES } from '../src/herramientas/bancos-centrales';
import { API_BCE, API_IPC, leerIpcIne, leerTiposBce } from '../src/herramientas/publicos';

const raiz = join(import.meta.dirname, '..');
const hoy = new Date().toISOString().slice(0, 10);

async function bajar(url: string): Promise<Response> {
  const r = await fetch(url, { headers: { 'User-Agent': 'faro-datos-publicos' }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r;
}

const ipc = leerIpcIne(await (await bajar(API_IPC)).json(), hoy);
writeFileSync(join(raiz, 'datos/ref/ipc.json'), `${JSON.stringify(ipc, null, 2)}\n`);
const meses = Object.keys(ipc.meses);
console.log(`IPC (INE, ${ipc.serie}): ${meses.length} meses, de ${meses[0]} a ${meses.at(-1)}`);

const tipos = leerTiposBce(await (await bajar(API_BCE('2015-01'))).text(), hoy);
writeFileSync(join(raiz, 'datos/ref/tipos-cambio.json'), `${JSON.stringify(tipos, null, 2)}\n`);
const usd = Object.keys(tipos.divisas.USD ?? {});
console.log(`Tipos de cambio (BCE): ${Object.keys(tipos.divisas).length} divisas, de ${usd[0]} a ${usd.at(-1)}`);

// Las reuniones de los bancos centrales, de su calendario oficial (decisión 80). Si una página cambia de forma, falla
// ese banco y se queda lo que había guardado de él.
const rutaBc = join(raiz, 'datos/ref/bancos-centrales.json');
const previo: BancosCentrales | null = existsSync(rutaBc) ? (JSON.parse(readFileSync(rutaBc, 'utf8')) as BancosCentrales) : null;
const bancos = {} as BancosCentrales['bancos'];
let fallos = 0;
for (const id of Object.keys(BANCOS_CENTRALES) as IdBanco[]) {
  const { nombre, url } = BANCOS_CENTRALES[id];
  try {
    bancos[id] = { nombre, url, reuniones: LECTORES[id](await (await bajar(url)).text()) };
    console.log(`${nombre}: ${bancos[id].reuniones.length} reuniones, de ${bancos[id].reuniones[0]} a ${bancos[id].reuniones.at(-1)}`);
  } catch (e) {
    fallos++;
    console.error(`${nombre}: no se ha podido leer (${(e as Error).message}).${previo?.bancos[id] ? ' Se queda lo guardado.' : ''}`);
    bancos[id] = previo?.bancos[id] ?? { nombre, url, reuniones: [] };
  }
}
writeFileSync(rutaBc, `${JSON.stringify({ descargado: hoy, bancos } satisfies BancosCentrales, null, 2)}\n`);
if (fallos) process.exitCode = 1;
