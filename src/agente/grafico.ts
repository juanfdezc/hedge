import { z } from 'zod';
import type { Cifra } from '../herramientas';

/**
 * Un gráfico en una respuesta. No lleva números: lleva los ids de cifras que ya calculó el motor en esta conversación.
 * Así un gráfico no puede inventar nada: si apunta a una cifra que no existe, o de otra unidad, el auditor lo bloquea
 * igual que una cifra huérfana del texto. Viaja en el texto como un bloque ```grafico con su JSON en una línea, y el
 * chat lo pinta con los valores (y la fuente) de esas cifras.
 */
export const esquemaGrafico = z
  .object({
    /**
     * barras: categorías con una o varias series (tu reparto frente al modelo; hoy y después). linea: en el tiempo.
     * puntos: una sola serie de pesos (%) dibujada como cien puntos, para ver qué parte de la cartera toca algo.
     */
    tipo: z.enum(['barras', 'linea', 'puntos']),
    titulo: z.string().min(1).max(120),
    unidad: z.enum(['EUR', '%']),
    etiquetas: z.array(z.string().min(1).max(60)).min(1).max(40),
    series: z.array(z.object({ nombre: z.string().min(1).max(40), cifras: z.array(z.string().min(1).max(200).nullable()) })).min(1).max(3),
    nota: z.string().max(240).optional(),
  })
  .refine((g) => g.series.every((s) => s.cifras.length === g.etiquetas.length), 'Cada serie necesita una cifra (o null) por etiqueta.')
  .refine((g) => g.tipo !== 'puntos' || (g.unidad === '%' && g.series.length === 1), 'Un gráfico de puntos lleva una sola serie de pesos (%).');

export type Grafico = z.infer<typeof esquemaGrafico>;

const VALLA = /```grafico\n([^\n]*)\n```/g;

/** El bloque que va en el texto. */
export const bloqueGrafico = (g: Grafico) => `\`\`\`grafico\n${JSON.stringify(esquemaGrafico.parse(g))}\n\`\`\``;

export interface GraficoRevisado {
  grafico: Grafico | null;
  /** Ids de cifras que usa (las que existen). */
  ids: string[];
  errores: string[];
}

/**
 * Saca los gráficos del texto y los comprueba contra las cifras de la conversación. Devuelve el texto con cada bloque
 * cambiado por sus palabras (título, etiquetas, series y nota), que el auditor revisa como cualquier otra frase.
 */
export function revisarGraficos(texto: string, cifras: Cifra[]): { texto: string; graficos: GraficoRevisado[] } {
  const porId = new Map(cifras.map((c) => [c.id, c]));
  const graficos: GraficoRevisado[] = [];
  const limpio = texto.replace(VALLA, (_m, json: string) => {
    let g: Grafico;
    try {
      g = esquemaGrafico.parse(JSON.parse(json));
    } catch {
      graficos.push({ grafico: null, ids: [], errores: ['un gráfico que no se puede leer'] });
      return ' ';
    }
    const ids: string[] = [];
    const errores: string[] = [];
    for (const id of g.series.flatMap((s) => s.cifras)) {
      if (id === null) continue;
      const c = porId.get(id);
      if (!c) errores.push(`el gráfico «${g.titulo}» usa una cifra que no ha calculado ninguna herramienta (${id})`);
      else if (c.unidad !== g.unidad) errores.push(`el gráfico «${g.titulo}» mezcla unidades (${id} está en ${c.unidad})`);
      else ids.push(id);
    }
    graficos.push({ grafico: g, ids, errores });
    return `\n${[g.titulo, g.etiquetas.join(', '), g.series.map((s) => s.nombre).join(', '), g.nota ?? ''].filter(Boolean).join('. ')}\n`;
  });
  return { texto: limpio, graficos };
}
