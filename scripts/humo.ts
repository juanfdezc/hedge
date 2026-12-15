/**
 * La prueba de humo de un despliegue (evals/humo.ts): salud de la web y conformidad de su MCP con tokens que nadie ve.
 *
 *   pnpm humo --url https://…            contra esa web, con la base de FARO_BASE_URL_APP (entra como faro_app)
 *
 * Desplegado, va como un trabajo de Cloud Run (`hedge-humo`) con la cuenta del trabajador: la dirección de la base sale
 * de Secret Manager y los tokens solo viven en su memoria. No gasta: no hay modelo. Sale con 1 si algo falla.
 */
import { parseArgs } from 'node:util';
import { pruebaDeHumo } from '../evals/humo';
import { conectar, direccionApp, plataformaEnPostgres, sinClave } from '../src/plataforma/postgres';

const { values: a } = parseArgs({ options: { url: { type: 'string' } } });
const web = (a.url ?? process.env.FARO_URL_PUBLICA ?? '').trim();
if (!/^https?:\/\//.test(web)) {
  console.error('Falta la web: pnpm humo --url https://… (o FARO_URL_PUBLICA).');
  process.exit(64);
}

const direccion = direccionApp();
const app = conectar(direccion, { max: 2, como: 'faro_app' });
const plataforma = plataformaEnPostgres({ app });
console.log(`Prueba de humo de ${web}, con la base ${sinClave(direccion)}.`);
let codigo = 1;
try {
  const r = await pruebaDeHumo(plataforma, web, { alAvanzar: (l) => console.log(l) });
  const n = (e: string) => r.conformidad.resultados.filter((x) => x.estado === e).length;
  console.log(`Conformidad: ${n('pasa')} pasan, ${n('falla')} fallan, ${n('aviso')} avisos, ${n('omitida')} omitidas.`);
  console.log(r.fallos.length ? `Falla: ${r.fallos.join(', ')}.` : 'Todo bien.');
  codigo = r.fallos.length ? 1 : 0;
} catch (e) {
  console.error(`La prueba no pudo terminar: ${e instanceof Error ? e.message : String(e)}`);
} finally {
  await app.end({ timeout: 5 });
}
process.exit(codigo);
