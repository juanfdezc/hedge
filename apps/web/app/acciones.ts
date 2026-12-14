'use server';

import { redirect } from 'next/navigation';
import { abrirSesion, cerrarSesion, inicioDe, usuario } from '@/lib/sesion';

export async function entrar(formData: FormData) {
  const u = String(formData.get('usuario'));
  const us = usuario(u);
  if (!us) redirect('/entrar');
  await abrirSesion(u);
  redirect(inicioDe(us.rol));
}

export async function salir() {
  await cerrarSesion();
  redirect('/entrar');
}
