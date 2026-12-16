/**
 * La base de datos de la plataforma (fase 2, docs/plataforma.md §5 y §6): las migraciones se aplican desde cero y la
 * base, por su cuenta, no deja cruzar de un espacio a otro ni ver lo que una persona no puede ver.
 *
 * Necesita la base local (`pnpm base arrancar`). Crea su propia base de pruebas en ese servidor, así que no toca la
 * base con la que se trabaja. Sin base local, estos tests se saltan y lo dicen; con FARO_BASE_OBLIGATORIA=si, fallan.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatosLocales } from '../src/herramientas/datos-locales';
import { type Catalogo, leerExcel, prepararExtracto } from '../src/ingesta';
import { D, type Movimiento, procesarMovimientos, r2, valorar } from '../src/motor';
import { aplicarMigraciones, BASE_LOCAL, baseContesta, conectar, crearBaseDePruebas, ESQUEMAS, leerMigraciones, migracionesPendientes, type Sql } from '../src/plataforma/base';
import { sembrarPlantilla } from '../src/plataforma/siembra';

const raiz = join(import.meta.dirname, '..');
const hay = await baseContesta(BASE_LOCAL);
if (!hay) {
  const aviso = 'No hay base local (pnpm base arrancar): los tests de la base de datos se saltan.';
  if (process.env.FARO_BASE_OBLIGATORIA === 'si') throw new Error(aviso);
  console.warn(aviso);
}

type T = postgres.TransactionSql;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** El código de error de Postgres de una promesa que tiene que fallar. */
const codigo = async (p: Promise<unknown>): Promise<string> => p.then(() => 'sin error', (e: { code?: string }) => e.code ?? String(e));
const DENEGADO = '42501'; // sin permiso, o una política que no deja

describe.skipIf(!hay)('la base de datos de la plataforma', () => {
  let admin: Sql; // quien aplica las migraciones y siembra
  let app: Sql; // la web: el rol faro_app, que no puede saltarse las políticas
  let A: string; // la plantilla: Orvenza, con los cinco clientes de la demo
  let B: string; // otra entidad, con otra «lucia-m» que no es la misma persona
  let aplicadas: { estado: string }[];
  let siembra: string[];
  let tablas: { esquema: string; tabla: string; conEspacio: boolean }[];

  /** Una transacción de la web, dentro de un espacio y como una persona (o como el sistema). */
  const como = <R>(espacio: string, persona: string | null, f: (t: T) => Promise<R>): Promise<R> =>
    app.begin(async (t) => {
      if (persona === null) await t`select plataforma.entrar_sistema(${espacio})`;
      else await t`select plataforma.entrar(${espacio}, ${persona})`;
      return f(t);
    }) as Promise<R>;
  /** Una llamada a la puerta de la ingesta, como el servicio. */
  const servicio = <R>(funcion: string, p: unknown): Promise<R> =>
    admin.begin(async (t) => {
      await t`set local role service_role`;
      const [fila] = await t.unsafe<{ r: R }[]>(`select public.${funcion}(($1::text)::jsonb) as r`, [JSON.stringify(p)]);
      return fila!.r;
    }) as Promise<R>;
  const cuenta = async (t: T | Sql, tabla: string, donde = 'true') => Number((await t.unsafe<{ n: string }[]>(`select count(*) as n from ${tabla} where ${donde}`))[0]!.n);

  /** La carga de un extracto de datos/, como la arma el importador. */
  async function extracto(ruta: string, alias: string) {
    const contenido = new Uint8Array(readFileSync(join(raiz, ruta)));
    const catalogo = (JSON.parse(readFileSync(join(raiz, 'datos/productos.json'), 'utf8')) as { productos: Catalogo }).productos;
    const ex = await leerExcel(contenido, { catalogo });
    const prep = prepararExtracto(contenido, ex, catalogo, { nombreFichero: basename(ruta), servicio: 'no_asesorada', nombre: ex.cuenta.titular ?? alias, perfil: ex.cuenta.perfil ?? 'moderado' });
    if (!prep.payload) throw new Error(prep.errores.map((e) => e.mensaje).join('; '));
    return prep.payload;
  }

  beforeAll(async () => {
    const direccion = await crearBaseDePruebas('faro_pruebas', BASE_LOCAL, raiz);
    admin = conectar(direccion, { max: 2 });
    app = conectar(direccion, { max: 4, como: 'faro_app' });
    aplicadas = await aplicarMigraciones(admin, leerMigraciones(join(raiz, 'supabase/migrations')));
    siembra = await sembrarPlantilla(admin, raiz);
    A = (await admin<{ id: string }[]>`select plataforma.plantilla() as id`)[0]!.id;

    // Otra entidad: la misma clave de persona y de cartera que en la plantilla, pero es otra persona con otros datos.
    B = (await admin<{ id: string }[]>`insert into plataforma.espacios (clase, nombre) values ('entidad', 'Banco Atalaya') returning id`)[0]!.id;
    await servicio('faro_poner_persona', { espacio: B, alias: 'nuria-g', rol: 'gestor', nombre: 'Nuria G.', iniciales: 'NG', detalle: '' });
    await servicio('faro_poner_persona', { espacio: B, alias: 'lucia-m', rol: 'cliente', nombre: 'Lucía Méndez', iniciales: 'LM', detalle: '', gestor: 'nuria-g' });
    await servicio('faro_poner_cliente', { espacio: B, alias: 'lucia-m', perfil: 'dinamico', carteras: [{ clave: 'lucia', nombre: 'Cartera de Lucía', servicio: 'no_asesorada' }] });
    const pablo = await extracto('datos/ejemplos/Movimientos Pablo R.xlsx', 'lucia-m');
    await servicio('faro_importar_extracto', { espacio: B, fichero: { ...pablo.fichero, dueno: 'lucia-m' }, cartera: 'lucia', productos: pablo.productos, filas: pablo.filas, movimientos: pablo.movimientos });

    tablas = (await admin<{ esquema: string; tabla: string; con_espacio: boolean }[]>`
      select n.nspname as esquema, c.relname as tabla,
             exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'espacio_id' and not a.attisdropped) as con_espacio
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where c.relkind = 'r' and n.nspname = any(${[...ESQUEMAS]}) order by 1, 2`).map((x) => ({ esquema: x.esquema, tabla: x.tabla, conEspacio: x.con_espacio }));
  }, 180_000);

  afterAll(async () => {
    await app?.end({ timeout: 2 });
    await admin?.end({ timeout: 2 });
  });

  describe('las migraciones', () => {
    it('se aplican todas desde cero, y la segunda vez no hacen nada', async () => {
      expect(aplicadas.length).toBeGreaterThanOrEqual(5);
      expect(aplicadas.every((m) => m.estado === 'aplicada')).toBe(true);
      const otraVez = await aplicarMigraciones(admin, leerMigraciones(join(raiz, 'supabase/migrations')));
      expect(otraVez.every((m) => m.estado === 'ya_estaba')).toBe(true);
    });

    it('la siembra carga la demo y se puede repetir sin duplicar nada', async () => {
      expect(siembra.join('\n')).toContain('lucia-m · lucia: Movimientos de la cartera.xlsx, nuevo (77 movimientos).');
      const antes = await cuenta(admin, 'silver.movimientos');
      const otraVez = await sembrarPlantilla(admin, raiz);
      expect(otraVez.join('\n')).toContain('lucia-m · lucia: Movimientos de la cartera.xlsx, duplicado.');
      expect(await cuenta(admin, 'silver.movimientos')).toBe(antes);
      expect(await cuenta(admin, 'sec.clientes', `espacio_id = '${A}'`)).toBe(5);
      expect(await cuenta(admin, 'ref.documentos', 'vigente')).toBe(16);
    });

    it('el rol de la web no puede saltarse las políticas, y no hay tabla suya sin política', async () => {
      const [rol] = await admin<{ rolsuper: boolean; rolbypassrls: boolean }[]>`select rolsuper, rolbypassrls from pg_roles where rolname = 'faro_app'`;
      expect(rol).toEqual({ rolsuper: false, rolbypassrls: false });
      const flojas = await admin<{ tabla: string; por: string }[]>`
        select n.nspname || '.' || c.relname as tabla,
               case when not c.relrowsecurity then 'sin RLS' else 'sin política' end as por
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where c.relkind = 'r' and n.nspname = any(${[...ESQUEMAS]})
           and (not c.relrowsecurity
                or (has_table_privilege('faro_app', c.oid, 'select, insert, update, delete') and not exists (select 1 from pg_policy p where p.polrelid = c.oid)))`;
      expect(flojas).toEqual([]);
      // Ni anon ni authenticated (la API pública de Supabase) llegan a ninguna tabla de Hedge.
      const abiertas = await admin<{ tabla: string }[]>`
        select n.nspname || '.' || c.relname as tabla from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where c.relkind = 'r' and n.nspname = any(${[...ESQUEMAS]})
           and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'))`;
      expect(abiertas).toEqual([]);
    });

    it('ninguna política pregunta fila a fila quién ve a quién: se calcula una vez por consulta', async () => {
      // `ve_a(dueno)` en una política se llama una vez por fila; con volumen se nota (pnpm base medir). Una migración que
      // cree un almacén nuevo llama al final a plataforma.politicas_de_una_vez().
      const filaAFila = await admin<{ politica: string }[]>`
        select schemaname || '.' || tablename || ' ' || policyname as politica from pg_policies
         where coalesce(qual, '') || ' ' || coalesce(with_check, '') ~ 'plataforma\\.(ve_a|es_mio)\\(|(?<!SELECT )plataforma\\.papel_actual\\(\\)'`;
      expect(filaAFila).toEqual([]);
      // Reescribir no cambia a quién se deja pasar, y repetirlo no hace nada.
      expect((await admin<{ n: number }[]>`select plataforma.politicas_de_una_vez() as n`)[0]!.n).toBe(0);
      const casos = await admin<{ antes: string; despues: string }[]>`
        select x as antes, plataforma.de_una_vez(x) as despues
          from unnest(array['plataforma.ve_a(dueno)', '(plataforma.papel_actual() = ''gestor''::text) AND plataforma.es_mio(dueno)',
                            '( SELECT plataforma.papel_actual() AS papel_actual) = ''gestor''::text']) x`;
      expect(casos.map((c) => c.despues)).toEqual([
        '((select plataforma.ve_todo()) or dueno in (select plataforma.visibles()))',
        "((select plataforma.papel_actual()) = 'gestor'::text) AND ((select plataforma.soy_sistema()) or dueno = (select plataforma.yo()))",
        "( SELECT plataforma.papel_actual() AS papel_actual) = 'gestor'::text",
      ]);
    });

    it('la puerta de la ingesta solo la abre el servicio', async () => {
      const funciones = await admin<{ f: string; app: boolean; servicio: boolean; anon: boolean }[]>`
        select p.oid::regprocedure::text as f, has_function_privilege('faro_app', p.oid, 'execute') as app,
               has_function_privilege('service_role', p.oid, 'execute') as servicio, has_function_privilege('anon', p.oid, 'execute') as anon
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'faro\\_%'`;
      expect(funciones.length).toBeGreaterThanOrEqual(9);
      for (const f of funciones) expect(f, f.f).toMatchObject({ app: false, servicio: true, anon: false });
      expect(await codigo(app`select public.faro_poner_persona('{}'::jsonb)`)).toBe(DENEGADO);
      expect(await codigo(app`select plataforma.crear_cajon('agent', 'trampa')`)).toBe(DENEGADO);
    });
  });

  describe('sin entrar a un espacio', () => {
    it('la web no ve ninguna fila de ningún cliente', async () => {
      // Lo único que se ve sin espacio es lo público (el catálogo, la referencia, la ley) y los contadores de gasto.
      const publicas = new Set(['ref.productos', 'ref.documentos', 'ref.tramos_ahorro', 'plataforma.consumo']);
      const vistas: Record<string, number> = {};
      for (const { esquema, tabla } of tablas) {
        const nombre = `${esquema}.${tabla}`;
        const puede = (await admin<{ puede: boolean }[]>`select has_table_privilege('faro_app', ${nombre}, 'select') as puede`)[0]!.puede;
        if (!puede) {
          expect(await codigo(app.unsafe(`select 1 from ${nombre} limit 1`)), nombre).toBe(DENEGADO);
          continue;
        }
        const n = await cuenta(app, nombre);
        if (n > 0) vistas[nombre] = n;
      }
      expect(Object.keys(vistas).filter((t) => !publicas.has(t))).toEqual([]);
      expect(vistas['ref.productos']).toBe(8);
      expect(await cuenta(app, 'ref.productos', 'espacio_id is not null')).toBe(0);
      expect(await cuenta(app, 'ref.documentos', 'espacio_id is not null')).toBe(0);
      // Y de verdad hay datos que no está viendo.
      expect(await cuenta(admin, 'silver.movimientos')).toBeGreaterThan(100);
    });

    it('entrar solo vale para su transacción: al acabar, la misma conexión vuelve a no ver nada', async () => {
      const una = conectar(app.options.database ? `${BASE_LOCAL.replace(/\/[^/]*$/, '')}/${app.options.database}` : BASE_LOCAL, { max: 1, como: 'faro_app' });
      try {
        expect(await una.begin(async (t) => {
          await t`select plataforma.entrar(${A}, 'lucia-m')`;
          return cuenta(t, 'silver.movimientos');
        })).toBe(77);
        expect(await cuenta(una, 'silver.movimientos')).toBe(0);
        // Fuera de una transacción, entrar no deja nada puesto.
        await una`select plataforma.entrar(${A}, 'lucia-m')`;
        expect(await cuenta(una, 'silver.movimientos')).toBe(0);
      } finally {
        await una.end({ timeout: 2 });
      }
    });

    it('no se entra a un espacio que no existe, ni como alguien que no está en él', async () => {
      expect(await codigo(como('00000000-0000-0000-0000-000000000000', 'lucia-m', async () => 1))).toBe(DENEGADO);
      expect(await codigo(como(B, 'pablo-r', async () => 1))).toBe(DENEGADO);
      expect(await codigo(como('00000000-0000-0000-0000-000000000000', null, async () => 1))).toBe(DENEGADO);
    });

    it('el papel lo dice el espacio, no quien llama', async () => {
      expect(await como(A, 'marta-r', async (t) => (await t<{ p: string }[]>`select plataforma.papel_actual() as p`)[0]!.p)).toBe('gestor');
      expect(await como(B, 'lucia-m', async (t) => (await t<{ p: string }[]>`select plataforma.papel_actual() as p`)[0]!.p)).toBe('cliente');
      // Un papel que no existe no ve nada.
      const n = await app.begin(async (t) => {
        await t`select set_config('faro.espacio', ${A}, true), set_config('faro.persona', 'lucia-m', true), set_config('faro.papel', 'director', true)`;
        return (await cuenta(t, 'sec.clientes')) + (await cuenta(t, 'silver.movimientos')) + (await cuenta(t, 'agent.objetivos'));
      });
      expect(n).toBe(0);
    });
  });

  describe('entre dos espacios', () => {
    it('la misma clave en dos espacios son dos personas con datos distintos', async () => {
      const enA = await como(A, 'lucia-m', async (t) => ({ movs: await cuenta(t, 'silver.movimientos'), perfil: (await t<{ p: string }[]>`select perfil_riesgo as p from sec.clientes`)[0]!.p }));
      const enB = await como(B, 'lucia-m', async (t) => ({ movs: await cuenta(t, 'silver.movimientos'), perfil: (await t<{ p: string }[]>`select perfil_riesgo as p from sec.clientes`)[0]!.p }));
      expect(enA).toEqual({ movs: 77, perfil: 'moderado' });
      expect(enB).toEqual({ movs: 11, perfil: 'dinamico' });
    });

    it('nadie, con ningún papel, ve una fila de otro espacio en ninguna tabla', async () => {
      const quienes: [string, string | null][] = [[A, 'lucia-m'], [A, 'marta-r'], [A, 'ines-c'], [A, null], [B, 'lucia-m'], [B, 'nuria-g'], [B, null]];
      for (const [espacio, persona] of quienes) {
        const ajenas = await como(espacio, persona, async (t) => {
          const out: string[] = [];
          for (const { esquema, tabla, conEspacio } of tablas) {
            if (!conEspacio) continue;
            const nombre = `${esquema}.${tabla}`;
            const puede = (await t<{ puede: boolean }[]>`select has_table_privilege(${nombre}, 'select') as puede`)[0]!.puede;
            if (puede && (await cuenta(t, nombre, `espacio_id is not null and espacio_id <> '${espacio}'`)) > 0) out.push(nombre);
          }
          return out;
        });
        expect(ajenas, `${persona ?? 'sistema'} en ${espacio === A ? 'A' : 'B'}`).toEqual([]);
      }
    });

    it('los ficheros de un espacio (sus filas y sus páginas) no se ven desde otro', async () => {
      const enB = await como(B, null, async (t) => ({
        ficheros: (await t<{ nombre: string }[]>`select nombre from bronze.ficheros order by 1`).map((f) => f.nombre),
        paginas: await cuenta(t, 'bronze.paginas_pdf'), filas: await cuenta(t, 'bronze.filas_excel'), derivados: await cuenta(t, 'silver.derivados'),
        documentos: (await t<{ nombre: string }[]>`select nombre from ref.documentos where espacio_id is not null`).length,
      }));
      expect(enB.ficheros).toEqual(['Movimientos Pablo R.xlsx']);
      expect(enB).toMatchObject({ paginas: 0, derivados: 0, documentos: 0 });
      expect(enB.filas).toBeGreaterThan(0);
      const enA = await como(A, null, async (t) => ({ ficheros: await cuenta(t, 'bronze.ficheros'), paginas: await cuenta(t, 'bronze.paginas_pdf'), documentos: await cuenta(t, 'ref.documentos', 'espacio_id is not null') }));
      expect(enA).toEqual({ ficheros: 12, paginas: 93, documentos: 7 });
    });

    it('desde un espacio no se escribe en otro, ni se cambia ni se borra lo de otro', async () => {
      const hilo = { id: 'hilo-1', cliente: 'lucia-m', cartera: 'lucia', tipo: 'consulta', estado: 'nuevo', mensajes: [], historial: [] };
      expect(await codigo(como(B, 'lucia-m', (t) => t`insert into agent.hilos (espacio_id, clave, doc) values (${A}, 'hilo-1', ${t.json(hilo)})`))).toBe(DENEGADO);
      await como(A, 'lucia-m', (t) => t`insert into agent.hilos (espacio_id, clave, doc) values (${A}, 'hilo-1', ${t.json(hilo)})`);
      // La misma clave en el otro espacio es otro hilo.
      await como(B, 'lucia-m', (t) => t`insert into agent.hilos (espacio_id, clave, doc) values (${B}, 'hilo-1', ${t.json({ ...hilo, estado: 'visto' })})`);
      const tocadas = await como(B, 'nuria-g', async (t) => ({
        cambiadas: (await t`update agent.hilos set doc = doc || '{"estado":"respondido"}' where espacio_id = ${A}`).count,
        borradas: (await t`delete from agent.hilos where espacio_id = ${A}`).count,
        movida: await codigo(t.savepoint((s) => s`update agent.hilos set espacio_id = ${A} where clave = 'hilo-1'`)),
      }));
      expect(tocadas).toEqual({ cambiadas: 0, borradas: 0, movida: DENEGADO });
      expect((await admin<{ estado: string }[]>`select estado from agent.hilos where espacio_id = ${A}`).map((h) => h.estado)).toEqual(['nuevo']);
    });

    it('un trabajo se encola en el espacio propio y no se ven los de otro', async () => {
      await como(A, 'marta-r', (t) => t`insert into plataforma.trabajos (espacio_id, tipo) values (${A}, 'lunes')`);
      expect(await codigo(como(B, 'nuria-g', (t) => t`insert into plataforma.trabajos (espacio_id, tipo) values (${A}, 'lunes')`))).toBe(DENEGADO);
      expect(await codigo(como(A, 'marta-r', (t) => t`insert into plataforma.trabajos (espacio_id, tipo, estado) values (${A}, 'lunes', 'hecho')`))).toBe(DENEGADO);
      expect(await como(B, 'nuria-g', (t) => cuenta(t, 'plataforma.trabajos'))).toBe(0);
      expect(await codigo(como(A, 'marta-r', (t) => t`select public.faro_tomar_trabajo('yo')`))).toBe(DENEGADO);
      // Lo toma el servicio, y una sola vez.
      const tomar = () => admin.begin(async (t) => {
        await t`set local role service_role`;
        return (await t<{ id: string | null }[]>`select (public.faro_tomar_trabajo('trabajador-1')).id as id`)[0]!.id;
      });
      expect(await tomar()).toBeTruthy();
      expect(await tomar()).toBeNull();
    });
  });

  describe('dentro de un espacio, cada persona ve lo suyo', () => {
    it('un cliente ve su ficha, sus carteras y sus movimientos, y no los de otro cliente', async () => {
      const v = await como(A, 'lucia-m', async (t) => ({
        clientes: (await t<{ alias: string }[]>`select alias from sec.clientes`).map((c) => c.alias),
        carteras: (await t<{ clave: string }[]>`select clave from sec.carteras`).map((c) => c.clave),
        movimientos: await cuenta(t, 'silver.movimientos'),
        ficheros: (await t<{ nombre: string }[]>`select nombre from bronze.espacio_ficheros where dueno is not null`).map((f) => f.nombre),
        personas: (await t<{ clave: string }[]>`select clave from sec.personas order by 1`).map((p) => p.clave),
        instantaneas: await cuenta(t, 'gold.instantaneas'),
        compromisos: await cuenta(t, 'agent.compromisos'), actas: await cuenta(t, 'agent.actas'),
      }));
      expect(v).toEqual({
        clientes: ['lucia-m'], carteras: ['lucia'], movimientos: 77, ficheros: ['Movimientos de la cartera.xlsx'],
        // A sí misma y a quien no es cliente (su gestora, cumplimiento): nunca a otro cliente.
        personas: ['ines-c', 'lucia-m', 'marta-r'], instantaneas: 3, compromisos: 1, actas: 1,
      });
    });

    it('la gestora ve a sus clientes; no a quien invierte por su cuenta ni lo que un cliente tiene en otra entidad', async () => {
      const v = await como(A, 'marta-r', async (t) => ({
        clientes: (await t<{ alias: string }[]>`select alias from sec.clientes order by 1`).map((c) => c.alias),
        carteras: (await t<{ clave: string }[]>`select clave from sec.carteras order by 1`).map((c) => c.clave),
        extractos: await cuenta(t, 'silver.extractos'),
        movimientos: await cuenta(t, 'silver.movimientos'),
        ficheros: (await t<{ nombre: string }[]>`select nombre from bronze.espacio_ficheros where dueno is not null`).map((f) => f.nombre).sort(),
        filasDeBrisa: await cuenta(t, 'bronze.filas_excel f join bronze.ficheros x on x.id = f.fichero_id', `x.nombre like 'Neobanco Brisa%'`),
        valoraciones: await cuenta(t, 'silver.valoraciones'),
        compromisos: await cuenta(t, 'agent.compromisos'), notas: await cuenta(t, 'agent.notas'),
      }));
      expect(v).toEqual({
        clientes: ['carmen-v', 'cliente-b', 'lucia-m', 'pablo-r'],
        carteras: ['b-asesorada', 'b-discrecional', 'b-no-asesorada', 'carmen', 'lucia', 'pablo'],
        extractos: 3, movimientos: 77 + 11 + 7,
        ficheros: ['Informe de la cartera.pdf', 'Movimientos Carmen V.xlsx', 'Movimientos Pablo R.xlsx', 'Movimientos de la cartera.xlsx'],
        filasDeBrisa: 0, valoraciones: 3, compromisos: 3, notas: 3,
      });
      // Carmen sí ve lo que tiene en la otra entidad: es suyo.
      expect(await como(A, 'carmen-v', async (t) => (await t<{ clave: string }[]>`select clave from sec.carteras order by 1`).map((c) => c.clave))).toEqual(['carmen', 'carmen-brisa']);
      // Cumplimiento revisa a Hedge, no las carteras de otra entidad.
      expect(await como(A, 'ines-c', (t) => cuenta(t, 'sec.carteras', 'externa'))).toBe(0);
    });

    it('los objetivos y los vigías son del cliente: ni su gestora ni cumplimiento los leen', async () => {
      const de = (persona: string | null) => como(A, persona, async (t) => [await cuenta(t, 'agent.objetivos'), await cuenta(t, 'agent.vigias')]);
      expect(await de('lucia-m')).toEqual([3, 2]);
      expect(await de('diego-s')).toEqual([1, 0]);
      expect(await de('marta-r')).toEqual([0, 0]);
      expect(await de('ines-c')).toEqual([0, 0]);
      expect(await de('pablo-r')).toEqual([0, 0]);
      // La gestora tampoco puede apuntarle uno a su cliente, ni un cliente a otro.
      const objetivo = { id: 'obj-9', cliente: 'lucia-m', tipo: 'meta', titulo: 'Otro', importe: '1.00' };
      expect(await codigo(como(A, 'marta-r', (t) => t`insert into agent.objetivos (espacio_id, clave, doc) values (${A}, 'obj-9', ${t.json(objetivo)})`))).toBe(DENEGADO);
      expect(await codigo(como(A, 'pablo-r', (t) => t`insert into agent.objetivos (espacio_id, clave, doc) values (${A}, 'obj-9', ${t.json(objetivo)})`))).toBe(DENEGADO);
      await como(A, 'lucia-m', (t) => t`insert into agent.objetivos (espacio_id, clave, doc) values (${A}, 'obj-9', ${t.json(objetivo)})`);
      expect(await de('lucia-m')).toEqual([4, 2]);
      await como(A, 'lucia-m', (t) => t`delete from agent.objetivos where clave = 'obj-9'`);
    });

    it('las notas de la gestora solo las lee ella; lo que prometió lo ven los dos, y solo ella lo apunta', async () => {
      expect(await como(A, 'lucia-m', (t) => cuenta(t, 'agent.notas'))).toBe(0);
      expect(await como(A, 'ines-c', (t) => cuenta(t, 'agent.notas'))).toBe(0);
      const compromiso = { id: 'comp-9', cliente: 'lucia-m', gestor: 'marta-r', texto: 'Llamarte', vence: '2027-01-10', comprobar: 'manual' };
      expect(await codigo(como(A, 'lucia-m', (t) => t`insert into agent.compromisos (espacio_id, clave, doc) values (${A}, 'comp-9', ${t.json(compromiso)})`))).toBe(DENEGADO);
      // Ni a un cliente que no es suyo.
      expect(await codigo(como(A, 'marta-r', (t) => t`insert into agent.compromisos (espacio_id, clave, doc) values (${A}, 'comp-8', ${t.json({ ...compromiso, cliente: 'diego-s' })})`))).toBe(DENEGADO);
      await como(A, 'marta-r', (t) => t`insert into agent.compromisos (espacio_id, clave, doc) values (${A}, 'comp-9', ${t.json(compromiso)})`);
      expect(await como(A, 'lucia-m', (t) => cuenta(t, 'agent.compromisos'))).toBe(2);
      await como(A, 'marta-r', (t) => t`delete from agent.compromisos where clave = 'comp-9'`);
    });

    it('una conversación es de quien la tiene: ni su gestora ni cumplimiento la leen', async () => {
      await como(A, 'lucia-m', (t) => t`insert into agent.conversaciones (espacio_id, clave, doc) values (${A}, 'sesion-lucia', ${t.json({ conv: { mensajes: ['hola'] } })})`);
      expect(await como(A, 'lucia-m', async (t) => (await t<{ dueno: string }[]>`select dueno from agent.conversaciones`).map((c) => c.dueno))).toEqual(['lucia-m']);
      for (const otro of ['marta-r', 'ines-c', 'pablo-r']) expect(await como(A, otro, (t) => cuenta(t, 'agent.conversaciones')), otro).toBe(0);
      // No se puede crear a nombre de otro.
      expect(await codigo(como(A, 'pablo-r', (t) => t`insert into agent.conversaciones (espacio_id, clave, dueno, doc) values (${A}, 'trampa', 'lucia-m', '{}')`))).toBe(DENEGADO);
    });

    it('los interruptores los pone la gestora, de sus clientes; el cliente los lee y no los cambia', async () => {
      await como(A, 'marta-r', (t) => t`insert into sec.controles (espacio_id, clave, doc) values (${A}, 'lucia-m', '{"proponer": false}'), (${A}, '*', '{"pausado": false}')`);
      expect(await como(A, 'lucia-m', async (t) => (await t<{ clave: string }[]>`select clave from sec.controles order by 1`).map((c) => c.clave))).toEqual(['*', 'lucia-m']);
      expect(await como(A, 'pablo-r', async (t) => (await t<{ clave: string }[]>`select clave from sec.controles order by 1`).map((c) => c.clave))).toEqual(['*']);
      expect((await como(A, 'lucia-m', (t) => t`update sec.controles set doc = '{"proponer": true}'`)).count).toBe(0);
      expect(await codigo(como(A, 'marta-r', (t) => t`insert into sec.controles (espacio_id, clave, doc) values (${A}, 'diego-s', '{"pausado": true}')`))).toBe(DENEGADO);
    });

    it('lo que alguien sube es solo suyo', async () => {
      await como(A, 'lucia-m', (t) => t`insert into agent.fondos_subidos (espacio_id, clave, doc) values (${A}, 'lucia-m/abc', ${t.json({ id: 'abc', dueno: 'lucia-m', fichero: 'subido-abc.pdf' })})`);
      expect(await como(A, 'lucia-m', (t) => cuenta(t, 'agent.fondos_subidos'))).toBe(1);
      expect(await como(A, 'marta-r', (t) => cuenta(t, 'agent.fondos_subidos'))).toBe(0);
      expect(await codigo(como(A, 'marta-r', (t) => t`insert into agent.fondos_subidos (espacio_id, clave, doc) values (${A}, 'lucia-m/zzz', ${t.json({ id: 'zzz', dueno: 'lucia-m' })})`))).toBe(DENEGADO);
    });
  });

  describe('el registro de cumplimiento', () => {
    /** Añade un apunte encadenado, como lo hará el diario en Postgres: la cola, bajo cerrojo, y después la línea. */
    const apuntar = (persona: string, texto: string) => como(A, persona, async (t) => {
      const [cola] = await t<{ ultima: { huella: string } | null; cuantas: string }[]>`select ultima, cuantas from plataforma.diario_cola('agent', 'cumplimiento')`;
      const n = Number(cola!.cuantas) + 1;
      const anterior = cola!.ultima?.huella ?? '0'.repeat(64);
      const apunte = { tipo: 'respuesta', n, cuando: '2026-12-14T10:00:00Z', quien: { cliente: persona }, texto, anterior, huella: sha(`${anterior}|${n}|${texto}`) };
      await t`insert into agent.cumplimiento (espacio_id, apunte) values (${A}, ${t.json(apunte)})`;
      return n;
    });

    it('cualquiera del espacio añade; solo cumplimiento lo lee', async () => {
      expect(await apuntar('lucia-m', 'Tu cartera vale…')).toBe(1);
      expect(await apuntar('marta-r', 'Lucía M. tiene…')).toBe(2);
      expect(await como(A, 'lucia-m', (t) => cuenta(t, 'agent.cumplimiento'))).toBe(0);
      expect(await como(A, 'marta-r', (t) => cuenta(t, 'agent.cumplimiento'))).toBe(0);
      expect(await como(A, 'ines-c', (t) => cuenta(t, 'agent.cumplimiento'))).toBe(2);
      expect(await como(B, 'nuria-g', async (t) => Number((await t<{ cuantas: string }[]>`select cuantas from plataforma.diario_cola('agent', 'cumplimiento')`)[0]!.cuantas))).toBe(0);
    });

    it('nadie lo cambia ni lo borra, ni cumplimiento', async () => {
      for (const persona of ['ines-c', 'marta-r', null]) {
        expect(await codigo(como(A, persona, (t) => t`update agent.cumplimiento set apunte = '{}'`)), String(persona)).toBe(DENEGADO);
        expect(await codigo(como(A, persona, (t) => t`delete from agent.cumplimiento`)), String(persona)).toBe(DENEGADO);
        expect(await codigo(como(A, persona, (t) => t`truncate agent.cumplimiento`)), String(persona)).toBe(DENEGADO);
      }
    });

    it('muchos a la vez: la cadena no se bifurca', async () => {
      await Promise.all(Array.from({ length: 12 }, (_, i) => apuntar(i % 2 ? 'lucia-m' : 'pablo-r', `respuesta ${i}`)));
      const cadena = await admin<{ n: number; anterior: string; huella: string }[]>`
        select (apunte->>'n')::int as n, apunte->>'anterior' as anterior, apunte->>'huella' as huella from agent.cumplimiento where espacio_id = ${A} order by n`;
      expect(cadena.map((a) => a.n)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
      for (let i = 1; i < cadena.length; i++) expect(cadena[i]!.anterior, `apunte ${i + 1}`).toBe(cadena[i - 1]!.huella);
      // Y aunque alguien se saltara el cerrojo, dos apuntes no ocupan el mismo sitio.
      expect(await codigo(como(A, 'lucia-m', (t) => t`insert into agent.cumplimiento (espacio_id, apunte) values (${A}, ${t.json({ tipo: 'respuesta', n: 3, huella: 'x' })})`))).toBe('23505');
    });
  });

  describe('lo público y lo compartido', () => {
    it('el catálogo y la referencia públicos se leen y no se cambian', async () => {
      expect(await como(B, 'lucia-m', (t) => cuenta(t, 'ref.documentos', `nombre = 'ipc' and vigente`))).toBe(1);
      expect(await codigo(como(B, 'nuria-g', (t) => t`update ref.documentos set datos = '{}' where nombre = 'ipc'`))).toBe(DENEGADO);
      expect(await codigo(como(B, 'nuria-g', (t) => t`insert into ref.productos (isin, nombre, tipo, cotiza, clase) values ('ES0000000010', 'x', 'fondo', false, 'renta_variable')`))).toBe(DENEGADO);
      expect(await codigo(como(B, 'nuria-g', (t) => t`delete from ref.productos`))).toBe(DENEGADO);
    });

    it('un producto que solo conoce un espacio no aparece en el catálogo de otro', async () => {
      const deEspacio = (e: string) => como(e, null, async (t) => (await t<{ isin: string }[]>`select isin from ref.productos where espacio_id is not null order by 1`).map((p) => p.isin));
      const enA = await deEspacio(A);
      const enB = await deEspacio(B);
      expect(enA.length).toBe(3); // los tres de Pablo R. que no están en el catálogo
      expect(enB).toEqual(enA); // el mismo extracto, cargado en B: sus productos, apuntados otra vez para B
      expect(await cuenta(admin, 'ref.productos', 'espacio_id is not null')).toBe(6);
    });

    it('lo aprendido al leer ficheros se queda en su espacio', async () => {
      await como(A, 'marta-r', (t) => t`insert into ref.formatos (espacio_id, clave, doc) values (${A}, 'huella-1', '{"origen": "modelo"}')`);
      expect(await como(B, 'nuria-g', (t) => cuenta(t, 'ref.formatos'))).toBe(0);
      expect(await codigo(como(A, 'lucia-m', (t) => t`insert into ref.formatos (espacio_id, clave, doc) values (${A}, 'huella-2', '{}')`))).toBe(DENEGADO);
    });

    it('un enlace compartido se abre con su secreto entero, sin sesión; sin él, nada', async () => {
      const secreto = 'Ab3_-xYz0123456789abcd';
      await como(A, 'lucia-m', (t) => t`insert into agent.compartidas (espacio_id, clave, doc) values (${A}, ${secreto}, ${t.json({ id: secreto, cliente: 'lucia-m', pregunta: '¿Cuánto tengo?' })})`);
      const abrir = async (id: string) => (await app<{ espacio_id: string | null; doc: { pregunta: string } | null }[]>`select * from plataforma.abrir_compartida(${id})`)[0];
      expect(await abrir(secreto)).toMatchObject({ espacio_id: A, doc: { pregunta: '¿Cuánto tengo?' } });
      expect((await abrir(secreto.slice(0, 21)))?.doc ?? null).toBeNull();
      expect((await abrir('%'))?.doc ?? null).toBeNull();
      // Sin el secreto, ni su gestora la lista.
      expect(await como(A, 'marta-r', (t) => cuenta(t, 'agent.compartidas'))).toBe(0);
    });

    it('un token del MCP dice quién es; revocado o caducado, nadie', async () => {
      const token = sha('token-de-lucia');
      await admin`insert into plataforma.accesos (espacio_id, persona, token_sha256) values (${A}, 'lucia-m', ${token})`;
      const resolver = async (h: string) => (await app<{ espacio_id: string | null; persona: string | null }[]>`select * from plataforma.resolver_acceso(${h})`)[0]!;
      expect(await resolver(token)).toEqual({ espacio_id: A, persona: 'lucia-m' });
      expect(await resolver(sha('otro'))).toEqual({ espacio_id: null, persona: null });
      expect(await codigo(app`select * from plataforma.accesos`)).toBe(DENEGADO);
      await admin`update plataforma.accesos set revocado_en = now() where token_sha256 = ${token}`;
      expect(await resolver(token)).toEqual({ espacio_id: null, persona: null });
    });
  });

  describe('los datos, de la base al motor', () => {
    const leerMovimientos = (t: T, cartera: string) => t<Movimiento[]>`
      select m.fila, m.fecha::text as fecha, m.tipo, m.isin, m.producto, m.participaciones::text as participaciones, m.precio::text as precio,
             m.importe::text as importe, m.comision::text as comision, m.retencion::text as retencion
        from silver.movimientos m join silver.extractos e on e.id = m.extracto_id join sec.carteras k on k.id = e.cartera_id
       where k.clave = ${cartera} and e.vigente order by m.fila`;

    it('la cartera de Lucía, leída de la base por ella misma, da las cifras de referencia', async () => {
      const { movs, productos } = await como(A, 'lucia-m', async (t) => ({
        movs: [...await leerMovimientos(t, 'lucia')],
        productos: Object.fromEntries((await t<{ isin: string; nombre: string; tipo: 'fondo'; cotiza: boolean; clase: 'renta_fija' }[]>`select isin, nombre, tipo, cotiza, clase from ref.productos`).map(({ isin, ...p }) => [isin, p])),
      }));
      expect(movs).toHaveLength(77);
      const v = valorar(procesarMovimientos(movs, productos), productos);
      expect(r2(v.total).toFixed(2)).toBe('28910.04');
      expect(r2(v.aportadoNeto).toFixed(2)).toBe('24200.00');
      expect(r2(v.efectivo).toFixed(2)).toBe('927.00');
    });

    it('cada movimiento de cada cartera está en la base tal como lo lee la puerta local', async () => {
      const datos = await DatosLocales.crear(raiz);
      for (const cartera of ['lucia', 'pablo', 'diego', 'carmen', 'carmen-brisa']) {
        const enBase = await como(A, null, async (t) => [...await leerMovimientos(t, cartera)]);
        const locales = (await datos.movimientos(cartera))!.movimientos;
        expect(enBase.length, cartera).toBe(locales.length);
        const num = (x: string | null) => (x === null ? null : D(x).toString());
        const plano = (m: Movimiento) => ({ ...m, participaciones: num(m.participaciones), precio: num(m.precio), importe: num(m.importe), comision: num(m.comision), retencion: num(m.retencion) });
        expect(enBase.map(plano), cartera).toEqual(locales.map(plano));
      }
    });

    it('la valoración del informe del banco está por cartera, con su página, y cuadra con el total', async () => {
      const v = await como(A, 'cliente-b', (t) => t<{ clave: string; valor: string; pagina: number; posiciones: number }[]>`
        select k.clave, v.valor::text as valor, v.pagina, jsonb_array_length(d.datos->'posiciones') as posiciones
          from silver.valoraciones v join sec.carteras k on k.id = v.cartera_id
          join silver.derivados d on d.cartera_id = k.id and d.clase = 'valoracion' order by 1`);
      expect(v.map((x) => [x.clave, x.valor])).toEqual([['b-asesorada', '1469797.46'], ['b-discrecional', '547236.21'], ['b-no-asesorada', '43225.26']]);
      expect(v.reduce((s, x) => s.plus(x.valor), D(0)).toFixed(2)).toBe('2060258.93');
      expect(v.reduce((s, x) => s + x.posiciones, 0)).toBe(21);
      expect(await como(A, 'cliente-b', (t) => cuenta(t, 'silver.derivados', `clase = 'secciones'`))).toBe(1);
      // Otro cliente no ve ni el informe ni lo que se sacó de él.
      expect(await como(A, 'lucia-m', async (t) => (await cuenta(t, 'silver.derivados')) + (await cuenta(t, 'silver.valoraciones')) + (await cuenta(t, 'bronze.paginas_pdf', `fichero_id in (select fichero_id from bronze.espacio_ficheros where dueno is not null)`)))).toBe(0);
      // Los informes de estrategia de la entidad sí los lee cualquier persona del espacio.
      expect(await como(A, 'lucia-m', (t) => cuenta(t, 'bronze.paginas_pdf'))).toBe(32);
    });

    it('un extracto nuevo no pisa el anterior: pasa a ser el vigente', async () => {
      const diego = await extracto('datos/ejemplos/Movimientos Diego S.csv', 'lucia-m');
      const carga = { espacio: B, fichero: { ...diego.fichero, dueno: 'lucia-m' }, cartera: 'lucia', productos: diego.productos, filas: diego.filas, movimientos: diego.movimientos };
      expect(await servicio<{ estado: string }>('faro_importar_extracto', carga)).toMatchObject({ estado: 'actualizado', movimientos: 9 });
      expect(await servicio<{ estado: string }>('faro_importar_extracto', carga)).toMatchObject({ estado: 'duplicado' });
      const v = await como(B, 'lucia-m', async (t) => ({
        extractos: await cuenta(t, 'silver.extractos'), vigentes: await cuenta(t, 'silver.extractos', 'vigente'),
        todos: await cuenta(t, 'silver.movimientos'), delVigente: (await leerMovimientos(t, 'lucia')).length,
      }));
      expect(v).toEqual({ extractos: 2, vigentes: 1, todos: 11 + 9, delVigente: 9 });
    });

    it('la carga de `pnpm importar` (cliente y cartera en el propio fichero) sigue entrando por la misma puerta', async () => {
      const C = (await admin<{ id: string }[]>`insert into plataforma.espacios (clase, nombre) values ('entidad', 'Banco de prueba') returning id`)[0]!.id;
      const lucia = await extracto('datos/lucia/Movimientos de la cartera.xlsx', 'lucia-m');
      const r = await servicio<{ estado: string; movimientos: number }>('faro_importar_extracto', { espacio: C, ...lucia });
      expect(r).toMatchObject({ estado: 'nuevo', movimientos: 77 });
      const v = await como(C, null, async (t) => ({
        clientes: (await t<{ alias: string; perfil_riesgo: string }[]>`select alias, perfil_riesgo from sec.clientes`).map((c) => `${c.alias}:${c.perfil_riesgo}`),
        personas: (await t<{ rol: string }[]>`select rol from sec.personas`).map((p) => p.rol), carteras: await cuenta(t, 'sec.carteras'), instantaneas: await cuenta(t, 'gold.instantaneas'),
      }));
      expect(v).toEqual({ clientes: [`${lucia.cliente.alias}:moderado`], personas: ['cliente'], carteras: 1, instantaneas: 3 });
      await admin`delete from plataforma.espacios where id = ${C}`;
    });
  });

  describe('caducar un espacio', () => {
    it('borra todo lo suyo, los ficheros que ya nadie conoce, y nada de los demás', async () => {
      const antes = { movimientosA: await cuenta(admin, 'silver.movimientos', `espacio_id = '${A}'`), movimientosB: await cuenta(admin, 'silver.movimientos', `espacio_id = '${B}'`), ficheros: await cuenta(admin, 'bronze.ficheros') };
      // Un espacio de visitante, ya caducado: con un fichero que también tiene B y otro que solo tiene él.
      const V = (await admin<{ id: string }[]>`insert into plataforma.espacios (clase, nombre, plantilla_id, caduca_en) values ('demo', 'Visitante', ${A}, now() - interval '1 hour') returning id`)[0]!.id;
      await servicio('faro_poner_persona', { espacio: V, alias: 'visita', rol: 'cliente', nombre: 'Visita', iniciales: 'V', detalle: '' });
      await servicio('faro_poner_cliente', { espacio: V, alias: 'visita', perfil: 'moderado', carteras: [{ clave: 'una', nombre: 'Una', servicio: 'no_asesorada' }, { clave: 'otra', nombre: 'Otra', servicio: 'no_asesorada' }] });
      const pablo = await extracto('datos/ejemplos/Movimientos Pablo R.xlsx', 'visita');
      await servicio('faro_importar_extracto', { espacio: V, fichero: { ...pablo.fichero, dueno: 'visita' }, cartera: 'una', productos: pablo.productos, filas: pablo.filas, movimientos: pablo.movimientos });
      const soloSuyo = { ...pablo.fichero, nombre: 'solo-suyo.xlsx', sha256: sha('solo suyo'), ruta_storage: 'abc/solo-suyo', dueno: 'visita' };
      await servicio('faro_importar_extracto', { espacio: V, fichero: soloSuyo, cartera: 'otra', productos: pablo.productos, filas: pablo.filas, movimientos: pablo.movimientos });
      // Y lo que dejó al usarlo (un espacio caducado ya no deja entrar: se pone desde fuera).
      await admin`insert into agent.conversaciones (espacio_id, clave, dueno, doc) values (${V}, 's', 'visita', '{}')`;
      await admin`insert into agent.cumplimiento (espacio_id, apunte) values (${V}, '{"n": 1, "tipo": "respuesta"}')`;
      await admin`insert into agent.objetivos (espacio_id, clave, doc) values (${V}, 'obj-1', '{"cliente": "visita"}')`;
      // Un espacio caducado ya no deja entrar.
      expect(await codigo(como(V, 'visita', async () => 1))).toBe(DENEGADO);
      expect(await cuenta(admin, 'bronze.ficheros')).toBe(antes.ficheros + 1);

      expect(await codigo(como(A, 'marta-r', (t) => t`select public.faro_caducar_espacios()`))).toBe(DENEGADO);
      const r = await servicio<{ espacios: number; rutas: string[] }>('faro_caducar_espacios', {});
      expect(r).toEqual({ espacios: 1, rutas: ['abc/solo-suyo'], huellas: [sha('solo suyo')] });

      const restos: string[] = [];
      for (const { esquema, tabla, conEspacio } of tablas) if (conEspacio && (await cuenta(admin, `${esquema}.${tabla}`, `espacio_id = '${V}'`)) > 0) restos.push(`${esquema}.${tabla}`);
      expect(restos).toEqual([]);
      expect({ movimientosA: await cuenta(admin, 'silver.movimientos', `espacio_id = '${A}'`), movimientosB: await cuenta(admin, 'silver.movimientos', `espacio_id = '${B}'`), ficheros: await cuenta(admin, 'bronze.ficheros') }).toEqual(antes);
      // La plantilla y las entidades no caducan nunca, aunque alguien les pusiera fecha.
      expect((await servicio<{ espacios: number }>('faro_caducar_espacios', { ahora: '2100-01-01T00:00:00Z' })).espacios).toBe(0);
    });
  });

  // Después de «caducar»: ese test comprueba que en el año 2100 no queda ningún espacio de visitante por borrar.
  describe('un espacio por visitante', () => {
    /** Lo que un espacio nuevo hereda de su plantilla, contado en cada tabla. */
    const COPIADO = ['sec.clientes', 'sec.carteras', 'sec.personas', 'sec.controles', 'silver.extractos', 'silver.movimientos', 'silver.valoraciones', 'silver.derivados',
      'gold.instantaneas', 'bronze.espacio_ficheros', 'ref.productos', 'ref.documentos', 'ref.comites', 'agent.hilos', 'agent.objetivos', 'agent.vigias', 'agent.compromisos',
      'agent.notas', 'agent.actas', 'ref.formatos'];
    const contar = async (espacio: string) => Object.fromEntries(await Promise.all(COPIADO.map(async (t) => [t, await cuenta(admin, t, `espacio_id = '${espacio}'`)] as const)));
    const abrir = async (horas = 48, maximo = 300) => (await app<{ espacio: string; hasta: Date }[]>`select * from plataforma.abrir_espacio_de_visitante(${horas}::int, ${maximo}::int)`)[0]!;
    let V1: string;
    let V2: string;

    it('la web abre uno: una copia de la plantilla, con otros ids y las mismas claves', async () => {
      const antes = await contar(A);
      const r = await abrir();
      V1 = r.espacio;
      expect(Math.round((r.hasta.getTime() - Date.now()) / 3_600_000)).toBe(48);
      expect(await contar(V1)).toEqual(antes);
      expect(antes['silver.movimientos']).toBeGreaterThanOrEqual(77);
      expect(antes['sec.personas']).toBeGreaterThanOrEqual(5);
      // Mismas claves, otros ids: nada del visitante apunta a la plantilla.
      const claves = async (e: string) => (await admin<{ k: string }[]>`select c.alias || '/' || k.clave as k from sec.carteras k join sec.clientes c on c.id = k.cliente_id where k.espacio_id = ${e} order by 1`).map((x) => x.k);
      expect(await claves(V1)).toEqual(await claves(A));
      expect(await cuenta(admin, 'sec.carteras k', `k.espacio_id = '${V1}' and k.id in (select id from sec.carteras where espacio_id = '${A}')`)).toBe(0);
      expect(await cuenta(admin, 'silver.movimientos m', `m.espacio_id = '${V1}' and not exists (select 1 from sec.carteras k where k.id = m.cartera_id and k.espacio_id = '${V1}')`)).toBe(0);
      expect(await cuenta(admin, 'silver.movimientos m', `m.espacio_id = '${V1}' and not exists (select 1 from silver.extractos x where x.id = m.extracto_id and x.espacio_id = '${V1}')`)).toBe(0);
      expect(await cuenta(admin, 'ref.cartera_modelo m', `m.comite_id in (select id from ref.comites where espacio_id = '${V1}')`))
        .toBe(await cuenta(admin, 'ref.cartera_modelo m', `m.comite_id in (select id from ref.comites where espacio_id = '${A}')`));
      // Los ficheros no se copian: los dos espacios conocen los mismos.
      expect(await cuenta(admin, 'bronze.espacio_ficheros f', `f.espacio_id = '${V1}' and not exists (select 1 from bronze.espacio_ficheros g where g.espacio_id = '${A}' and g.fichero_id = f.fichero_id)`)).toBe(0);
    });

    it('lo que pasa al usarlo no se copia: empieza sin conversaciones, recibos ni registro', async () => {
      await admin`insert into agent.conversaciones (espacio_id, clave, dueno, doc) values (${A}, 'c-plantilla', 'lucia-m', '{}')`;
      const r = await abrir();
      V2 = r.espacio;
      for (const t of ['agent.conversaciones', 'agent.turnos', 'agent.cumplimiento', 'agent.dudas', 'agent.visitas', 'agent.compartidas', 'agent.fondos_subidos', 'agent.lunes'])
        expect(await cuenta(admin, t, `espacio_id = '${V2}'`), t).toBe(0);
      // Y la conversación de la plantilla, ni siquiera con la misma persona, no se ve desde el espacio del visitante.
      expect(await como(V2, 'lucia-m', (t) => cuenta(t, 'agent.conversaciones'))).toBe(0);
    });

    it('lo que hace un visitante no lo ve otro, ni cambia la plantilla', async () => {
      const hilos = { A: await cuenta(admin, 'agent.hilos', `espacio_id = '${A}'`), V2: await cuenta(admin, 'agent.hilos', `espacio_id = '${V2}'`) };
      await como(V1, 'lucia-m', (t) => t`insert into agent.hilos (espacio_id, clave, doc) values (${V1}, 'h-visita', ${t.json({ cliente: 'lucia-m', estado: 'nuevo' })})`);
      expect(await como(V1, 'marta-r', (t) => cuenta(t, 'agent.hilos', `clave = 'h-visita'`))).toBe(1);
      expect(await como(V2, 'marta-r', (t) => cuenta(t, 'agent.hilos', `clave = 'h-visita'`))).toBe(0);
      expect(await como(A, 'marta-r', (t) => cuenta(t, 'agent.hilos', `clave = 'h-visita'`))).toBe(0);
      expect({ A: await cuenta(admin, 'agent.hilos', `espacio_id = '${A}'`), V2: await cuenta(admin, 'agent.hilos', `espacio_id = '${V2}'`) }).toEqual(hilos);
      // Las cifras de cada uno salen de lo suyo: un movimiento que falta en V1 no falta en V2.
      const quitar = await admin<{ n: number }[]>`with x as (delete from silver.movimientos where espacio_id = ${V1} and fila = 7 returning 1) select count(*)::int as n from x`;
      expect(quitar[0]!.n).toBeGreaterThan(0);
      expect(await como(V2, 'lucia-m', (t) => cuenta(t, 'silver.movimientos', 'fila = 7'))).toBeGreaterThan(0);
      expect(await como(V1, 'lucia-m', (t) => cuenta(t, 'silver.movimientos', 'fila = 7'))).toBe(0);
    });

    it('la web no copia lo que quiere ni abre sin límite: el plazo y el máximo los acota la base', async () => {
      expect(await codigo(app`select plataforma.copiar_espacio(${A}, ${V1})`)).toBe(DENEGADO);
      const largo = await abrir(10_000);
      expect(Math.round((largo.hasta.getTime() - Date.now()) / 3_600_000)).toBe(168);
      const vivos = await cuenta(admin, 'plataforma.espacios', `clase = 'demo' and caduca_en > now()`);
      expect(await codigo(abrir(48, vivos))).toBe('54000');
      expect(await cuenta(admin, 'plataforma.espacios', `clase = 'demo' and caduca_en > now()`)).toBe(vivos);
      await admin`delete from plataforma.espacios where id = ${largo.espacio}`;
    });

    it('la web sabe hasta cuándo vale un espacio, y uno caducado ya no vale', async () => {
      const vivo = async (e: string) => (await app<{ h: string | null }[]>`select plataforma.espacio_vivo(${e}::uuid)::text as h`)[0]!.h;
      expect(Date.parse((await vivo(V1))!)).toBeGreaterThan(Date.now());
      expect(await vivo(A)).toBe('infinity');
      expect(await vivo('00000000-0000-4000-8000-000000000000')).toBeNull();
      await admin`update plataforma.espacios set caduca_en = now() - interval '1 minute' where id = ${V2}`;
      expect(await vivo(V2)).toBeNull();
      expect(await codigo(como(V2, 'lucia-m', async () => 1))).toBe(DENEGADO);
      // Al caducar, se va con todo lo suyo; el otro visitante y la plantilla siguen.
      const r = await servicio<{ espacios: number; huellas: string[] }>('faro_caducar_espacios', {});
      expect(r).toEqual({ espacios: 1, rutas: [], huellas: [] });
      expect(await cuenta(admin, 'silver.movimientos', `espacio_id = '${V2}'`)).toBe(0);
      expect(await cuenta(admin, 'silver.movimientos', `espacio_id = '${V1}'`)).toBeGreaterThan(0);
      expect(await cuenta(admin, 'silver.movimientos', `espacio_id = '${A}'`)).toBeGreaterThanOrEqual(77);
      await admin`delete from plataforma.espacios where id = ${V1}`;
    });

    it('endurecimiento: diario_cola no filtra respuestas ajenas, un cliente no aprueba plantillas y cumplimiento no escribe hilos', async () => {
      // Un cliente apunta en cumplimiento pero diario_cola solo le devuelve { huella }, nunca texto ni quien de otra persona.
      const [cola] = await como(A, 'pablo-r', (t) => t<{ ultima: Record<string, unknown> | null }[]>`select ultima from plataforma.diario_cola('agent', 'cumplimiento')`);
      expect(Object.keys(cola?.ultima ?? {})).toEqual(['huella']);
      // Un cliente no puede insertar una frase ya aprobada ni una de la gestora.
      expect(await codigo(como(A, 'lucia-m', (t) => t`insert into agent.frases (espacio_id, clave, doc) values (${A}, 'cliente|auto', ${t.json({ para: 'cliente', estado: 'aprobada', frase: 'auto' })})`))).toBe(DENEGADO);
      expect(await codigo(como(A, 'lucia-m', (t) => t`insert into agent.frases (espacio_id, clave, doc) values (${A}, 'gestora|ajena', ${t.json({ para: 'gestora', estado: 'propuesta', frase: 'ajena' })})`))).toBe(DENEGADO);
      // Cumplimiento solo lee hilos: no puede escribir ni borrar.
      expect(await codigo(como(A, 'ines-c', (t) => t`insert into agent.hilos (espacio_id, clave, doc) values (${A}, 'hilo-cum', ${t.json({ cliente: 'lucia-m', estado: 'nuevo' })})`))).toBe(DENEGADO);
      // Un cliente no puede borrar un hilo MiFID II.
      expect((await como(A, 'lucia-m', (t) => t`delete from agent.hilos where espacio_id = ${A}`)).count).toBe(0);
    });
  });
});

describe.skipIf(!hay)('las migraciones nuevas, sobre datos que ya estaban cargados', () => {
  // Como el proyecto de Supabase del 12/12: las dos primeras migraciones aplicadas, el material del reto cargado
  // y un extracto traído con el importador de entonces.
  let admin: Sql;
  let app: Sql;
  const TABLAS = ['bronze.ficheros', 'bronze.filas_excel', 'bronze.paginas_pdf', 'sec.clientes', 'sec.carteras', 'silver.movimientos', 'silver.valoraciones',
    'gold.instantaneas', 'ref.productos', 'ref.comites', 'ref.cartera_modelo', 'ref.tramos_ahorro'];
  const antes: Record<string, number> = {};
  let pendientes: string[] = [];
  const cuenta = async (sql: Sql, tabla: string, donde = 'true') => Number((await sql.unsafe<{ n: string }[]>(`select count(*) as n from ${tabla} where ${donde}`))[0]!.n);

  beforeAll(async () => {
    const direccion = await crearBaseDePruebas('faro_pruebas_previas', BASE_LOCAL, raiz);
    admin = conectar(direccion, { max: 2 });
    app = conectar(direccion, { max: 2, como: 'faro_app' });
    const todas = leerMigraciones(join(raiz, 'supabase/migrations'));
    await aplicarMigraciones(admin, todas.filter((m) => m.version <= '20261212140000'));
    const carga = readFileSync(join(raiz, 'supabase/seed/reto_gptadvisor.sql'), 'utf8').replace(/^\s*(begin|commit);\s*$/gim, '');
    await admin.begin((t) => t.unsafe(carga));
    // Un extracto por el importador de entonces: la función vieja, con su carga de siempre.
    const contenido = new Uint8Array(readFileSync(join(raiz, 'datos/ejemplos/Movimientos Pablo R.xlsx')));
    const catalogo = (JSON.parse(readFileSync(join(raiz, 'datos/productos.json'), 'utf8')) as { productos: Catalogo }).productos;
    const prep = prepararExtracto(contenido, await leerExcel(contenido, { catalogo }), catalogo, { nombreFichero: 'Movimientos Pablo R.xlsx', servicio: 'no_asesorada' });
    await admin.begin(async (t) => {
      await t`set local role service_role`;
      await t.unsafe('select public.faro_importar_extracto(($1::text)::jsonb)', [JSON.stringify(prep.payload)]);
    });
    for (const tabla of TABLAS) antes[tabla] = await cuenta(admin, tabla);
    // En el proyecto, las dos primeras se aplicaron desde el conector: mismo nombre, otra marca de tiempo.
    await admin`update supabase_migrations.schema_migrations set version = '20261212' || lpad((row_number)::text, 6, '9')
                  from (select version as v, row_number() over (order by version) from supabase_migrations.schema_migrations) x where version = x.v`;
    pendientes = (await migracionesPendientes(admin, todas)).map((m) => m.nombre);
    await aplicarMigraciones(admin, todas);
  }, 120_000);

  afterAll(async () => {
    await app?.end({ timeout: 2 });
    await admin?.end({ timeout: 2 });
  });

  it('había datos de verdad antes de aplicarlas', () => {
    expect(antes['sec.clientes']).toBeGreaterThanOrEqual(2);
    expect(antes['silver.movimientos']).toBeGreaterThanOrEqual(77 + 11);
    expect(antes['gold.instantaneas']).toBeGreaterThanOrEqual(3);
  });

  it('las ya aplicadas con otra marca de tiempo se reconocen por su nombre: solo se aplican las nuevas', async () => {
    expect(pendientes).toEqual(['plataforma', 'datos_por_espacio', 'estado_de_hedge', 'puerta_de_postgres', 'turno_y_cola', 'espacios_de_visitante', 'accesos_por_persona', 'espacio_vacio', 'endurecer_plataforma', 'contar_lo_aprendido', 'espacios_que_siguen']);
    expect(await migracionesPendientes(admin, leerMigraciones(join(raiz, 'supabase/migrations')))).toEqual([]);
  });

  it('no se pierde ni una fila', async () => {
    const despues: Record<string, number> = {};
    for (const tabla of TABLAS) despues[tabla] = await cuenta(admin, tabla);
    expect(despues).toEqual(antes);
  });

  it('todo lo que había queda en la plantilla, y cada movimiento cuelga de un extracto vigente', async () => {
    const plantilla = (await admin<{ id: string }[]>`select plataforma.plantilla() as id`)[0]!.id;
    for (const tabla of ['sec.clientes', 'sec.carteras', 'silver.movimientos', 'silver.valoraciones', 'gold.instantaneas', 'silver.extractos']) {
      expect(await cuenta(admin, tabla, `espacio_id is distinct from '${plantilla}'`), tabla).toBe(0);
    }
    expect(await cuenta(admin, 'bronze.espacio_ficheros')).toBe(antes['bronze.ficheros']);
    expect(await cuenta(admin, 'silver.movimientos m', 'not exists (select 1 from silver.extractos e where e.id = m.extracto_id and e.vigente and e.cartera_id = m.cartera_id)')).toBe(0);
    const conMovimientos = await cuenta(admin, 'sec.carteras k', 'exists (select 1 from silver.movimientos m where m.cartera_id = k.id)');
    expect(await cuenta(admin, 'silver.extractos', 'vigente')).toBe(conMovimientos);
    // El catálogo que había sigue siendo público.
    expect(await cuenta(admin, 'ref.productos', 'espacio_id is not null')).toBe(0);
  });

  it('la web, sin entrar a un espacio, tampoco ve nada de lo que ya estaba', async () => {
    for (const tabla of ['sec.clientes', 'sec.carteras', 'silver.movimientos', 'silver.valoraciones', 'gold.instantaneas', 'bronze.ficheros', 'bronze.filas_excel', 'ref.comites']) {
      expect(await cuenta(app, tabla), tabla).toBe(0);
    }
  });

  it('la siembra no se mezcla con lo de antes: lo dice y no escribe nada', async () => {
    await expect(sembrarPlantilla(admin, raiz)).rejects.toThrow(/antes de la plataforma.*decisión D5/s);
    expect(await cuenta(admin, 'sec.personas')).toBe(0);
    expect(await cuenta(admin, 'ref.documentos')).toBe(0);
  });
});
