import { beforeEach, expect, it } from 'vitest';
import type { AlmacenFormatos, FormatoGuardado } from '../../src/ingesta/mapeo-asistido';

/** El contrato de los formatos de banco aprendidos (decisión 7d): se guardan por la huella de su cabecera. */
export function contratoFormatos(crear: () => AlmacenFormatos | Promise<AlmacenFormatos>, reabrir?: () => AlmacenFormatos | Promise<AlmacenFormatos>) {
  let f: AlmacenFormatos;
  const formato = (huella: string, explicacion = 'Un banco en francés.') => ({ huella, origen: 'modelo', modelo: 'claude-opus-5-5', explicacion, creado: '2026-12-14T10:00:00.000Z', columnas: { fecha: 0, tipo: 1 } }) as unknown as FormatoGuardado;

  beforeEach(async () => {
    f = await crear();
  });

  it('lo que no se ha guardado no está', async () => {
    expect(await f.buscar('nada')).toBeNull();
  });

  it('se guarda por su huella y se lee igual; huellas con caracteres raros valen', async () => {
    const rara = 'fecha|opération|montant (€)|../x';
    await f.guardar(formato(rara));
    await f.guardar(formato('otra', 'Otro banco.'));
    expect(await f.buscar(rara)).toEqual(formato(rara));
    expect((await f.buscar('otra'))?.explicacion).toBe('Otro banco.');
  });

  it('guardar otra vez la misma huella sustituye lo anterior', async () => {
    await f.guardar(formato('h', 'Primero.'));
    await f.guardar(formato('h', 'Segundo.'));
    expect((await f.buscar('h'))?.explicacion).toBe('Segundo.');
  });

  if (reabrir) {
    it('sigue ahí al volver a abrir', async () => {
      await f.guardar(formato('h'));
      expect(await (await reabrir()).buscar('h')).toEqual(formato('h'));
    });
  }
}
