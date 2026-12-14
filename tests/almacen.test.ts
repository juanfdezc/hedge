import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cajonEnFichero, cajonEnMemoria, diarioEnFichero, diarioEnMemoria, type FormaFichero } from '../src/almacen';
import { contratoCajon, type Doc } from './contrato/cajon';
import { contratoDiario, type Linea } from './contrato/diario';

const carpeta = () => mkdtempSync(join(tmpdir(), 'faro-almacen-'));
const FORMA: FormaFichero<Doc> = { leer: (j) => (j as { docs: Doc[] }).docs, escribir: (docs) => ({ version: 1, docs }), clave: (d) => d.id };

describe('cajón en memoria', () => {
  contratoCajon(() => cajonEnMemoria<Doc>());

  it('parte de lo que se le da, sin compartirlo', async () => {
    const semilla: Doc = { id: 'a', veces: 1, notas: [] };
    const c = cajonEnMemoria([['a', semilla]]);
    semilla.notas!.push('después');
    expect(await c.leer('a')).toEqual({ id: 'a', veces: 1, notas: [] });
  });
});

describe('cajón en un fichero', () => {
  let ruta = '';
  contratoCajon(() => cajonEnFichero((ruta = join(carpeta(), 'sub', 'cajon.json')), FORMA), () => cajonEnFichero(ruta, FORMA));

  it('conserva la forma del fichero y no lo crea hasta que hay algo que guardar', async () => {
    const r = join(carpeta(), 'cajon.json');
    const c = cajonEnFichero(r, FORMA);
    expect(await c.todos()).toEqual([]);
    expect(existsSync(r)).toBe(false);
    await c.cambiar('a', () => ({ id: 'a', veces: 1 }));
    expect(JSON.parse(readFileSync(r, 'utf8'))).toEqual({ version: 1, docs: [{ id: 'a', veces: 1 }] });
  });

  it('lee un fichero que ya existía, y la semilla solo vale si no existe', async () => {
    const r = join(carpeta(), 'cajon.json');
    const semilla = () => [{ id: 'demo', veces: 7 }];
    expect((await cajonEnFichero(r, FORMA, semilla).todos()).map((d) => d.id)).toEqual(['demo']);
    writeFileSync(r, JSON.stringify({ version: 1, docs: [{ id: 'real', veces: 1 }] }));
    expect((await cajonEnFichero(r, FORMA, semilla).todos()).map((d) => d.id)).toEqual(['real']);
  });

  it('la semilla no se escribe sola: el fichero aparece con el primer cambio, con la semilla dentro', async () => {
    const r = join(carpeta(), 'cajon.json');
    const c = cajonEnFichero(r, FORMA, () => [{ id: 'demo', veces: 7 }]);
    await c.todos();
    expect(existsSync(r)).toBe(false);
    await c.cambiar('otro', () => ({ id: 'otro', veces: 1 }));
    expect((JSON.parse(readFileSync(r, 'utf8')) as { docs: Doc[] }).docs.map((d) => d.id)).toEqual(['demo', 'otro']);
  });
});

describe('diario en memoria', () => {
  contratoDiario(() => diarioEnMemoria<Linea>());

  it('con máximo, se queda con las últimas', async () => {
    const d = diarioEnMemoria<Linea>([], { max: 3 });
    for (let i = 1; i <= 5; i++) await d.anadir(() => ({ n: i, anterior: null, texto: `l${i}` }));
    expect((await d.todas()).map((l) => l.n)).toEqual([3, 4, 5]);
  });
});

describe('diario en un fichero', () => {
  let ruta = '';
  contratoDiario(() => diarioEnFichero<Linea>((ruta = join(carpeta(), 'sub', 'diario.jsonl'))), () => diarioEnFichero<Linea>(ruta));

  it('una línea JSON por apunte, y añadir no reescribe lo de antes', async () => {
    const r = join(carpeta(), 'diario.jsonl');
    const d = diarioEnFichero<Linea>(r);
    await d.anadir(() => ({ n: 1, anterior: null, texto: 'uno' }));
    const antes = readFileSync(r, 'utf8');
    await d.anadir(() => ({ n: 2, anterior: 1, texto: 'dos' }));
    const despues = readFileSync(r, 'utf8');
    expect(despues.startsWith(antes)).toBe(true);
    expect(despues.trim().split('\n').map((l) => JSON.parse(l).n)).toEqual([1, 2]);
  });

  it('con máximo, el fichero también se queda con las últimas', async () => {
    const r = join(carpeta(), 'diario.jsonl');
    const d = diarioEnFichero<Linea>(r, { max: 2 });
    for (let i = 1; i <= 4; i++) await d.anadir(() => ({ n: i, anterior: null, texto: `l${i}` }));
    expect(readFileSync(r, 'utf8').trim().split('\n').map((l) => JSON.parse(l).n)).toEqual([3, 4]);
    expect((await diarioEnFichero<Linea>(r, { max: 2 }).todas()).map((l) => l.n)).toEqual([3, 4]);
  });
});
