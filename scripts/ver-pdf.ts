import { readFileSync } from 'node:fs';
import { leerInformeCartera, leerPdf } from '../src/ingesta';
const [ruta, ...pags] = process.argv.slice(2);
const r = await leerPdf(new Uint8Array(readFileSync(ruta!)));
if (!pags.length) console.log(JSON.stringify(leerInformeCartera(r), null, 1));
for (const p of pags) console.log(`=== p. ${p} ===\n${r.paginas[Number(p) - 1]?.texto}`);
