'use server';

import { redirect } from 'next/navigation';
import { abrirSesion, type Alias, cerrarSesion, USUARIOS } from '@/lib/sesion';

export async function entrar(formData: FormData) {
  const u = String(formData.get('usuario'));
  if (!(u in USUARIOS)) redirect('/entrar');
  await abrirSesion(u as Alias);
  redirect(USUARIOS[u as Alias].rol === 'gestor' ? '/gestor' : '/cliente');
}

export async function salir() {
  await cerrarSesion();
  redirect('/entrar');
}
