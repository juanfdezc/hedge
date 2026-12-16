import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ficherosRotos } from '../evals/ingesta';
import { FONDOS_INVENTADOS as F, DETALLE_ATALAYA, kidCompleto } from '../evals/kids';
import { nuevaConversacion, responderPlantilla } from '../src/agente';
import { ejecutarHerramienta } from '../src/herramientas';
import { ejecutarHerramientaGestor } from '../src/herramientas/gestor';
import { leerDocumentoFondo } from '../src/ingesta/fondo';
import { DemasiadosEspacios, firmarVisita, type Hedge, huellaDeToken, leerVisitaFirmada, type Plataforma } from '../src/plataforma';
import { abrirCompartida } from '../src/plataforma/almacenes-postgres';
import { caducarEspacios } from '../src/plataforma/espacios';
import { colaDeServicio } from '../src/plataforma/cola-postgres';
import { type FichaEjemplo, fichaDeEjemplo, MAX_EJEMPLOS } from '../src/plataforma/ejemplos';
import { trabajosDeHedge } from '../src/plataforma/trabajos-de-hedge';
import { plataformaEnPostgres } from '../src/plataforma/hedge-postgres';
import { originalesEnMemoria } from '../src/plataforma/originales';
import { type BaseDePruebas, hayBase, prepararBase, RAIZ } from './ayuda/base';

/**
 * La fase 5 de la plataforma (decisión 89): cada visitante, su espacio. Se prueba por cada puerta de la web (el chat,
 * la consola, cumplimiento, Fuentes, los documentos, el informe, el enlace compartido y el acta del MCP) que lo que hace
 * un visitante no lo ve otro, y que los dos empiezan con la demo entera.
 */
const hay = await hayBase();
const HOY = '2026-12-14';

describe('la visita firmada', () => {
  const secreto = Buffer.alloc(32, 7);
  const ahora = new Date('2026-12-14T10:00:00Z');

  it('dice en qué espacio está y hasta cuándo, y nada más', () => {
    const v = firmarVisita(secreto, { espacio: '4c1567fa-ce2c-4161-bc66-d5a4905f230e', hasta: '2026-12-16T10:00:00.000Z' }, ahora);
    expect(leerVisitaFirmada(secreto, v, ahora)).toEqual({ espacio: '4c1567fa-ce2c-4161-bc66-d5a4905f230e', hasta: '2026-12-16T10:00:00.000Z' });
  });

  it('no vale tocada, con otro secreto, caducada ni más allá de una semana', () => {
    const v = firmarVisita(secreto, { espacio: 'demo', hasta: '2026-12-16T10:00:00.000Z' }, ahora);
    const [cuerpo, firma] = v.split('.');
    const otro = Buffer.from(JSON.stringify({ e: 'otro-espacio', x: '2026-12-16T10:00:00.000Z' })).toString('base64url');
    expect(leerVisitaFirmada(secreto, `${otro}.${firma}`, ahora)).toBeNull();
    expect(leerVisitaFirmada(Buffer.alloc(32, 8), v, ahora)).toBeNull();
    expect(leerVisitaFirmada(secreto, v, new Date('2026-12-17T00:00:00Z'))).toBeNull();
    expect(leerVisitaFirmada(secreto, `${cuerpo}.${firma}.x`, ahora)).toBeNull();
    const lejos = leerVisitaFirmada(secreto, firmarVisita(secreto, { espacio: 'demo', hasta: '2030-01-01T00:00:00.000Z' }, ahora), ahora);
    expect(lejos?.hasta).toBe('2026-12-21T10:00:00.000Z');
    expect(() => firmarVisita(secreto, { espacio: '../otro' })).toThrow();
  });
});

describe.skipIf(!hay)('un espacio por visitante, puerta por puerta', () => {
  let b: BaseDePruebas;
  let p: Plataforma;
  let V1: string;
  let V2: string;
  const originales = originalesEnMemoria();
  const como = (espacio: string, persona: string | null): Hedge => p.para({ espacio, persona });
  const cliente = (h: Hedge, alias: string) => ({ datos: h.datos, cliente: alias, controles: {}, hoy: HOY });

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_espacios', { sembrar: true, originales });
    p = plataformaEnPostgres({ app: b.app, originales, visitas: { horas: 2, maximo: 50 } });
    V1 = (await p.abrirEspacio()).espacio;
    V2 = (await p.abrirEspacio()).espacio;
  }, 300_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  it('cada visitante recibe un espacio vivo y distinto; uno que no existe no vale', async () => {
    expect(p.espacios).toBe('por_visitante');
    expect(new Set([V1, V2, b.plantilla]).size).toBe(3);
    const hasta = await p.espacioVivo(V1);
    expect(Math.round((Date.parse(hasta!) - Date.now()) / 3_600_000)).toBe(2);
    expect(await p.espacioVivo(b.plantilla)).toBe('siempre');
    expect(await p.espacioVivo('00000000-0000-4000-8000-000000000000')).toBeNull();
    expect(await p.espacioVivo('demo')).toBeNull();
  });

  it('los dos empiezan con la demo entera: las mismas personas y las mismas cifras', async () => {
    for (const e of [V1, V2]) {
      const dir = await como(e, null).personas.directorio();
      expect(dir.clientesDe('marta-r')).toEqual(['lucia-m', 'pablo-r', 'cliente-b', 'carmen-v']);
      const r = await ejecutarHerramienta('resumen_cartera', {}, cliente(como(e, 'lucia-m'), 'lucia-m'));
      expect(r.ok && r.cifras.find((c) => c.id === 'resumen.lucia.valor')?.valor).toBe('28910.04');
    }
  });

  it('el chat: la conversación y el recibo de un visitante no existen para el otro', async () => {
    const h = como(V1, 'lucia-m');
    const turno = (await h.conversaciones.tomar('lucia-m'))!;
    const r = await responderPlantilla(turno.conv, 'costes', cliente(h, 'lucia-m'));
    expect(await h.cerrarTurno(turno, {
      cierre: { visto: { cuando: `${HOY}T10:00:00.000Z`, pregunta: '¿Cuánto me cuestan mis fondos?', vista: { texto: r.texto } }, consultas: [] },
      recibo: { recibo: r.recibo!, pregunta: '¿Cuánto me cuestan mis fondos?' },
      cumplimiento: { quien: { cliente: 'lucia-m' }, pregunta: '¿Cuánto me cuestan mis fondos?', respuesta: r },
      trabajos: [],
    })).toBe(true);
    expect(await h.conversaciones.lista('lucia-m')).toHaveLength(1);
    expect(await h.turnos.recibo(r.recibo!.id)).not.toBeNull();
    const otro = como(V2, 'lucia-m');
    expect(await otro.conversaciones.lista('lucia-m')).toEqual([]);
    expect(await otro.turnos.recibo(r.recibo!.id)).toBeNull();
  });

  it('cumplimiento: cada uno ve el registro de su espacio', async () => {
    expect((await como(V1, 'ines-c').cumplimiento.respuestas()).map((x) => x.pregunta)).toEqual(['¿Cuánto me cuestan mis fondos?']);
    expect(await como(V2, 'ines-c').cumplimiento.respuestas()).toEqual([]);
  });

  it('la consola: un mensaje de Lucía a su gestora solo le llega en ese espacio', async () => {
    const antes = (await como(V2, 'marta-r').datos.hilos()).length;
    const r = await ejecutarHerramienta('derivar_a_gestor', { motivo: 'pide_gestor', resumen: 'Quiere hablar de su fondo de deuda con su gestora.' }, cliente(como(V1, 'lucia-m'), 'lucia-m'));
    expect(r.ok).toBe(true);
    const ctx = (e: string) => ({ datos: como(e, 'marta-r').datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b', 'carmen-v'], hoy: HOY });
    const m1 = await ejecutarHerramientaGestor('mensajes_clientes', {}, ctx(V1));
    const m2 = await ejecutarHerramientaGestor('mensajes_clientes', {}, ctx(V2));
    expect(JSON.stringify(m1)).toContain('fondo de deuda');
    expect(JSON.stringify(m2)).not.toContain('fondo de deuda');
    expect((await como(V2, 'marta-r').datos.hilos()).length).toBe(antes);
  });

  it('Fuentes: lo que Hedge aprende en un espacio no lo aprende en otro', async () => {
    await como(V1, 'marta-r').frases.apuntar('cliente', '¿qué tal van mis cosas?', 'como_voy', 'prueba');
    expect(await como(V1, 'marta-r').frases.todas()).toHaveLength(1);
    expect(await como(V2, 'marta-r').frases.todas()).toEqual([]);
  });

  it('los documentos: la ficha que sube un visitante no la abre el otro, aunque sea la misma persona', async () => {
    const bytes = await kidCompleto(F.valor, DETALLE_ATALAYA);
    const doc = (await leerDocumentoFondo('kid.pdf', bytes)).doc!;
    const subido = await como(V1, 'lucia-m').datos.fondosSubidos!.guardar('lucia-m', 'kid.pdf', doc, bytes);
    const abrir = (e: string, persona: string, fichero: string) => como(e, persona).datos.documento!(fichero);
    expect(await abrir(V1, 'lucia-m', subido.fichero)).not.toBeNull();
    expect(await abrir(V2, 'lucia-m', subido.fichero)).toBeNull();
    expect(await como(V2, 'lucia-m').datos.fondosSubidos!.de('lucia-m')).toEqual([]);
    // Los originales de la demo sí los abren los dos: se comparten por su huella, no se copian.
    const informe = 'Informe de la cartera.pdf';
    const a = await abrir(V1, 'marta-r', informe);
    expect(a?.bytes.byteLength).toBeGreaterThan(100_000);
    expect((await abrir(V2, 'marta-r', informe))?.bytes.byteLength).toBe(a?.bytes.byteLength);
  });

  it('el informe y las cifras: lo que cambia en un espacio no cambia en el otro ni en la plantilla', async () => {
    // Otro visitante, al que le falta una fila de su extracto antes de que nadie lo lea (los movimientos de un extracto
    // se recuerdan entre peticiones: no cambian nunca).
    const V3 = (await p.abrirEspacio()).espacio;
    await b.admin`delete from silver.movimientos where espacio_id = ${V3} and fila = 7`;
    const valor = async (e: string) => {
      const r = await ejecutarHerramienta('resumen_cartera', {}, cliente(como(e, 'lucia-m'), 'lucia-m'));
      return r.ok ? r.cifras.find((c) => c.id === 'resumen.lucia.valor')?.valor : null;
    };
    expect(await valor(V3)).not.toBe('28910.04');
    expect(await valor(V2)).toBe('28910.04');
    expect(await valor(b.plantilla)).toBe('28910.04');
    await b.admin`delete from plataforma.espacios where id = ${V3}`;
  });

  it('el enlace compartido: sabe de qué espacio es, y desde otro no existe', async () => {
    const h = como(V1, 'lucia-m');
    const r = await responderPlantilla(nuevaConversacion(), 'como_voy', cliente(h, 'lucia-m'));
    const sello = await h.sellos.crear({ cliente: 'lucia-m', nombre: 'Lucía M.', pregunta: '¿Cómo voy?', recibo: r.recibo!, cifras: [] });
    expect((await abrirCompartida(b.app, sello.id))?.espacio).toBe(V1);
    expect((await h.sellos.ver(sello.id)).estado).toBe('vigente');
    expect((await como(V2, 'lucia-m').sellos.ver(sello.id)).estado).toBe('no_existe');
  });

  it('sigue vivo mientras se usa: la web y el asistente lo alargan, y un acceso no se corta en su fecha de hoy (decisión 102)', async () => {
    const V = (await p.abrirEspacio()).espacio; // vive dos horas al abrirse
    const horas = async () => Math.round((Date.parse((await p.espacioVivo(V))!) - Date.now()) / 3_600_000);
    expect(await horas()).toBe(2);
    // Un acceso de 30 días: ya no lleva la fecha del espacio.
    const lucia = como(V, 'lucia-m');
    const token = await lucia.accesos.crear({ dias: 30 });
    if (!token.ok) throw new Error(token.motivo);
    expect(Math.round((Date.parse(token.acceso.caduca!) - Date.now()) / 86_400_000)).toBe(30);
    // Usarlo desde el asistente alarga el espacio a dos semanas desde ahora.
    expect(await p.accesoMcp(huellaDeToken(token.acceso.token))).toEqual({ espacio: V, persona: 'lucia-m' });
    expect(await horas()).toBe(14 * 24);
    // Abrir la web también (aquí, con 72 horas: no acorta lo que ya era más largo).
    const corta = plataformaEnPostgres({ app: b.app, originales, visitas: { seguirHoras: 72 } });
    expect(Date.parse((await corta.para({ espacio: V, persona: 'lucia-m' }).seguirEspacio())!)).toBeGreaterThan(Date.now() + 13 * 86_400_000);
    await b.admin`update plataforma.espacios set caduca_en = now() + interval '1 hour' where id = ${V}`;
    expect(await corta.para({ espacio: V, persona: 'lucia-m' }).seguirEspacio()).not.toBeNull();
    expect(await horas()).toBe(72);
    // La plantilla no caduca: no se toca. Y un espacio caducado no revive ni deja entrar a su token.
    expect(await como(b.plantilla, 'lucia-m').seguirEspacio()).toBe('siempre');
    await b.admin`update plataforma.espacios set caduca_en = now() - interval '1 minute' where id = ${V}`;
    await expect(lucia.seguirEspacio()).rejects.toThrow(/no existe o ha caducado/); // ni siquiera se entra
    expect(await p.accesoMcp(huellaDeToken(token.acceso.token))).toBeNull();
    expect(await p.espacioVivo(V)).toBeNull();
    expect((await caducarEspacios(b.admin, { originales })).espacios).toBe(1); // se va, y no cuenta en lo de después
  });

  it('no se abren más espacios de los que caben', async () => {
    const llena = plataformaEnPostgres({ app: b.app, originales, visitas: { maximo: 1 } });
    await expect(llena.abrirEspacio()).rejects.toBeInstanceOf(DemasiadosEspacios);
    // Con un solo espacio (FARO_ESPACIO), todos entran en el mismo y no se abre ninguno.
    const uno = plataformaEnPostgres({ app: b.app, originales, espacio: b.plantilla });
    expect(uno.espacios).toBe('uno');
    expect(await uno.abrirEspacio()).toEqual({ espacio: b.plantilla, hasta: null });
  });

  it('al caducar, se va con lo suyo y con los originales que ya no usa nadie; la demo y el otro siguen', async () => {
    const fichero = (await como(V1, 'lucia-m').datos.fondosSubidos!.de('lucia-m'))[0]!.fichero;
    const huella = (await b.admin<{ sha256: string }[]>`
      select f.sha256 from bronze.ficheros f join bronze.espacio_ficheros ef on ef.fichero_id = f.id where ef.espacio_id = ${V1} and ef.nombre = ${fichero}`)[0]!.sha256;
    expect(await originales.leer(huella)).not.toBeNull();
    await b.admin`update plataforma.espacios set caduca_en = now() - interval '1 minute' where id = ${V1}`;
    expect(await p.espacioVivo(V1)).toBeNull();
    const c = await caducarEspacios(b.admin, { originales });
    expect(c).toEqual({ espacios: 1, ficheros: 1, errores: [] });
    expect(await originales.leer(huella)).toBeNull();
    expect(await originales.leer((await b.admin<{ sha256: string }[]>`select sha256 from bronze.ficheros limit 1`)[0]!.sha256)).not.toBeNull();
    expect((await como(V2, 'lucia-m').conversaciones.lista('lucia-m'))).toEqual([]);
    expect(await p.espacioVivo(V2)).not.toBeNull();
  });
});

describe.skipIf(!hay)('un cliente de ejemplo que sube un visitante', () => {
  let b: BaseDePruebas;
  let p: Plataforma;
  let V: string;
  let otro: string;
  const originales = originalesEnMemoria();
  const como = (espacio: string, persona: string | null): Hedge => p.para({ espacio, persona });
  const bytesDe = (ruta: string) => new Uint8Array(readFileSync(join(RAIZ, ruta)));
  const trabajar = async () => {
    const hechos: string[] = [];
    const cola = colaDeServicio(b.admin);
    const hacer = trabajosDeHedge({ app: b.app, servicio: b.admin, originales, gestora: 'marta-r' });
    for (let r = await cola.unaVez(hacer); r; r = await cola.unaVez(hacer)) hechos.push(`${r.tipo}:${r.fin}${r.error ? ` ${r.error}` : ''}`);
    return hechos;
  };
  const subir = (ruta: string, ficha: FichaEjemplo, espacio = V) => como(espacio, null).subirEjemplo(ruta.split('/').at(-1)!, bytesDe(ruta), ficha);

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_ejemplos', { sembrar: true, originales });
    p = plataformaEnPostgres({ app: b.app, originales });
    V = (await p.abrirEspacio()).espacio;
    otro = (await p.abrirEspacio()).espacio;
  }, 300_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  it('se sube, se lee aparte y entra en su espacio como cliente de la gestora; en los demás no existe', async () => {
    const s = await subir('datos/ejemplos/Movimientos Pablo R.xlsx', { nombre: 'Ana Ejemplo', perfil: 'moderado', tipo: 'no_asesorada' });
    if (!s.ok) throw new Error(s.motivo);
    expect(s.ejemplo).toMatchObject({ estado: 'esperando', tipoFichero: 'xlsx', fichero: 'Movimientos Pablo R.xlsx' });
    expect(await trabajar()).toEqual(['ingerir_ejemplo:hecho']);
    const ej = (await como(V, null).ejemplos.uno(s.ejemplo.id))!;
    expect(ej).toMatchObject({ estado: 'listo', alias: 'ana-ejemplo', contenido: 'movimientos', errores: [] });
    expect(ej.filas).toBeGreaterThan(10);
    const dir = await como(V, null).personas.directorio();
    expect(dir.usuario('ana-ejemplo')).toMatchObject({ rol: 'cliente', nombre: 'Ana Ejemplo', gestor: 'marta-r' });
    expect(dir.clientesDe('marta-r')).toContain('ana-ejemplo');
    // Sus cifras, por el motor, como las de cualquiera: las de Pablo, que es el mismo extracto.
    const r = await ejecutarHerramienta('resumen_cartera', {}, { datos: como(V, 'ana-ejemplo').datos, cliente: 'ana-ejemplo', controles: {}, hoy: HOY });
    expect(r.ok && r.cifras.find((c) => c.id.endsWith('.valor'))?.valor).toBe('14996.42');
    // Ni el otro visitante ni la plantilla saben nada de ella.
    expect((await como(otro, null).personas.directorio()).usuario('ana-ejemplo')).toBeFalsy();
    expect(await como(otro, null).datos.cliente('ana-ejemplo')).toBeNull();
    expect(await como(b.plantilla, null).datos.cliente('ana-ejemplo')).toBeNull();
    expect(await como(otro, null).ejemplos.todos()).toEqual([]);
  });

  it('por su cuenta: sin gestora, y sin las herramientas de la banca privada', async () => {
    const s = await subir('datos/ejemplos/Movimientos Diego S.csv', { nombre: 'Bruno Ejemplo', perfil: 'dinamico', tipo: 'por_su_cuenta' });
    if (!s.ok) throw new Error(s.motivo);
    await trabajar();
    expect((await como(V, null).ejemplos.uno(s.ejemplo.id))?.estado).toBe('listo');
    expect((await como(V, null).personas.directorio()).usuario('bruno-ejemplo')?.gestor).toBeUndefined();
    expect((await como(V, 'bruno-ejemplo').datos.cliente('bruno-ejemplo'))?.canal).toBe('por_su_cuenta');
    const r = await ejecutarHerramienta('derivar_a_gestor', { motivo: 'pide_gestor', resumen: 'Quiere hablar con un gestor de su cartera.' }, { datos: como(V, 'bruno-ejemplo').datos, cliente: 'bruno-ejemplo', controles: {}, hoy: HOY });
    expect(r.ok).toBe(false);
  });

  it('un nombre que ya existe en el espacio no pisa a nadie', async () => {
    const s = await subir('datos/ejemplos/Movimientos Pablo R.xlsx', { nombre: 'Lucía M.', perfil: 'moderado', tipo: 'asesorada' });
    if (!s.ok) throw new Error(s.motivo);
    await trabajar();
    expect((await como(V, null).ejemplos.uno(s.ejemplo.id))?.alias).toBe('lucia-m-2');
    const lucia = await ejecutarHerramienta('resumen_cartera', {}, { datos: como(V, 'lucia-m').datos, cliente: 'lucia-m', controles: {}, hoy: HOY });
    expect(lucia.ok && lucia.cifras.find((c) => c.id === 'resumen.lucia.valor')?.valor).toBe('28910.04');
  });

  it('un fichero roto no entra: se dice por qué, con su fila, y no se da de alta nada', async () => {
    const roto = (await ficherosRotos(1)).find((r) => r.id === 'venta-de-mas')!;
    const s = await como(V, null).subirEjemplo('roto.csv', roto.bytes, { nombre: 'Carla Rota', perfil: 'moderado', tipo: 'no_asesorada' });
    if (!s.ok) throw new Error(s.motivo);
    await trabajar();
    const ej = (await como(V, null).ejemplos.uno(s.ejemplo.id))!;
    expect(ej.estado).toBe('no_entra');
    expect(ej.errores.join(' ')).toMatch(/fila \d+: .*solo hay/);
    expect(await como(V, null).datos.cliente('carla-rota')).toBeNull();
    expect((await como(V, null).personas.directorio()).usuario('carla-rota')).toBeFalsy();
  });

  it('lo que no es un extracto ni se guarda ni se encola; y hay un máximo por espacio', async () => {
    const trabajos = async () => (await b.admin<{ n: number }[]>`select count(*)::int as n from plataforma.trabajos where espacio_id = ${V}`)[0]!.n;
    const antes = await trabajos();
    const bomba = await como(V, null).subirEjemplo('x.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]), { nombre: 'Xavi', perfil: 'moderado', tipo: 'asesorada' });
    expect(bomba).toEqual({ ok: false, motivo: expect.stringMatching(/Excel antiguo/) });
    expect(await trabajos()).toBe(antes);
    expect(fichaDeEjemplo({ nombre: '1', perfil: 'moderado', tipo: 'asesorada' })).toMatch(/nombre/);
    expect(fichaDeEjemplo({ nombre: 'Ana', perfil: 'temerario', tipo: 'asesorada' })).toMatch(/perfil/);
    expect(fichaDeEjemplo({ nombre: 'Ana', perfil: 'moderado', tipo: 'gestionada' })).toMatch(/cómo invierte/);
    expect(fichaDeEjemplo({ nombre: '  Ana\u0000   López ', perfil: 'moderado', tipo: 'asesorada' })).toEqual({ nombre: 'Ana López', perfil: 'moderado', tipo: 'asesorada' });
    while ((await como(V, null).ejemplos.todos()).length < MAX_EJEMPLOS) {
      const s = await subir('datos/ejemplos/Movimientos Diego S.csv', { nombre: 'Otro', perfil: 'moderado', tipo: 'no_asesorada' });
      expect(s.ok).toBe(true);
    }
    expect(await subir('datos/ejemplos/Movimientos Diego S.csv', { nombre: 'Uno más', perfil: 'moderado', tipo: 'no_asesorada' })).toEqual({ ok: false, motivo: expect.stringMatching(/empieza otra vez/) });
    // Un trabajo repetido (tras una caída) no da de alta dos veces.
    const hechos = await trabajar();
    expect(hechos.every((h) => h === 'ingerir_ejemplo:hecho')).toBe(true);
  });

  it('con un solo espacio (o en ficheros) no se suben ejemplos desde la web', async () => {
    const uno = plataformaEnPostgres({ app: b.app, originales, espacio: b.plantilla });
    expect(await uno.para({ espacio: b.plantilla, persona: null }).subirEjemplo('a.csv', new Uint8Array([65]), { nombre: 'Ana', perfil: 'moderado', tipo: 'asesorada' }))
      .toEqual({ ok: false, motivo: expect.stringMatching(/visitante/) });
  });
});

describe.skipIf(!hay)('tus datos: un espacio vacío (decisión 93)', () => {
  let b: BaseDePruebas;
  let p: Plataforma;
  let T: string;
  const originales = originalesEnMemoria();
  const como = (espacio: string, persona: string | null): Hedge => p.para({ espacio, persona });
  const trabajar = async () => {
    const cola = colaDeServicio(b.admin);
    const hacer = trabajosDeHedge({ app: b.app, servicio: b.admin, originales, gestora: 'marta-r' });
    while (await cola.unaVez(hacer));
  };

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_tus_datos', { sembrar: true, originales });
    p = plataformaEnPostgres({ app: b.app, originales, visitas: { horas: 2, maximo: 50 } });
    T = (await p.abrirEspacio({ vacio: true })).espacio;
  }, 300_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  it('empieza sin ningún cliente: solo la gestora y cumplimiento, con lo de la entidad', async () => {
    const dir = await como(T, null).personas.directorio();
    expect(dir.todas().map(([a, u]) => `${a}:${u.rol}`).sort()).toEqual(['ines-c:cumplimiento', 'marta-r:gestor']);
    expect(await como(T, null).datos.cliente('lucia-m')).toBeNull();
    const n = async (tabla: string) => (await b.admin.unsafe<{ n: number }[]>(`select count(*)::int as n from ${tabla} where espacio_id = $1`, [T]))[0]!.n;
    expect(await n('sec.clientes')).toBe(0);
    expect(await n('silver.movimientos')).toBe(0);
    expect(await n('agent.hilos')).toBe(0);
    expect(await n('ref.documentos')).toBeGreaterThan(0);
    const mis = await ejecutarHerramientaGestor('mis_clientes', {}, { datos: como(T, 'marta-r').datos, gestor: 'marta-r', clientes: [], hoy: HOY });
    expect(mis.ok).toBe(true);
  });

  it('con un extracto de un banco inventado (no del reto): cartera, impuestos, informe del año y una propuesta, cada cifra con su fuente', async () => {
    const bytes = new Uint8Array(readFileSync(join(RAIZ, 'datos/corpus/northbridge-securities.xlsx')));
    const s = await como(T, null).subirEjemplo('northbridge-securities.xlsx', bytes, { nombre: 'Tú', perfil: 'moderado', tipo: 'asesorada' });
    if (!s.ok) throw new Error(s.motivo);
    await trabajar();
    const ej = (await como(T, null).ejemplos.uno(s.ejemplo.id))!;
    expect(ej, ej.errores.join(' · ')).toMatchObject({ estado: 'listo', alias: 'tu' });
    const ctx = { datos: como(T, 'tu').datos, cliente: 'tu', controles: {}, hoy: HOY };
    const r = await ejecutarHerramienta('resumen_cartera', {}, ctx);
    if (!r.ok) throw new Error(r.mensaje);
    // El corpus es la cartera de Lucía escrita por otro banco: el motor tiene que dar lo mismo.
    expect(r.cifras.find((c) => c.id.endsWith('.valor'))?.valor).toBe('28910.04');
    expect(r.cifras.every((c) => c.evidencias.length > 0)).toBe(true);
    for (const [nombre, entrada] of [['fiscalidad', {}], ['borrador_renta', {}], ['periodo', {}], ['comparar_con_modelo', {}], ['eventos', {}], ['vision_comite', {}]] as const) {
      const x = await ejecutarHerramienta(nombre, entrada, ctx);
      expect(x.ok, `${nombre}: ${x.ok ? '' : x.mensaje}`).toBe(true);
    }
    const cartera = (await ctx.datos.cliente('tu'))!.carteras[0]!.id;
    const isin = r.ok ? (r.datos as { carteras: { posiciones?: { isin: string }[] }[] }).carteras[0]?.posiciones?.[0]?.isin : undefined;
    const prop = await ejecutarHerramienta('simular_operacion', { cartera, operaciones: [{ tipo: 'venta', isin: isin ?? 'IE0032620787', todo: true }] }, ctx);
    expect(prop.ok, prop.ok ? '' : prop.mensaje).toBe(true);
    // La gestora de ejemplo la ve como suya; en la plantilla no existe.
    expect((await como(T, null).personas.directorio()).clientesDe('marta-r')).toEqual(['tu']);
    expect(await como(b.plantilla, null).datos.cliente('tu')).toBeNull();
  });

  it('«Borrar mis datos ahora»: deja de valer al momento y se borra con lo que subió; la plantilla no se cierra así', async () => {
    expect(await p.cerrarEspacio(b.plantilla)).toBe(false);
    expect(await p.cerrarEspacio('no-es-un-espacio')).toBe(false);
    expect(await p.cerrarEspacio(T)).toBe(true);
    expect(await p.espacioVivo(T)).toBeNull();
    expect(await p.cerrarEspacio(T)).toBe(false);
    const c = await caducarEspacios(b.admin, { originales });
    expect(c.espacios).toBe(1);
    expect((await b.admin<{ n: number }[]>`select count(*)::int as n from sec.clientes where espacio_id = ${T}`)[0]!.n).toBe(0);
    expect(await p.espacioVivo(b.plantilla)).toBe('siempre');
  });
});
