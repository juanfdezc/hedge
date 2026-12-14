import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ficherosRotos } from '../evals/ingesta';
import { esFallo, leerAislado, type PeticionLectura } from '../src/ingesta/aislado';
import { comprobarSubida, entradasZip, MAX_SUBIDA } from '../src/ingesta/seguridad';
import type { Catalogo } from '../src/ingesta';

/**
 * Un fichero que sube alguien de fuera (fase 5 de la plataforma, decisión 89): antes de leerlo, se mira qué es por sus
 * bytes; después, se lee en otro proceso con poca memoria y un tiempo máximo. Los ficheros rotos de los evals se paran
 * con su motivo, como en la carpeta de la entidad.
 */
const raiz = join(import.meta.dirname, '..');
const catalogo = (JSON.parse(readFileSync(join(raiz, 'datos/productos.json'), 'utf8')) as { productos: Catalogo }).productos;
const bytesDe = (ruta: string) => new Uint8Array(readFileSync(join(raiz, ruta)));
const peticion = (fichero: string, bytes: Uint8Array, extra: Partial<PeticionLectura> = {}): PeticionLectura => ({
  fichero, contenido: Buffer.from(bytes).toString('base64'), alias: 'ejemplo-1', nombre: 'Ana Ejemplo', perfil: 'moderado', servicio: 'no_asesorada', catalogo, formatos: [], ...extra,
});

/** Un zip hecho a mano: cada entrada dice cuánto ocupa comprimida y sin comprimir (lo que diga, sea verdad o no). */
function zip(entradas: { nombre: string; comprimido: number; tamano: number }[]): Uint8Array {
  const partes: Buffer[] = [];
  const dir: Buffer[] = [];
  let p = 0;
  for (const e of entradas) {
    const n = Buffer.from(e.nombre);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(e.comprimido, 18);
    local.writeUInt32LE(e.tamano, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(e.comprimido, 20);
    central.writeUInt32LE(e.tamano, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(p, 42);
    partes.push(local, n);
    dir.push(central, n);
    p += 30 + n.length;
  }
  const d = Buffer.concat(dir);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(entradas.length, 8);
  fin.writeUInt16LE(entradas.length, 10);
  fin.writeUInt32LE(d.length, 12);
  fin.writeUInt32LE(p, 16);
  return new Uint8Array(Buffer.concat([...partes, d, fin]));
}

describe('qué es un fichero, por sus bytes', () => {
  it('acepta un xlsx, un CSV y un PDF de verdad', () => {
    expect(comprobarSubida(bytesDe('datos/lucia/Movimientos de la cartera.xlsx'))).toEqual({ ok: true, tipo: 'xlsx' });
    expect(comprobarSubida(bytesDe('datos/reto/Informe de la cartera.pdf'))).toEqual({ ok: true, tipo: 'pdf' });
    expect(comprobarSubida(new TextEncoder().encode('Fecha;Concepto;Importe\n01/02/2026;Compra;100,00\n'))).toEqual({ ok: true, tipo: 'csv' });
    expect(entradasZip(bytesDe('datos/lucia/Movimientos de la cartera.xlsx'))?.some((e) => e.nombre === '[Content_Types].xml')).toBe(true);
  });

  it('para lo vacío, lo enorme, un Excel antiguo, un binario y un zip que no es un Excel', () => {
    const motivo = (b: Uint8Array) => {
      const r = comprobarSubida(b);
      return r.ok ? null : r.motivo;
    };
    expect(motivo(new Uint8Array())).toMatch(/vacío/);
    expect(motivo(new Uint8Array(MAX_SUBIDA + 1).fill(65))).toMatch(/más de 8 MB/);
    expect(motivo(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]))).toMatch(/\.xls/);
    expect(motivo(new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0, 1, 2, 3]))).toMatch(/No es un Excel, un CSV ni un PDF/);
    expect(motivo(zip([{ nombre: 'word/document.xml', comprimido: 10, tamano: 20 }, { nombre: '[Content_Types].xml', comprimido: 10, tamano: 20 }]))).toMatch(/no un Excel/);
    expect(motivo(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).toMatch(/roto/);
  });

  it('para un Excel que explota al abrirlo, sin abrirlo', () => {
    const bomba = zip([{ nombre: '[Content_Types].xml', comprimido: 100, tamano: 200 }, { nombre: 'xl/worksheets/sheet1.xml', comprimido: 1_000_000, tamano: 4_000_000_000 }]);
    expect(comprobarSubida(bomba)).toEqual({ ok: false, motivo: expect.stringMatching(/ocupa demasiado al abrirlo/) });
    const muchas = zip([{ nombre: '[Content_Types].xml', comprimido: 1, tamano: 1 }, ...Array.from({ length: 4001 }, (_, i) => ({ nombre: `xl/a${i}.xml`, comprimido: 1, tamano: 1 }))]);
    expect(comprobarSubida(muchas)).toEqual({ ok: false, motivo: expect.stringMatching(/demasiadas piezas/) });
  });
});

describe('leer un fichero en otro proceso', () => {
  it('lee un extracto como el lector de siempre y devuelve el alta, sin escribir nada', async () => {
    const r = await leerAislado(peticion('Movimientos Pablo R.xlsx', bytesDe('datos/ejemplos/Movimientos Pablo R.xlsx')));
    if (esFallo(r)) throw new Error(r.mensaje);
    expect(r.informe.ok).toBe(true);
    expect(r.alta?.cliente.alias).toBe('ejemplo-1');
    expect(r.alta?.cliente.carteras[0]?.movimientos?.movimientos.length).toBe(r.informe.filas);
  }, 60_000);

  it('lee el informe en PDF de un cliente de banca privada, cada subcartera con su valor', async () => {
    const r = await leerAislado(peticion('Informe de la cartera.pdf', bytesDe('datos/reto/Informe de la cartera.pdf'), { servicio: 'asesorada' }));
    if (esFallo(r)) throw new Error(r.mensaje);
    expect(r.informe.ok).toBe(true);
    expect(r.alta?.cliente.carteras.map((k) => k.valoraciones?.[0]?.valor)).toEqual(['1469797.46', '547236.21', '43225.26']);
  }, 120_000);

  it('no le deja nada del entorno de quien lo lanza: ni claves ni la base', async () => {
    process.env.FARO_PRUEBA_SECRETO = 'no-debe-verse';
    const r = await leerAislado(peticion('a.csv', new TextEncoder().encode('Fecha;Concepto\n')));
    delete process.env.FARO_PRUEBA_SECRETO;
    if (esFallo(r)) throw new Error(r.mensaje);
    expect(JSON.stringify(r)).not.toContain('no-debe-verse');
    expect(r.informe.ok).toBe(false);
    expect(r.alta).toBeNull();
  }, 60_000);

  it('si tarda demasiado o se queda sin memoria, se para y lo dice en palabras', async () => {
    const lento = await leerAislado(peticion('Movimientos Pablo R.xlsx', bytesDe('datos/ejemplos/Movimientos Pablo R.xlsx')), { tiempo: 50 });
    expect(lento).toEqual({ fallo: 'tiempo', mensaje: expect.stringMatching(/ha tardado más de/) });
    const grande = new TextEncoder().encode(`Fecha;Concepto;ISIN;Importe\n${'01/02/2026;Compra de participaciones;IE00B4L5Y983;100,00\n'.repeat(120_000)}`);
    const sinMemoria = await leerAislado(peticion('grande.csv', grande), { memoria: 24 });
    expect(esFallo(sinMemoria) && ['memoria', 'proceso'].includes(sinMemoria.fallo)).toBe(true);
  }, 120_000);

  it('los ficheros rotos de los evals se paran con su motivo, como en la carpeta de la entidad', async () => {
    const rotos = await ficherosRotos(1);
    expect(rotos.length).toBeGreaterThanOrEqual(12);
    const mal: string[] = [];
    await Promise.all(rotos.map(async (r) => {
      const l = await leerAislado(peticion(`${r.id}.csv`, r.bytes));
      if (esFallo(l)) return void mal.push(`${r.id}: ${l.mensaje}`);
      const lista = r.espera === 'error' ? l.informe.errores : [...l.informe.errores, ...l.informe.avisos];
      if (!lista.some((m) => r.texto.test(m))) mal.push(`${r.id}: esperaba ${r.texto}; ${lista.slice(0, 2).join(' | ')}`);
      if (r.espera === 'error' && (l.informe.ok || l.alta)) mal.push(`${r.id}: se habría dado de alta`);
    }));
    expect(mal).toEqual([]);
  }, 180_000);
});
