import { beforeEach, expect, it } from 'vitest';
import type { Actas } from '../../src/herramientas';

type Nueva = Parameters<Actas['guardar']>[0];

/** El contrato de las actas de reunión (decisión 76): la misma hoja para el cliente y su gestora. */
export function contratoActas(crear: () => Actas | Promise<Actas>, reabrir?: () => Actas | Promise<Actas>) {
  let a: Actas;
  const acta = (cliente = 'lucia-m', creado?: string): Nueva => ({
    cliente, gestor: 'marta-r', fecha: '2026-12-02', hoja: [], resumen: 'Hablamos de su fondo de deuda.', sinComprobar: [],
    acuerdos: [{ texto: 'Mandarle la comparativa.', quien: 'gestora', para: '2026-12-20' }], ...(creado ? { creado } : {}),
  });

  beforeEach(async () => {
    a = await crear();
  });

  it('guardar le pone id, fecha y huella; se lee por su id', async () => {
    const g = await a.guardar(acta());
    expect(g.id).toBeTruthy();
    expect(g.huella).toMatch(/^[0-9a-f]{16,}$/);
    expect(Date.parse(g.creado)).not.toBeNaN();
    expect(await a.una(g.id)).toEqual(g);
    expect(await a.una('no-existe')).toBeNull();
  });

  it('las de un cliente, de la más nueva a la más vieja; las de otro no salen', async () => {
    const vieja = await a.guardar(acta('lucia-m', '2026-11-01T10:00:00.000Z'));
    const nueva = await a.guardar(acta('lucia-m', '2026-12-02T10:00:00.000Z'));
    await a.guardar(acta('pablo-r', '2026-12-03T10:00:00.000Z'));
    expect((await a.de('lucia-m')).map((x) => x.id)).toEqual([nueva.id, vieja.id]);
    expect(await a.de('nadie')).toEqual([]);
  });

  it('la marca de vista la pone su cliente, una vez; otro no', async () => {
    const g = await a.guardar(acta());
    await a.marcarVista('pablo-r', g.id);
    expect((await a.una(g.id))?.vista).toBeUndefined();
    await a.marcarVista('lucia-m', g.id);
    const vista = (await a.una(g.id))?.vista;
    expect(Date.parse(vista!)).not.toBeNaN();
    await new Promise((r) => setTimeout(r, 5));
    await a.marcarVista('lucia-m', g.id);
    expect((await a.una(g.id))?.vista).toBe(vista);
    // La huella es del contenido: verla no la cambia.
    expect((await a.una(g.id))?.huella).toBe(g.huella);
    await a.marcarVista('lucia-m', 'no-existe');
  });

  it('cada acta tiene su id, también si se guardan a la vez', async () => {
    const todas = await Promise.all(Array.from({ length: 8 }, () => a.guardar(acta())));
    expect(new Set(todas.map((x) => x.id)).size).toBe(8);
    expect(await a.de('lucia-m')).toHaveLength(8);
  });

  it('lo que se lee es una copia: cambiarla no cambia el acta', async () => {
    const g = await a.guardar(acta());
    g.resumen = 'Cambiado';
    (await a.una(g.id))!.acuerdos.length = 0;
    (await a.de('lucia-m'))[0]!.resumen = 'Otro';
    expect(await a.una(g.id)).toMatchObject({ resumen: 'Hablamos de su fondo de deuda.', acuerdos: [{ texto: 'Mandarle la comparativa.' }] });
  });

  if (reabrir) {
    it('las actas siguen ahí al volver a abrir, y una nueva no repite id', async () => {
      const g = await a.guardar(acta());
      await a.marcarVista('lucia-m', g.id);
      const otra = await reabrir();
      expect(await otra.una(g.id)).toMatchObject({ id: g.id, huella: g.huella, vista: expect.any(String) });
      expect((await otra.guardar(acta())).id).not.toBe(g.id);
    });
  }
}
