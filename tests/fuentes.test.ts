import { appendFileSync, copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CarpetaEntidad, DatosLocales, ejecutarHerramienta } from '../src/herramientas';

const corpus = (f: string) => new URL(`../datos/corpus/${f}`, import.meta.url).pathname;

describe('Fuentes de la entidad: la carpeta que Faro sincroniza sola', () => {
  it('lee lo nuevo, pide a la ficha lo que falta y pone al día al cliente cuando llega otro extracto', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faro-entrada-'));
    const datos = await DatosLocales.crear();
    const carpeta = new CarpetaEntidad(dir);
    expect(await carpeta.sincronizar(datos)).toEqual([]);

    // Un extracto sin ficha: se lee, pero no se carga sin el perfil de riesgo (lo pone la entidad, no Faro ni el gestor).
    copyFileSync(corpus('banco-atlantico.csv'), join(dir, 'banco-atlantico.csv'));
    expect(await carpeta.sincronizar(datos)).toEqual([]);
    expect(carpeta.ficheros()[0]).toMatchObject({ estado: 'pendiente', motivo: expect.stringMatching(/perfil de riesgo.*fichas\.json/) });

    // La entidad completa la ficha: entra el cliente.
    writeFileSync(join(dir, 'fichas.json'), JSON.stringify({ clientes: [{ fichero: 'banco-atlantico.csv', nombre: 'Ana P.', perfil: 'moderado', servicio: 'no_asesorada' }] }));
    expect(await carpeta.sincronizar(datos)).toEqual([{ alias: 'ana-p', nombre: 'Ana P.', fichero: 'banco-atlantico.csv', nuevo: true }]);
    expect(carpeta.ficheros()[0]).toMatchObject({ estado: 'cargado', motivo: null });
    const r = await ejecutarHerramienta('resumen_cartera', {}, { datos, cliente: 'ana-p' });
    expect(r.ok && r.cifras.find((c) => c.id === 'resumen.ana-p.valor')?.valor).toBe('28910.04');

    // Sin cambios no se vuelve a leer nada.
    expect(await carpeta.sincronizar(datos)).toEqual([]);

    // Llega el extracto de nuevo, cambiado: el mismo cliente se pone al día, con la misma cartera.
    appendFileSync(join(dir, 'banco-atlantico.csv'), '\r\n');
    expect(await carpeta.sincronizar(datos)).toEqual([{ alias: 'ana-p', nombre: 'Ana P.', fichero: 'banco-atlantico.csv', nuevo: false }]);
    expect((await datos.cliente('ana-p'))!.carteras.map((k) => k.id)).toEqual(['ana-p']);
  });

  it('una ficha mal escrita se dice, y un fichero ilegible queda como error sin cargar nada', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faro-entrada-'));
    writeFileSync(join(dir, 'fichas.json'), '{ "clientes": [ { "nombre": "Sin fichero" } ] }');
    writeFileSync(join(dir, 'raro.csv'), 'hola;adios\n1;2\n');
    const datos = await DatosLocales.crear();
    const carpeta = new CarpetaEntidad(dir);
    expect(await carpeta.sincronizar(datos)).toEqual([]);
    expect(carpeta.errorFichas).toMatch(/fichas\.json: clientes\.0\.fichero/);
    expect(carpeta.ficheros()[0]).toMatchObject({ fichero: 'raro.csv', estado: 'error' });
  });
});
