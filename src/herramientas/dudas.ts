import { type Diario, diarioEnFichero, diarioEnMemoria } from '../almacen';
import type { Datos, Glosario } from './tipos';

/**
 * Las dudas del chat (decisión 61): cuándo un cliente se ha perdido y con qué palabra. Solo se guarda el tipo de señal, los
 * términos del glosario y tras qué respuesta fue (el id de la respuesta fija o «modelo»); nunca lo que escribió.
 * Sirve a la gestora («le costó entender la TIR») y, sin nombres, a la entidad para mejorar las respuestas y el glosario.
 */
/** «toca»: ha tocado una palabra subrayada en el chat para ver qué significa. */
export type TipoDuda = 'que_es' | 'toca' | 'no_entiende' | 'mas_claro' | 'repite';

export interface Duda {
  cliente: string;
  /** ISO. */
  cuando: string;
  tipo: TipoDuda;
  /** Ids del glosario: por el que preguntó, o los de la respuesta que no entendió. */
  terminos: string[];
  /** Lo que preguntó y el glosario no tiene («var»), corto y sin tildes. */
  palabra?: string;
  /** Tras qué respuesta: el id de la respuesta fija, «apertura» o «modelo». */
  tras?: string;
}

export interface Dudas {
  apuntar(d: Omit<Duda, 'cuando'> & { cuando?: string }): Promise<void>;
  /** Todas, de la más vieja a la más nueva (para la entidad, sin nombres). */
  todas(): Promise<Duda[]>;
  /** Las de un cliente desde un día (ISO), para su gestora. */
  de(cliente: string, desde: string): Promise<Duda[]>;
}

/** Como mucho las últimas 5.000: es para ver tendencias, no un archivo. */
export const MAX_DUDAS = 5000;

/** Las dudas sobre un diario (src/almacen): una ruta (una línea por duda), null (solo en memoria) o el diario donde apuntarlas. */
export class DudasLocal implements Dudas {
  private readonly diario: Diario<Duda>;
  constructor(donde: string | null | Diario<Duda> = null) {
    this.diario = donde === null ? diarioEnMemoria([], { max: MAX_DUDAS }) : typeof donde === 'string' ? diarioEnFichero(donde, { max: MAX_DUDAS }) : donde;
  }
  async apuntar(d: Omit<Duda, 'cuando'> & { cuando?: string }) {
    await this.diario.anadir(() => ({ ...d, cuando: d.cuando ?? new Date().toISOString() }));
  }
  todas() {
    return this.diario.todas();
  }
  async de(cliente: string, desde: string) {
    return (await this.diario.todas()).filter((d) => d.cliente === cliente && d.cuando >= desde);
  }
}

export interface ResumenDudas {
  total: number;
  porTipo: Record<TipoDuda, number>;
  /** Las palabras del glosario que más cuestan, de más a menos. */
  terminos: { id: string; termino: string; veces: number }[];
  /** Tras qué respuestas se pierden, de más a menos. */
  tras: { respuesta: string; veces: number }[];
  /** Lo que preguntan y el glosario no tiene. */
  sinGlosario: { palabra: string; veces: number }[];
}

const contar = <T extends string>(xs: T[]) => [...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<T, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

/** Las dudas sumadas: sin clientes, para la entidad; o de un cliente, para su gestora. */
export function resumirDudas(ds: Duda[], g: Glosario): ResumenDudas {
  const porTipo = { que_es: 0, toca: 0, no_entiende: 0, mas_claro: 0, repite: 0 };
  for (const d of ds) porTipo[d.tipo]++;
  const nombre = (id: string) => g.terminos.find((t) => t.id === id)?.termino ?? id;
  return {
    total: ds.length,
    porTipo,
    // Solo las que preguntó o tocó: un «no lo entiendo» no dice cuál de las palabras de la respuesta le costó.
    terminos: contar(ds.filter((d) => d.tipo === 'que_es' || d.tipo === 'toca').flatMap((d) => d.terminos)).map(([id, veces]) => ({ id, termino: nombre(id), veces })),
    // Las aclaraciones y definiciones, juntas por lo que son (no por sus palabras).
    tras: contar(ds.filter((d) => d.tipo !== 'que_es' && d.tipo !== 'toca' && d.tras).map((d) => d.tras!.replace(/^(aclarar|termino):.*/, '$1'))).map(([respuesta, veces]) => ({ respuesta, veces })),
    sinGlosario: contar(ds.flatMap((d) => (d.palabra ? [d.palabra] : []))).map(([palabra, veces]) => ({ palabra, veces })),
  };
}

/** Días que cuentan para la gestora: lo de hace más de tres meses ya no dice cómo está el cliente. */
export const DIAS_DUDAS = 90;

/** Lo que le ha costado entender a un cliente en los últimos 90 días, para su gestora; null si nada. */
export async function dudasRecientes(datos: Datos, cliente: string, hoy: string | undefined, g: Glosario) {
  const desde = new Date(Date.parse(hoy ?? new Date().toISOString().slice(0, 10)) - DIAS_DUDAS * 86_400_000).toISOString();
  const suyas = (await datos.dudas?.de(cliente, desde)) ?? [];
  if (!suyas.length) return null;
  const r = resumirDudas(suyas, g);
  return { veces: r.total, perdido: r.total - r.porTipo.que_es - r.porTipo.toca, palabras: r.terminos.slice(0, 5).map((t) => ({ id: t.id, termino: t.termino, veces: t.veces })), desdeDias: DIAS_DUDAS };
}
