'use server';

import { revalidatePath } from 'next/cache';
import { herramienta } from '@/lib/faro';
import { leerSesion } from '@/lib/sesion';

export type Hecho = { ok: true; mensaje: string } | { ok: false; mensaje: string };

async function cliente() {
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') throw new Error('Solo el cliente puede hacer esto.');
  return s.usuario;
}

const num = (v: FormDataEntryValue | null) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.'));
const txt = (v: FormDataEntryValue | null) => String(v ?? '').trim();

/**
 * El cliente apunta un objetivo desde «Tus objetivos». Pasa por el guardián como si lo pidiera en el chat: las mismas
 * comprobaciones (fechas, máximo, carteras suyas) y los mismos interruptores de su gestora.
 */
export async function apuntarObjetivo(_antes: Hecho | null, f: FormData): Promise<Hecho> {
  const alias = await cliente();
  const tipo = txt(f.get('tipo'));
  const entrada: Record<string, unknown> = { tipo, titulo: txt(f.get('titulo')), importe: num(f.get('importe')) };
  if (txt(f.get('fecha'))) entrada.fecha = txt(f.get('fecha'));
  if (tipo === 'aportacion') entrada.cada = txt(f.get('cada')) || 'mes';
  const r = await herramienta(alias, 'apuntar_objetivo', entrada);
  if (!r.ok) return { ok: false, mensaje: r.mensaje };
  revalidatePath('/cliente');
  return { ok: true, mensaje: 'Apuntado. Hedge lo vigilará con tu extracto.' };
}

/** Olvidar un objetivo: deja de vigilarse y se borra. */
export async function olvidarObjetivo(f: FormData) {
  const alias = await cliente();
  await herramienta(alias, 'olvidar_objetivo', { id: txt(f.get('id')) });
  revalidatePath('/cliente');
}

/**
 * El cliente pone un vigía desde «Tus avisos» (decisión 73). Pasa por el guardián, como en el chat. Es suyo: su gestora no lo ve.
 */
export async function ponerVigia(_antes: Hecho | null, f: FormData): Promise<Hecho> {
  const alias = await cliente();
  const que = txt(f.get('que'));
  const [metrica, clase] = que.split(':');
  const entrada: Record<string, unknown> = { metrica, cuando: txt(f.get('cuando')) === 'menor' ? 'menor' : 'mayor', umbral: num(f.get('umbral')) };
  if (clase) entrada.clase = clase;
  if (txt(f.get('cartera'))) entrada.cartera = txt(f.get('cartera'));
  if (txt(f.get('producto'))) entrada.producto = txt(f.get('producto'));
  const r = await herramienta(alias, 'apuntar_vigia', entrada);
  if (!r.ok) return { ok: false, mensaje: r.mensaje };
  revalidatePath('/cliente');
  return { ok: true, mensaje: 'Puesto. Hedge lo comprobará con cada extracto.' };
}

/** Quitar un vigía: deja de comprobarse y se borra. */
export async function quitarVigia(f: FormData) {
  const alias = await cliente();
  await herramienta(alias, 'quitar_vigia', { id: txt(f.get('id')) });
  revalidatePath('/cliente');
}
