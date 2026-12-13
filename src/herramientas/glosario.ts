import { z } from 'zod';
import { definir, ErrorHerramienta, type Datos, type Glosario, type TerminoGlosario } from './tipos';
export type { Glosario, TerminoGlosario } from './tipos';

/**
 * El glosario de Hedge (decisión 61): las palabras técnicas de sus respuestas, dichas en claro y revisadas, para que ninguna
 * definición la improvise un modelo. Sirve para contestar «¿qué es la TIR?» sin modelo y para marcar en cada respuesta las
 * palabras que el cliente puede tocar.
 */

/** Sin tildes ni mayúsculas ni signos: como `normalizar` de las intenciones (este módulo no depende del agente). */
export const plano = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();

export async function glosarioDe(datos: Datos): Promise<Glosario> {
  return (await datos.glosario?.()) ?? { fuente: '', terminos: [] };
}

/**
 * El término del que se habla en un texto que pregunta por uno («la base del ahorro», «eso del FIFO»): la variante más
 * larga que aparece entera. Null si no hay ninguna.
 */
export function buscarTermino(g: Glosario, texto: string): TerminoGlosario | null {
  const q = ` ${plano(texto)} `;
  let mejor: { t: TerminoGlosario; n: number } | null = null;
  for (const t of g.terminos) {
    for (const v of [t.termino, ...t.variantes]) {
      const p = plano(v);
      if (p && q.includes(` ${p} `) && (!mejor || p.length > mejor.n)) mejor = { t, n: p.length };
    }
  }
  return mejor?.t ?? null;
}

/**
 * Qué cifra del propio cliente ilustra cada término (su TIR, su renta variable…). Va en el código y no en el glosario
 * porque depende de los campos de las herramientas; el glosario es solo texto y lo puede cambiar la entidad.
 */
export type CifraTuya = 'tir' | 'twr' | 'resultado' | 'aportado' | 'renta_variable' | 'renta_fija' | 'liquidez' | 'base' | 'cuota';
export const CIFRA_DEL_CLIENTE: Record<string, CifraTuya> = {
  tir: 'tir', twr: 'twr', resultado: 'resultado', aportado_neto: 'aportado', renta_variable: 'renta_variable', renta_fija: 'renta_fija', liquidez: 'liquidez', base_ahorro: 'base', cuota: 'cuota',
};

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Una forma de marcar: las siglas (TIR, KID) solo en mayúsculas, para no tomar «tir» de un nombre; lo demás, sin mirar mayúsculas. */
function patron(forma: string): RegExp {
  const siglas = forma === forma.toUpperCase() && /[A-Z]/.test(forma);
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapar(forma)}(?![\\p{L}\\p{N}])`, siglas ? 'u' : 'iu');
}

export interface TerminoEnTexto {
  id: string;
  termino: string;
  definicion: string;
  /** Lo que aparece en el texto, tal cual («traspasos»), la primera vez. */
  forma: string;
  posicion: number;
}

/** Las palabras del glosario que aparecen en un texto, cada una una vez y en su orden: lo que el chat deja tocar. */
export function terminosEn(g: Glosario, texto: string): TerminoEnTexto[] {
  const out: TerminoEnTexto[] = [];
  for (const t of g.terminos) {
    let primera: { forma: string; posicion: number } | null = null;
    for (const f of t.marcar) {
      const m = patron(f).exec(texto);
      if (m && (!primera || m.index < primera.posicion)) primera = { forma: m[0], posicion: m.index };
    }
    if (primera) out.push({ id: t.id, termino: t.termino, definicion: t.definicion, ...primera });
  }
  // Si dos se solapan («renta variable» y «variable»), gana la que empieza antes y es más larga.
  out.sort((a, b) => a.posicion - b.posicion || b.forma.length - a.forma.length);
  return out.filter((x, i) => !out.slice(0, i).some((y) => x.posicion < y.posicion + y.forma.length));
}

export const queSignifica = definir({
  nombre: 'que_significa',
  descripcion:
    'La definición en claro de una palabra técnica (TIR, FIFO, traspaso, renta variable, base del ahorro, regla de recompra, KID, idoneidad…) del glosario de Hedge, con su artículo de la ley si lo es. Úsala cuando el cliente pregunte qué significa algo o diga que no lo entiende: no improvises definiciones. Las del informe del banco (VaR, Sharpe…) están en informe_del_banco.',
  entrada: z.object({ termino: z.string().trim().min(2).max(80).describe('La palabra o expresión, como la dijo el cliente') }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const g = await glosarioDe(ctx.datos);
    const t = g.terminos.find((x) => x.id === e.termino) ?? buscarTermino(g, e.termino);
    if (!t) {
      const delBanco = ctx.ficha.carteras.some((k) => k.conInforme) ? ' Mira si lo define el glosario del informe del banco (informe_del_banco, sección glosario).' : '';
      throw new ErrorHerramienta('no_encontrada', `«${e.termino}» no está en el glosario de Hedge.${delBanco} Si no, explícalo con palabras sencillas y sin cifras, y di que es una explicación general.`);
    }
    return {
      datos: {
        id: t.id, termino: t.termino, definicion: t.definicion, ...(t.fuente ? { ley: t.fuente } : {}),
        ...(CIFRA_DEL_CLIENTE[t.id] ? { conSuCifra: CIFRA_DEL_CLIENTE[t.id] } : {}), fuente: g.fuente,
      },
      cifras: [],
      avisos: ['Dila con estas palabras o más sencillas, sin añadir cifras que no te haya dado otra herramienta. Si sirve, pon un ejemplo con una cifra suya (de resumen_cartera, rentabilidad o fiscalidad).'],
    };
  },
});
