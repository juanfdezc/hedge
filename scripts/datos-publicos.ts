/**
 * pnpm publicos: baja el IPC del INE y los tipos de cambio del BCE a datos/ref (decisión 67). No gasta: son datos
 * públicos y gratuitos. Hedge no los pide al responder: así cada respuesta se puede repetir con los mismos datos.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
