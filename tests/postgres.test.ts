import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cifrasSelladas, comprobarRecibo, nuevaConversacion, rehacerFija, responderPlantilla, Sellos } from '../src/agente';
import { type Cajon, cajonEnMemoria, cortar, limpiarTextos, textoLimpio } from '../src/almacen';
import type { Lunes } from '../src/lunes';
import { abrirCompartida, almacenesEn, topesEn } from '../src/plataforma/almacenes-postgres';
import type { NovedadApuntada } from '../src/plataforma/estado';
import { type Limites, SIN_LIMITES } from '../src/plataforma/topes';
import { ActasEnCajon, type ActaReunion, type Compromiso, DatosLocales, type EmpresasAprendidas, type Hilo, Hilos, MemoriaEnCajones, type Nota, type Objetivo, type Vigia } from '../src/herramientas';
import { type FormatoGuardado, FormatosEnCajon } from '../src/ingesta/mapeo-asistido';
import { cajonEnPostgres, diarioEnPostgres, DocumentoNoGuardable, SinPermiso } from '../src/plataforma/almacen-postgres';
import { conectar } from '../src/plataforma/base';
import { type Entrada, entradaA, entradaDePlataforma } from '../src/plataforma/entrada';
import { type BaseDePruebas, hayBase, prepararBase, RAIZ } from './ayuda/base';
import { contratoActas } from './contrato/actas';
import { contratoCajon, type Doc } from './contrato/cajon';
import { contratoDiario, type Linea } from './contrato/diario';
import { contratoFormatos } from './contrato/formatos';
import { contratoHilos } from './contrato/hilos';
import { contratoMemoria } from './contrato/memoria';

/**
 * La puerta de Postgres (docs/plataforma.md §7, fase 3): el cajón y el diario pasan el mismo contrato que los de
 * memoria y fichero, y con ellos cada almacén. Además, lo que solo pasa en la base: las políticas, dos instancias a la
 * vez y un rol que no debe entrar. Sin base local (pnpm base arrancar), se saltan.
 */
const hay = await hayBase();

describe.skipIf(!hay)('la puerta de Postgres: cajón y diario', () => {
  let b: BaseDePruebas;
  /** El último espacio creado, para «volver a abrir» lo mismo. */
  let ultimo = '';
  const sistema = (espacio: string): Entrada => entradaA(b.app, { espacio, persona: null });
  const nuevo = async () => sistema((ultimo = await b.espacioNuevo()));

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_puerta');
    // Dos almacenes de prueba, hechos como los de verdad: de todo el espacio, sin dueño.
    await b.admin`select plataforma.crear_cajon('agent', 'prueba_cajon')`;
    await b.admin`select plataforma.crear_diario('agent', 'prueba_diario')`;
  }, 120_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  describe('el contrato del cajón', () => {
    contratoCajon(async () => cajonEnPostgres<Doc>(await nuevo(), 'agent.prueba_cajon'), () => cajonEnPostgres<Doc>(sistema(ultimo), 'agent.prueba_cajon'));
  });

  describe('el contrato del cajón, sin espacio (los contadores de los topes)', () => {
    contratoCajon(async () => {
      await b.admin`delete from plataforma.consumo`;
      return cajonEnPostgres<Doc>(entradaDePlataforma(b.app), 'plataforma.consumo', { sinEspacio: true });
    }, () => cajonEnPostgres<Doc>(entradaDePlataforma(b.app), 'plataforma.consumo', { sinEspacio: true }));
  });

  describe('el contrato del diario', () => {
    contratoDiario(async () => diarioEnPostgres<Linea>(await nuevo(), 'agent.prueba_diario'), () => diarioEnPostgres<Linea>(sistema(ultimo), 'agent.prueba_diario'));
  });

  describe('lo que solo pasa en la base', () => {
    it('dos espacios con la misma clave: cada uno, su documento', async () => {
      const [a, c] = [cajonEnPostgres<Doc>(await nuevo(), 'agent.prueba_cajon'), cajonEnPostgres<Doc>(await nuevo(), 'agent.prueba_cajon')];
      await a.cambiar('x', () => ({ id: 'x', veces: 1 }));
      await c.cambiar('x', () => ({ id: 'x', veces: 2 }));
      expect((await a.leer('x'))!.veces).toBe(1);
      expect(await c.todos()).toEqual([{ id: 'x', veces: 2 }]);
      // Y cada uno numera lo suyo.
      await a.crear('doc-', (id) => ({ id, veces: 0 }));
      expect((await c.crear('doc-', (id) => ({ id, veces: 0 }))).id).toBe('doc-1');
    });

    it('dos instancias de la web a la vez sobre la misma clave: no se pierde ningún cambio', async () => {
      const otra = conectar(b.direccion, { max: 4, como: 'faro_app' });
      try {
        const espacio = await b.espacioNuevo();
        const una = cajonEnPostgres<Doc>(sistema(espacio), 'agent.prueba_cajon');
        const dos = cajonEnPostgres<Doc>(entradaA(otra, { espacio, persona: null }), 'agent.prueba_cajon');
        // La clave aún no existe: el primero la crea y los demás esperan a verla.
        await Promise.all(Array.from({ length: 30 }, (_, i) => (i % 2 ? una : dos).cambiar('a', (x) => ({ id: 'a', veces: (x?.veces ?? 0) + 1 }))));
        expect((await una.leer('a'))!.veces).toBe(30);
        const hechos = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? una : dos).crear('doc-', (id) => ({ id, veces: 0 }))));
        expect(new Set(hechos.map((d) => d.id)).size).toBe(20);
        const d1 = diarioEnPostgres<Linea>(sistema(espacio), 'agent.prueba_diario');
        const d2 = diarioEnPostgres<Linea>(entradaA(otra, { espacio, persona: null }), 'agent.prueba_diario');
        await Promise.all(Array.from({ length: 30 }, (_, i) => (i % 2 ? d1 : d2).anadir((u, n) => ({ n: n + 1, anterior: u?.n ?? null, texto: `l${i}` }))));
        expect((await d1.todas()).map((l) => [l.n, l.anterior])).toEqual(Array.from({ length: 30 }, (_, i) => [i + 1, i || null]));
      } finally {
        await otra.end({ timeout: 2 });
      }
    });

    it('si la función falla, no se guarda nada y la clave queda libre', async () => {
      const c = cajonEnPostgres<Doc>(await nuevo(), 'agent.prueba_cajon');
      await c.cambiar('a', () => ({ id: 'a', veces: 1 }));
      await expect(c.cambiar('a', () => { throw new Error('se rompe'); })).rejects.toThrow('se rompe');
      expect(await c.cambiar('a', (x) => ({ ...x!, veces: x!.veces + 1 }))).toEqual({ id: 'a', veces: 2 });
    });

    it('lo que no es JSON se va al guardar, como en un fichero; un carácter nulo no se guarda', async () => {
      const c = cajonEnPostgres<Doc & { extra?: unknown }>(await nuevo(), 'agent.prueba_cajon');
      const guardado = await c.cambiar('a', () => ({ id: 'a', veces: 1, extra: undefined }));
      expect(Object.keys(guardado!)).toEqual(['id', 'veces']);
      await expect(c.cambiar('b', () => ({ id: 'b\u0000', veces: 1 }))).rejects.toBeInstanceOf(DocumentoNoGuardable);
      await expect(c.cambiar('b', () => ({ id: '😀'.slice(0, 1), veces: 1 }))).rejects.toBeInstanceOf(DocumentoNoGuardable);
      expect(await c.leer('b')).toBeNull();
      // Escrito con sus letras (barra, u, ceros) no es un carácter nulo: se guarda. Y un emoji entero, también.
      const raro = { id: 'barra \\u0000 y 😀', veces: 1 };
      expect(await c.cambiar('c', () => raro)).toEqual(raro);
      expect(await c.leer('c')).toEqual(raro);
      // Limpio y cortado con cuidado, sí se guarda.
      const limpio = { id: cortar(textoLimpio('nulo\u0000 y medio 😀'), 14), veces: 1 };
      expect(limpio.id).toBe('nulo y medio ');
      expect(await c.cambiar('d', () => limpio)).toEqual(limpio);
    });

    it('limpiar los textos de un valor: quita lo que la base no guarda y deja igual lo demás', () => {
      const bien = { a: 'hola', b: [1, 'dos', { c: null }], d: 3.5 };
      expect(limpiarTextos(bien)).toBe(bien);
      expect(limpiarTextos({ 'cla\u0000ve': ['x\u0000', { y: '😀'.slice(1) }], z: true })).toEqual({ clave: ['x', { y: '\ufffd' }], z: true });
      expect(cortar('ab😀cd', 3)).toBe('ab');
      expect(cortar('ab😀cd', 4)).toBe('ab😀');
      expect(cortar('abc', 10)).toBe('abc');
    });

    it('con un máximo, el diario da las últimas, pero en la base no se borra ninguna', async () => {
      const espacio = await b.espacioNuevo();
      const d = diarioEnPostgres<Linea>(sistema(espacio), 'agent.prueba_diario', { max: 3 });
      const cuantasVio: number[] = [];
      for (let i = 1; i <= 5; i++) await d.anadir((_, n) => (cuantasVio.push(n), { n: i, anterior: null, texto: `l${i}` }));
      expect((await d.todas()).map((l) => l.n)).toEqual([3, 4, 5]);
      expect(cuantasVio).toEqual([0, 1, 2, 3, 3]);
      expect(await diarioEnPostgres<Linea>(sistema(espacio), 'agent.prueba_diario').todas()).toHaveLength(5);
    });

    it('con un rol que se salta las políticas, la web no entra', async () => {
      const c = cajonEnPostgres<Doc>(entradaA(b.admin, { espacio: await b.espacioNuevo(), persona: null }), 'agent.prueba_cajon');
      await expect(c.todos()).rejects.toThrow(/se salta las políticas/);
      await expect(c.cambiar('a', () => ({ id: 'a', veces: 1 }))).rejects.toThrow(/faro_app/);
    });

    it('no se abre un cajón sobre algo que no es el nombre de una tabla, ni sin espacio el que lo lleva', () => {
      const e = sistema(b.plantilla);
      expect(() => cajonEnPostgres(e, 'agent.hilos; drop table x')).toThrow();
      expect(() => cajonEnPostgres(e, 'hilos')).toThrow();
      expect(() => cajonEnPostgres(e, 'plataforma.consumo', { sinEspacio: true })).toThrow();
      expect(() => cajonEnPostgres(entradaDePlataforma(b.app), 'agent.hilos')).toThrow();
      expect(() => diarioEnPostgres(entradaDePlataforma(b.app), 'agent.cumplimiento')).toThrow();
    });

    it('a un espacio que no existe o a una persona que no está, no se entra', async () => {
      const c = cajonEnPostgres<Doc>(entradaA(b.app, { espacio: '00000000-0000-0000-0000-000000000000', persona: null }), 'agent.prueba_cajon');
      await expect(c.todos()).rejects.toThrow(/no existe o ha caducado/);
      const d = cajonEnPostgres<Doc>(entradaA(b.app, { espacio: await b.espacioNuevo({ personas: true }), persona: 'nadie' }), 'agent.prueba_cajon');
      await expect(d.todos()).rejects.toThrow(/no está en este espacio/);
    });
  });

  describe('cada almacén, con sus reglas, sobre Postgres', () => {
    describe('hilos', () => {
      contratoHilos(async () => new Hilos(cajonEnPostgres<Hilo>(await nuevo(), 'agent.hilos')));
    });

    const memoria = (e: Entrada) => new MemoriaEnCajones({
      objetivos: cajonEnPostgres<Objetivo>(e, 'agent.objetivos'), vigias: cajonEnPostgres<Vigia>(e, 'agent.vigias'),
      compromisos: cajonEnPostgres<Compromiso>(e, 'agent.compromisos'), notas: cajonEnPostgres<Nota>(e, 'agent.notas'),
    });
    describe('memoria', () => {
      contratoMemoria(async () => memoria(await nuevo()), () => memoria(sistema(ultimo)));
    });

    describe('actas', () => {
      contratoActas(async () => new ActasEnCajon(cajonEnPostgres<ActaReunion>(await nuevo(), 'agent.actas')), () => new ActasEnCajon(cajonEnPostgres<ActaReunion>(sistema(ultimo), 'agent.actas')));
    });

    describe('formatos', () => {
      contratoFormatos(async () => new FormatosEnCajon(cajonEnPostgres<FormatoGuardado>(await nuevo(), 'ref.formatos')), () => new FormatosEnCajon(cajonEnPostgres<FormatoGuardado>(sistema(ultimo), 'ref.formatos')));
    });
  });

  describe('cada uno, lo suyo: los mismos almacenes, entrando como una persona', () => {
    let espacio = '';
    const como = (persona: string): Entrada => entradaA(b.app, { espacio, persona });
    const hilosDe = (persona: string) => new Hilos(cajonEnPostgres<Hilo>(como(persona), 'agent.hilos'));
    const memoriaDe = (persona: string) => new MemoriaEnCajones({
      objetivos: cajonEnPostgres<Objetivo>(como(persona), 'agent.objetivos'), vigias: cajonEnPostgres<Vigia>(como(persona), 'agent.vigias'),
      compromisos: cajonEnPostgres<Compromiso>(como(persona), 'agent.compromisos'), notas: cajonEnPostgres<Nota>(como(persona), 'agent.notas'),
    });
    beforeAll(async () => {
      espacio = await b.espacioNuevo({ personas: true });
    });

    it('el número de un hilo cuenta también los que quien lo abre no ve', async () => {
      const lucia = hilosDe('lucia-m');
      const pablo = hilosDe('pablo-r');
      const marta = hilosDe('marta-r');
      const abrir = (h: Hilos, cliente: string) => h.abrirHilo({ cliente, cartera: null, tipo: 'consulta', motivo: 'duda', texto: `Soy ${cliente}.` });
      expect((await abrir(lucia, 'lucia-m')).id).toBe('hilo-1');
      expect((await abrir(pablo, 'pablo-r')).id).toBe('hilo-2');
      expect((await abrir(lucia, 'lucia-m')).id).toBe('hilo-3');
      // Cada cliente ve los suyos; su gestora, los de los dos.
      expect((await lucia.hilos()).map((h) => h.id)).toEqual(['hilo-3', 'hilo-1']);
      expect((await pablo.hilos()).map((h) => h.id)).toEqual(['hilo-2']);
      expect((await marta.hilos()).map((h) => h.id)).toEqual(['hilo-3', 'hilo-2', 'hilo-1']);
      // Diego invierte por su cuenta: no es cliente de Marta.
      expect((await abrir(hilosDe('diego-s'), 'diego-s')).id).toBe('hilo-4');
      expect(await marta.hilos()).toHaveLength(3);
    });

    it('la gestora contesta el hilo de su cliente, y a él le llega; el de otro no lo toca nadie más', async () => {
      const marta = hilosDe('marta-r');
      expect((await marta.responderHilo('hilo-1', { quien: 'marta-r', texto: 'Lo miro mañana.' }))!.estado).toBe('respondido');
      expect((await hilosDe('lucia-m').avisosCliente('lucia-m')).map((m) => m.texto)).toEqual(['Lo miro mañana.']);
      // Para Pablo, el hilo de Lucía no existe: contestarlo no hace nada.
      expect(await hilosDe('pablo-r').responderHilo('hilo-1', { quien: 'pablo-r', texto: 'Me cuelo.' })).toBeNull();
      // Y abrir un hilo a nombre de otro no se puede.
      await expect(hilosDe('pablo-r').abrirHilo({ cliente: 'lucia-m', cartera: null, tipo: 'consulta', motivo: 'duda', texto: 'Soy Lucía, de verdad.' })).rejects.toBeInstanceOf(SinPermiso);
      expect(await hilosDe('lucia-m').hilos()).toHaveLength(2);
    });

    it('los objetivos y los vigías son del cliente: su gestora no los ve ni entrando a la base', async () => {
      const lucia = memoriaDe('lucia-m');
      const o = await lucia.apuntarObjetivo({ cliente: 'lucia-m', cartera: null, tipo: 'meta', titulo: 'Un piso', importe: '40000', fecha: '2029-12-31', desde: '2026-01-01', origen: 'cliente' } as Parameters<typeof lucia.apuntarObjetivo>[0]);
      expect(o.id).toBe('obj-1');
      expect(await lucia.objetivos('lucia-m')).toHaveLength(1);
      expect(await memoriaDe('marta-r').objetivos('lucia-m')).toEqual([]);
      expect(await memoriaDe('pablo-r').objetivos('lucia-m')).toEqual([]);
      expect(await memoriaDe('ines-c').objetivos('lucia-m')).toEqual([]);
      // Otro no lo puede olvidar por ella, y el suyo lleva el número siguiente aunque no vea el primero.
      expect(await memoriaDe('pablo-r').olvidarObjetivo('lucia-m', o.id)).toBeNull();
      expect((await memoriaDe('pablo-r').apuntarObjetivo({ ...o, cliente: 'pablo-r' })).id).toBe('obj-2');
      // La gestora no apunta objetivos a su cliente (decisión 70).
      await expect(memoriaDe('marta-r').apuntarObjetivo({ ...o, cliente: 'lucia-m' })).rejects.toBeInstanceOf(SinPermiso);
    });

    it('lo que la gestora promete lo ven los dos; solo ella lo apunta y lo cierra. Sus notas, solo ella', async () => {
      const marta = memoriaDe('marta-r');
      const lucia = memoriaDe('lucia-m');
      const c = await marta.apuntarCompromiso({ cliente: 'lucia-m', gestor: 'marta-r', texto: 'Mandarle la comparativa.', vence: '2026-12-20', comprobar: 'manual' } as Parameters<typeof marta.apuntarCompromiso>[0]);
      expect(await lucia.compromisos({ cliente: 'lucia-m' })).toEqual([c]);
      expect(await memoriaDe('pablo-r').compromisos()).toEqual([]);
      // La clienta lo ve, pero cerrarlo «como su gestora» no cambia nada, y apuntarse uno no se puede.
      expect(await lucia.cerrarCompromiso('lucia-m', c.id, 'hecho')).toBeNull();
      await expect(lucia.cerrarCompromiso('marta-r', c.id, 'hecho')).rejects.toBeInstanceOf(SinPermiso);
      await expect(lucia.apuntarCompromiso({ ...c })).rejects.toBeInstanceOf(SinPermiso);
      expect((await marta.cerrarCompromiso('marta-r', c.id, 'hecho'))!.hecho).toBeTruthy();
      const n = await marta.apuntarNota({ cliente: 'lucia-m', gestor: 'marta-r', texto: 'Prefiere el correo.' });
      expect(await marta.notas('lucia-m', 'marta-r')).toEqual([n]);
      expect(await lucia.notas('lucia-m', 'marta-r')).toEqual([]);
      expect(await memoriaDe('ines-c').notas('lucia-m', 'marta-r')).toEqual([]);
    });

    it('el acta la ven igual el cliente y su gestora; otro cliente, no', async () => {
      const actas = (p: string) => new ActasEnCajon(cajonEnPostgres<ActaReunion>(como(p), 'agent.actas'));
      const a = await actas('marta-r').guardar({ cliente: 'lucia-m', gestor: 'marta-r', fecha: '2026-12-02', hoja: [], resumen: 'Hablamos.', sinComprobar: [], acuerdos: [] });
      expect(a.id).toBe('acta-1');
      expect(await actas('lucia-m').una(a.id)).toEqual(a);
      expect(await actas('pablo-r').una(a.id)).toBeNull();
      await actas('lucia-m').marcarVista('lucia-m', a.id);
      expect((await actas('marta-r').una(a.id))!.vista).toBeTruthy();
    });
  });
});

describe.skipIf(!hay)('la puerta de Postgres: los demás almacenes, entrando como cada persona', () => {
  let b: BaseDePruebas;
  let espacio = '';
  let datos: DatosLocales;
  const de = (persona: string | null) => almacenesEn(entradaA(b.app, { espacio, persona }));
  const fija = (cliente: string, id: string) => responderPlantilla(nuevaConversacion(), id, { datos, cliente, hoy: '2026-12-14' });

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_almacenes');
    espacio = await b.espacioNuevo({ personas: true });
    datos = await DatosLocales.crear(RAIZ);
  }, 120_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  it('lo aprendido es del espacio: cualquiera lo propone con su pregunta y lo usa; decide la gestora', async () => {
    const f = await de('lucia-m').frases().apuntar('cliente', '¿Qué tal van mis inversiones?', 'resumen', 'claude-haiku-5-5');
    expect(f.estado).toBe('propuesta');
    expect(await de('pablo-r').frases().aprobada('cliente', '¿Qué tal van mis inversiones?', () => true)).toBeNull();
    expect((await de('marta-r').frases().decidir('cliente', f.frase, 'aprobada'))!.estado).toBe('aprobada');
    expect(await de('pablo-r').frases().aprobada('cliente', '¿qué tal van mis inversiones?', () => true)).toBe('resumen');
    expect(await de('lucia-m').escritas().todas()).toEqual([]);
    // Qué empresa es cada nombre y cómo se lee un banco: lo lee cualquiera; lo apunta el sistema o la gestora.
    const empresa: Parameters<EmpresasAprendidas['apuntar']>[0] = { nombre: 'Banco Bilbao Vizcaya', empresa: 'BBVA', estado: 'verificada', propuso: 'OpenFIGI', porque: 'El mismo valor por su nombre.' };
    await expect(de('lucia-m').empresasAprendidas().apuntar(empresa)).rejects.toBeInstanceOf(SinPermiso);
    const apuntada = await de(null).empresasAprendidas().apuntar(empresa);
    expect((await de('lucia-m').empresasAprendidas().usable('banco bilbao vizcaya'))?.clave).toBe(apuntada.clave);
  });

  it('lo aprendido se cuenta, no se decide (decisión 100): un cliente usa lo aprobado sin error y no lo puede cambiar', async () => {
    const pregunta = '¿Cómo van mis cosas este mes?';
    const f = await de('lucia-m').frases().apuntar('cliente', pregunta, 'como_voy', 'claude-haiku-5-5');
    await de('marta-r').frases().decidir('cliente', f.frase, 'aprobada');
    // Usarla: Hedge suma una vez como el cliente que pregunta. Antes daba SinPermiso y el cliente veía un error.
    const ya = (await de('pablo-r').frases().buscar('cliente', pregunta))!;
    await de('pablo-r').frases().contar(ya);
    // A un cliente al que la aprobada no le vale, el enrutador le elige otra: cuenta, y la aprobada sigue como la dejó ella.
    await de('diego-s').frases().apuntar('cliente', pregunta, 'resumen', 'claude-haiku-5-5');
    const ahora = (await de('marta-r').frases().buscar('cliente', pregunta))!;
    expect([ahora.estado, ahora.plantilla, ahora.veces]).toEqual(['aprobada', 'como_voy', 3]);
    // Por el cajón, a mano: un cliente no la descarta, no le cambia la respuesta, no aprueba otra ni separa lo que se lee.
    const cajon = (persona: string) => cajonEnPostgres<Record<string, unknown>>(entradaA(b.app, { espacio, persona }), 'agent.frases');
    const k = `cliente|${ahora.frase}`;
    await expect(cajon('lucia-m').cambiar(k, (d) => ({ ...d!, estado: 'descartada' }))).rejects.toBeInstanceOf(SinPermiso);
    await expect(cajon('lucia-m').cambiar(k, (d) => ({ ...d!, plantilla: 'renta' }))).rejects.toBeInstanceOf(SinPermiso);
    const otra = await de('lucia-m').frases().apuntar('cliente', '¿Y lo mío qué tal?', 'como_voy', 'claude-haiku-5-5');
    await expect(cajon('lucia-m').cambiar(`cliente|${otra.frase}`, (d) => ({ ...d!, estado: 'aprobada' }))).rejects.toBeInstanceOf(SinPermiso);
    await expect(b.app.begin(async (t) => {
      await t`select plataforma.entrar(${espacio}::uuid, 'lucia-m')`;
      const r = await t`update agent.frases set escrito = ${JSON.stringify({ ...ahora, plantilla: 'renta' })}::json where clave = ${k}`;
      return r.count;
    })).rejects.toThrow(/no coinciden/);
    // Las plantillas escritas, igual: un cliente cuenta una aprobada y no la toca.
    const ce = (persona: string) => cajonEnPostgres<Record<string, unknown>>(entradaA(b.app, { espacio, persona }), 'agent.escritas');
    await ce('lucia-m').cambiar('cliente|cuanto llevo', () => ({ id: 'e-prueba', para: 'cliente', frase: 'cuanto llevo', estado: 'propuesta', veces: 2, ultima: 'x' }));
    await ce('marta-r').cambiar('cliente|cuanto llevo', (d) => ({ ...d!, estado: 'aprobada' }));
    await ce('pablo-r').cambiar('cliente|cuanto llevo', (d) => ({ ...d!, veces: Number(d!.veces) + 1, ultima: 'y' }));
    await expect(ce('pablo-r').cambiar('cliente|cuanto llevo', (d) => ({ ...d!, estado: 'descartada' }))).rejects.toBeInstanceOf(SinPermiso);
    expect(await ce('marta-r').leer('cliente|cuanto llevo')).toMatchObject({ estado: 'aprobada', veces: 3 });
  });

  it('una respuesta compartida por enlace: la crea y la retira su cliente; el enlace la abre sin sesión', async () => {
    const r = await fija('lucia-m', 'renta');
    const cifras = (await cifrasSelladas(r.recibo!, datos))!;
    const s = await de('lucia-m').sellos().crear({ cliente: 'lucia-m', nombre: 'Lucía M.', pregunta: '¿Qué declaro?', recibo: r.recibo!, cifras });
    expect((await de('lucia-m').sellos().de('lucia-m')).map((x) => x.id)).toEqual([s.id]);
    // Su gestora y otro cliente no la ven por el cajón; el que tiene el enlace, sí, y la cuenta se repite igual.
    expect((await de('marta-r').sellos().ver(s.id)).estado).toBe('no_existe');
    expect((await de('pablo-r').sellos().ver(s.id)).estado).toBe('no_existe');
    const abierta = (await abrirCompartida(b.app, s.id))!;
    expect(abierta.espacio).toBe(espacio);
    const visto = await new Sellos(cajonEnMemoria([[s.id, abierta.sello]])).ver(s.id);
    expect(visto.estado).toBe('vigente');
    expect(await comprobarRecibo(abierta.sello.recibo, datos, rehacerFija(datos))).toMatchObject({ ok: true, integro: true, texto: 'igual' });
    // Con el secreto a medias o cambiado, nada.
    expect(await abrirCompartida(b.app, s.id.slice(0, 21))).toBeNull();
    expect(await abrirCompartida(b.app, `${s.id.slice(0, 21)}${s.id.endsWith('A') ? 'B' : 'A'}`)).toBeNull();
    // Nadie la retira por ella; ella sí, y el enlace deja de enseñarla.
    expect(await de('pablo-r').sellos().retirar('lucia-m', s.id)).toBe(false);
    expect(await de('lucia-m').sellos().retirar('lucia-m', s.id)).toBe(true);
    const tras = (await abrirCompartida(b.app, s.id))!;
    expect((await new Sellos(cajonEnMemoria([[s.id, tras.sello]])).ver(s.id)).estado).toBe('retirado');
  });

  it('el recibo de una respuesta lo lee quien preguntó y su gestora; otro cliente, no', async () => {
    const r = await fija('lucia-m', 'renta');
    await de('lucia-m').turnos().guardar(r.recibo!, '¿Qué declaro?');
    expect((await de('lucia-m').turnos().recibo(r.recibo!.id))?.id).toBe(r.recibo!.id);
    expect(await de('lucia-m').turnos().pregunta(r.recibo!.id)).toBe('¿Qué declaro?');
    expect((await de('marta-r').turnos().recibo(r.recibo!.id))?.id).toBe(r.recibo!.id);
    expect(await de('pablo-r').turnos().recibo(r.recibo!.id)).toBeNull();
    // Guardado en la base y vuelto a leer, el recibo sigue entero y la cuenta se repite igual.
    expect(await comprobarRecibo((await de('lucia-m').turnos().recibo(r.recibo!.id))!, datos, rehacerFija(datos))).toMatchObject({ ok: true, integro: true, texto: 'igual' });
    // Nadie guarda un recibo a nombre de otro.
    await expect(de('pablo-r').turnos().guardar({ ...r.recibo!, id: 'otro' })).rejects.toBeInstanceOf(SinPermiso);
  });

  it('el registro de cumplimiento: apunta cualquiera, lo lee solo cumplimiento, y la cadena queda entera', async () => {
    const [lucia, pablo] = await Promise.all([fija('lucia-m', 'renta'), fija('pablo-r', 'renta')]);
    await Promise.all([
      de('lucia-m').cumplimiento().apuntarRespuesta({ quien: { cliente: 'lucia-m' }, pregunta: '¿Qué declaro?', respuesta: lucia }),
      de('pablo-r').cumplimiento().apuntarRespuesta({ quien: { cliente: 'pablo-r' }, pregunta: '¿Y yo?', respuesta: pablo }),
      de('lucia-m').cumplimiento().apuntarRespuesta({ quien: { cliente: 'lucia-m' }, pregunta: 'Otra vez', respuesta: lucia }),
    ]);
    await de('marta-r').cumplimiento().apuntarCompartida({ quien: 'marta-r', cliente: 'lucia-m', hilo: 'hilo-1', recibo: lucia.recibo!.id, pregunta: '¿Cómo va?', nota: null });
    for (const p of ['lucia-m', 'pablo-r', 'marta-r']) expect(await de(p).cumplimiento().todos(), p).toEqual([]);
    const ines = de('ines-c').cumplimiento();
    expect((await ines.todos()).map((a) => a.n)).toEqual([1, 2, 3, 4]);
    expect(await ines.cadena()).toMatchObject({ ok: true, apuntes: 4 });
    expect(await ines.respuestas()).toHaveLength(3);
    await ines.apuntarAcceso('ines-c', 'respuesta', 1);
    expect(await ines.cadena()).toMatchObject({ ok: true, apuntes: 5 });
    // Ni cumplimiento puede cambiar o borrar un apunte: el rol de la web no tiene ese permiso.
    await expect(entradaA(b.app, { espacio, persona: 'ines-c' }).tx((t) => t`update agent.cumplimiento set apunte = '{}'::jsonb`)).rejects.toMatchObject({ code: '42501' });
    await expect(entradaA(b.app, { espacio, persona: 'ines-c' }).tx((t) => t`delete from agent.cumplimiento`)).rejects.toMatchObject({ code: '42501' });
  });

  it('las dudas son de su cliente y las ve su gestora; el acta de un asistente, cumplimiento', async () => {
    await de('lucia-m').dudas().apuntar({ cliente: 'lucia-m', tipo: 'que_es', terminos: ['tir'], cuando: '2026-12-10T10:00:00.000Z' });
    expect(await de('marta-r').dudas().de('lucia-m', '2026-12-01')).toHaveLength(1);
    expect(await de('pablo-r').dudas().todas()).toEqual([]);
    await expect(de('pablo-r').dudas().apuntar({ cliente: 'lucia-m', tipo: 'toca', terminos: ['twr'] })).rejects.toBeInstanceOf(SinPermiso);
    const acta = de('lucia-m').mcpActa();
    await acta({ tipo: 'inicio', t: '2026-12-14T09:00:00.000Z', sesion: 's1', cliente: 'lucia-m', harness: 'claude-code', version: '2' });
    await acta({ tipo: 'llamada', t: '2026-12-14T09:00:01.000Z', sesion: 's1', cliente: 'lucia-m', herramienta: 'resumen_cartera', ok: true, cifras: 9 });
    expect((await de('ines-c').mcpActas().todas()).map((l) => l.tipo)).toEqual(['inicio', 'llamada']);
    expect(await de('lucia-m').mcpActas().todas()).toEqual([]);
    await expect(de('pablo-r').mcpActa()({ tipo: 'prompt', t: 'x', sesion: 's2', cliente: 'lucia-m', nombre: 'faro' })).rejects.toBeInstanceOf(SinPermiso);
  });

  it('lo que alguien sube es suyo: lo último, primero; y el original va aparte', async () => {
    const { leerDocumentoFondo } = await import('../src/ingesta/fondo');
    const { FONDOS_INVENTADOS: F, kidEspanol, kidIngles } = await import('../evals/kids');
    const originales: string[] = [];
    const subidos = (p: string) => almacenesEn(entradaA(b.app, { espacio, persona: p }), { guardarOriginal: (f) => void originales.push(`${p}:${f}`) }).fondosSubidos();
    const [valor, calidad] = await Promise.all([kidEspanol(F.valor), kidIngles(F.calidad)]);
    const uno = await subidos('lucia-m').guardar('lucia-m', 'valor.pdf', (await leerDocumentoFondo('valor.pdf', valor)).doc!, valor);
    const dos = await subidos('lucia-m').guardar('lucia-m', 'calidad.pdf', (await leerDocumentoFondo('calidad.pdf', calidad)).doc!, calidad);
    expect((await subidos('lucia-m').de('lucia-m')).map((x) => x.id)).toEqual([dos.id, uno.id]);
    // Volver a subir el primero lo pone delante; leído de la base, la ficha es la misma que se leyó del PDF.
    await subidos('lucia-m').guardar('lucia-m', 'valor.pdf', (await leerDocumentoFondo('valor.pdf', valor)).doc!, valor);
    const suyos = await subidos('lucia-m').de('lucia-m');
    expect(suyos.map((x) => x.id)).toEqual([uno.id, dos.id]);
    expect(suyos[0]!.doc).toEqual(JSON.parse(JSON.stringify(uno.doc)));
    expect((await subidos('lucia-m').uno('lucia-m', 'ES0000000010'))?.id).toBe(uno.id);
    expect(originales).toEqual([`lucia-m:${uno.fichero}`, `lucia-m:${dos.fichero}`, `lucia-m:${uno.fichero}`]);
    // Ni su gestora ni otro cliente lo ven, y nadie sube a su nombre.
    expect(await subidos('marta-r').de('lucia-m')).toEqual([]);
    expect(await subidos('pablo-r').de('lucia-m')).toEqual([]);
    await expect(subidos('pablo-r').guardar('lucia-m', 'valor.pdf', uno.doc, valor)).rejects.toBeInstanceOf(SinPermiso);
  });

  it('el lunes de una gestora es suyo', async () => {
    const lunes = { version: '2026-12-14.l2', gestor: 'marta-r', hoy: '2026-12-14', semana: { desde: '2026-12-14', hasta: '2026-12-20' }, preparado: '2026-12-13T22:00:00.000Z', estado: 'listo', clientes: [], tranquilos: ['pablo-r'] } as Lunes;
    await de('marta-r').lunes().guardar(lunes);
    expect(await de('marta-r').lunes().leer('marta-r', '2026-12-14')).toEqual(lunes);
    expect(await de('lucia-m').lunes().leer('marta-r', '2026-12-14')).toBeNull();
    expect(await de('ines-c').lunes().leer('marta-r', '2026-12-14')).toBeNull();
  });

  describe('el estado de la web', () => {
    it('las personas: cada uno ve a quien le toca; el alta es del sistema', async () => {
      const alias = async (p: string | null) => (await de(p).personas().directorio()).todas().map(([a]) => a).sort();
      expect(await alias(null)).toEqual(['carmen-v', 'cliente-b', 'diego-s', 'ines-c', 'lucia-m', 'marta-r', 'pablo-r']);
      expect(await alias('lucia-m')).toEqual(['ines-c', 'lucia-m', 'marta-r']);
      expect(await alias('marta-r')).toEqual(['carmen-v', 'cliente-b', 'ines-c', 'lucia-m', 'marta-r', 'pablo-r']);
      expect((await de('marta-r').personas().directorio()).clientesDe('marta-r').sort()).toEqual(['carmen-v', 'cliente-b', 'lucia-m', 'pablo-r']);
      await expect(de('lucia-m').personas().alta('colado', { rol: 'gestor', nombre: 'Colado', iniciales: 'C', detalle: '' })).rejects.toBeInstanceOf(SinPermiso);
      expect(await de(null).personas().alta('ana-p', { rol: 'cliente', nombre: 'Ana P.', iniciales: 'AP', detalle: '', gestor: 'marta-r' })).toBe(true);
      // Un alias que ya es de alguien no cambia de manos.
      expect(await de(null).personas().alta('ana-p', { rol: 'gestor', nombre: 'Otra', iniciales: 'O', detalle: '' })).toBe(false);
      expect((await de(null).personas().persona('ana-p'))?.rol).toBe('cliente');
    });

    it('los interruptores: los pone la gestora a sus clientes; el cliente solo los lee', async () => {
      expect(await de('marta-r').controles().cambiar('lucia-m', (c) => ({ ...c, proponer: false }))).toEqual({ proponer: false });
      expect(await de('lucia-m').controles().de('lucia-m')).toEqual({ proponer: false });
      await expect(de('lucia-m').controles().poner('lucia-m', {})).rejects.toBeInstanceOf(SinPermiso);
      // Diego invierte por su cuenta: no es de Marta.
      await expect(de('marta-r').controles().poner('diego-s', { pausado: true })).rejects.toBeInstanceOf(SinPermiso);
      await de('marta-r').controles().ponerPausaGeneral(true);
      expect(await de('lucia-m').controles().de('lucia-m')).toEqual({ proponer: false, pausado: true });
      expect(await de('diego-s').controles().de('diego-s')).toEqual({ pausado: true });
      await expect(de('lucia-m').controles().alternarPausaGeneral()).rejects.toBeInstanceOf(SinPermiso);
      expect(await de('marta-r').controles().alternarPausaGeneral()).toBe(false);
    });

    it('la cesión se renueva también en la base: renovada, otra instancia no la toma aunque haya pasado su minuto', async () => {
      let desfase = 0;
      const convs = almacenesEn(entradaA(b.app, { espacio, persona: 'lucia-m' }), { ahora: () => new Date(Date.now() + desfase) }).conversaciones();
      const t = (await convs.tomar('lucia-m'))!;
      desfase = 50_000;
      expect(await t.renovar()).toBe(true);
      desfase = 90_000; // sin renovar, ya sería libre
      expect(await convs.tomar('lucia-m')).toBeNull();
      desfase = 115_000;
      const otra = (await convs.tomar('lucia-m'))!; // renovada a los 50 s, caduca a los 110 s
      expect(otra.id).toBe(t.id);
      expect(await t.renovar()).toBe(false);
      await otra.soltar();
    });

    it('una conversación: una pregunta a la vez, el turno entero o nada, y solo la ve quien la tiene', async () => {
      const convs = de('lucia-m').conversaciones();
      const turno = (await convs.tomar('lucia-m'))!;
      expect(await convs.tomar('lucia-m')).toBeNull();
      // También desde otra instancia de la web.
      const otra = conectar(b.direccion, { max: 2, como: 'faro_app' });
      try {
        expect(await almacenesEn(entradaA(otra, { espacio, persona: 'lucia-m' })).conversaciones().tomar('lucia-m')).toBeNull();
      } finally {
        await otra.end({ timeout: 2 });
      }
      turno.conv.mensajes.push({ role: 'user', content: '¿Qué tal?' });
      turno.conv.oferta = 'resumen';
      expect(await convs.leer('lucia-m', turno.id)).toMatchObject({ mensajes: [] });
      expect(await turno.guardar({ visto: { cuando: '2026-12-14T10:00:00.000Z', pregunta: '¿Qué tal?', vista: { texto: 'Bien' } }, consultas: ['resumen_cartera'] })).toBe(true);
      expect(await convs.leer('lucia-m', turno.id)).toMatchObject({ mensajes: [{ role: 'user', content: '¿Qué tal?' }], oferta: 'resumen' });
      // Un turno que falla no deja nada a medias.
      const mal = (await convs.tomar('lucia-m'))!;
      expect(mal.id).toBe(turno.id);
      mal.conv.mensajes.push({ role: 'user', content: 'Esto no llega.' });
      await mal.soltar();
      expect((await convs.leer('lucia-m', turno.id))!.mensajes).toHaveLength(1);
      // Ni su gestora ni cumplimiento la leen, aunque pregunten por su id y digan que son ella.
      expect(await de('marta-r').conversaciones().ver('lucia-m', turno.id)).toBeNull();
      expect(await de('ines-c').conversaciones().ver('lucia-m', turno.id)).toBeNull();
      expect(await de('marta-r').conversaciones().lista('lucia-m')).toEqual([]);
      expect(await de('marta-r').conversaciones().borrar('lucia-m', turno.id)).toBe(false);
      // Su lista y lo que recuerda, sin números.
      expect((await convs.lista('lucia-m')).map((c) => c.titulo)).toEqual(['¿Qué tal?']);
      await convs.nueva('lucia-m');
      expect(await convs.anteriores('lucia-m')).toMatchObject([{ titulo: '¿Qué tal?', consultas: ['resumen_cartera'], pendiente: 'resumen' }]);
      expect(await convs.borrar('lucia-m', turno.id)).toBe(true);
      expect(await convs.leer('lucia-m', turno.id)).toBeNull();
    });

    it('una conversación de verdad, con sus cifras y sus evidencias, vuelve de la base igual', async () => {
      const convs = de('lucia-m').conversaciones();
      const turno = (await convs.tomar('lucia-m'))!;
      const r = await responderPlantilla(turno.conv, 'costes', { datos, cliente: 'lucia-m', hoy: '2026-12-14' });
      expect(r.cifrasCitadas.length).toBeGreaterThan(2);
      const como = JSON.parse(JSON.stringify(turno.conv));
      await turno.guardar();
      expect(await convs.leer('lucia-m', turno.id)).toEqual(como);
      // Y sobre lo vuelto de la base, la siguiente pregunta sigue funcionando.
      const sigue = (await convs.tomar('lucia-m'))!;
      const r2 = await responderPlantilla(sigue.conv, 'renta', { datos, cliente: 'lucia-m', hoy: '2026-12-14' });
      expect(r2.texto).toContain('161,61');
      await sigue.guardar();
    });

    it('la visita anterior, lo nuevo que llegó y los topes de gasto', async () => {
      let ahora = new Date('2026-12-14T09:00:00.000Z');
      const visitas = () => almacenesEn(entradaA(b.app, { espacio, persona: 'lucia-m' }), { ahora: () => ahora }).visitas();
      expect(await visitas().inicio('s1', 'lucia-m')).toBeNull();
      ahora = new Date('2026-12-15T09:00:00.000Z');
      expect(await visitas().inicio('s1', 'lucia-m')).toBeNull();
      expect(await visitas().inicio('s2', 'lucia-m')).toBe('2026-12-14T09:00:00.000Z');
      await expect(de('pablo-r').visitas().inicio('s3', 'lucia-m')).rejects.toBeInstanceOf(SinPermiso);

      const novedad = { alias: 'lucia-m', cuando: '2026-12-14T08:00:00.000Z' } as NovedadApuntada;
      await de(null).novedades().anadir(() => novedad);
      expect(await de('lucia-m').novedades().todas()).toEqual([novedad]);
      expect(await de('pablo-r').novedades().todas()).toEqual([]);
      await expect(de('lucia-m').novedades().anadir(() => novedad)).rejects.toBeInstanceOf(SinPermiso);

      // Los topes: de toda la plataforma. Dos instancias pidiendo a la vez no pasan del tope del día.
      const limites: Limites = { ...SIN_LIMITES, porDia: { ...SIN_LIMITES.porDia, modelo: 7 }, porSesion: { ...SIN_LIMITES.porSesion, modelo: 5 } };
      const otra = conectar(b.direccion, { max: 3, como: 'faro_app' });
      try {
        const [t1, t2] = [topesEn(b.app, limites), topesEn(otra, limites)];
        const permisos = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? t1 : t2).pedir('modelo', `visita-${i % 3}`)));
        expect(permisos.filter((p) => p.ok)).toHaveLength(7);
        expect((await t1.hoy()).recursos.find((x) => x.recurso === 'modelo')!.hoy).toBe(7);
        await t1.gastar(0.25);
        await t2.gastar(0.5);
        expect((await t2.hoy()).usd).toBe(0.75);
      } finally {
        await otra.end({ timeout: 2 });
      }
    });
  });
});

// El cajón de Postgres es un cajón: quien lo recibe no nota la diferencia.
const _tipo: Cajon<Doc> | null = null;
void _tipo;
