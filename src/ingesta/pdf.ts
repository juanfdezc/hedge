import { textoLimpio } from '../almacen';
import { extractText, getDocumentProxy } from 'unpdf';
import type { Incidencia } from './comun';

/** Un trozo de texto de una página, con su posición (el origen está abajo a la izquierda, como en el PDF) y su tamaño de letra. */
export interface TrozoPdf {
  x: number;
  y: number;
  ancho: number;
  alto: number;
  texto: string;
}

export interface PaginaPdf {
  pagina: number;
  texto: string;
  /** Los trozos con su posición: para leer una tabla por sus columnas (src/ingesta/informe-general.ts). */
  trozos?: TrozoPdf[];
}

export interface DocumentoPdf {
  paginas: PaginaPdf[];
  errores: Incidencia[];
  avisos: Incidencia[];
}

/** Por debajo de esto una página se considera sin texto (probablemente escaneada). */
const MIN_CARACTERES = 20;

export interface OpcionesPdf {
  /** Tope de páginas a leer (evita agotar CPU/RAM con PDFs hostiles de miles de páginas). */
  maxPaginas?: number;
  /** Si es false, extrae solo texto sin coordenadas `getTextContent` (más rápido y menos memoria). */
  conTrozos?: boolean;
}

/** Parte un PDF en páginas de texto para poder citar "documento, p. N". */
export async function leerPdf(contenido: Uint8Array, op: OpcionesPdf = {}): Promise<DocumentoPdf> {
  const errores: Incidencia[] = [];
  const avisos: Incidencia[] = [];
  let paginas: PaginaPdf[] = [];
  const conTrozos = op.conTrozos !== false;
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
  try {
    // unpdf puede quedarse con el buffer: le pasamos una copia.
    pdf = await getDocumentProxy(new Uint8Array(contenido));
    const total = op.maxPaginas ? Math.min(pdf.numPages, op.maxPaginas) : pdf.numPages;
    if (op.maxPaginas && pdf.numPages > op.maxPaginas) {
      for (let num = 1; num <= total; num++) {
        const page = await pdf.getPage(num);
        const tc = await page.getTextContent();
        const trozos: TrozoPdf[] = [];
        const partes: string[] = [];
        for (const it of tc.items as { str?: string; transform?: number[]; width?: number; height?: number; hasEOL?: boolean }[]) {
          if (typeof it.str === 'string') partes.push(it.str + (it.hasEOL ? '\n' : ' '));
          if (conTrozos && it.str?.trim() && it.transform) {
            trozos.push({ x: it.transform[4]!, y: it.transform[5]!, ancho: it.width ?? 0, alto: Math.abs(it.transform[3] ?? it.height ?? 10) || 10, texto: textoLimpio(it.str) });
          }
        }
        const texto = textoLimpio(partes.join('').replace(/[ \t]+\n/g, '\n').trim());
        paginas.push(conTrozos ? { pagina: num, texto, trozos } : { pagina: num, texto });
      }
    } else {
      const { text } = await extractText(pdf, { mergePages: false });
      paginas = text.slice(0, total).map((t, i) => ({ pagina: i + 1, texto: textoLimpio(t.replace(/[ \t]+\n/g, '\n').trim()) }));
      if (conTrozos) {
        for (const p of paginas) {
          const tc = await (await pdf.getPage(p.pagina)).getTextContent();
          p.trozos = [];
          for (const it of tc.items as { str?: string; transform?: number[]; width?: number; height?: number }[]) {
            if (!it.str?.trim() || !it.transform) continue;
            p.trozos.push({ x: it.transform[4]!, y: it.transform[5]!, ancho: it.width ?? 0, alto: Math.abs(it.transform[3] ?? it.height ?? 10) || 10, texto: textoLimpio(it.str) });
          }
        }
      }
    }
  } catch (e) {
    errores.push({ mensaje: `No se puede leer el PDF: ${(e as Error).message}` });
    return { paginas, errores, avisos };
  } finally {
    await (pdf as { destroy?: () => Promise<void> } | null)?.destroy?.().catch(() => {});
  }
  if (paginas.length === 0) errores.push({ mensaje: 'El PDF no tiene páginas.' });
  const vacias = paginas.filter((p) => p.texto.length < MIN_CARACTERES).map((p) => p.pagina);
  if (vacias.length === paginas.length && paginas.length > 0) {
    errores.push({ mensaje: 'El PDF no tiene texto: parece escaneado y necesitaría OCR.' });
  } else if (vacias.length > 0) {
    avisos.push({ mensaje: `Páginas sin texto (¿imágenes?): ${vacias.join(', ')}.` });
  }
  return { paginas, errores, avisos };
}
