import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { comprobarRecibo, menuCliente, menuGestora, nuevaConversacion, rehacerFija, responderPlantilla, responderPlantillaGestor } from '../src/agente';
import { CarpetaEntidad, DatosLocales, ejecutarHerramienta, ejecutarHerramientaGestor, importarCliente } from '../src/herramientas';
import { leerCalendarioPdf } from '../src/ingesta/calendario-pdf';
import { leerDocumentoFondo } from '../src/ingesta/fondo';
import { FONDOS_INVENTADOS, kidEspanol } from '../evals/kids';
import type { Perfil } from '../src/ingesta/comun';
import { almacenesEn } from '../src/plataforma/almacenes-postgres';
import { DatosPostgres, escrituraEn } from '../src/plataforma/datos-postgres';
import { entradaA } from '../src/plataforma/entrada';
import { type Originales, originalesEnMemoria } from '../src/plataforma/originales';
import { type BaseDePruebas, hayBase, prepararBase, RAIZ } from './ayuda/base';

/**
 * La fase 3 de la plataforma (docs/plataforma.md §17): Postgres detrás de la puerta de datos. La prueba es una sola
 * idea: con los mismos datos, la puerta de Postgres y la de ficheros dicen lo mismo. Cada lectura, igual hasta en el
 * orden; cada respuesta fija de cada cliente, con el mismo texto, las mismas cifras y el mismo recibo; y las cifras de
 * referencia, al céntimo.
 */
const hay = await hayBase();
const HOY = '2026-12-14';
const CLIENTES = ['lucia-m', 'pablo-r', 'cliente-b', 'diego-s', 'carmen-v'];
const DE_MARTA = ['lucia-m', 'pablo-r', 'cliente-b', 'carmen-v'];
const igual = (a: unknown, b: unknown) => expect(JSON.stringify(a)).toBe(JSON.stringify(b));
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe.skipIf(!hay)('la puerta de datos sobre Postgres dice lo mismo que la de ficheros', () => {
  let b: BaseDePruebas;
  let local: DatosLocales;
  const originales = originalesEnMemoria();
  /** La puerta de Postgres de la demo, como una persona (o el sistema). Una por «petición». */
  const pg = (persona: string | null) => new DatosPostgres({
    entrada: entradaA(b.app, { espacio: b.plantilla, persona }), sistema: entradaA(b.app, { espacio: b.plantilla, persona: null }), originales,
  });

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_datos', { sembrar: true, originales });
    local = await DatosLocales.crear(RAIZ);
  }, 300_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  it('cada cliente: su ficha, sus movimientos y sus valoraciones, iguales hasta en el orden', async () => {
    for (const alias of CLIENTES) {
      const ficha = (await local.cliente(alias))!;
      // La ve igual el sistema y la ve igual él.
      for (const persona of [null, alias]) {
        const d = pg(persona);
        igual(await d.cliente(alias), ficha);
        for (const k of ficha.carteras) {
          igual(await d.movimientos(k.id), await local.movimientos(k.id));
          igual(await d.valoraciones(k.id), await local.valoraciones(k.id));
        }
      }
    }
    expect(await pg(null).cliente('nadie')).toBeNull();
    expect(await pg(null).movimientos('ninguna')).toBeNull();
    expect(await pg(null).valoraciones('ninguna')).toEqual([]);
  }, 120_000);

  it('el catálogo y cada documento de referencia, iguales hasta en el orden', async () => {
    const d = pg('lucia-m');
    igual(await d.productos(), await local.productos());
    for (const perfil of ['conservador', 'moderado', 'dinamico', 'agresivo', 'no-existe'] as Perfil[]) igual(await d.carteraModelo(perfil), await local.carteraModelo(perfil));
    igual(await d.calendario(), await local.calendario());
    igual(await d.comite(), await local.comite());
    igual(await d.glosario(), await local.glosario());
    igual(await d.temas(), await local.temas());
    igual(await d.escenarios(), await local.escenarios());
    igual(await d.senales(), await local.senales());
    igual(await d.mercado(), await local.mercado());
    igual(await d.ipc(), await local.ipc());
    igual(await d.tiposCambio(), await local.tiposCambio());
    igual(await d.bancosCentrales(), await local.bancosCentrales());
    igual(await d.divisasProductos(), await local.divisasProductos());
    igual(await d.empresas(), await local.empresas());
    igual(await d.fichasProducto(), await local.fichasProducto());
    igual(await d.estilosFondos(), await local.estilosFondos());
    expect((await d.temas()).length).toBeGreaterThan(3);
    expect(Object.keys(await d.productos()).length).toBeGreaterThan(10);
  });

  it('los informes de estrategia, por sus páginas guardadas, son los mismos que leyendo los PDF', async () => {
    const [de, deLocal] = [await pg('lucia-m').informes(), await local.informes()];
    expect(de.map((i) => i.fichero)).toEqual(deLocal.map((i) => i.fichero));
    igual(de, deLocal);
    expect(de.length).toBe(6);
  }, 120_000);

  it('los originales: los mismos bytes por las dos puertas, y cada uno abre solo los que puede', async () => {
    const ficheros = ['Movimientos de la cartera.xlsx', 'Informe de la cartera.pdf', 'fichas-producto.csv', 'estilos-fondos.csv', (await local.informes())[0]!.fichero];
    for (const f of ficheros) {
      const [a, c] = [await pg(null).documento(f), await local.documento(f)];
      expect(a?.tipo, f).toBe(c!.tipo);
      expect(sha(a!.bytes), f).toBe(sha(c!.bytes));
    }
    expect(await pg(null).documento('no-existe.xlsx')).toBeNull();
    // El extracto de Lucía: ella y su gestora; otro cliente, no.
    expect(await pg('lucia-m').documento('Movimientos de la cartera.xlsx')).not.toBeNull();
    expect(await pg('marta-r').documento('Movimientos de la cartera.xlsx')).not.toBeNull();
    expect(await pg('pablo-r').documento('Movimientos de la cartera.xlsx')).toBeNull();
    // Lo que Carmen tiene en otra entidad: ella sí; su gestora no lo abre ni sabe que existe.
    const externo = (await local.movimientos('carmen-brisa'))!.fichero;
    expect(await local.deOtraEntidad(externo)).toBe(true);
    expect(await pg('carmen-v').deOtraEntidad(externo)).toBe(true);
    expect(await pg('carmen-v').documento(externo)).not.toBeNull();
    expect(await pg('marta-r').documento(externo)).toBeNull();
    expect((await pg('marta-r').cliente('carmen-v'))!.carteras.map((k) => k.id)).toEqual(['carmen']);
    expect(await pg('marta-r').movimientos('carmen-brisa')).toBeNull();
    // Y un cliente no ve a otro, ni la gestora a quien invierte por su cuenta.
    expect(await pg('pablo-r').cliente('lucia-m')).toBeNull();
    expect(await pg('pablo-r').movimientos('lucia')).toBeNull();
    expect(await pg('marta-r').cliente('diego-s')).toBeNull();
  });

  it('las cifras de referencia, al céntimo, por la puerta de Postgres', async () => {
    const cifra = async (cliente: string, herramienta: string, entrada: unknown, id: string) => {
      const r = await ejecutarHerramienta(herramienta, entrada, { datos: pg(cliente), cliente, hoy: HOY });
      if (!r.ok) throw new Error(`${herramienta}: ${r.mensaje}`);
      const c = r.cifras.find((x) => x.id === id);
      if (!c) throw new Error(`${herramienta} no da ${id}: ${r.cifras.map((x) => x.id).slice(0, 40).join(', ')}`);
      return c.valor;
    };
    expect(await cifra('lucia-m', 'resumen_cartera', {}, 'resumen.lucia.valor')).toBe('28910.04');
    expect(await cifra('pablo-r', 'resumen_cartera', {}, 'resumen.pablo.valor')).toBe('14996.42');
    expect(await cifra('diego-s', 'resumen_cartera', {}, 'resumen.diego.valor')).toBe('15554.40');
    const b3 = await Promise.all(['b-asesorada', 'b-discrecional', 'b-no-asesorada'].map((k) => cifra('cliente-b', 'resumen_cartera', { cartera: k }, `resumen.${k}.valor`)));
    expect(b3).toEqual(['1469797.46', '547236.21', '43225.26']);
  }, 120_000);

  it('cada respuesta fija de cada cliente: el mismo texto, las mismas cifras y el mismo recibo', async () => {
    let total = 0;
    const distintas: string[] = [];
    for (const alias of CLIENTES) {
      const ficha = (await local.cliente(alias))!;
      const d = pg(alias);
      igual(menuCliente((await d.cliente(alias))!), menuCliente(ficha));
      for (const o of menuCliente(ficha)) {
        const [a, c] = await Promise.all([
          responderPlantilla(nuevaConversacion(), o.id, { datos: d, cliente: alias, hoy: HOY }),
          responderPlantilla(nuevaConversacion(), o.id, { datos: local, cliente: alias, hoy: HOY }),
        ]);
        total++;
        if (a.texto !== c.texto) distintas.push(`${alias} · ${o.id}: el texto`);
        else if (JSON.stringify(a.cifrasCitadas) !== JSON.stringify(c.cifrasCitadas)) distintas.push(`${alias} · ${o.id}: las cifras`);
        else if (a.recibo!.id !== c.recibo!.id) distintas.push(`${alias} · ${o.id}: el recibo`);
      }
    }
    expect(distintas).toEqual([]);
    expect(total).toBeGreaterThan(80);
  }, 600_000);

  it('las respuestas fijas de la gestora, igual; y solo con sus clientes', async () => {
    const d = pg('marta-r');
    const distintas: string[] = [];
    for (const o of menuGestora()) {
      const [a, c] = await Promise.all([
        responderPlantillaGestor(nuevaConversacion(), o.id, { datos: d, gestor: 'marta-r', clientes: DE_MARTA, hoy: HOY }),
        responderPlantillaGestor(nuevaConversacion(), o.id, { datos: local, gestor: 'marta-r', clientes: DE_MARTA, hoy: HOY }),
      ]);
      if (a.texto !== c.texto) distintas.push(`${o.id}: el texto`);
      else if (a.recibo!.id !== c.recibo!.id) distintas.push(`${o.id}: el recibo`);
    }
    expect(distintas).toEqual([]);
    // Aunque el código le pasara un cliente que no es suyo, la base no se lo enseña.
    const r = await ejecutarHerramientaGestor('mis_clientes', {}, { datos: d, gestor: 'marta-r', clientes: [...DE_MARTA, 'diego-s'], hoy: HOY });
    expect(JSON.stringify(r)).not.toContain('15554.40');
  }, 600_000);

  it('un recibo hecho con los ficheros se repite igual con Postgres, y al revés', async () => {
    const enLocal = await responderPlantilla(nuevaConversacion(), 'renta', { datos: local, cliente: 'lucia-m', hoy: HOY });
    const d = pg('lucia-m');
    expect(await comprobarRecibo(enLocal.recibo!, d, rehacerFija(d))).toMatchObject({ ok: true, integro: true, texto: 'igual' });
    const enBase = await responderPlantilla(nuevaConversacion(), 'costes', { datos: pg('lucia-m'), cliente: 'lucia-m', hoy: HOY });
    expect(await comprobarRecibo(enBase.recibo!, local, rehacerFija(local))).toMatchObject({ ok: true, integro: true, texto: 'igual' });
  }, 120_000);

  it('sin puerta de escritura, solo lee; y la puerta es de un espacio', async () => {
    await expect(pg(null).agregarCliente({ alias: 'x', perfil: 'moderado', carteras: [] })).rejects.toThrow(/solo lee/);
    expect(() => escrituraEn(b.admin)).not.toThrow();
  });
});

/** Lo que llega después: la entidad pasa un cliente nuevo, un extracto nuevo, un informe; alguien sube una ficha. */
describe.skipIf(!hay)('la ingesta sobre Postgres: lo que llega se guarda igual que en la puerta de ficheros', () => {
  let b: BaseDePruebas;
  let local: DatosLocales;
  const originales = originalesEnMemoria();
  const fichero = (ruta: string) => new Uint8Array(readFileSync(join(RAIZ, ruta)));
  const pg = (persona: string | null, op: { espacio?: string; originales?: Originales | null; escribe?: boolean } = {}) => new DatosPostgres({
    entrada: entradaA(b.app, { espacio: op.espacio ?? b.plantilla, persona }), sistema: entradaA(b.app, { espacio: op.espacio ?? b.plantilla, persona: null }),
    ...(op.originales === null ? {} : { originales: op.originales ?? originales }), ...(op.escribe === false ? {} : { escritura: escrituraEn(b.admin) }),
  });
  /** Lo mismo por las dos puertas: la de Postgres (como el sistema, que es quien da de alta) y la de ficheros. */
  const porLasDos = async <T>(f: (datos: DatosPostgres | DatosLocales) => Promise<T>): Promise<[T, T]> => [await f(pg(null)), await f(local)];
  const mismosDatos = async (alias: string) => {
    const [a, c] = await porLasDos((d) => d.cliente(alias));
    igual(a, c);
    for (const k of c!.carteras) {
      igual(await pg(null).movimientos(k.id), await local.movimientos(k.id));
      igual(await pg(null).valoraciones(k.id), await local.valoraciones(k.id));
    }
    igual(await pg(null).productos(), await local.productos());
    return c!;
  };

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_ingesta', { sembrar: true, originales });
    local = await DatosLocales.crear(RAIZ);
  }, 300_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  it('un cliente nuevo por un CSV de otro banco, y después su extracto siguiente: el anterior no se borra', async () => {
    const csv = fichero('datos/corpus/banco-atlantico.csv');
    const op = { nombre: 'Ana P.', perfil: 'moderado', servicio: 'asesorada' as const };
    const [a, c] = await porLasDos((d) => importarCliente(d, csv, 'banco-atlantico.csv', op));
    expect(a).toMatchObject({ ok: true, alias: 'ana-p', reemplaza: false, errores: [] });
    igual(a, c);
    const ficha = await mismosDatos('ana-p');
    expect(ficha.carteras).toMatchObject([{ id: 'ana-p', servicio: 'asesorada', conMovimientos: true }]);
    const valor = async (d: DatosPostgres | DatosLocales) => {
      const r = await ejecutarHerramienta('resumen_cartera', {}, { datos: d, cliente: 'ana-p', hoy: HOY });
      return r.ok ? r.cifras.find((x) => x.id === 'resumen.ana-p.valor')?.valor : r.mensaje;
    };
    expect(await porLasDos(valor)).toEqual(['28910.04', '28910.04']);
    expect(sha((await pg(null).documento('banco-atlantico.csv'))!.bytes)).toBe(sha(csv));

    // El mismo fichero otra vez: no cambia nada ni se duplica.
    await importarCliente(pg(null), csv, 'banco-atlantico.csv', op);
    const extractos = () => b.admin<{ vigente: boolean; movimientos: number }[]>`
      select x.vigente, (select count(*)::int from silver.movimientos m where m.extracto_id = x.id) as movimientos
        from silver.extractos x join sec.carteras k on k.id = x.cartera_id where k.espacio_id = ${b.plantilla} and k.clave = 'ana-p' order by x.recibido_en`;
    expect(await extractos()).toEqual([{ vigente: true, movimientos: 77 }]);

    // El extracto siguiente, con el mismo alias: pasa a ser el vigente y el de antes se queda.
    const siguiente = fichero('datos/ejemplos/banco-atlantico-siguiente.csv');
    const [a2, c2] = await porLasDos((d) => importarCliente(d, siguiente, 'banco-atlantico-siguiente.csv', { ...op, alias: 'ana-p' }));
    expect(a2).toMatchObject({ ok: true, alias: 'ana-p', reemplaza: true });
    igual({ ...a2, previos: a2.previos?.length }, { ...c2, previos: c2.previos?.length });
    await mismosDatos('ana-p');
    const dos = await extractos();
    expect(dos.map((x) => x.vigente)).toEqual([false, true]);
    expect(dos[0]!.movimientos).toBe(77);
    expect(dos[1]!.movimientos).toBeGreaterThan(77);
    expect((await pg(null).movimientos('ana-p'))!.fichero).toBe('banco-atlantico-siguiente.csv');
    // De una petición a otra, la misma lista mientras el extracto sea el mismo (el motor la pasa una vez); con el
    // extracto nuevo, otra. Y la caché no deja leer lo que la base no deja: otro cliente no ve la cartera de Ana.
    const una = (await pg(null).movimientos('ana-p'))!.movimientos;
    expect((await pg(null).movimientos('ana-p'))!.movimientos).toBe(una);
    expect(una.length).toBe(dos[1]!.movimientos);
    expect(await pg('lucia-m').movimientos('ana-p')).toBeNull();
    // Los dos originales siguen ahí, cada uno por su nombre.
    expect(sha((await pg(null).documento('banco-atlantico.csv'))!.bytes)).toBe(sha(csv));
    expect(sha((await pg(null).documento('banco-atlantico-siguiente.csv'))!.bytes)).toBe(sha(siguiente));
  }, 120_000);

  it('el mismo nombre de fichero con otro contenido: por el nombre se abre el último que llegó', async () => {
    const [uno, dos] = [fichero('datos/corpus/banco-atlantico.csv'), fichero('datos/ejemplos/banco-atlantico-siguiente.csv')];
    const op = { nombre: 'Blas Q.', perfil: 'moderado', servicio: 'no_asesorada' as const, alias: 'blas-q' };
    await importarCliente(pg(null), uno, 'extracto-del-mes.csv', op);
    await importarCliente(pg(null), dos, 'extracto-del-mes.csv', op);
    expect(sha((await pg(null).documento('extracto-del-mes.csv'))!.bytes)).toBe(sha(dos));
    expect((await pg(null).movimientos('blas-q'))!.movimientos.length).toBeGreaterThan(77);
  }, 120_000);

  it('un extracto nuevo de un cliente conocido no borra lo que el alta no dice', async () => {
    // Diego invierte por su cuenta; Pablo tiene pérdidas de 2022; la cartera de Carmen en otra entidad sigue siendo de fuera.
    const antes = { diego: (await local.cliente('diego-s'))!, pablo: (await local.cliente('pablo-r'))!, carmen: (await local.cliente('carmen-v'))! };
    await porLasDos((d) => importarCliente(d, fichero('datos/ejemplos/Movimientos Diego S.csv'), 'Movimientos Diego S.csv', { alias: 'diego-s', nombre: 'Diego S.', perfil: 'dinamico', servicio: 'no_asesorada' }));
    await porLasDos((d) => importarCliente(d, fichero('datos/ejemplos/Movimientos Pablo R.xlsx'), 'Movimientos Pablo R.xlsx', { alias: 'pablo-r', nombre: 'Pablo R.', perfil: 'dinamico', servicio: 'no_asesorada' }));
    for (const [alias, ficha] of [['diego-s', antes.diego], ['pablo-r', antes.pablo]] as const) {
      const [a, c] = await porLasDos((d) => d.cliente(alias));
      igual(a, c);
      igual(a, ficha);
    }
    expect((await pg(null).cliente('diego-s'))!.canal).toBe('por_su_cuenta');
    expect((await pg(null).cliente('pablo-r'))!.perdidasAnteriores).toHaveLength(1);
    // Un alta que solo trae una de las dos carteras de Carmen: la otra se retira (deja de verse) y sus extractos no se borran.
    const k = antes.carmen.carteras.find((x) => x.externa)!;
    const m = (await local.movimientos(k.id))!;
    await porLasDos((d) => d.agregarCliente({ alias: 'carmen-v', perfil: 'moderado', carteras: [{ id: k.id, nombre: k.nombre, servicio: k.servicio, servicioSupuesto: k.servicioSupuesto, movimientos: m }] }));
    const [a, c] = await porLasDos((d) => d.cliente('carmen-v'));
    igual(a, c);
    expect(a!.carteras).toMatchObject([{ id: k.id, externa: true, entidad: k.entidad }]);
    const retirados = await b.admin<{ n: number }[]>`
      select count(*)::int as n from silver.extractos x join sec.carteras c on c.id = x.cartera_id where c.espacio_id = ${b.plantilla} and c.clave = 'carmen' and c.retirada_en is not null`;
    expect(retirados[0]!.n).toBe(1);
  }, 120_000);

  it('un informe en PDF de un cliente nuevo: las mismas valoraciones y secciones, y sus páginas quedan guardadas', async () => {
    const pdf = fichero('datos/reto/Informe de la cartera.pdf');
    const [a, c] = await porLasDos((d) => importarCliente(d, pdf, 'Informe de Rosa.pdf', { nombre: 'Rosa T.', perfil: 'moderado' }));
    expect(a).toMatchObject({ ok: true, alias: 'rosa-t', errores: [] });
    igual(a, c);
    const ficha = await mismosDatos('rosa-t');
    expect(ficha.carteras.map((k) => [k.id, k.servicio, k.conInforme])).toEqual([['rosa-t-1', 'asesorada', true], ['rosa-t-2', 'discrecional', true], ['rosa-t-3', 'no_asesorada', true]]);
    const informe = (d: DatosPostgres | DatosLocales) => ejecutarHerramienta('informe_del_banco', { seccion: 'idoneidad' }, { datos: d, cliente: 'rosa-t', hoy: HOY });
    const [ia, ic] = await porLasDos(informe);
    expect(ia.ok).toBe(true);
    igual(ia, ic);
    const guardadas = await b.admin<{ paginas: number }[]>`
      select count(*)::int as paginas from bronze.paginas_pdf p join bronze.espacio_ficheros ef on ef.fichero_id = p.fichero_id
       where ef.espacio_id = ${b.plantilla} and ef.nombre = 'Informe de Rosa.pdf'`;
    expect(guardadas[0]!.paginas).toBe(61);
  }, 300_000);

  it('un informe del banco con su calendario: se puede buscar en él y pasa a ser «Lo que viene»; uno más viejo, no', async () => {
    const nombre = 'Orvenza Calendario de eventos (diciembre 2026).pdf';
    const pdf = fichero(`datos/ejemplos/${nombre}`);
    const { calendario } = await leerCalendarioPdf(pdf, { fichero: nombre });
    expect(calendario?.eventos.length).toBe(8);
    expect(await porLasDos((d) => d.ponerInformeBanco(nombre, pdf, calendario))).toEqual([true, true]);
    igual(await pg('lucia-m').calendario(), await local.calendario());
    expect((await pg('lucia-m').calendario())!.fichero).toBe(nombre);
    const [ia, ic] = await porLasDos((d) => d.informes());
    expect(ia.map((i) => i.fichero)).toContain(nombre);
    igual(ia, ic);
    expect(sha((await pg('lucia-m').documento(nombre))!.bytes)).toBe(sha(pdf));
    // Un calendario publicado antes que el que está en uso se guarda, pero «Lo que viene» no cambia.
    const viejo = { ...calendario!, fichero: 'calendario-de-octubre.pdf', publicado: '2026-10-01' };
    expect(await porLasDos((d) => d.ponerInformeBanco('calendario-de-octubre.pdf', new TextEncoder().encode('%PDF-1.4 no es un PDF de verdad'), viejo))).toEqual([false, false]);
    expect((await pg(null).calendario())!.fichero).toBe(nombre);
  }, 120_000);

  it('lo que sube una persona es suyo: ella lo abre; su gestora y los demás, no; y la herramienta dice lo mismo', async () => {
    const bytes = await kidEspanol(FONDOS_INVENTADOS.valor);
    const doc = (await leerDocumentoFondo('valor.pdf', bytes)).doc!;
    const [a, c] = [await pg('lucia-m').fondosSubidos.guardar('lucia-m', 'valor.pdf', doc, bytes), await local.fondosSubidos.guardar('lucia-m', 'valor.pdf', doc, bytes)];
    expect(a.fichero).toBe(c.fichero);
    expect(sha((await pg('lucia-m').documento(a.fichero))!.bytes)).toBe(sha(bytes));
    expect(await pg('marta-r').documento(a.fichero)).toBeNull();
    expect(await pg('pablo-r').documento(a.fichero)).toBeNull();
    // Pablo sube la misma ficha: cada uno tiene la suya, y el contenido se guarda una vez.
    await pg('pablo-r').fondosSubidos.guardar('pablo-r', 'la-misma.pdf', doc, bytes);
    expect(sha((await pg('pablo-r').documento(a.fichero))!.bytes)).toBe(sha(bytes));
    const filas = await b.admin<{ dueno: string; origen: string; categoria: string }[]>`
      select dueno, origen, categoria from bronze.espacio_ficheros where espacio_id = ${b.plantilla} and nombre = ${a.fichero} order by dueno`;
    expect(filas).toEqual([{ dueno: 'lucia-m', origen: 'subida', categoria: 'fondo' }, { dueno: 'pablo-r', origen: 'subida', categoria: 'fondo' }]);
    // Nadie apunta un fichero a nombre de otro.
    await expect(pg('pablo-r').fondosSubidos.guardar('lucia-m', 'colado.pdf', doc, bytes)).rejects.toThrow(/No se puede/);
    const analizar = (d: DatosPostgres | DatosLocales) => ejecutarHerramienta('analizar_fondo', {}, { datos: d, cliente: 'lucia-m', hoy: HOY });
    const [ra, rc] = [await analizar(pg('lucia-m')), await analizar(local)];
    expect(ra.ok).toBe(true);
    igual({ ...ra, datos: undefined }, { ...rc, datos: undefined });
    igual(JSON.parse(JSON.stringify(ra)).cifras, JSON.parse(JSON.stringify(rc)).cifras);
  }, 120_000);

  it('la carpeta de la entidad, entera: entra una clienta, propone un traspaso y el extracto siguiente lo confirma', async () => {
    // El mismo recorrido que tests/fuentes.test.ts, con Postgres debajo: la carpeta la lee el sistema; la clienta y su
    // gestora entran cada una como quien es, en peticiones distintas.
    const dir = mkdtempSync(join(tmpdir(), 'faro-entrada-'));
    const csv = readFileSync(join(RAIZ, 'datos/corpus/banco-atlantico.csv'), 'latin1');
    writeFileSync(join(dir, 'fichas.json'), JSON.stringify({ clientes: [{ fichero: 'olga.csv', nombre: 'Olga N.', perfil: 'moderado', servicio: 'asesorada' }] }));
    writeFileSync(join(dir, 'olga.csv'), csv, 'latin1');
    const carpeta = new CarpetaEntidad(dir);
    expect(await carpeta.sincronizar(pg(null))).toEqual([{ alias: 'olga-n', nombre: 'Olga N.', fichero: 'olga.csv', nuevo: true, movimientos: [], confirmados: [], carteras: ['olga-n'] }]);
    // Quién es Olga lo dice el directorio del espacio (lo da de alta el sistema, como hará la web al llegar un cliente nuevo).
    await almacenesEn(entradaA(b.app, { espacio: b.plantilla, persona: null })).personas().alta('olga-n', { rol: 'cliente', nombre: 'Olga N.', iniciales: 'ON', detalle: '', gestor: 'marta-r' });

    const traspaso = { tipo: 'traspaso', isin: 'IE00BYX5NX33', destino: 'IE0007472115', importe: 2000 };
    const r = await ejecutarHerramienta('crear_propuesta', { motivo: 'Bajar renta variable sin pagar impuestos', operaciones: [traspaso] }, { datos: pg('olga-n'), cliente: 'olga-n' });
    expect(r.ok, JSON.stringify(r).slice(0, 300)).toBe(true);
    const [hilo] = await pg('marta-r').hilos({ cliente: 'olga-n' });
    expect(hilo).toMatchObject({ cliente: 'olga-n', estado: 'nuevo' });
    const fechaDatos = async () => ((await ejecutarHerramienta('resumen_cartera', {}, { datos: pg('olga-n'), cliente: 'olga-n' })) as unknown as { datos: { carteras: { fechaDatos: string }[] } }).datos.carteras[0]!.fechaDatos;
    expect(await fechaDatos()).toBe('2026-10-30');

    // Un extracto con otra cosa nueva no la confirma.
    const conFila = (filas: string) => csv.replace(/^Saldo final/m, `${filas}Saldo final`);
    writeFileSync(join(dir, 'olga.csv'), conFila('14/12/2026;14/12/2026;TRANSFERENCIA RECIBIDA;;;;;500,00;0,00;0,00;1.427,00\r\n'), 'latin1');
    const [n1] = await carpeta.sincronizar(pg(null));
    expect(n1).toMatchObject({ nuevo: false, confirmados: [] });
    expect(n1!.movimientos.map((m) => m.tipo)).toEqual(['Ingreso']);

    // El que trae el traspaso, sí: queda confirmado y la clienta recibe el aviso de Hedge.
    writeFileSync(join(dir, 'olga.csv'), conFila(
      '14/12/2026;14/12/2026;TRASPASO SALIDA FONDOS;IE00BYX5NX33;Fidelity MSCI World Index Fund P-ACC-EUR;100,000000;20,0000;2.000,00;0,00;0,00;927,00\r\n' +
      '16/12/2026;16/12/2026;TRASPASO ENTRADA FONDOS;IE0007472115;Vanguard Euro Government Bond Index Fund Investor EUR Acc;10,000000;200,0000;2.000,00;0,00;0,00;927,00\r\n',
    ), 'latin1');
    const [n2] = await carpeta.sincronizar(pg(null));
    expect(n2!.confirmados).toEqual([hilo!.id]);
    const [h] = await pg('olga-n').hilos({ cliente: 'olga-n' });
    expect(h!.estado).toBe('confirmado');
    expect(h!.mensajes.at(-1)).toMatchObject({ de: 'faro', evidencia: { fichero: 'olga.csv', filas: [expect.any(Number), expect.any(Number)] } });
    expect((await pg('olga-n').avisosCliente('olga-n')).map((m) => m.de)).toEqual(['faro']);
    expect(await fechaDatos()).toBe('2026-12-16');
    // Tres extractos con el mismo nombre: uno vigente; los otros dos se quedan, para repetir lo que se contestó con ellos.
    const extractos = await b.admin<{ vigente: boolean }[]>`
      select x.vigente from silver.extractos x join sec.carteras k on k.id = x.cartera_id where k.espacio_id = ${b.plantilla} and k.clave = 'olga-n' order by x.recibido_en, x.vigente`;
    expect(extractos.map((x) => x.vigente)).toEqual([false, false, true]);
    // Otro cliente no ve nada de esto.
    expect(await pg('pablo-r').hilos({ cliente: 'olga-n' })).toEqual([]);
  }, 120_000);

  it('todo o nada, cada espacio lo suyo, y sin dónde guardar los originales se dice', async () => {
    // Una cartera que ya es de otro cliente: el alta entera se rechaza y no queda ni el cliente.
    await expect(pg(null).agregarCliente({ alias: 'intruso', perfil: 'moderado', carteras: [{ id: 'lucia', nombre: 'La de Lucía', servicio: 'asesorada', servicioSupuesto: false }] }))
      .rejects.toThrow(/ya es de otro cliente/);
    expect(await pg(null).cliente('intruso')).toBeNull();
    expect((await pg(null).cliente('lucia-m'))!.carteras.map((k) => k.nombre)).toEqual((await local.cliente('lucia-m'))!.carteras.map((k) => k.nombre));
    // Lo que entró en la plantilla no existe en otro espacio.
    const otro = await b.espacioNuevo({ personas: true });
    expect(await pg(null, { espacio: otro }).cliente('ana-p')).toBeNull();
    expect(await pg(null, { espacio: otro }).documento('banco-atlantico.csv')).toBeNull();
    expect(await pg(null, { espacio: otro }).informes()).toEqual([]);
    // Lo público, sí: el catálogo y lo del INE.
    expect(Object.keys(await pg(null, { espacio: otro }).productos()).length).toBeGreaterThan(5);
    expect(await pg(null, { espacio: otro }).ipc()).not.toBeNull();
    expect(await pg(null, { espacio: otro }).calendario()).toBeNull();
    // Un alta en ese espacio se queda en él.
    await importarCliente(pg(null, { espacio: otro }), fichero('datos/corpus/banco-atlantico.csv'), 'banco-atlantico.csv', { nombre: 'Eva Z.', perfil: 'moderado' });
    expect((await pg(null, { espacio: otro }).cliente('eva-z'))!.carteras).toHaveLength(1);
    expect(await pg(null).cliente('eva-z')).toBeNull();
    // Sin originales: no se puede guardar un fichero, y uno conocido no se abre (pero no rompe nada).
    await expect(pg(null, { originales: null }).guardarDocumento('x.csv', new Uint8Array([1]))).rejects.toThrow(/originales/);
    expect(await pg(null, { originales: null }).documento('banco-atlantico.csv')).toBeNull();
    expect((await pg(null, { originales: null }).documento('fichas-producto.csv'))?.tipo).toBe('csv');
  }, 120_000);
});
