import { randomBytes } from 'node:crypto';
import { type Cajon, cajonEnFichero, cajonEnMemoria, type FormaFichero, cortar } from '../almacen';
import type { Cifra, Datos } from '../herramientas';
import { ejecutarHerramienta, FuentesCliente } from '../herramientas';
import { ejecutarGrafico, NOMBRE_HERRAMIENTA_GRAFICO } from './graficos';
import { CON_EFECTOS, type Recibo } from './recibo';

/**
 * Respuesta con sello (decisión 74). El cliente comparte una respuesta de Hedge con quien él quiera (su asesor fiscal, su
 * pareja) por un enlace: quien lo abre ve solo esa respuesta, cada cifra con su fuente, y puede repetir la cuenta sin tener
 * cuenta. El sello lleva el recibo (decisión 57), así que no se puede cambiar una coma sin que deje de cuadrar.
 *
 * El enlace es un secreto de 128 bits, caduca y el cliente lo puede retirar. No da acceso a nada más: ni al chat, ni a otras
 * respuestas, ni a los ficheros del banco.
 */
export const DIAS_SELLO = 30;
export const MAX_SELLOS_POR_CLIENTE = 20;

/** Una cifra de la respuesta, como se enseña a quien abre el sello: qué es, cuánto y de dónde sale, en palabras. */
export interface CifraSellada {
  id: string;
  etiqueta: string;
  valor: string;
  unidad: string;
  fuentes: string[];
  calculo?: string;
}

export interface Sello {
  /** El secreto del enlace (22 caracteres, 128 bits). */
  id: string;
  cliente: string;
  /** Como firma el cliente lo que comparte («Lucía M.»). */
  nombre: string;
  pregunta: string | null;
  recibo: Recibo;
  cifras: CifraSellada[];
  creado: string;
  caduca: string;
  retirado?: string;
}

export type EstadoSello = { estado: 'vigente'; sello: Sello } | { estado: 'retirado' | 'caducado' | 'no_existe' };

/** Solo se sellan respuestas del cliente con cifras, y nunca una que abrió un hilo o apuntó algo (eso no se repite). */
export function sePuedeSellar(r: Recibo, cliente: string): string | null {
  if (!('cliente' in r.quien) || r.quien.cliente !== cliente) return 'Esa respuesta no es tuya.';
  if (!r.cifras.length) return 'Esa respuesta no lleva cifras: no hay nada que comprobar.';
  if (r.llamadas.some((l) => CON_EFECTOS.has(l.nombre))) return 'Esa respuesta hizo algo (un mensaje a tu gestora, algo apuntado): no se puede repetir, así que no se sella.';
  return null;
}

/**
 * Las cifras del recibo con su etiqueta y su fuente en palabras: se repiten sus consultas (ninguna tiene efectos) y se
 * toman las cifras que salen igual. Si alguna ya no sale igual, no se sella: se le dice que lo pregunte otra vez.
 */
export async function cifrasSelladas(r: Recibo, datos: Datos): Promise<CifraSellada[] | null> {
  if (!('cliente' in r.quien)) return null;
  const q = r.quien;
  const ficha = await datos.cliente(q.cliente);
  if (!ficha) return null;
  const fuentes = await FuentesCliente.crear(datos, ficha);
  const ejecutar = (nombre: string, entrada: unknown) =>
    ejecutarHerramienta(nombre, entrada, { datos, cliente: q.cliente, ...(r.hoy ? { hoy: r.hoy } : {}), ...(q.controles ? { controles: q.controles } : {}) });
  const rehechas: (Cifra[] | null)[] = [];
  for (const l of r.llamadas) {
    const res = l.nombre === NOMBRE_HERRAMIENTA_GRAFICO
      ? await ejecutarGrafico({ ...(l.entrada as object), repetir: true }, { bloque: null, vistos: [] }, ejecutar).catch(() => null)
      : await ejecutar(l.nombre, l.entrada).catch(() => null);
    rehechas.push(res?.ok ? res.cifras : null);
  }
  const salida: CifraSellada[] = [];
  const vistas = new Set<string>();
  for (const c of r.cifras) {
    const ahora = rehechas[c.llamada]?.[c.puesto];
    if (!ahora || ahora.id !== c.id || ahora.valor !== c.valor || ahora.unidad !== c.unidad) return null;
    const clave = `${c.id}|${c.valor}`;
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    salida.push({ id: c.id, etiqueta: ahora.etiqueta, valor: c.valor, unidad: c.unidad, fuentes: fuentes.explicar(ahora), ...(ahora.calculo ? { calculo: ahora.calculo } : {}) });
  }
  return salida;
}

const FORMA: FormaFichero<Sello> = {
  leer: (j) => (j as { sellos: Sello[] }).sellos,
  escribir: (sellos) => ({ version: 1, sellos }),
  clave: (s) => s.id,
};

/**
 * Los sellos, sobre un cajón (src/almacen) con el código del enlace como clave: en memoria, en un fichero (fuera de git) o
 * en Postgres. Quien abre un enlace no tiene sesión: se busca por su código, que es el secreto.
 */
export class Sellos {
  private readonly cajon: Cajon<Sello>;

  /** Una ruta: en ese fichero. Null: solo en memoria. O el cajón donde guardarlos. */
  constructor(donde: string | null | Cajon<Sello> = null, private readonly ahora: () => Date = () => new Date()) {
    this.cajon = donde === null ? cajonEnMemoria() : typeof donde === 'string' ? cajonEnFichero(donde, FORMA) : donde;
  }

  private vigente(s: Sello) {
    return !s.retirado && s.caduca > this.ahora().toISOString();
  }

  /**
   * Crea el sello de una respuesta. Si ya hay uno vigente de la misma respuesta, devuelve ese (un enlace por respuesta).
   * El tope por cliente se mira antes de crear: si dos peticiones del mismo cliente llegan a la vez, puede pasarse en uno.
   */
  async crear(a: { cliente: string; nombre: string; pregunta: string | null; recibo: Recibo; cifras: CifraSellada[]; dias?: number }): Promise<Sello> {
    const vivos = (await this.cajon.todos({ cliente: a.cliente })).filter((s) => this.vigente(s));
    const ya = vivos.find((s) => s.recibo.id === a.recibo.id);
    if (ya) return ya;
    if (vivos.length >= MAX_SELLOS_POR_CLIENTE) throw new Error(`Ya tienes ${MAX_SELLOS_POR_CLIENTE} respuestas compartidas: retira alguna antes de compartir otra.`);
    const creado = this.ahora();
    const sello: Sello = {
      id: randomBytes(16).toString('base64url'), cliente: a.cliente, nombre: a.nombre, pregunta: a.pregunta ? cortar(a.pregunta, 500) : null, recibo: a.recibo, cifras: a.cifras,
      creado: creado.toISOString(), caduca: new Date(creado.getTime() + (a.dias ?? DIAS_SELLO) * 864e5).toISOString(),
    };
    return (await this.cajon.cambiar(sello.id, () => sello))!;
  }

  /** Lo que ve quien abre el enlace. Un sello retirado o caducado no enseña nada de la respuesta. */
  async ver(id: string): Promise<EstadoSello> {
    const s = /^[A-Za-z0-9_-]{22}$/.test(id) ? await this.cajon.leer(id) : null;
    if (!s) return { estado: 'no_existe' };
    if (s.retirado) return { estado: 'retirado' };
    if (s.caduca <= this.ahora().toISOString()) return { estado: 'caducado' };
    return { estado: 'vigente', sello: s };
  }

  /** El cliente retira un sello suyo: el enlace deja de enseñar la respuesta al momento. */
  async retirar(cliente: string, id: string): Promise<boolean> {
    if (!/^[A-Za-z0-9_-]{22}$/.test(id)) return false;
    let hecho = false;
    await this.cajon.cambiar(id, (s) => {
      if (!s || s.cliente !== cliente || s.retirado) return s;
      hecho = true;
      return { ...s, retirado: this.ahora().toISOString() };
    });
    return hecho;
  }

  /** Los sellos vigentes de un cliente, del más nuevo al más viejo (sin el recibo: para listarlos). */
  async de(cliente: string): Promise<Pick<Sello, 'id' | 'pregunta' | 'creado' | 'caduca'>[]> {
    return (await this.cajon.todos({ cliente })).filter((s) => this.vigente(s)).sort((a, b) => b.creado.localeCompare(a.creado))
      .map((s) => ({ id: s.id, pregunta: s.pregunta, creado: s.creado, caduca: s.caduca }));
  }
}
