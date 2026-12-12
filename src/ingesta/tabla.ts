import ExcelJS from 'exceljs';

/**
 * Lectura de cualquier fichero tabular de un banco (Excel o CSV) a una misma forma: hojas con filas y celdas.
 * Aquí no se interpreta nada: solo se lee lo que hay, con su número de fila, para poder citarlo.
 */

export type Valor = string | number | boolean | Date | null;

export interface Celda {
  valor: Valor;
  /** La celda es una fórmula y el fichero no guarda su resultado. */
  sinResultado: boolean;
  formula?: string;
}

export interface Hoja {
  nombre: string;
  /** fila (desde 1) → columna (desde 1) → celda. Solo las celdas con algo. */
  filas: Map<number, Map<number, Celda>>;
  ultimaFila: number;
}

export type FormatoTabla = 'xlsx' | 'csv';

export interface Tabla {
  formato: FormatoTabla;
  hojas: Hoja[];
  /** Cómo se ha leído (codificación, separador…), para el informe de importación. */
  notas: string[];
}

export class ErrorLectura extends Error {}

/** Qué es el fichero por sus primeros bytes, no por su nombre (un banco puede llamar .xls a un CSV). */
export function tipoDeFichero(c: Uint8Array): 'xlsx' | 'xls' | 'pdf' | 'texto' | 'desconocido' {
  const empieza = (...b: number[]) => b.every((x, i) => c[i] === x);
  if (empieza(0x50, 0x4b, 0x03, 0x04)) return 'xlsx';
  if (empieza(0xd0, 0xcf, 0x11, 0xe0)) return 'xls';
  if (empieza(0x25, 0x50, 0x44, 0x46)) return 'pdf';
  // Texto: sin bytes nulos en el primer bloque.
  const bloque = c.subarray(0, 4096);
  return bloque.length > 0 && !bloque.includes(0) ? 'texto' : 'desconocido';
}

export async function leerTabla(contenido: Uint8Array): Promise<Tabla> {
  const tipo = tipoDeFichero(contenido);
  if (tipo === 'xlsx') return leerXlsx(contenido);
  if (tipo === 'texto') return leerCsv(contenido);
  if (tipo === 'xls') throw new ErrorLectura('Es un Excel antiguo (.xls). Ábrelo y guárdalo como .xlsx o como CSV, y vuelve a subirlo.');
  if (tipo === 'pdf') throw new ErrorLectura('Es un PDF: se lee como informe, no como tabla de movimientos.');
  throw new ErrorLectura('No reconozco el formato del fichero: tiene que ser Excel (.xlsx) o CSV.');
}

// ── Excel ──────────────────────────────────────────────────────────────

export function leerCeldaExcel(c: ExcelJS.Cell): Celda {
  const v = c.value as unknown;
  if (v === null || v === undefined) return { valor: null, sinResultado: false };
  if (v instanceof Date || typeof v !== 'object') return { valor: v as Valor, sinResultado: false };
  const o = v as Record<string, unknown>;
  if ('formula' in o || 'sharedFormula' in o) {
    const formula = String(o.formula ?? c.formula ?? o.sharedFormula ?? '');
    const r = o.result as unknown;
    if (r === undefined || r === null || (typeof r === 'object' && !(r instanceof Date))) return { valor: null, sinResultado: true, formula };
    return { valor: r as Valor, sinResultado: false, formula };
  }
  if ('richText' in o) return { valor: (o.richText as { text: string }[]).map((t) => t.text).join(''), sinResultado: false };
  if ('text' in o) return { valor: String(o.text), sinResultado: false };
  if ('error' in o) return { valor: String(o.error), sinResultado: false };
  return { valor: JSON.stringify(o), sinResultado: false };
}

async function leerXlsx(contenido: Uint8Array): Promise<Tabla> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(contenido as unknown as ArrayBuffer);
  } catch (e) {
    throw new ErrorLectura(`No se puede abrir el Excel: ${(e as Error).message}`);
  }
  const hojas: Hoja[] = wb.worksheets.map((ws) => {
    const filas = new Map<number, Map<number, Celda>>();
    ws.eachRow({ includeEmpty: false }, (row, f) => {
      const celdas = new Map<number, Celda>();
      row.eachCell({ includeEmpty: false }, (c, col) => {
        const celda = leerCeldaExcel(c);
        if (celda.valor !== null && celda.valor !== '' ) celdas.set(col, celda);
        else if (celda.sinResultado) celdas.set(col, celda);
      });
      if (celdas.size) filas.set(f, celdas);
    });
    return { nombre: ws.name, filas, ultimaFila: ws.rowCount };
  });
  return { formato: 'xlsx', hojas, notas: [] };
}

// ── CSV ────────────────────────────────────────────────────────────────

const SEPARADORES = [';', '\t', ',', '|'] as const;
const NOMBRE_SEP: Record<string, string> = { ';': 'punto y coma', '\t': 'tabulador', ',': 'coma', '|': 'barra vertical' };

/** UTF-8 si es válido; si no, Windows-1252 (lo que exportan muchos bancos españoles desde Excel). */
function decodificar(c: Uint8Array): { texto: string; codificacion: string } {
  let b = c;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  try {
    return { texto: new TextDecoder('utf-8', { fatal: true }).decode(b), codificacion: 'UTF-8' };
  } catch {
    return { texto: new TextDecoder('windows-1252').decode(b), codificacion: 'Windows-1252' };
  }
}

/** Parte un CSV respetando comillas (RFC 4180): "a;b" es un solo campo y "" es una comilla. */
export function partirCsv(texto: string, sep: string): string[][] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i]!;
    if (comillas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i++;
        } else comillas = false;
      } else campo += ch;
    } else if (ch === '"' && campo.trim() === '') {
      comillas = true;
      campo = '';
    } else if (ch === sep) {
      fila.push(campo);
      campo = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && texto[i + 1] === '\n') i++;
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = '';
    } else campo += ch;
  }
  if (campo !== '' || fila.length) {
    fila.push(campo);
    filas.push(fila);
  }
  return filas;
}

/** El separador que deja más líneas con el mismo número de campos (y más de uno). */
function elegirSeparador(texto: string): string {
  const muestra = texto.split(/\r?\n/).filter((l) => l.trim()).slice(0, 40).join('\n');
  let mejor: { sep: string; puntos: number } = { sep: ';', puntos: -1 };
  for (const sep of SEPARADORES) {
    const filas = partirCsv(muestra, sep).map((f) => f.length);
    const cuenta = new Map<number, number>();
    for (const n of filas) if (n > 1) cuenta.set(n, (cuenta.get(n) ?? 0) + 1);
    // Puntos: líneas que comparten el número de campos más repetido, con un pequeño premio a más columnas.
    const [campos, veces] = [...cuenta.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0, 0];
    const puntos = veces * 100 + campos;
    if (puntos > mejor.puntos) mejor = { sep, puntos };
  }
  return mejor.sep;
}

function leerCsv(contenido: Uint8Array): Tabla {
  const { texto: crudo, codificacion } = decodificar(contenido);
  let texto = crudo;
  let sep: string;
  // Excel entiende una primera línea "sep=;": la respetamos.
  const indicado = /^sep=(.)\r?\n/i.exec(texto);
  if (indicado) {
    sep = indicado[1]!;
    texto = texto.slice(indicado[0].length);
  } else sep = elegirSeparador(texto);
  const filas = new Map<number, Map<number, Celda>>();
  const partes = partirCsv(texto, sep);
  partes.forEach((campos, i) => {
    const celdas = new Map<number, Celda>();
    campos.forEach((v, j) => {
      const t = v.trim();
      if (t) celdas.set(j + 1, { valor: t, sinResultado: false });
    });
    if (celdas.size) filas.set(i + 1 + (indicado ? 1 : 0), celdas);
  });
  return {
    formato: 'csv',
    hojas: [{ nombre: 'CSV', filas, ultimaFila: partes.length }],
    notas: [`CSV en ${codificacion}, separado por ${NOMBRE_SEP[sep] ?? `«${sep}»`}.`],
  };
}
