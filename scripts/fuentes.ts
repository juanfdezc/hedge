/**
 * pnpm fuentes [carpeta] [--sin-modelo]
 *
 * Lee la carpeta de entrada de la entidad (por defecto datos/entrada) como lo hace la web y dice qué ha entrado,
 * qué falta en la ficha de cada cliente y qué no se entiende. No escribe nada en Supabase.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CarpetaEntidad, DatosLocales, ejecutarHerramienta } from '../src/herramientas';
import { FormatosLocales, proponerConClaude } from '../src/ingesta';

const RAIZ = resolve(import.meta.dirname, '..');
if (existsSync(join(RAIZ, '.env'))) process.loadEnvFile(join(RAIZ, '.env'));
const { values, positionals } = parseArgs({ allowPositionals: true, options: { 'sin-modelo': { type: 'boolean', default: false } } });
const dir = resolve(positionals[0] ?? join(RAIZ, 'datos/entrada'));

const datos = await DatosLocales.crear(RAIZ);
const carpeta = new CarpetaEntidad(dir, {
  formatos: new FormatosLocales(join(RAIZ, 'datos/formatos')),
  ...(values['sin-modelo'] ? {} : { proponer: (m: string, c?: string) => proponerConClaude()(m, c) }),
});
const novedades = await carpeta.sincronizar(datos);
console.log(`Carpeta de la entidad: ${dir}\n`);
if (carpeta.errorFichas) console.log(`✗ ${carpeta.errorFichas}\n`);
const MARCA = { cargado: '✓', pendiente: '…', error: '✗' } as const;
for (const f of carpeta.ficheros()) {
  const i = f.informe;
  console.log(`${MARCA[f.estado]} ${f.fichero}${i.nombre ? ` · ${i.nombre}` : ''} · ${f.estado}${i.via ? ` · ${i.via}` : ''}`);
  if (f.motivo) console.log(`    ${f.motivo}`);
  for (const a of i.avisos.slice(0, 5)) console.log(`    aviso: ${a}`);
}
for (const n of novedades) {
  const r = await ejecutarHerramienta('resumen_cartera', {}, { datos, cliente: n.alias });
  const valor = r.ok ? r.cifras.find((c) => c.id.endsWith('.valor') || c.id === 'resumen.total')?.valor : null;
  console.log(`\n→ ${n.nombre} (${n.alias}): ${n.nuevo ? 'cliente nuevo' : 'datos al día'}${valor ? ` · valor ${valor} €` : ''}`);
}
