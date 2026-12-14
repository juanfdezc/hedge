import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe } from 'vitest';
import { cajonEnFichero } from '../src/almacen';
import { ActasLocal, DatosLocales, type Hilo, Hilos, MemoriaLocal } from '../src/herramientas';
import { FormatosEnMemoria, FormatosLocales } from '../src/ingesta/mapeo-asistido';
import { contratoActas } from './contrato/actas';
import { contratoFormatos } from './contrato/formatos';
import { contratoHilos } from './contrato/hilos';
import { contratoMemoria } from './contrato/memoria';

/**
 * Los contratos de los almacenes que tendrán su propia versión en Postgres (docs/plataforma.md §7): hoy los pasan las
 * versiones de memoria y de fichero; la de Postgres tendrá que pasar los mismos, sin cambiar una línea de `tests/contrato/`.
 */
const carpeta = (nombre: string) => mkdtempSync(join(tmpdir(), `faro-${nombre}-`));

describe('hilos: sobre un cajón en memoria', () => {
  contratoHilos(() => new Hilos());
});

describe('hilos: sobre un cajón en un fichero', () => {
  contratoHilos(() => new Hilos(cajonEnFichero<Hilo>(join(carpeta('hilos'), 'hilos.json'), { leer: (j) => (j as { hilos: Hilo[] }).hilos, escribir: (hilos) => ({ hilos }), clave: (h) => h.id })));
});

describe('hilos: por la puerta de datos (DatosLocales)', () => {
  contratoHilos(() => DatosLocales.crear());
});

describe('memoria: en memoria', () => {
  contratoMemoria(() => new MemoriaLocal());
});

describe('memoria: en un fichero', () => {
  let ruta = '';
  contratoMemoria(() => new MemoriaLocal((ruta = join(carpeta('memoria'), 'memoria.json'))), () => new MemoriaLocal(ruta));
});

describe('actas: en memoria', () => {
  contratoActas(() => new ActasLocal());
});

describe('actas: en un fichero', () => {
  let ruta = '';
  contratoActas(() => new ActasLocal((ruta = join(carpeta('actas'), 'actas.json'))), () => new ActasLocal(ruta));
});

describe('formatos: en memoria', () => {
  contratoFormatos(() => new FormatosEnMemoria());
});

describe('formatos: en una carpeta', () => {
  let dir = '';
  contratoFormatos(() => new FormatosLocales((dir = carpeta('formatos'))), () => new FormatosLocales(dir));
});
