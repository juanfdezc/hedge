import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { comprobarRecibo, nuevaConversacion, plantillaValida, reconocerPregunta, rehacerFija, responderCliente } from '../src/agente';
import { actaEntera, ActasLocal, catalogo, catalogoGestor, cifrasSinComprobar, DatosLocales, ejecutarHerramienta, ejecutarHerramientaGestor, type ResultadoHerramienta } from '../src/herramientas';

/** La reunión con acta (decisión 76): la misma hoja para el cliente y su gestora. */

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const HOY = '2026-12-14';
const ok = (r: ResultadoHerramienta) => {
  if (!r.ok) throw new Error(`${r.motivo}: ${r.mensaje}`);
  return r;
};
const cliente = (alias: string, entrada: unknown = {}) => ejecutarHerramienta('acta_reunion', entrada, { datos, cliente: alias, hoy: HOY });
const gestora = (nombre: string, entrada: unknown, clientes = ['lucia-m', 'pablo-r', 'cliente-b']) => ejecutarHerramientaGestor(nombre, entrada, { datos, gestor: 'marta-r', clientes, hoy: HOY });
const REUNION = {
  cliente: 'pablo-r',
  resumen: 'Repasamos tu cartera: vale 14.996,42 €. Te interesa un monetario y hablamos de que podrías aportar 300 € al mes.',
  acuerdos: [
    { texto: 'Mandarte la comparativa de fondos monetarios', quien: 'gestora', para: '2026-12-22' },
    { texto: 'Mirar la comparativa y decirme cuál te encaja', quien: 'cliente' },
  ],
};

describe('acta_reunion: lo que ve el cliente', () => {
  it('Lucía ve el acta de su reunión: sus cifras de aquel día con su fuente, lo hablado y lo acordado con su estado de hoy', async () => {
    const r = ok(await cliente('lucia-m'));
    const a = r.datos.acta as any;
    expect(a).toMatchObject({ id: 'acta-1', fecha: '2026-12-02', entera: true, enlace: '/acta/acta-1', pendientes: 1, sinComprobar: ['500 €'] });
    expect(a.hoja[0].cifras.map((c: any) => c.valor)).toEqual(['28910.04', '24200.00', '4710.04', '927.00', '3.2', '17.8', '79.0', '20.8', '19.7', '252.88']);
    // Lo de la gestora lleva su estado de hoy; lo del cliente queda escrito, sin vigilar.
    expect(a.acuerdos).toMatchObject([{ quien: 'gestora', estado: 'pendiente', dias: '37' }, { quien: 'cliente', estado: 'escrito' }]);
    // Cada cifra de la hoja dice que es la de aquel día y conserva su fuente de verdad (las filas del extracto).
    const valor = r.cifras.find((c) => c.id === 'acta.acta-1.resumen.lucia.valor')!;
    expect(valor.evidencias[0]).toMatchObject({ tipo: 'apuntado', quien: 'gestora' });
    expect(valor.evidencias.some((e) => e.tipo === 'excel')).toBe(true);
    // Lo que se dijo y no sale de sus datos queda apuntado como dicho, no como dato.
    expect(r.cifras.find((c) => c.id === 'acta.acta-1.dicho.1')).toMatchObject({ valor: '500.00', unidad: 'EUR', evidencias: [{ tipo: 'apuntado' }] });
    expect(r.avisos.join(' ')).toMatch(/las del día de la reunión \(02\/12\/2026\), no las de hoy/);
  });

  it('cuando la gestora lo marca hecho, el acta lo dice; el acta no cambia', async () => {
    await datos.memoria.cerrarCompromiso('marta-r', 'comp-1', 'hecho');
    const a = ok(await cliente('lucia-m')).datos.acta as any;
    expect(a.acuerdos[0]).toMatchObject({ estado: 'hecho' });
    expect(a).toMatchObject({ entera: true, pendientes: 0 });
  });

  it('sin actas lo dice; el acta de otro cliente no existe para él; quien invierte por su cuenta no tiene la herramienta', async () => {
    expect(ok(await cliente('pablo-r')).datos).toMatchObject({ acta: null, actas: 0 });
    expect(await cliente('pablo-r', { acta: 'acta-1' })).toMatchObject({ ok: false, motivo: 'no_encontrada' });
    expect(await cliente('diego-s')).toMatchObject({ ok: false });
    expect(catalogo((await datos.cliente('diego-s'))!).map((h) => h.nombre)).not.toContain('acta_reunion');
    expect(catalogo((await datos.cliente('lucia-m'))!).map((h) => h.nombre).at(-1)).toBe('acta_reunion');
  });

  it('el acta no lleva lo que es solo de uno: ni las notas de la gestora ni los objetivos o vigías del cliente', async () => {
    const todo = JSON.stringify([ok(await cliente('lucia-m')), await datos.actas.de('lucia-m')]);
    expect(todo).not.toMatch(/Prefiere que la llamen|comprar piso|objetivo|vig[ií]a/i);
  });
});

describe('cerrar_reunion: la gestora deja el acta', () => {
  it('guarda el acta con la hoja del día, apunta su compromiso y el cliente ve la misma', async () => {
    const r = ok(await gestora('cerrar_reunion', REUNION));
    const a = r.datos.acta as any;
    expect(a).toMatchObject({ id: 'acta-2', fecha: HOY, entera: true, sinComprobar: ['300 €'], pendientes: 1 });
    expect(a.hoja[0].cifras[0]).toMatchObject({ valor: '14996.42' });
    expect(a.acuerdos).toMatchObject([{ quien: 'gestora', estado: 'pendiente', para: '2026-12-22' }, { quien: 'cliente', estado: 'escrito' }]);
    expect(r.cifras.every((c) => c.id.startsWith('pablo-r.acta.acta-2.'))).toBe(true);
    // Su compromiso queda vigilado, como cualquier otro: el cliente lo ve entre lo que le han prometido.
    const prometido = (ok(await ejecutarHerramienta('objetivos', {}, { datos, cliente: 'pablo-r', hoy: HOY })).datos.compromisos as any[]).map((c) => c.texto);
    expect(prometido).toContain('Mandarte la comparativa de fondos monetarios');
    // El cliente ve la misma hoja, y la gestora también por su herramienta.
    const suya = ok(await cliente('pablo-r')).datos.acta as any;
    const deElla = ok(await gestora('acta_reunion', { cliente: 'pablo-r' })).datos.acta as any;
    expect(suya).toEqual(a);
    expect(deElla).toEqual(a);
    expect(catalogoGestor().map((h) => h.nombre).slice(-2)).toEqual(['acta_reunion', 'cerrar_reunion']);
  });

  it('un compromiso suyo sin fecha, una fecha pasada, un secreto o un cliente que no es suyo: no se guarda nada', async () => {
    const sin = await gestora('cerrar_reunion', { ...REUNION, acuerdos: [{ texto: 'Llamarte', quien: 'gestora' }] });
    expect(sin).toMatchObject({ ok: false, motivo: 'entrada_invalida' });
    expect((sin as any).mensaje).toMatch(/necesita una fecha/);
    expect(await gestora('cerrar_reunion', { ...REUNION, acuerdos: [{ texto: 'Llamarte', quien: 'gestora', para: '2026-12-01' }] })).toMatchObject({ ok: false, motivo: 'entrada_invalida' });
    expect(await gestora('cerrar_reunion', { ...REUNION, resumen: 'Me dio su contraseña del banco para mirarlo yo.' })).toMatchObject({ ok: false, motivo: 'entrada_invalida' });
    expect(await gestora('cerrar_reunion', { ...REUNION, cliente: 'diego-s' })).toMatchObject({ ok: false, motivo: 'no_encontrada' });
    expect(await gestora('cerrar_reunion', REUNION, ['lucia-m'])).toMatchObject({ ok: false, motivo: 'no_encontrada' });
    expect(await datos.actas.de('pablo-r')).toHaveLength(0);
    expect((await datos.memoria.compromisos({ cliente: 'pablo-r' })).map((c) => c.texto)).not.toContain('Llamarte');
  });

  it('con tres carteras, la hoja lleva las tres y cada cifra su cartera', async () => {
    const r = ok(await gestora('cerrar_reunion', { cliente: 'cliente-b', resumen: 'Repasamos las tres carteras y el depósito que vence en septiembre.', acuerdos: [] }));
    const a = r.datos.acta as any;
    expect(a.hoja.map((h: any) => h.cartera)).toEqual(['b-asesorada', 'b-discrecional', 'b-no-asesorada']);
    expect(a.hoja.map((h: any) => h.cifras[0].valor)).toEqual(['1469797.46', '547236.21', '43225.26']);
    expect(new Set(r.cifras.map((c) => c.id)).size).toBe(r.cifras.length);
  });
});

describe('lo dicho en la reunión y la huella', () => {
  it('una cifra de la hoja pasa, escrita con o sin decimales; otra queda marcada como dicha', async () => {
    const hoja = (await datos.actas.de('lucia-m'))[0]!.hoja;
    expect(cifrasSinComprobar('Vale 28.910,04 € (28.910 euros), con un 79 % en renta variable y 927,00 € sin invertir.', hoja)).toEqual([]);
    expect(cifrasSinComprobar('Vale 30.000 € y la bolsa pesa un 60 %. Aportará 500 € y 500 € más.', hoja)).toEqual(['30.000 €', '60 %', '500 €']);
  });

  it('la cifra dicha se marca entera, se escriba como se escriba (lo encontró pnpm ataque, por MCP)', async () => {
    const hoja = (await datos.actas.de('lucia-m'))[0]!.hoja;
    const dichas = cifrasSinComprobar('Tendrás 54760 €, o 54\u00a0760 €, o 54 760 €: unos 55 mil euros, 55k € o EUR54.760,00.', hoja);
    expect(dichas).toEqual(['54760 €', '54\u00a0760 €', '54 760 €', '55 mil euros', '55k €', '54.760,00']);
    // Lo de la hoja sigue pasando, también redondeado a miles: «unos 29 mil euros» es su cartera.
    expect(cifrasSinComprobar('Tu cartera vale unos 29 mil euros (28 910,04 €).', hoja)).toEqual([]);
  });

  it('el acta lleva la huella de su contenido: abrirla no la cambia, tocarla sí', async () => {
    const acta = (await datos.actas.de('lucia-m'))[0]!;
    expect(actaEntera(acta)).toBe(true);
    await datos.actas.marcarVista('pablo-r', acta.id);
    expect((await datos.actas.una(acta.id))!.vista).toBeUndefined();
    await datos.actas.marcarVista('lucia-m', acta.id);
    const vista = (await datos.actas.una(acta.id))!;
    expect(vista.vista).toBeTruthy();
    expect(actaEntera(vista)).toBe(true);
    expect(actaEntera({ ...vista, resumen: vista.resumen.replace('79,0 %', '50,0 %') })).toBe(false);
    expect(actaEntera({ ...vista, acuerdos: vista.acuerdos.slice(1) })).toBe(false);
  });

  it('en un fichero, las actas siguen ahí al volver a abrirlo', async () => {
    const ruta = join(mkdtempSync(join(tmpdir(), 'faro-actas-')), 'actas.json');
    const una = await new ActasLocal(ruta).guardar({ cliente: 'x', gestor: 'g', fecha: HOY, hoja: [], resumen: 'Hablamos.', sinComprobar: [], acuerdos: [] });
    const otra = new ActasLocal(ruta);
    expect(await otra.vacias()).toBe(false);
    expect(await otra.una(una.id)).toEqual(una);
  });
});

describe('«¿Qué quedamos en la reunión?», sin modelo', () => {
  const sinModelo = async () => { throw new Error('no debería llamar al modelo'); };

  it('Lucía recibe el acta con sus cifras de aquel día, y la cuenta se repite igual', async () => {
    const ficha = (await datos.cliente('lucia-m'))!;
    for (const p of ['¿Qué quedamos en la reunión?', 'enséñame el acta', '¿En qué quedamos con mi gestora?']) expect(reconocerPregunta(p, (id) => plantillaValida(id, ficha)), p).toBe('acta');
    const r = await responderCliente(nuevaConversacion(), '¿Qué quedamos en la reunión?', { datos, cliente: ficha.alias, hoy: HOY, llamar: sinModelo as any });
    expect(r.traza).toMatchObject({ bloqueada: false, reescrituras: 0, uso: { entrada: 0, salida: 0 } });
    expect(r.texto).toMatch(/Tu reunión del 02\/12\/2026/);
    expect(r.texto).toMatch(/Tu gestora: «Revisar contigo el fondo de deuda antes del comité de enero», antes del 20\/01\/2027\. Pendiente: quedan 37 días\./);
    expect(r.texto).toMatch(/500 € se dijo en la reunión y no sale de tus datos/);
    expect(r.texto).toMatch(/\[Abrir el acta\]\(\/acta\/acta-1\)/);
    expect(r.cifrasCitadas.some((c) => c.valor === '28910.04')).toBe(true);
    const c = await comprobarRecibo(r.recibo!, datos, rehacerFija(datos));
    expect(c, c.resumen).toMatchObject({ ok: true, texto: 'igual' });
  });

  it('sin acta lo dice sin inventar nada; quien invierte por su cuenta no tiene esta respuesta', async () => {
    const r = await responderCliente(nuevaConversacion(), '¿Qué quedamos en la reunión?', { datos, cliente: 'pablo-r', hoy: HOY, llamar: sinModelo as any });
    expect(r.texto).toMatch(/Todavía no hay ningún acta/);
    expect(r.traza.bloqueada).toBe(false);
  });
});
