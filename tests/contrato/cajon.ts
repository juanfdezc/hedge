import { expect, it } from 'vitest';
import type { Cajon } from '../../src/almacen';

export interface Doc {
  id: string;
  veces: number;
  notas?: string[];
  de?: string;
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

  it('un documento vuelve con sus claves en el orden en que se escribieron', async () => {
    // El código cuenta con ese orden (el reparto de un modelo, las sesiones de una visita): quien guarda no lo cambia.
    const c = (await crear()) as unknown as Cajon<Record<string, unknown>>;
    const doc = { zeta: 1, alfa: { tercero: 3, primero: 1, segundo: 2 }, 'una clave larga': [{ b: 1, a: 2 }], m: null };
    const claves = (x: unknown) => JSON.stringify(x);
    expect(claves(await c.cambiar('orden', () => doc))).toBe(claves(doc));
    expect(claves(await c.leer('orden'))).toBe(claves(doc));
    expect(claves(await c.todos())).toBe(claves([doc]));
    const creado = await c.crear('orden-', () => doc);
    expect(claves(creado)).toBe(claves(doc));
    // Y lo que recibe `cambiar`, también: añadir una clave la deja al final.
    expect(claves(await c.cambiar('orden', (x) => ({ ...x!, antes: 0 })))).toBe(claves({ ...doc, antes: 0 }));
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

  it('todos({ campo: texto }) da solo los que tienen ese campo con ese texto, en su orden', async () => {
    const c = await crear();
    await c.cambiar('1', () => ({ id: '1', veces: 0, de: 'ana' }));
    await c.cambiar('2', () => ({ id: '2', veces: 0, de: 'blas' }));
    await c.cambiar('3', () => ({ id: '3', veces: 5, de: 'ana' }));
    await c.cambiar('4', () => ({ id: '4', veces: 0 }));
    expect((await c.todos({ de: 'ana' })).map((d) => d.id)).toEqual(['1', '3']);
    expect(await c.todos({ de: 'nadie' })).toEqual([]);
    expect(await c.todos({ de: 'Ana' })).toEqual([]);
    // Varios campos: todos a la vez.
    expect((await c.todos({ de: 'ana', id: '3' })).map((d) => d.id)).toEqual(['3']);
    expect(await c.todos({ de: 'blas', id: '3' })).toEqual([]);
    // Se busca un texto: un número que se escribe igual no es lo mismo.
    expect(await c.todos({ veces: '5' })).toEqual([]);
    // El texto que se busca puede llevar cualquier cosa; el nombre del campo, no.
    const raro = `o'neil "x" \\ % $1 ñ`;
    await c.cambiar('5', () => ({ id: '5', veces: 0, de: raro }));
    expect((await c.todos({ de: raro })).map((d) => d.id)).toEqual(['5']);
    expect(await c.todos({})).toHaveLength(5);
    await expect(c.todos({ "de' or true --": 'x' })).rejects.toThrow(/no vale como campo/);
    await expect(c.todos({ de: 7 as unknown as string })).rejects.toThrow(/se busca por un texto/);
  });

  it('todos({ campo: [textos] }) da los que tienen uno de ellos; y { ultimos } solo los últimos creados, en su orden', async () => {
    const c = await crear();
    for (const [id, de] of [['1', 'ana'], ['2', 'blas'], ['3', 'ana'], ['4', 'carla'], ['5', 'blas']] as const) await c.cambiar(id, () => ({ id, veces: 0, de }));
    await c.cambiar('6', () => ({ id: '6', veces: 0 }));
    expect((await c.todos({ de: ['ana', 'carla'] })).map((d) => d.id)).toEqual(['1', '3', '4']);
    expect(await c.todos({ de: [] })).toEqual([]);
    expect((await c.todos({ de: ['blas'], id: ['5', '1'] })).map((d) => d.id)).toEqual(['5']);
    // Un número que se escribe igual no es el texto.
    expect(await c.todos({ veces: ['0'] })).toEqual([]);
    expect((await c.todos(undefined, { ultimos: 2 })).map((d) => d.id)).toEqual(['5', '6']);
    expect((await c.todos({ de: ['ana', 'blas'] }, { ultimos: 3 })).map((d) => d.id)).toEqual(['2', '3', '5']);
    expect((await c.todos({ de: 'ana' }, { ultimos: 10 })).map((d) => d.id)).toEqual(['1', '3']);
    // Cambiar uno no lo hace «último»: cuenta cuándo se creó.
    await c.cambiar('1', (d) => ({ ...d!, veces: 9 }));
    expect((await c.todos(undefined, { ultimos: 1 })).map((d) => d.id)).toEqual(['6']);
    await expect(c.todos(undefined, { ultimos: 0 })).rejects.toThrow(/entero/);
    await expect(c.todos({ de: ['ana', 7 as unknown as string] })).rejects.toThrow(/se busca por un texto/);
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

  it('crear da la clave siguiente a la mayor con ese prefijo, y guarda el documento', async () => {
    const c = await crear();
    expect(await c.crear('doc-', (id) => ({ id, veces: 1 }))).toEqual({ id: 'doc-1', veces: 1 });
    expect((await c.crear('doc-', (id) => ({ id, veces: 2 }))).id).toBe('doc-2');
    // Otro prefijo lleva su cuenta; y una clave puesta a mano cuenta para la siguiente.
    expect((await c.crear('otro-', (id) => ({ id, veces: 0 }))).id).toBe('otro-1');
    await c.cambiar('doc-7', () => ({ id: 'doc-7', veces: 0 }));
    await c.cambiar('doc-x', () => ({ id: 'doc-x', veces: 0 }));
    expect((await c.crear('doc-', (id) => ({ id, veces: 0 }))).id).toBe('doc-8');
    expect((await c.todos()).map((d) => d.id)).toEqual(['doc-1', 'doc-2', 'otro-1', 'doc-7', 'doc-x', 'doc-8']);
    expect(await c.leer('doc-2')).toEqual({ id: 'doc-2', veces: 2 });
  });

  it('crear a la vez: nadie recibe la misma clave', async () => {
    const c = await crear();
    const hechos = await Promise.all(Array.from({ length: 20 }, () => c.crear('doc-', (id) => ({ id, veces: 0 }))));
    expect(hechos.map((d) => Number(d.id.slice(4))).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(await c.todos()).toHaveLength(20);
  });

  it('crear no acepta un prefijo raro, y lo que devuelve es una copia', async () => {
    const c = await crear();
    await expect(c.crear('Con Espacios', (id) => ({ id, veces: 0 }))).rejects.toThrow();
    await expect(c.crear('sin-guion', (id) => ({ id, veces: 0 }))).rejects.toThrow();
    const hecho = await c.crear('doc-', (id) => ({ id, veces: 1, notas: ['uno'] }));
    hecho.notas!.push('colada');
    expect(await c.leer('doc-1')).toEqual({ id: 'doc-1', veces: 1, notas: ['uno'] });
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
