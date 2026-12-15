'use server';

import { redirect } from 'next/navigation';
import { espacioParaEntrar, hedgeDe } from '@/lib/servidor';
import { tomarVolver } from '@/lib/oauth';
import { abrirSesion, cerrarSesion, inicioDe, olvidarVisita } from '@/lib/sesion';

export async function entrar(formData: FormData) {
  const u = String(formData.get('usuario'));
  // El espacio de su visita (o uno nuevo, copia de la plantilla): ahí elige quién ser.
  const sitio = await espacioParaEntrar();
  if ('error' in sitio) redirect(`/entrar?aviso=${encodeURIComponent(sitio.error)}`);
  const us = await (await hedgeDe(null, sitio.espacio)).personas.persona(u);
  if (!us) redirect('/entrar');
  await abrirSesion(u, sitio.espacio, sitio.hasta);
  // Si un asistente esperaba a que eligiera quién es (OAuth), vuelve a su permiso.
  redirect((await tomarVolver()) ?? inicioDe(us.rol));
}

/** Empezar de cero: deja el espacio de ahora (caduca solo) y la próxima vez entra en uno nuevo. */
export async function empezarDeCero() {
  await olvidarVisita();
  redirect('/entrar');
}

export async function salir() {
  await cerrarSesion();
  redirect('/entrar');
}
