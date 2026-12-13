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
