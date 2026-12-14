import { expect, it } from 'vitest';
import { huellaDe, type Originales } from '../../src/plataforma/originales';

const bytes = (s: string) => new TextEncoder().encode(s);

/**
 * El contrato de los originales (src/plataforma/originales.ts): el contenido de cada fichero, por su huella. Lo pasan la
 * memoria, una carpeta y Supabase Storage (con un Storage de mentira). `estropear` cambia por debajo lo guardado.
 */
export function contratoOriginales(crear: () => Promise<Originales> | Originales, estropear?: (sha256: string) => Promise<void> | void) {
  it('lo que no se ha guardado no está', async () => {
    const o = await crear();
    expect(await o.leer(huellaDe(bytes('nada')))).toBeNull();
    await o.quitar(huellaDe(bytes('nada')));
  });

  it('se guarda por su huella y vuelve byte a byte; guardarlo otra vez no cambia nada', async () => {
    const o = await crear();
    const contenido = new Uint8Array([0, 1, 2, 255, 0, 37, 80, 68, 70]);
    const puesto = await o.poner(contenido);
    expect(puesto.sha256).toBe(huellaDe(contenido));
    expect(puesto.ruta).toBe(`${puesto.sha256.slice(0, 2)}/${puesto.sha256}`);
    expect(await o.poner(contenido)).toEqual(puesto);
    expect([...(await o.leer(puesto.sha256))!]).toEqual([...contenido]);
    // Dos contenidos, dos huellas: ninguno pisa al otro.
    const otro = await o.poner(bytes('otro'));
    expect(new TextDecoder().decode((await o.leer(otro.sha256))!)).toBe('otro');
    expect([...(await o.leer(puesto.sha256))!]).toEqual([...contenido]);
  });

  it('guardar lo mismo a la vez no rompe nada', async () => {
    const o = await crear();
    const contenido = bytes('a la vez '.repeat(2000));
    const puestos = await Promise.all(Array.from({ length: 8 }, () => o.poner(contenido)));
    expect(new Set(puestos.map((p) => p.sha256)).size).toBe(1);
    expect((await o.leer(puestos[0]!.sha256))!.byteLength).toBe(contenido.byteLength);
  });

  it('lo que se lee es una copia, y quitarlo lo olvida', async () => {
    const o = await crear();
    const { sha256 } = await o.poner(bytes('copia'));
    const leido = (await o.leer(sha256))!;
    leido[0] = 0;
    expect(new TextDecoder().decode((await o.leer(sha256))!)).toBe('copia');
    await o.quitar(sha256);
    expect(await o.leer(sha256)).toBeNull();
    await o.quitar(sha256);
  });

  it('una huella que no lo es no se acepta: nunca es una ruta', async () => {
    const o = await crear();
    for (const mala of ['', '../../etc/passwd', 'abc', `${'a'.repeat(63)}/`, 'A'.repeat(64)]) {
      await expect(o.leer(mala)).rejects.toThrow(/huella/);
      await expect(o.quitar(mala)).rejects.toThrow(/huella/);
    }
  });

  if (estropear) {
    it('un original cambiado por debajo no se usa', async () => {
      const o = await crear();
      const { sha256 } = await o.poner(bytes('el de verdad'));
      await estropear(sha256);
      await expect(o.leer(sha256)).rejects.toThrow(/no coincide con su huella/);
    });
  }
}
