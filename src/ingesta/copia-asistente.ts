/**
 * Plan B del MCP con tus datos (decisión 95): cuando el cliente no puede abrir el enlace para subir su documento, su
 * asistente copia las posiciones y el total que dice el documento. El código comprueba que suman ese total al céntimo y
 * escribe con ellas un PDF, «Copia de tu asistente», que entra por el mismo lector que el informe de cualquier banco
 * (`leerInformeGeneral`, que lo vuelve a cuadrar). Así cada cifra tiene un original que se puede abrir, y su nombre dice
 * de dónde sale: Hedge no ha visto el documento, solo lo que el asistente copió de él.
 */
import Decimal from 'decimal.js';
import PDFDocument from 'pdfkit';
import { cortar, textoLimpio } from '../almacen/texto';
import { isinValido } from './comun';

export interface PosicionCopiada {
  producto: string;
  isin?: string;
  /** El grupo en que la pone el documento (Renta variable, Fondos…), si lo pone. */
  grupo?: string;
  /** En euros, con punto decimal: «12345.67». */
  valor: string;
}

export interface CopiaAsistente {
  /** Cómo se llama el documento del que se copió (el nombre del fichero o su título). */
  documento: string;
  /** A qué fecha valora el documento (AAAA-MM-DD). */
  fecha: string;
  /** El total que dice el documento, en euros: «12345.67». */
  total: string;
  posiciones: PosicionCopiada[];
}

export const MAX_POSICIONES_COPIADAS = 200;
const IMPORTE = /^-?\d{1,12}(\.\d{1,2})?$/;

const limpio = (t: string, max: number) => cortar(textoLimpio(t).replace(/\s+/g, ' ').trim(), max);
const eur = (v: Decimal.Value) => `${formatoEs(new Decimal(v).toFixed(2))} €`;

/** 1234567.8 → «1.234.567,80». */
function formatoEs(v: string): string {
  const d = new Decimal(v);
  const [ent, dec] = d.abs().toFixed(2).split('.');
  return `${d.isNeg() ? '-' : ''}${ent!.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
}

/** El nombre del original que se guarda: dice que es una copia y de qué. */
export const nombreCopia = (documento: string) => `Copia de tu asistente - ${limpio(documento, 80).replace(/[\\/:*?"<>|]+/g, '_').replace(/\.pdf$/i, '')}.pdf`;

/**
 * Comprueba lo que manda el asistente antes de escribir nada. Devuelve la copia limpia o, en palabras, qué corregir (para
 * que el asistente vuelva a mirar el documento: nunca se «arregla» una cifra).
 */
export function comprobarCopia(x: CopiaAsistente, hoy: string): { ok: true; copia: CopiaAsistente } | { ok: false; motivos: string[] } {
  const motivos: string[] = [];
  const documento = limpio(x.documento ?? '', 120);
  if (documento.length < 2) motivos.push('Falta el nombre del documento del que copias (su fichero o su título).');
  const fecha = String(x.fecha ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`)) || new Date(`${fecha}T00:00:00Z`).toISOString().slice(0, 10) !== fecha) {
    motivos.push('La fecha va como AAAA-MM-DD: la fecha a la que el documento valora la cartera.');
  } else if (fecha > hoy) motivos.push(`La fecha ${fecha} es posterior a hoy: copia la fecha de valoración que dice el documento.`);
  else if (fecha < '2000-01-01') motivos.push(`La fecha ${fecha} es demasiado antigua.`);
  if (!IMPORTE.test(String(x.total ?? ''))) motivos.push('El total va en euros con punto decimal y como mucho dos decimales, por ejemplo 12345.67, tal como lo dice el documento.');
  const posiciones = Array.isArray(x.posiciones) ? x.posiciones : [];
  if (!posiciones.length) motivos.push('No hay posiciones: copia cada fila de la tabla de posiciones del documento.');
  if (posiciones.length > MAX_POSICIONES_COPIADAS) motivos.push(`Son ${posiciones.length} posiciones: como mucho ${MAX_POSICIONES_COPIADAS}. Para un documento así, usa el enlace de subir_documento.`);
  const limpias: PosicionCopiada[] = [];
  posiciones.slice(0, MAX_POSICIONES_COPIADAS).forEach((p, i) => {
    const n = i + 1;
    const producto = limpio(String(p?.producto ?? ''), 120);
    if (producto.length < 2) motivos.push(`La posición ${n} no tiene nombre.`);
    const valor = String(p?.valor ?? '');
    if (!IMPORTE.test(valor)) motivos.push(`El valor de la posición ${n} («${cortar(valor, 20)}») va en euros con punto decimal, por ejemplo 1234.56.`);
    const isin = p?.isin ? String(p.isin).replace(/\s+/g, '').toUpperCase() : '';
    if (isin && !isinValido(isin)) motivos.push(`El ISIN de la posición ${n} («${cortar(isin, 20)}») no es válido (no pasa su dígito de control): revísalo en el documento o no lo pongas.`);
    const grupo = p?.grupo ? limpio(String(p.grupo), 60) : '';
    limpias.push({ producto, valor, ...(isin ? { isin } : {}), ...(grupo ? { grupo } : {}) });
  });
  if (!motivos.length) {
    const suma = limpias.reduce((s, p) => s.add(p.valor), new Decimal(0));
    if (!suma.eq(x.total)) {
      motivos.push(`Las posiciones suman ${eur(suma)} y el total que dices es ${eur(x.total)} (${eur(suma.sub(x.total).abs())} de diferencia): falta una fila, sobra una o hay una cifra mal copiada. Vuelve a mirar el documento; no ajustes ninguna cifra para que cuadre.`);
    }
  }
  if (motivos.length) return { ok: false, motivos };
  return { ok: true, copia: { documento, fecha, total: new Decimal(x.total).toFixed(2), posiciones: limpias.map((p) => ({ ...p, valor: new Decimal(p.valor).toFixed(2) })) } };
}

/** Lo que cabe en las fuentes estándar del PDF (WinAnsi): lo demás, con «?». */
const paraPdf = (t: string) => t.normalize('NFC').replace(/[^ -~ -ÿ€‘’“”–—…•]/g, '?');

/**
 * El PDF de la copia, en la forma que lee el lector de informes de cualquier banco: una tabla con Producto, ISIN y
 * Valoración (EUR), los grupos con su total si el documento los tenía y el total de la cartera. Los mismos datos dan los
 * mismos bytes (fechas fijas): la misma copia es el mismo original.
 */
export function copiaPdf(c: CopiaAsistente): Promise<Uint8Array> {
  return new Promise((ok, mal) => {
    const fijo = new Date(`${c.fecha}T00:00:00Z`);
    const doc = new PDFDocument({ size: 'A4', margins: { top: 40, left: 40, right: 40, bottom: 10 }, info: { Title: paraPdf(nombreCopia(c.documento)), CreationDate: fijo, ModDate: fijo, Producer: 'Hedge', Creator: 'Hedge' } });
    const trozos: Buffer[] = [];
    doc.on('data', (b: Buffer) => trozos.push(b));
    doc.on('end', () => ok(new Uint8Array(Buffer.concat(trozos))));
    doc.on('error', mal);

    const x = 40;
    const columnas = [
      { titulo: 'Producto', ancho: 270, derecha: false },
      { titulo: 'ISIN', ancho: 90, derecha: false },
      { titulo: 'Valoración\n(EUR)', ancho: 90, derecha: true },
    ];
    const xs = [x, x + 276, x + 372];
    const ancho = 462;
    let y = 40;
    let filas = 0;
    const celda = (t: string, i: number, negrita = false) => {
      doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).text(paraPdf(t), xs[i]!, y, { width: columnas[i]!.ancho, align: columnas[i]!.derecha ? 'right' : 'left' });
      return doc.heightOfString(paraPdf(t), { width: columnas[i]!.ancho });
    };
    const cabecera = () => {
      let alto = 0;
      columnas.forEach((col, i) => (alto = Math.max(alto, celda(col.titulo, i, true))));
      y += alto + 4;
      doc.moveTo(x, y - 2).lineTo(x + ancho, y - 2).lineWidth(0.5).stroke();
    };
    const fila = (celdas: string[], negrita = false) => {
      if (y > 770 || filas >= 40) {
        doc.addPage();
        y = 40;
        filas = 0;
        cabecera();
      }
      let alto = 0;
      celdas.forEach((t, i) => (alto = Math.max(alto, celda(t, i, negrita))));
      y += alto + 3;
      filas++;
    };

    doc.font('Helvetica-Bold').fontSize(14).text('Copia de tu asistente', x, y, { width: 500 });
    y = doc.y + 4;
    doc.font('Helvetica').fontSize(9).text(paraPdf(`Copiado de «${c.documento}». Hedge no ha visto el original: estas posiciones las copió tu asistente, y Hedge solo ha comprobado que suman el total que dice el documento.`), x, y, { width: 500 });
    y = doc.y + 4;
    doc.font('Helvetica').fontSize(9).text(`Fecha de valoración: ${c.fecha.split('-').reverse().join('/')}`, x, y, { width: 500 });
    y = doc.y + 14;

    cabecera();
    const conGrupo = c.posiciones.some((p) => p.grupo);
    if (conGrupo) {
      const orden: string[] = [];
      for (const p of c.posiciones) if (!orden.includes(p.grupo ?? 'Otros')) orden.push(p.grupo ?? 'Otros');
      for (const g of orden) {
        const suyas = c.posiciones.filter((p) => (p.grupo ?? 'Otros') === g);
        doc.font('Helvetica-Bold').fontSize(9).text(paraPdf(g), x, y, { width: 270 });
        y += 13;
        for (const p of suyas) fila([p.producto, p.isin ?? '', formatoEs(p.valor)]);
        fila([`Total ${g}`, '', formatoEs(suyas.reduce((s, p) => s.add(p.valor), new Decimal(0)).toFixed(2))], true);
        y += 4;
      }
    } else for (const p of c.posiciones) fila([p.producto, p.isin ?? '', formatoEs(p.valor)]);
    fila(['Total cartera', '', formatoEs(c.total)], true);
    y += 10;
    doc.font('Helvetica').fontSize(7).text('Hecho por Hedge con lo que copió tu asistente. Las cifras son las del documento original.', x, y, { width: 500 });
    doc.end();
  });
}
