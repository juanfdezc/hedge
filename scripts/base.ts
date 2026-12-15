/**
 * La base de datos local de Hedge, con Docker. No toca ningún proyecto de Supabase.
 *
 *   pnpm base arrancar     levanta Postgres 17 (la imagen de Supabase) en el contenedor faro-db, puerto 54329
 *   pnpm base aplicar      aplica las migraciones que falten (supabase/migrations), cada una en su transacción
 *   pnpm base desde-cero   vacía la base local y las aplica todas. Solo en una base de este ordenador
 *   pnpm base sembrar      carga la plantilla de la demo desde datos/; los originales, en datos/originales (FARO_ORIGINALES)
 *   pnpm base medir        en una base aparte, la demo con mucho más volumen: cuánto tarda cada lectura con las políticas (--clientes 1000)
 *   pnpm base estado       qué migraciones hay aplicadas y cuántas filas tiene cada tabla
 *   pnpm base lista        todo seguido: arrancar, desde-cero y sembrar
 *   pnpm base parar        para el contenedor (no lo borra)
 *
 * Otra base: FARO_BASE_URL. «desde-cero» se niega si no es local. En una base que no es de este ordenador, «aplicar» y
 * «sembrar» solo dicen lo que harían; para hacerlo de verdad hay que añadir --en-esa-base (y lo decide su dueño).
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { aplicarMigraciones, BASE_LOCAL, conectar, direccionBase, esLocal, ESQUEMAS, leerMigraciones, migracionesPendientes, prepararLocal, sinClave, vaciarBaseLocal } from '../src/plataforma/base';

const CONTENEDOR = 'faro-db';
const IMAGEN = process.env.FARO_BASE_IMAGEN ?? 'public.ecr.aws/supabase/postgres:17.11.0.011';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const carpeta = `${raiz}supabase/migrations`;
const orden = process.argv[2] ?? 'ayuda';
const direccion = direccionBase();
/** En una base que no es local, solo se escribe si se pide con todas las letras. */
const deVerdad = process.argv.includes('--en-esa-base');

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const estadoContenedor = (): 'no_existe' | 'parado' | 'en_marcha' => {
  try {
    return docker('inspect', '-f', '{{.State.Running}}', CONTENEDOR) === 'true' ? 'en_marcha' : 'parado';
  } catch {
    return 'no_existe';
  }
};

async function esperar(): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const sql = conectar(direccion, { max: 1 });
    try {
      await sql`select 1`;
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 750));
    } finally {
      await sql.end({ timeout: 1 });
    }
  }
  throw new Error(`La base no contesta en ${sinClave(direccion)}.`);
}

async function arrancar(): Promise<void> {
  if (direccion !== BASE_LOCAL) throw new Error('«arrancar» levanta la base local; con FARO_BASE_URL puesta no hace falta.');
  const estado = estadoContenedor();
  if (estado === 'no_existe') {
    const clave = new URL(BASE_LOCAL).password;
    docker('run', '-d', '--name', CONTENEDOR, '-e', `POSTGRES_PASSWORD=${clave}`, '-p', '127.0.0.1:54329:5432', IMAGEN);
  } else if (estado === 'parado') docker('start', CONTENEDOR);
  await esperar();
  console.log(`La base local está en marcha (${CONTENEDOR}, ${sinClave(direccion)}).`);
}

async function aplicar(desdeCero: boolean): Promise<void> {
  const sql = conectar(direccion, { max: 1 });
  try {
    if (desdeCero) {
      await vaciarBaseLocal(sql, direccion);
      console.log('Base local vaciada.');
    }
    // Lo que en Supabase ya existe y en un Postgres local no (la tabla de Storage). Lo pone el administrador de la imagen.
    if (esLocal(direccion)) await prepararLocal(direccion, raiz);
    else if (!deVerdad) {
      const pendientes = await migracionesPendientes(sql, leerMigraciones(carpeta));
      console.log(`${sinClave(direccion)} no es una base de este ordenador. No se ha aplicado nada. Faltan ${pendientes.length}:`);
      for (const m of pendientes) console.log(`  · ${m.version} ${m.nombre}`);
      console.log('Para aplicarlas ahí: pnpm base aplicar --en-esa-base');
      return;
    }
    const hechas = await aplicarMigraciones(sql, leerMigraciones(carpeta));
    for (const m of hechas) console.log(`  ${m.estado === 'aplicada' ? '✅' : '· '} ${m.version} ${m.nombre}${m.estado === 'ya_estaba' ? ' (ya estaba)' : ''}`);
    console.log(`${hechas.filter((m) => m.estado === 'aplicada').length} migraciones aplicadas de ${hechas.length}.`);
  } finally {
    await sql.end({ timeout: 2 });
  }
}

async function estado(): Promise<void> {
  const sql = conectar(direccion, { max: 1 });
  try {
    const migr = await sql<{ version: string; name: string }[]>`select version, name from supabase_migrations.schema_migrations order by version`.catch(() => []);
    console.log(`${sinClave(direccion)}\n${migr.length} migraciones aplicadas:`);
    for (const m of migr) console.log(`  ${m.version} ${m.name}`);
    const tablas = await sql<{ esquema: string; tabla: string }[]>`
      select schemaname as esquema, tablename as tabla from pg_tables where schemaname = any(${[...ESQUEMAS]}) order by 1, 2`;
    for (const t of tablas) {
      const n = (await sql.unsafe<{ n: string }[]>(`select count(*) as n from "${t.esquema}"."${t.tabla}"`))[0]?.n ?? '0';
      if (n !== '0') console.log(`  ${`${t.esquema}.${t.tabla}`.padEnd(34)} ${n}`);
    }
    console.log(`${tablas.length} tablas; las que no salen están vacías.`);
  } finally {
    await sql.end({ timeout: 2 });
  }
}

async function sembrar(): Promise<void> {
  if (!esLocal(direccion) && !deVerdad) {
    console.log(`${sinClave(direccion)} no es una base de este ordenador. No se ha sembrado nada. Para sembrar ahí: pnpm base sembrar --en-esa-base`);
    return;
  }
  const { sembrarPlantilla } = await import('../src/plataforma/siembra');
  const { originalesDeEntorno } = await import('../src/plataforma/originales');
  // El contenido de cada fichero, por su huella: en una carpeta de este ordenador o, con FARO_ORIGINALES=storage, en
  // Supabase Storage (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY), como la web desplegada.
  const donde = process.env.FARO_ORIGINALES === 'storage' ? `Storage (${process.env.FARO_ORIGINALES_CUBO ?? 'originales'})` : (process.env.FARO_ORIGINALES ?? `${raiz}datos/originales`);
  const sql = conectar(direccion, { max: 1 });
  try {
    for (const linea of await sembrarPlantilla(sql, raiz, { originales: originalesDeEntorno(raiz) })) console.log(`  ${linea}`);
    console.log(`Plantilla sembrada. Los originales, en ${donde}.`);
  } finally {
    await sql.end({ timeout: 2 });
  }
}

/**
 * Comprueba la base como la verá la web: entra con la dirección de faro_app (FARO_BASE_URL_APP, o FARO_BASE_URL) y mira
 * que no puede saltarse las políticas, que sin entrar no ve a nadie, que cada persona ve lo suyo y que una cifra sale como
 * en local. Solo lee. Con FARO_ORIGINALES=storage, también que un original se lee de Storage. Sale con 1 si algo falla.
 */
async function comprobar(): Promise<void> {
  const { direccionApp } = await import('../src/plataforma/base');
  const { entradaA } = await import('../src/plataforma/entrada');
  const { plataformaEnPostgres } = await import('../src/plataforma/hedge-postgres');
  const { originalesDeEntorno, huellaDe } = await import('../src/plataforma/originales');
  const { ejecutarHerramienta } = await import('../src/herramientas');
  const { readFileSync } = await import('node:fs');
  const app = conectar(direccionApp(), { max: 2, como: 'faro_app' });
  let fallos = 0;
  const ver = (que: string, bien: boolean, detalle = '') => {
    if (!bien) fallos++;
    console.log(`  ${bien ? 'bien ' : 'FALLA'}  ${que}${detalle ? ` (${detalle})` : ''}`);
  };
  try {
    const [yo] = await app<{ usuario: string; papel: string; salta: boolean }[]>`
      select session_user as usuario, current_user as papel, (select rolbypassrls from pg_roles where rolname = current_user) as salta`;
    ver('entra como faro_app y no puede saltarse las políticas', yo!.papel === 'faro_app' && !yo!.salta, `${yo!.usuario} → ${yo!.papel}`);
    const [sin] = await app<{ n: number }[]>`select count(*)::int as n from sec.clientes`;
    ver('sin entrar a un espacio no ve a ningún cliente', sin!.n === 0, `${sin!.n}`);
    const [demo] = await app<{ id: string | null }[]>`select plataforma.espacio_de_la_demo() as id`;
    if (!demo?.id) throw new Error('No hay plantilla: siembra antes.');
    const cuantos = (persona: string) => entradaA(app, { espacio: demo.id!, persona }).tx(async (t) => {
      const [f] = await t<{ clientes: number; objetivos: number; alias: string[] }[]>`
        select (select count(*)::int from sec.clientes) as clientes, (select count(*)::int from agent.objetivos) as objetivos,
               (select coalesce(array_agg(alias), '{}') from sec.clientes) as alias`;
      return f!;
    });
    const lucia = await cuantos('lucia-m');
    ver('Lucía ve solo su ficha y sus objetivos', lucia.clientes === 1 && lucia.objetivos > 0, `${lucia.clientes} cliente, ${lucia.objetivos} objetivos`);
    const marta = await cuantos('marta-r');
    ver('la gestora ve a sus clientes, no a quien invierte por su cuenta, y ningún objetivo',
      marta.clientes > 0 && !marta.alias.includes('diego-s') && marta.objetivos === 0, `${marta.clientes} clientes, ${marta.objetivos} objetivos`);
    const p = plataformaEnPostgres({ app, originales: originalesDeEntorno(raiz), espacio: demo.id });
    const r = await ejecutarHerramienta('resumen_cartera', {}, { datos: p.para({ espacio: demo.id, persona: 'lucia-m' }).datos, cliente: 'lucia-m' });
    const valor = r.ok ? r.cifras.find((c) => c.id === 'resumen.lucia.valor')?.valor : undefined;
    ver('la cartera de Lucía vale 28.910,04 €, como en local', String(valor) === '28910.04', String(valor));
    if (process.env.FARO_ORIGINALES === 'storage') {
      const huella = huellaDe(new Uint8Array(readFileSync(`${raiz}datos/lucia/Movimientos de la cartera.xlsx`)));
      const leido = await originalesDeEntorno(raiz).leer(huella);
      ver('el extracto de Lucía se lee de Storage, íntegro', !!leido && huellaDe(leido) === huella);
    }
  } finally {
    await app.end({ timeout: 2 });
  }
  console.log(fallos ? `${fallos} comprobaciones fallan.` : 'Todo bien.');
  if (fallos) process.exitCode = 1;
}

try {
  if (orden === 'comprobar') await comprobar();
  else if (orden === 'arrancar') await arrancar();
  else if (orden === 'aplicar') await aplicar(false);
  else if (orden === 'desde-cero') await aplicar(true);
  else if (orden === 'estado') await estado();
  else if (orden === 'sembrar') await sembrar();
  else if (orden === 'medir') await (await import('./medir-base')).medir(raiz, process.argv);
  else if (orden === 'lista') {
    await arrancar();
    await aplicar(true);
    await sembrar();
  } else if (orden === 'parar') {
    if (estadoContenedor() === 'en_marcha') docker('stop', CONTENEDOR);
    console.log('La base local está parada.');
  } else {
    console.log('pnpm base lista | arrancar | aplicar | desde-cero | sembrar | estado | comprobar | medir | parar   (la base local de Hedge, con Docker)');
    process.exit(orden === 'ayuda' ? 0 : 1);
  }
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
