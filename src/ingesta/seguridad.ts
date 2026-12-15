/**
 * Un fichero que sube alguien de fuera (docs/plataforma.md §9, decisión 89) se mira antes de leerlo: qué es por sus
 * bytes (no por su nombre), si cabe y, si es un xlsx (un zip), cuánto ocupará al descomprimirlo. Lo que no pasa no se lee.
 * Después, el lector va en otro proceso con poca memoria y un tiempo máximo (`src/ingesta/aislado.ts`).
 */

/** Lo más grande que se sube: un extracto de años o un informe de 61 páginas caben de sobra. */
export const MAX_SUBIDA = 8 * 1024 * 1024;
/** Lo más que puede ocupar un xlsx descomprimido, y cuántos ficheros puede llevar dentro. */
export const MAX_DESCOMPRIMIDO = 80 * 1024 * 1024;
export const MAX_ENTRADAS_ZIP = 4000;

export type TipoSubido = 'xlsx' | 'csv' | 'pdf';
export type Comprobado = { ok: true; tipo: TipoSubido } | { ok: false; motivo: string };

const empieza = (b: Uint8Array, firma: number[]) => firma.every((x, i) => b[i] === x);

/** Las entradas del directorio central de un zip: nombre, tamaño comprimido y sin comprimir. Null si no es un zip sano. */
export function entradasZip(b: Uint8Array): { nombre: string; comprimido: number; tamano: number; metodo: number }[] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // El final del directorio central: en los últimos 64 KB más 22 bytes, comprobando que su comentario llegue justo al final.
  let fin = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) {
    if (v.getUint32(i, true) === 0x06054b50 && i + 22 + v.getUint16(i + 20, true) === b.length) {
      fin = i;
      break;
    }
  }
  if (fin < 0) return null;
  const total = v.getUint16(fin + 10, true);
  const tamDir = v.getUint32(fin + 12, true);
  let p = v.getUint32(fin + 16, true);
  // Zip64 (más de 65.535 entradas o más de 4 GB): un extracto no lo necesita.
  if (total === 0xffff || p === 0xffffffff || tamDir === 0xffffffff || p + tamDir > fin) return null;
  const out: { nombre: string; comprimido: number; tamano: number; metodo: number }[] = [];
  for (let n = 0; n < total; n++) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) return null;
    const metodo = v.getUint16(p + 10, true);
    const comprimido = v.getUint32(p + 20, true);
    const tamano = v.getUint32(p + 24, true);
    const largo = v.getUint16(p + 28, true);
    const extra = v.getUint16(p + 30, true);
    const comentario = v.getUint16(p + 32, true);
    if (p + 46 + largo > b.length) return null;
    out.push({ nombre: new TextDecoder().decode(b.subarray(p + 46, p + 46 + largo)), comprimido, tamano, metodo });
    p += 46 + largo + extra + comentario;
  }
  return out;
}

/** ¿Se puede leer este fichero? Por sus bytes: un xlsx, un CSV o un PDF; nada más. */
export function comprobarSubida(b: Uint8Array): Comprobado {
  if (!b.byteLength) return { ok: false, motivo: 'El fichero está vacío.' };
  if (b.byteLength > MAX_SUBIDA) return { ok: false, motivo: `El fichero ocupa más de ${MAX_SUBIDA / 1024 / 1024} MB: es más de lo que trae un extracto o un informe.` };
  if (empieza(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { ok: true, tipo: 'pdf' }; // %PDF-
  if (empieza(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return { ok: false, motivo: 'Es un Excel antiguo (.xls). Ábrelo y guárdalo como .xlsx o como CSV, y súbelo otra vez.' };
  }
  if (empieza(b, [0x50, 0x4b, 0x03, 0x04])) {
    const e = entradasZip(b);
    if (!e) return { ok: false, motivo: 'El fichero parece un Excel, pero está roto: no se puede abrir.' };
    if (!e.some((x) => x.nombre === '[Content_Types].xml') || !e.some((x) => x.nombre.startsWith('xl/'))) {
      return { ok: false, motivo: 'Es un fichero comprimido, pero no un Excel (.xlsx).' };
    }
    if (e.length > MAX_ENTRADAS_ZIP) return { ok: false, motivo: 'El Excel tiene demasiadas piezas dentro para ser un extracto.' };
    const total = e.reduce((s, x) => s + x.tamano, 0);
    if (total > MAX_DESCOMPRIMIDO || e.some((x) => (x.comprimido > 0 && x.tamano / x.comprimido > 400) || (x.metodo !== 0 && x.comprimido === 0 && x.tamano > 0))) {
      return { ok: false, motivo: 'El Excel ocupa demasiado al abrirlo: no parece un extracto. No se lee.' };
    }
    return { ok: true, tipo: 'xlsx' };
  }
  // Un CSV es texto: sin bytes nulos ni caracteres de control raros en lo que se ve.
  const muestra = b.subarray(0, 64 * 1024);
  let raros = 0;
  for (const x of muestra) {
    if (x === 0) return { ok: false, motivo: 'No es un Excel, un CSV ni un PDF.' };
    if (x < 9 || (x > 13 && x < 32 && x !== 26)) raros++;
  }
  if (raros > muestra.length / 100) return { ok: false, motivo: 'No es un Excel, un CSV ni un PDF.' };
  return { ok: true, tipo: 'csv' };
}
