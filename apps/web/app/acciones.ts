'use server';

import { redirect } from 'next/navigation';
import { espacioParaEntrar, hedgeDe, plataforma } from '@/lib/servidor';
import { tomarVolver } from '@/lib/oauth';
import { abrirSesion, cerrarSesion, inicioDe, leerSesion, leerVisita, olvidarVisita } from '@/lib/sesion';

/** Entrar como una persona: de tus datos (`donde=tuyo`) o de los ejemplos (la sala de /entrar, si no se dice). */
export async function entrar(formData: FormData) {
  const u = String(formData.get('usuario'));
  const donde = formData.get('donde') === 'tuyo' ? 'tuyo' : 'ejemplo';
  const volver = donde === 'tuyo' ? '/empezar' : '/entrar';
  const sitio = await espacioParaEntrar(donde);
  if ('error' in sitio) redirect(`${volver}?aviso=${encodeURIComponent(sitio.error)}`);
  const us = await (await hedgeDe(null, sitio.espacio)).personas.persona(u);
  if (!us) redirect(volver);
  await abrirSesion(u, sitio.espacio, sitio.hasta);
  // Si un asistente esperaba a que eligiera quién es (OAuth), vuelve a su permiso.
  redirect((await tomarVolver()) ?? inicioDe(us.rol));
}

/** Empezar de cero en la sala de los ejemplos: la próxima vez entra en una copia nueva. La de ahora caduca sola. */
export async function empezarDeCero() {
  await olvidarVisita('ejemplo');
  redirect('/entrar');
}

/**
 * «Borrar mis datos ahora»: el espacio con tus datos deja de valer ya y el trabajador lo borra, con los ficheros que
 * subiste, en su siguiente pasada. Solo el de la cookie firmada de tu visita.
 */
export async function borrarMisDatos() {
  const v = await leerVisita('tuyo');
  if (v) await (await plataforma()).cerrarEspacio(v.espacio);
  await olvidarVisita('tuyo');
  redirect('/empezar?borrado=1');
}

/** Salir: a la sala de los ejemplos si estabas en ella; si no, a tu espacio. */
export async function salir() {
  const s = await leerSesion();
  const ejemplo = (await leerVisita('ejemplo'))?.espacio;
  await cerrarSesion();
  redirect(s && s.espacio === ejemplo ? '/entrar' : '/empezar');
}
