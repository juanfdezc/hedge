import { expect, it } from 'vitest';
import type { Cajon } from '../../src/almacen';

export interface Doc {
  id: string;
  veces: number;
  notas?: string[];
}

/**
 * El contrato de un cajón (src/almacen/cajon.ts). Lo pasa cada implementación: en memoria, en fichero y, cuando exista,
 * en Postgres. `crear` da un cajón vacío; `reabrir`, si la implementación guarda fuera del proceso, otro sobre lo mismo.
 */
export function contratoCajon(crear: () => Promise<Cajon<Doc>> | Cajon<Doc>, reabrir?: () => Promise<Cajon<Doc>> | Cajon<Doc>) {
  it('vacío: no hay nada y leer una clave da null', async () => {
    const c = await crear();
    expect(await c.todos()).toEqual([]);
    expect(await c.leer('a')).toBeNull();
  });

  it('cambiar crea, cambia y quita; devuelve lo que queda', async () => {
    const c = await crear();
    expect(await c.cambiar('a', (x) => (expect(x).toBeNull(), { id: 'a', veces: 1 }))).toEqual({ id: 'a', veces: 1 });
    expect(await c.cambiar('a', (x) => ({ ...x!, veces: x!.veces + 1 }))).toEqual({ id: 'a', veces: 2 });
    expect(await c.leer('a')).toEqual({ id: 'a', veces: 2 });
    expect(await c.cambiar('a', () => null)).toBeNull();
    expect(await c.leer('a')).toBeNull();
    expect(await c.todos()).toEqual([]);
  });

  it('quitar una clave que no existe no hace nada', async () => {
    const c = await crear();
    expect(await c.cambiar('nada', () => null)).toBeNull();
    expect(await c.todos()).toEqual([]);
  });

  it('todos() los da en el orden en que se crearon, aunque cambien después', async () => {
    const c = await crear();
    for (const id of ['c', 'a', 'b']) await c.cambiar(id, () => ({ id, veces: 0 }));
    await c.cambiar('c', (x) => ({ ...x!, veces: 9 }));
    expect((await c.todos()).map((d) => d.id)).toEqual(['c', 'a', 'b']);
    expect((await c.todos())[0]!.veces).toBe(9);
  });

  it('lo que se lee es una copia: cambiarla no cambia lo guardado', async () => {
    const c = await crear();
    const guardado = await c.cambiar('a', () => ({ id: 'a', veces: 1, notas: ['uno'] }));
    guardado!.notas!.push('colada');
    (await c.leer('a'))!.veces = 99;
    (await c.todos())[0]!.notas!.push('otra');
    expect(await c.leer('a')).toEqual({ id: 'a', veces: 1, notas: ['uno'] });
  });

  it('lo que recibe la función es una copia: tocarla sin devolverla no guarda nada', async () => {
    const c = await crear();
    await c.cambiar('a', () => ({ id: 'a', veces: 1, notas: [] }));
    const original = { id: 'b', veces: 1, notas: ['x'] };
    await c.cambiar('b', () => original);
    original.notas.push('después');
    expect((await c.leer('b'))!.notas).toEqual(['x']);
  });

  it('cambios a la vez sobre la misma clave: no se pierde ninguno', async () => {
    const c = await crear();
    await c.cambiar('a', () => ({ id: 'a', veces: 0 }));
    await Promise.all(Array.from({ length: 25 }, () => c.cambiar('a', (x) => ({ ...x!, veces: x!.veces + 1 }))));
    expect((await c.leer('a'))!.veces).toBe(25);
  });

  it('claves con caracteres raros se guardan tal cual', async () => {
    const c = await crear();
    const clave = 'cliente|¿qué tal va mi cartera?';
    await c.cambiar(clave, () => ({ id: clave, veces: 1 }));
    expect((await c.leer(clave))!.id).toBe(clave);
  });

  if (reabrir) {
    it('lo guardado sigue ahí al volver a abrirlo, en el mismo orden', async () => {
      const c = await crear();
      for (const id of ['z', 'm', 'a']) await c.cambiar(id, () => ({ id, veces: 1 }));
      await c.cambiar('m', () => null);
      const otro = await reabrir();
      expect((await otro.todos()).map((d) => d.id)).toEqual(['z', 'a']);
    });
  }
}
