import { expect, it } from 'vitest';
import type { Diario } from '../../src/almacen';

export interface Linea {
  n: number;
  anterior: number | null;
  texto: string;
}

/** El contrato de un diario (src/almacen/diario.ts). Lo pasa cada implementación. */
export function contratoDiario(crear: () => Promise<Diario<Linea>> | Diario<Linea>, reabrir?: () => Promise<Diario<Linea>> | Diario<Linea>) {
  const sigue = (texto: string) => (ultima: Linea | null, cuantas: number): Linea => ({ n: cuantas + 1, anterior: ultima?.n ?? null, texto });

  it('vacío: no hay líneas y la primera no tiene anterior', async () => {
    const d = await crear();
    expect(await d.todas()).toEqual([]);
    expect(await d.anadir(sigue('uno'))).toEqual({ n: 1, anterior: null, texto: 'uno' });
  });

  it('cada línea ve la anterior y cuántas hay; salen en el orden en que entraron', async () => {
    const d = await crear();
    for (const t of ['uno', 'dos', 'tres']) await d.anadir(sigue(t));
    expect(await d.todas()).toEqual([
      { n: 1, anterior: null, texto: 'uno' },
      { n: 2, anterior: 1, texto: 'dos' },
      { n: 3, anterior: 2, texto: 'tres' },
    ]);
  });

  it('una línea vuelve con sus claves en el orden en que se escribieron, también como «última»', async () => {
    const d = (await crear()) as unknown as Diario<Record<string, unknown>>;
    const linea = { zeta: 1, alfa: { tercero: 3, primero: 1 }, 'una clave larga': true };
    expect(JSON.stringify(await d.anadir(() => linea))).toBe(JSON.stringify(linea));
    expect(JSON.stringify(await d.todas())).toBe(JSON.stringify([linea]));
    let vista = '';
    await d.anadir((ultima) => ((vista = JSON.stringify(ultima)), { n: 2 }));
    expect(vista).toBe(JSON.stringify(linea));
  });

  it('añadir a la vez: nadie ve la misma «última» y la cadena queda entera', async () => {
    const d = await crear();
    await Promise.all(Array.from({ length: 30 }, (_, i) => d.anadir(sigue(`linea ${i}`))));
    const todas = await d.todas();
    expect(todas.map((l) => l.n)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(todas.map((l) => l.anterior)).toEqual([null, ...Array.from({ length: 29 }, (_, i) => i + 1)]);
  });

  it('lo que se lee es una copia', async () => {
    const d = await crear();
    const puesta = await d.anadir(sigue('uno'));
    puesta.texto = 'cambiada';
    (await d.todas())[0]!.texto = 'otra';
    expect((await d.todas())[0]!.texto).toBe('uno');
  });

  if (reabrir) {
    it('lo escrito sigue ahí al volver a abrirlo, y se sigue desde la última', async () => {
      const d = await crear();
      await d.anadir(sigue('uno'));
      await d.anadir(sigue('dos'));
      const otro = await reabrir();
      expect(await otro.anadir(sigue('tres'))).toEqual({ n: 3, anterior: 2, texto: 'tres' });
      expect((await otro.todas()).map((l) => l.texto)).toEqual(['uno', 'dos', 'tres']);
    });
  }
}
