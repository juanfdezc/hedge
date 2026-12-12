'use server';

import { revalidatePath } from 'next/cache';
import { controlesPropios, datos, pausaGeneral, ponerControles, ponerPausaGeneral } from '@/lib/servidor';
import { leerSesion, usuario } from '@/lib/sesion';

async function gestor() {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') throw new Error('Solo el gestor puede hacer esto.');
  return s;
}

/** Solo sus clientes: uno de otro gestor, o uno que invierte por su cuenta, no es suyo. */
const esSuyo = (c: string, gestor: string) => usuario(c)?.rol === 'cliente' && usuario(c)?.gestor === gestor;

/** Interruptores de Faro por cliente (decisión 16). Se aplican en el guardián, en el chat y en el MCP de la web. */
export async function cambiarControl(formData: FormData) {
  const s = await gestor();
  const cliente = String(formData.get('cliente'));
  const control = String(formData.get('control'));
  if (!esSuyo(cliente, s.usuario) || !['proponer', 'fiscalidad', 'eventos', 'pausado'].includes(control)) return;
  const c = { ...controlesPropios(cliente) };
  if (control === 'pausado') c.pausado = !c.pausado;
  else c[control as 'proponer' | 'fiscalidad' | 'eventos'] = c[control as 'proponer' | 'fiscalidad' | 'eventos'] === false;
  ponerControles(cliente, c);
  revalidatePath('/gestor');
}

/** «Pausar Faro»: lo para (o lo reactiva) con todos los clientes a la vez. */
export async function cambiarPausaGeneral() {
  await gestor();
  ponerPausaGeneral(!pausaGeneral());
  revalidatePath('/gestor');
}

/** El gestor ha leído el hilo (nuevo → visto). */
export async function marcarVisto(formData: FormData) {
  const s = await gestor();
  await (await datos()).verHilo(String(formData.get('id')), s.usuario);
  revalidatePath('/gestor');
}

/**
 * El gestor contesta al cliente; la respuesta le aparece en su chat. Si hay que hacer algo, lo hace él en el banco:
 * Faro no ejecuta, y lo da por hecho cuando el siguiente extracto de la entidad trae la operación.
 */
export async function responder(formData: FormData) {
  const s = await gestor();
  const texto = String(formData.get('texto') ?? '').trim().slice(0, 1200);
  if (!texto) return;
  await (await datos()).responderHilo(String(formData.get('id')), { quien: s.usuario, texto });
  revalidatePath('/gestor');
}
