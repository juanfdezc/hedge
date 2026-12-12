'use server';

import { revalidatePath } from 'next/cache';
import { controlesDe, datos, ponerControles } from '@/lib/servidor';
import { leerSesion, usuario } from '@/lib/sesion';

async function gestor() {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') throw new Error('Solo el gestor puede hacer esto.');
  return s;
}

const esCliente = (c: string) => usuario(c)?.rol === 'cliente';

/** Interruptores de Faro por cliente (decisión 16). Se aplican en el guardián, en el chat y en el MCP de la web. */
export async function cambiarControl(formData: FormData) {
  await gestor();
  const cliente = String(formData.get('cliente'));
  const control = String(formData.get('control'));
  if (!esCliente(cliente) || !['proponer', 'fiscalidad', 'pausado'].includes(control)) return;
  const c = { ...controlesDe(cliente) };
  if (control === 'pausado') c.pausado = !c.pausado;
  else c[control as 'proponer' | 'fiscalidad'] = c[control as 'proponer' | 'fiscalidad'] === false;
  ponerControles(cliente, c);
  revalidatePath('/gestor');
}

/** El gestor ha leído el hilo (nuevo → visto). */
export async function marcarVisto(formData: FormData) {
  const s = await gestor();
  await (await datos()).verHilo(String(formData.get('id')), s.usuario);
  revalidatePath('/gestor');
}

/**
 * El gestor contesta al cliente. Con «tramitado», dice que ya lo ha hecho en el banco (Faro no ejecuta nada) y el hilo se cierra.
 * La respuesta le aparece al cliente en su chat.
 */
export async function responder(formData: FormData) {
  const s = await gestor();
  const tramitado = formData.get('tramitado') === '1';
  const texto = String(formData.get('texto') ?? '').trim().slice(0, 1200) || (tramitado ? 'Hecho: lo he tramitado en el banco. Lo verás en tu próximo extracto.' : '');
  if (!texto) return;
  await (await datos()).responderHilo(String(formData.get('id')), { quien: s.usuario, texto, tramitado });
  revalidatePath('/gestor');
}
