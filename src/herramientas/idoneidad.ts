import Decimal from 'decimal.js';
import type { Clase, ContextoResuelto } from './tipos';
import { vistaDe } from './comite';

/** Base legal de la evaluación de idoneidad en el asesoramiento. */
export const NORMA_IDONEIDAD = 'MiFID II: art. 25.2 de la Directiva 2014/65/UE y art. 54 del Reglamento Delegado (UE) 2017/565';

/** Parte de la cartera fuera del modelo por debajo de la cual una propuesta no «aleja» del perfil aunque la suba un poco. */
const TOLERANCIA_PERFIL = 10;
/** Lo que tiene que subir esa parte para contar como alejarse: una aportación pequeña o un redondeo no cuentan. */
const MARGEN = 1;
/** Peso de un solo producto a partir del cual se avisa de concentración. */
const CONCENTRACION = 40;
/** Productos complejos por el nombre: apalancados, inversos, derivados… (supuesto: el catálogo no lo dice). */
export const COMPLEJO = /apalanc|leverag|inverse|invers[oa]\b|\bshort\b|\b[23]x\b|turbo|warrant|certificad|opci[oó]n|futuro/iu;
export const PRUDENTES = new Set(['conservador', 'moderado']);

export interface Comprobacion {
  regla: 'perfil' | 'complejidad' | 'concentracion' | 'comite';
  resultado: 'cumple' | 'no_cumple' | 'aviso';
  texto: string;
  fuente?: string;
}

export interface Idoneidad {
  idonea: boolean;
  norma: string;
  comprobaciones: Comprobacion[];
}

interface DatosSimulacion {
  total: {
    distanciaModelo?: { perfil: string; antes: string; despues: string };
    mayorPosicion?: { nombre: string; peso: string };
  };
}

const es = (v: string) => v.replace('.', ',');

/**
 * ¿Sería idónea esta propuesta para el cliente? Solo se evalúa en carteras asesoradas, que es donde Faro puede proponer.
 * Reglas que se pueden comprobar con los datos, cada una con su fuente:
 *  - perfil: no puede alejar la cartera de la cartera modelo de su perfil (distancia del motor antes y después);
 *  - complejidad: un perfil conservador o moderado no va a productos complejos (por el nombre: supuesto);
 *  - concentración y visión del comité: avisan, no impiden.
 * Si no es idónea, Faro no la envía como propuesta: el cliente puede hablarlo con su gestor.
 */
export async function evaluarIdoneidad(
  ctx: ContextoResuelto, sim: DatosSimulacion, destinos: { isin: string; nombre: string; clase: Clase | null; supuesto: boolean }[],
): Promise<Idoneidad> {
  const c: Comprobacion[] = [];
  const perfil = ctx.ficha.perfil;

  const d = sim.total.distanciaModelo;
  if (d) {
    const antes = new Decimal(d.antes);
    const despues = new Decimal(d.despues);
    const fuente = 'Cartera modelo del comité, p. 5, y movimientos del extracto';
    if (despues.gt(antes.add(MARGEN)) && despues.gt(TOLERANCIA_PERFIL)) {
      c.push({ regla: 'perfil', resultado: 'no_cumple', fuente, texto: `Aleja la cartera de su perfil ${perfil}: la parte fuera de la cartera modelo pasa del ${es(d.antes)} % al ${es(d.despues)} %.` });
    } else {
      c.push({ regla: 'perfil', resultado: 'cumple', fuente, texto: despues.lt(antes) ? `Acerca la cartera a su perfil ${perfil}: la parte fuera de la cartera modelo pasa del ${es(d.antes)} % al ${es(d.despues)} %.` : `Mantiene la cartera cerca de su perfil ${perfil}.` });
    }
  } else {
    c.push({ regla: 'perfil', resultado: 'aviso', texto: `No hay cartera modelo para el perfil ${perfil}: el gestor tiene que comprobar que encaja.` });
  }

  for (const p of destinos) {
    if (COMPLEJO.test(p.nombre)) {
      c.push(PRUDENTES.has(perfil)
        ? { regla: 'complejidad', resultado: 'no_cumple', fuente: 'Nombre del producto (supuesto)', texto: `${p.nombre} parece un producto complejo y el perfil ${perfil} no es para ellos.` }
        : { regla: 'complejidad', resultado: 'aviso', fuente: 'Nombre del producto (supuesto)', texto: `${p.nombre} parece un producto complejo: el gestor tiene que comprobar los conocimientos y la experiencia del cliente.` });
    } else if (p.supuesto) {
      c.push({ regla: 'complejidad', resultado: 'aviso', texto: `${p.nombre} no está en el catálogo del banco: el gestor tiene que confirmar qué es antes de recomendarlo.` });
    }
  }

  const m = sim.total.mayorPosicion;
  if (m && new Decimal(m.peso).gt(CONCENTRACION)) {
    c.push({ regla: 'concentracion', resultado: 'aviso', texto: `Después, ${m.nombre} sería el ${es(m.peso)} % de la cartera: mucho peso en un solo producto.` });
  }

  const com = await ctx.datos.comite();
  if (com) {
    for (const p of destinos) {
      const v = vistaDe(com.vistas, p.nombre, p.clase);
      if (v?.vision === 'infraponderar') {
        c.push({ regla: 'comite', resultado: 'aviso', fuente: `${com.fichero}, p. ${v.pagina}`, texto: `Va hacia «${v.activo}», que el comité del banco infrapondera (por el nombre del producto, supuesto).` });
      }
    }
  }

  return { idonea: !c.some((x) => x.resultado === 'no_cumple'), norma: NORMA_IDONEIDAD, comprobaciones: c };
}
