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

export async function decidir(formData: FormData) {
  const s = await gestor();
  const estado = String(formData.get('estado'));
  if (estado !== 'aprobada' && estado !== 'rechazada') return;
  const nota = String(formData.get('nota') ?? '').trim().slice(0, 600);
  await (await datos()).decidirPropuesta(String(formData.get('id')), { estado, quien: s.usuario, ...(nota ? { nota } : {}) });
  revalidatePath('/gestor');
}
