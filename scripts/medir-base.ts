/**
 * `pnpm base medir`: cuánto tarda cada lectura cuando la base tiene mucho más que la demo, con las políticas puestas.
 *
 * En una base aparte de este ordenador (faro_medida), siembra la demo y le añade clientes como Lucía (su extracto, 77
 * movimientos cada uno) y diez hilos por cliente. Después entra con el rol de la web, como un cliente, como su gestora
 * y como el sistema, y mide las lecturas que hace Hedge en un turno. No toca la base local de trabajo ni ninguna otra.
 *
 *   pnpm base medir [--clientes 1000] [--veces 7]
 */
import { join } from 'node:path';
import { ejecutarHerramienta } from '../src/herramientas';
import { almacenesEn } from '../src/plataforma/almacenes-postgres';
import { aplicarMigraciones, BASE_LOCAL, conectar, crearBaseDePruebas, leerMigraciones } from '../src/plataforma/base';
import { DatosPostgres } from '../src/plataforma/datos-postgres';
import { entradaA } from '../src/plataforma/entrada';
import { originalesEnMemoria } from '../src/plataforma/originales';
import { sembrarPlantilla } from '../src/plataforma/siembra';

const numero = (argv: string[], nombre: string, defecto: number) => {
  const i = argv.indexOf(nombre);
  const n = i >= 0 ? Number(argv[i + 1]) : defecto;
  if (!Number.isInteger(n) || n < 1 || n > 100_000) throw new Error(`${nombre} tiene que ser un número entre 1 y 100000.`);
  return n;
};

export async function medir(raiz: string, argv: string[]): Promise<void> {
  const clientes = numero(argv, '--clientes', 1000);
  const veces = numero(argv, '--veces', 7);
  const direccion = await crearBaseDePruebas('faro_medida', BASE_LOCAL, raiz);
  const admin = conectar(direccion, { max: 1 });
  const app = conectar(direccion, { max: 4, como: 'faro_app' });
  try {
    await aplicarMigraciones(admin, leerMigraciones(join(raiz, 'supabase/migrations')));
    const originales = originalesEnMemoria();
    await sembrarPlantilla(admin, raiz, { originales });
    const espacio = (await admin<{ id: string }[]>`select plataforma.plantilla() as id`)[0]!.id;

    // Clientes como Lucía: cuatro de cada cinco, de Marta; el resto, de otra gestora.
    const t0 = Date.now();
    await admin.begin(async (t) => {
      await t`
        insert into sec.personas (espacio_id, clave, doc)
        select ${espacio}, 'vol-' || g, jsonb_build_object('alias', 'vol-' || g, 'rol', 'cliente', 'nombre', 'Cliente ' || g, 'iniciales', 'C', 'detalle', '',
               'gestor', case when g % 5 = 0 then 'otra-gestora' else 'marta-r' end)
          from generate_series(1, ${clientes}) g`;
      await t`insert into sec.clientes (espacio_id, alias, perfil_riesgo) select ${espacio}, 'vol-' || g, 'moderado' from generate_series(1, ${clientes}) g`;
      await t`
        insert into sec.carteras (espacio_id, cliente_id, cliente, clave, nombre, servicio, posicion)
        select ${espacio}, c.id, c.alias, c.alias, 'Cartera', 'asesorada', 1 from sec.clientes c where c.espacio_id = ${espacio} and c.alias like 'vol-%'`;
      const [lucia] = await t<{ extracto: string; fichero: string }[]>`
        select x.id as extracto, x.fichero_id as fichero from silver.extractos x join sec.carteras k on k.id = x.cartera_id where k.espacio_id = ${espacio} and k.clave = 'lucia' and x.vigente`;
      await t`
        insert into bronze.espacio_ficheros (espacio_id, fichero_id, nombre, dueno, origen, categoria)
        select ${espacio}, ${lucia!.fichero}, 'Movimientos de la cartera.xlsx', k.cliente, 'medida', 'movimientos' from sec.carteras k where k.espacio_id = ${espacio} and k.clave like 'vol-%'`;
      await t`
        insert into silver.extractos (espacio_id, cartera_id, fichero_id)
        select ${espacio}, k.id, ${lucia!.fichero} from sec.carteras k where k.espacio_id = ${espacio} and k.clave like 'vol-%'`;
      await t`
        insert into silver.movimientos (espacio_id, extracto_id, cartera_id, fichero_id, fila, fecha, tipo, isin, producto, participaciones, precio, importe, comision, retencion)
        select ${espacio}, x.id, x.cartera_id, x.fichero_id, m.fila, m.fecha, m.tipo, m.isin, m.producto, m.participaciones, m.precio, m.importe, m.comision, m.retencion
          from silver.extractos x join sec.carteras k on k.id = x.cartera_id and k.clave like 'vol-%'
         cross join (select * from silver.movimientos where extracto_id = ${lucia!.extracto}) m`;
    });
    // Un hilo de verdad, por su puerta, y diez por cliente copiados de él.
    await almacenesEn(entradaA(app, { espacio, persona: null })).hilos().abrirHilo({ cliente: 'vol-1', tipo: 'consulta', motivo: 'medida', texto: '¿Me llamas?' } as never);
    await admin`
      insert into agent.hilos (espacio_id, clave, doc)
      select ${espacio}, 'hilo-' || g, jsonb_set(jsonb_set(h.doc, '{id}', to_jsonb('hilo-' || g)), '{cliente}', to_jsonb('vol-' || (g % ${clientes} + 1)))
        from agent.hilos h, generate_series(2, ${clientes * 10}) g where h.espacio_id = ${espacio} and h.clave = 'hilo-1'`;
    await admin`analyze`;
    const cuanto = (await admin<{ movimientos: number; hilos: number }[]>`
      select (select count(*)::int from silver.movimientos) as movimientos, (select count(*)::int from agent.hilos) as hilos`)[0]!;
    console.log(`Base de medida: ${clientes} clientes más los de la demo, ${cuanto.movimientos} movimientos y ${cuanto.hilos} hilos (preparada en ${((Date.now() - t0) / 1000).toFixed(1)} s).\n`);

    const datos = (persona: string | null) => new DatosPostgres({ entrada: entradaA(app, { espacio, persona }), originales });
    const medirUna = async (que: string, f: () => Promise<unknown>) => {
      const ms: number[] = [];
      for (let i = 0; i < veces; i++) {
        const t = performance.now();
        await f();
        ms.push(performance.now() - t);
      }
      ms.sort((a, b) => a - b);
      console.log(`  ${que.padEnd(64)} ${ms[Math.floor(ms.length / 2)]!.toFixed(1).padStart(8)} ms   (de ${ms[0]!.toFixed(1)} a ${ms.at(-1)!.toFixed(1)})`);
    };
    const uno = 'vol-7';
    console.log(`Cada línea, la mediana de ${veces} veces; una petición nueva cada vez (sin nada guardado):`);
    for (const [quien, persona] of [['un cliente', uno], ['su gestora', 'marta-r'], ['el sistema', null]] as const) {
      console.log(`Como ${quien}:`);
      await medirUna('su ficha (cliente y carteras)', () => datos(persona).cliente(uno));
      await medirUna('sus movimientos (77 filas)', () => datos(persona).movimientos(uno));
      await medirUna('el catálogo de productos', () => datos(persona).productos());
      await medirUna('un documento de referencia (el calendario)', () => datos(persona).calendario());
      await medirUna('los hilos de ese cliente (10 de 10.000, por el índice de su dueño)', () => datos(persona).hilos({ cliente: uno }));
      await medirUna('todos los hilos que puede ver', () => datos(persona).hilos());
      await medirUna('resumen_cartera, de principio a fin', () => ejecutarHerramienta('resumen_cartera', {}, { datos: datos(persona), cliente: uno, hoy: '2026-12-14' }));
    }
  } finally {
    await Promise.all([admin.end({ timeout: 2 }), app.end({ timeout: 2 })]);
  }
}
