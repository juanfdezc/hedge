import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Cifra, Datos } from '../herramientas';
import { ejecutarHerramienta, FuentesCliente } from '../herramientas';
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
  const rehechas: (Cifra[] | null)[] = [];
  for (const l of r.llamadas) {
    const res = await ejecutarHerramienta(l.nombre, l.entrada, { datos, cliente: q.cliente, ...(r.hoy ? { hoy: r.hoy } : {}), ...(q.controles ? { controles: q.controles } : {}) }).catch(() => null);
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

/** Los sellos de una instalación: en el proceso y, si se le da una ruta, en un fichero (fuera de git). */
export class Sellos {
  private lista: Sello[];

  constructor(private readonly ruta: string | null = null, private readonly ahora: () => Date = () => new Date()) {
    this.lista = ruta && existsSync(ruta) ? (JSON.parse(readFileSync(ruta, 'utf8')) as { sellos: Sello[] }).sellos : [];
  }

  private guardar() {
    if (!this.ruta) return;
    mkdirSync(dirname(this.ruta), { recursive: true });
    writeFileSync(this.ruta, `${JSON.stringify({ version: 1, sellos: this.lista }, null, 2)}\n`);
  }

  private vigente(s: Sello) {
    return !s.retirado && s.caduca > this.ahora().toISOString();
  }

  /** Crea el sello de una respuesta. Si ya hay uno vigente de la misma respuesta, devuelve ese (un enlace por respuesta). */
  crear(a: { cliente: string; nombre: string; pregunta: string | null; recibo: Recibo; cifras: CifraSellada[]; dias?: number }): Sello {
    const ya = this.lista.find((s) => s.cliente === a.cliente && s.recibo.id === a.recibo.id && this.vigente(s));
    if (ya) return structuredClone(ya);
    const vivos = this.lista.filter((s) => s.cliente === a.cliente && this.vigente(s));
    if (vivos.length >= MAX_SELLOS_POR_CLIENTE) throw new Error(`Ya tienes ${MAX_SELLOS_POR_CLIENTE} respuestas compartidas: retira alguna antes de compartir otra.`);
    const creado = this.ahora();
    const sello: Sello = {
      id: randomBytes(16).toString('base64url'), cliente: a.cliente, nombre: a.nombre, pregunta: a.pregunta?.slice(0, 500) ?? null, recibo: a.recibo, cifras: a.cifras,
      creado: creado.toISOString(), caduca: new Date(creado.getTime() + (a.dias ?? DIAS_SELLO) * 864e5).toISOString(),
    };
    this.lista.push(sello);
    this.guardar();
    return structuredClone(sello);
  }

  /** Lo que ve quien abre el enlace. Un sello retirado o caducado no enseña nada de la respuesta. */
  ver(id: string): EstadoSello {
    const s = /^[A-Za-z0-9_-]{22}$/.test(id) ? this.lista.find((x) => x.id === id) : undefined;
    if (!s) return { estado: 'no_existe' };
    if (s.retirado) return { estado: 'retirado' };
    if (s.caduca <= this.ahora().toISOString()) return { estado: 'caducado' };
    return { estado: 'vigente', sello: structuredClone(s) };
  }

  /** El cliente retira un sello suyo: el enlace deja de enseñar la respuesta al momento. */
  retirar(cliente: string, id: string): boolean {
    const s = this.lista.find((x) => x.id === id && x.cliente === cliente);
    if (!s || s.retirado) return false;
    s.retirado = this.ahora().toISOString();
    this.guardar();
    return true;
  }

  /** Los sellos vigentes de un cliente, del más nuevo al más viejo (sin el recibo: para listarlos). */
  de(cliente: string): Pick<Sello, 'id' | 'pregunta' | 'creado' | 'caduca'>[] {
    return this.lista.filter((s) => s.cliente === cliente && this.vigente(s)).sort((a, b) => b.creado.localeCompare(a.creado))
      .map((s) => ({ id: s.id, pregunta: s.pregunta, creado: s.creado, caduca: s.caduca }));
  }
}
