'use server';

import { redirect } from 'next/navigation';
import { abrirSesion, cerrarSesion, usuario } from '@/lib/sesion';

export async function entrar(formData: FormData) {
  const u = String(formData.get('usuario'));
  const us = usuario(u);
  if (!us) redirect('/entrar');
  await abrirSesion(u);
  redirect(us.rol === 'gestor' ? '/gestor' : '/cliente');
}

export async function salir() {
  await cerrarSesion();
  redirect('/entrar');
}
