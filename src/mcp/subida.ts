import { z } from 'zod';
import { MAX_POSICIONES_COPIADAS } from '../ingesta/copia-asistente';
import type { CopiaAsistente } from '../ingesta/copia-asistente';

/**
 * El MCP con tus datos (decisión 95): cómo trae un cliente un documento nuevo sin salir de su asistente. La pone quien
 * sabe de espacios (la plataforma, con Postgres); sin ella, estas herramientas no existen.
 */
export interface EstadoSubida {
  fichero: string;
  /** Por dónde llegó: la web, el enlace de su asistente o la copia de su asistente. */
  via: 'web' | 'enlace' | 'copia';
  estado: 'esperando' | 'leyendo' | 'listo' | 'no_entra';
  cuando: string;
  errores: string[];
  avisos: string[];
}

export interface SubidaMcp {
  /** Un enlace de un solo uso para subir un documento desde el navegador. */
  enlace(): Promise<{ ok: true; enlace: string; caduca: string } | { ok: false; motivo: string }>;
  /** El plan B: lo que copió el asistente, comprobado contra su total y escrito como «Copia de tu asistente». */
  copiar(c: CopiaAsistente): Promise<{ ok: true; fichero: string } | { ok: false; motivos: string[] }>;
  /** Los últimos documentos de esta persona y cómo van. */
  estado(): Promise<EstadoSubida[]>;
}

export const SUBIR_DOCUMENTO = {
  nombre: 'subir_documento',
  descripcion:
    'Para que Hedge mire un documento nuevo del cliente: el extracto de su banco (Excel o CSV) o el informe de su cartera en PDF, de cualquier banco. Tú no puedes pasar el fichero: esta herramienta da un enlace de un solo uso (vale 30 minutos) donde el cliente lo sube desde su navegador, también desde el móvil y sin entrar en Hedge. Lo lee el código, con las mismas reglas que la web, y sus datos en Hedge pasan a ser los de ese documento (como con un extracto nuevo de su banco). Dale el enlace y dile eso. Con ver_estado, no da enlace: dice cómo van los que ha subido (esperando, leyendo, listo o por qué no entra, con su fila o su página). Cuando esté listo, vuelve a pedir resumen_cartera.',
  entrada: z.object({
    ver_estado: z.boolean().optional().describe('true para ver cómo van los documentos subidos, sin crear un enlace'),
  }),
};

export const COPIAR_POSICIONES = {
  nombre: 'copiar_posiciones',
  descripcion:
    'Plan B, solo si el cliente no puede abrir el enlace de subir_documento y te ha enseñado el documento en la conversación, y con su permiso. Copia cada fila de la tabla de posiciones tal cual (nombre, ISIN si lo trae, el grupo si los agrupa, y su valor en euros) y el total que dice el documento. No calcules, no sumes, no redondees ni completes nada: Hedge comprueba que las posiciones suman el total al céntimo y, si no, te dice la diferencia para que vuelvas a mirar el documento. Las cifras quedan en Hedge como «copiadas por tu asistente», y así se lo dice al cliente cada fuente. Sin movimientos no hay impuestos ni rentabilidad: solo la foto de la cartera.',
  entrada: z.object({
    documento: z.string().min(2).max(120).describe('El nombre del fichero o el título del documento del que copias'),
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('La fecha de valoración que dice el documento (AAAA-MM-DD)'),
    total: z.string().regex(/^-?\d{1,12}(\.\d{1,2})?$/).describe('El total de la cartera que dice el documento, en euros con punto decimal: 12345.67'),
    posiciones: z.array(z.object({
      producto: z.string().min(2).max(120).describe('El nombre del producto, como lo escribe el documento'),
      isin: z.string().max(20).optional().describe('Su ISIN, solo si el documento lo trae'),
      grupo: z.string().max(60).optional().describe('El grupo en que lo pone el documento (Renta variable, Fondos, Liquidez…), si agrupa'),
      valor: z.string().regex(/^-?\d{1,12}(\.\d{1,2})?$/).describe('Su valor en euros, con punto decimal: 1234.56'),
    })).min(1).max(MAX_POSICIONES_COPIADAS),
  }),
};

/** Lo que se añade a las instrucciones del servidor cuando el cliente puede traer sus documentos. */
export const INSTRUCCION_SUBIDA =
  '- Si el cliente quiere que Hedge mire otro documento suyo (un extracto o el informe de su banco), usa subir_documento: da un enlace para que lo suba él. Solo si no puede abrirlo, y con su permiso, copiar_posiciones.';
