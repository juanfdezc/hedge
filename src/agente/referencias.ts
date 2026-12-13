import Decimal from 'decimal.js';
import type { Cifra } from '../herramientas';
import { eur, nivel, pct } from '../formato';
import type { Evidencias } from './auditor';

/**
 * El modelo nunca escribe un número (decisión 55). Escribe una referencia a la cifra que calculó el motor, con su nombre
 * («{resumen.lucia.valor}»), y el código pone el número, con su formato y su fuente. Así una cifra inventada o mal copiada
 * no puede llegar al cliente: no hay número que copiar mal. El auditor obliga a usar la referencia en euros, porcentajes y
 * puntos, y comprueba que cada referencia existe.
 *
 * La referencia es el id de la cifra (semántico: el modelo sabe qué cita). Si la misma herramienta vuelve a dar ese id con
 * otro valor (una simulación distinta), la nueva se llama «id#2», «id#3»…; con el mismo valor, es la misma cifra.
 *
 * Detrás del id, opcional, cómo se escribe:
 * - `|+`: con signo también si es positiva («+4.710,04 €»);
 * - `|abs`: sin signo («pierdes {fiscalidad.oro|abs}» → «pierdes 43,42 €»);
 * - `|0`, `|1`: con esos decimales, redondeando de la mitad hacia arriba («79 %», «unos 28.910 €»);
 * - `|n`: solo el número, sin la unidad (en una tabla con la unidad en la cabecera).
 */
export const VERSION_REFERENCIAS = '2026-12-13.r1';

const MODOS = ['+', 'abs', '0', '1', 'n'] as const;
export type Modo = (typeof MODOS)[number];

/** {id}, {id#2}, {id|+}, {id#2|abs}. El id empieza por letra (así un JSON «{"tipo"…}» no es una referencia). */
export const REFERENCIA = /\{([A-Za-z][A-Za-z0-9_.:-]*(?:#\d+)?)(?:\|([^}\s]{1,4}))?\}/g;

/** Las referencias de la conversación: nombre → posición de la cifra en `evidencias.cifras`. */
export type Referencias = Record<string, number>;

/**
 * Da nombre a las cifras que acaba de devolver una herramienta (ya en `ev.cifras`, desde `desde`). Devuelve los nombres,
 * en el orden de las cifras. Un nombre ya usado con el mismo valor y unidad apunta a la cifra nueva (la evidencia más reciente).
 */
export function nombrarCifras(ev: Evidencias, desde: number): string[] {
  const refs = (ev.refs ??= {});
  const nombres: string[] = [];
  for (let i = desde; i < ev.cifras.length; i++) {
    const c = ev.cifras[i]!;
    let nombre = c.id;
    for (let n = 2; ; n++) {
      const previa = refs[nombre] === undefined ? null : ev.cifras[refs[nombre]!]!;
      if (!previa || (previa.valor === c.valor && previa.unidad === c.unidad)) break;
      nombre = `${c.id}#${n}`;
    }
    refs[nombre] = i;
    nombres.push(nombre);
  }
  return nombres;
}

/** Lo que ve el modelo junto a los datos de una herramienta: cada referencia y su valor, para citarla. */
export const cifrasParaElModelo = (cifras: Cifra[], nombres: string[]) =>
  Object.fromEntries(cifras.map((c, i) => [nombres[i]!, `${c.valor} ${c.unidad}`]));

/** La cifra escrita como la lee el cliente: «28.910,04 €», «79,0 %», «+2,1 pp». */
export function escribirCifra(c: Pick<Cifra, 'valor' | 'unidad'>, modo?: Modo): string {
  let v = new Decimal(c.valor);
  if (modo === 'abs') v = v.abs();
  const dec = modo === '0' ? 0 : modo === '1' ? 1 : null;
  // Sin signo, con los decimales que tiene («−4.0» → «4.0», no «4»).
  const texto = dec === null ? (modo === 'abs' ? c.valor.replace(/^-/, '') : c.valor) : v.toFixed(dec, Decimal.ROUND_HALF_UP);
  // Euros: con céntimos salvo que se pidan menos decimales.
  const eurSin = (t: string) => {
    const s = eur(t, modo === '+' && !new Decimal(t).isZero());
    return dec === 0 ? s.replace(/,\d+ €$/, ' €') : dec === 1 ? s.replace(/(,\d)\d €$/, '$1 €') : s;
  };
  const signo = modo === '+' && !texto.startsWith('-') && !new Decimal(texto).isZero() ? '+' : '';
  let s: string;
  if (c.unidad === 'EUR') s = eurSin(texto);
  else if (c.unidad === '%') s = signo + pct(texto);
  else if (c.unidad === 'pp') s = `${signo}${nivel(texto)} pp`;
  else if (c.unidad === 'dias') s = `${nivel(texto)} días`;
  else if (c.unidad === 'participaciones') s = `${nivel(texto)} participaciones`;
  else s = signo + nivel(texto);
  if (modo === 'n') s = s.replace(/\s?(?:€|%|pp|días|participaciones)$/, '');
  return s;
}

/** Una referencia ya puesta en el texto final: dónde está y qué cifra es. */
export interface Puesta {
  nombre: string;
  cifra: Cifra;
  /** Cómo la pidió el modelo (con signo, sin él, con menos decimales…). */
  modo?: Modo;
  inicio: number;
  fin: number;
}

export interface TextoConCifras {
  /** El texto como lo lee el cliente, con los números puestos. */
  texto: string;
  /** El mismo texto con cada cifra marcada («⟦nombre⟧28.910,04 €⟦/⟧»): el chat la subraya sin buscarla. */
  marcado: string;
  puestas: Puesta[];
  /** Referencias que no existen o con un modo que no se entiende: el texto no puede salir así. */
  desconocidas: string[];
}

export const MARCA_ABRE = '⟦';
export const MARCA_CIERRA = '⟦/⟧';
/** Quita las marcas de un texto marcado. */
export const sinMarcas = (t: string) => t.replace(/⟦[^⟧]*⟧/g, '');

/** Resuelve una referencia: la cifra y el texto que la sustituye, o null si no existe. */
function resolver(ev: Evidencias, nombre: string, modo: string | undefined): { cifra: Cifra; texto: string } | null {
  const i = ev.refs?.[nombre];
  if (i === undefined || (modo !== undefined && !(MODOS as readonly string[]).includes(modo))) return null;
  const cifra = ev.cifras[i]!;
  return { cifra, texto: escribirCifra(cifra, modo as Modo | undefined) };
}

/** Pone los números en el texto que escribió el modelo. */
export function ponerCifras(texto: string, ev: Evidencias): TextoConCifras {
  let out = '';
  let marcado = '';
  let ultimo = 0;
  const puestas: Puesta[] = [];
  const desconocidas: string[] = [];
  for (const m of texto.matchAll(REFERENCIA)) {
    const r = resolver(ev, m[1]!, m[2]);
    const antes = texto.slice(ultimo, m.index);
    out += antes;
    marcado += antes;
    ultimo = m.index! + m[0].length;
    if (!r) {
      desconocidas.push(m[0]);
      out += m[0];
      marcado += m[0];
      continue;
    }
    puestas.push({ nombre: m[1]!, cifra: r.cifra, ...(m[2] ? { modo: m[2] as Modo } : {}), inicio: out.length, fin: out.length + r.texto.length });
    out += r.texto;
    marcado += `${MARCA_ABRE}${m[1]}⟧${r.texto}${MARCA_CIERRA}`;
  }
  out += texto.slice(ultimo);
  marcado += texto.slice(ultimo);
  return { texto: out, marcado, puestas, desconocidas: [...new Set(desconocidas)] };
}

/**
 * Lo que el modelo escribe dentro de la entrada de una herramienta (el mensaje para el gestor, un borrador de respuesta):
 * también con referencias, que se ponen antes de ejecutarla. Devuelve la entrada con los números y las que no existen.
 */
export function ponerEnEntrada(entrada: unknown, ev: Evidencias): { entrada: unknown; desconocidas: string[] } {
  const desconocidas: string[] = [];
  const andar = (x: unknown): unknown => {
    if (typeof x === 'string') {
      const r = ponerCifras(x, ev);
      desconocidas.push(...r.desconocidas);
      return r.texto;
    }
    if (Array.isArray(x)) return x.map(andar);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, andar(v)]));
    return x;
  };
  return { entrada: andar(entrada), desconocidas: [...new Set(desconocidas)] };
}

/**
 * Para el streaming: va poniendo los números según llega el texto. Una referencia a medias espera al siguiente trozo;
 * lo que no llega a ser referencia sale tal cual.
 */
export class Pluma {
  private pendiente = '';
  constructor(private ev: Evidencias, private salir: (t: string) => void) {}

  escribir(delta: string) {
    let t = this.pendiente + delta;
    this.pendiente = '';
    let out = '';
    for (;;) {
      const i = t.indexOf('{');
      if (i === -1) {
        out += t;
        break;
      }
      out += t.slice(0, i);
      t = t.slice(i);
      const cierre = t.indexOf('}');
      if (cierre === -1) {
        // Una referencia a medias: espera, salvo que ya no pueda serlo (demasiado larga o con un espacio).
        if (t.length < 120 && !/\s/.test(t)) this.pendiente = t;
        else out += t;
        break;
      }
      const trozo = t.slice(0, cierre + 1);
      REFERENCIA.lastIndex = 0;
      const m = new RegExp(`^${REFERENCIA.source}$`).exec(trozo);
      const r = m ? resolver(this.ev, m[1]!, m[2]) : null;
      out += r ? r.texto : trozo;
      t = t.slice(cierre + 1);
    }
    if (out) this.salir(out);
  }

  /** Al acabar: lo que quedara a medias sale tal cual. */
  cerrar() {
    if (this.pendiente) this.salir(this.pendiente);
    this.pendiente = '';
  }
}
