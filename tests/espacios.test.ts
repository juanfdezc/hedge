import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FONDOS_INVENTADOS as F, DETALLE_ATALAYA, kidCompleto } from '../evals/kids';
import { nuevaConversacion, responderPlantilla } from '../src/agente';
import { ejecutarHerramienta } from '../src/herramientas';
import { ejecutarHerramientaGestor } from '../src/herramientas/gestor';
import { leerDocumentoFondo } from '../src/ingesta/fondo';
import { DemasiadosEspacios, firmarVisita, type Hedge, leerVisitaFirmada, type Plataforma } from '../src/plataforma';
import { abrirCompartida } from '../src/plataforma/almacenes-postgres';
import { caducarEspacios } from '../src/plataforma/espacios';
import { plataformaEnPostgres } from '../src/plataforma/hedge-postgres';
import { originalesEnMemoria } from '../src/plataforma/originales';
import { type BaseDePruebas, hayBase, prepararBase } from './ayuda/base';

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
