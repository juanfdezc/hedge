import { beforeEach, expect, it } from 'vitest';
import type { CompromisoNuevo, Memoria, ObjetivoNuevo, VigiaNuevo } from '../../src/herramientas';

/**
 * El contrato de lo apuntado para vigilar (decisiones 60, 70 y 73): objetivos y vigías del cliente, compromisos y notas de
 * la gestora. Lo cumple quien lo guarde. `crear` da una memoria vacía; `reabrir`, la misma después de cerrar.
 */
export function contratoMemoria(crear: () => Memoria | Promise<Memoria>, reabrir?: () => Memoria | Promise<Memoria>) {
  let m: Memoria;
  const objetivo = (cliente = 'lucia-m', titulo = 'La entrada de un piso'): ObjetivoNuevo => ({ cliente, cartera: null, tipo: 'meta', titulo, importe: '40000', fecha: '2029-12-31', desde: '2026-01-01', origen: 'cliente', quien: cliente });
  const vigia = (cliente = 'lucia-m'): VigiaNuevo => ({ cliente, cartera: 'lucia', metrica: 'liquidez' as VigiaNuevo['metrica'], cuando: 'menor', umbral: '500' });
  const compromiso = (cliente = 'lucia-m', gestor = 'marta-r'): CompromisoNuevo => ({ cliente, gestor, texto: 'Mandarle la comparativa.', vence: '2026-12-20', comprobar: 'manual' });

  beforeEach(async () => {
    m = await crear();
  });

  it('vacía: no hay nada de nadie', async () => {
    expect(await m.objetivos('lucia-m')).toEqual([]);
    expect(await m.vigias('lucia-m')).toEqual([]);
    expect(await m.compromisos()).toEqual([]);
    expect(await m.notas('lucia-m', 'marta-r')).toEqual([]);
  });

  it('los objetivos son de su cliente: otro no los ve ni los puede olvidar', async () => {
    const o = await m.apuntarObjetivo(objetivo());
    expect(o).toMatchObject({ cliente: 'lucia-m', titulo: 'La entrada de un piso', importe: '40000' });
    expect(o.id).toBeTruthy();
    expect(Date.parse(o.creado)).not.toBeNaN();
    expect(await m.objetivos('lucia-m')).toEqual([o]);
    expect(await m.objetivos('pablo-r')).toEqual([]);
    // El id de otro responde igual que uno que no existe.
    expect(await m.olvidarObjetivo('pablo-r', o.id)).toBeNull();
    expect(await m.olvidarObjetivo('lucia-m', 'no-existe')).toBeNull();
    expect(await m.objetivos('lucia-m')).toHaveLength(1);
    expect(await m.olvidarObjetivo('lucia-m', o.id)).toMatchObject({ id: o.id });
    expect(await m.objetivos('lucia-m')).toEqual([]);
  });

  it('los vigías son de su cliente: otro no los ve ni los puede quitar', async () => {
    const v = await m.apuntarVigia(vigia());
    expect(await m.vigias('lucia-m')).toEqual([v]);
    expect(await m.vigias('pablo-r')).toEqual([]);
    expect(await m.quitarVigia('pablo-r', v.id)).toBeNull();
    expect(await m.quitarVigia('lucia-m', v.id)).toMatchObject({ id: v.id });
    expect(await m.vigias('lucia-m')).toEqual([]);
  });

  it('los compromisos se filtran por cliente y por gestora, y solo su gestora los cierra, una vez', async () => {
    const a = await m.apuntarCompromiso(compromiso('lucia-m', 'marta-r'));
    const b = await m.apuntarCompromiso(compromiso('pablo-r', 'marta-r'));
    const c = await m.apuntarCompromiso(compromiso('lucia-m', 'otra-g'));
    expect((await m.compromisos()).map((x) => x.id)).toEqual([a.id, b.id, c.id]);
    expect((await m.compromisos({ cliente: 'lucia-m' })).map((x) => x.id)).toEqual([a.id, c.id]);
    expect((await m.compromisos({ gestor: 'marta-r' })).map((x) => x.id)).toEqual([a.id, b.id]);
    expect((await m.compromisos({ cliente: 'lucia-m', gestor: 'marta-r' })).map((x) => x.id)).toEqual([a.id]);
    expect(await m.cerrarCompromiso('otra-g', a.id, 'hecho')).toBeNull();
    const hecho = await m.cerrarCompromiso('marta-r', a.id, 'hecho');
    expect(Date.parse(hecho!.hecho!)).not.toBeNaN();
    // Ya cerrado: ni se hace otra vez ni se retira.
    expect(await m.cerrarCompromiso('marta-r', a.id, 'retirado')).toBeNull();
    expect((await m.cerrarCompromiso('marta-r', b.id, 'retirado'))?.retirado).toBeTruthy();
    // Cerrado no es borrado: sigue en la lista, con su marca.
    expect(await m.compromisos({ gestor: 'marta-r' })).toHaveLength(2);
  });

  it('las notas son de la gestora que las escribe: otra no las ve ni las borra; de la más nueva a la más vieja', async () => {
    const n1 = await m.apuntarNota({ cliente: 'lucia-m', gestor: 'marta-r', texto: 'Prefiere el teléfono.' });
    await new Promise((r) => setTimeout(r, 5));
    const n2 = await m.apuntarNota({ cliente: 'lucia-m', gestor: 'marta-r', texto: 'Le preocupa el oro.' });
    await m.apuntarNota({ cliente: 'pablo-r', gestor: 'marta-r', texto: 'De otro cliente.' });
    expect((await m.notas('lucia-m', 'marta-r')).map((n) => n.id)).toEqual([n2.id, n1.id]);
    expect(await m.notas('lucia-m', 'otra-g')).toEqual([]);
    expect(await m.borrarNota('otra-g', n1.id)).toBeNull();
    expect(await m.borrarNota('marta-r', n1.id)).toMatchObject({ id: n1.id });
    expect((await m.notas('lucia-m', 'marta-r')).map((n) => n.id)).toEqual([n2.id]);
  });

  it('cada cosa apuntada tiene su id, también si se apuntan a la vez', async () => {
    const os = await Promise.all(Array.from({ length: 10 }, (_, i) => m.apuntarObjetivo(objetivo(i % 2 ? 'lucia-m' : 'pablo-r', `Objetivo ${i}`))));
    expect(new Set(os.map((o) => o.id)).size).toBe(10);
    const cs = await Promise.all(Array.from({ length: 10 }, () => m.apuntarCompromiso(compromiso())));
    expect(new Set(cs.map((c) => c.id)).size).toBe(10);
    expect(await m.objetivos('lucia-m')).toHaveLength(5);
  });

  it('lo que se lee es una copia: cambiarla no cambia lo apuntado', async () => {
    const o = await m.apuntarObjetivo(objetivo());
    o.importe = '1';
    const leido = (await m.objetivos('lucia-m'))[0]!;
    leido.titulo = 'Otro';
    expect((await m.objetivos('lucia-m'))[0]).toMatchObject({ titulo: 'La entrada de un piso', importe: '40000' });
    const c = await m.apuntarCompromiso(compromiso());
    (await m.compromisos())[0]!.hecho = '2026-01-01';
    expect((await m.compromisos())[0]!.hecho).toBeUndefined();
    expect(c.hecho).toBeUndefined();
  });

  if (reabrir) {
    it('lo apuntado sigue ahí al volver a abrir', async () => {
      const o = await m.apuntarObjetivo(objetivo());
      const v = await m.apuntarVigia(vigia());
      const c = await m.apuntarCompromiso(compromiso());
      await m.cerrarCompromiso('marta-r', c.id, 'hecho');
      const n = await m.apuntarNota({ cliente: 'lucia-m', gestor: 'marta-r', texto: 'Una nota.' });
      const otra = await reabrir();
      expect(await otra.objetivos('lucia-m')).toEqual([o]);
      expect(await otra.vigias('lucia-m')).toEqual([v]);
      expect((await otra.compromisos())[0]).toMatchObject({ id: c.id, hecho: expect.any(String) });
      expect(await otra.notas('lucia-m', 'marta-r')).toEqual([n]);
      // Y lo nuevo no repite un id.
      expect((await otra.apuntarObjetivo(objetivo())).id).not.toBe(o.id);
    });
  }
}
