'use server';

import { redirect } from 'next/navigation';
import { decidirAutorizacion, huellaOauth, verAutorizacion } from 'faro/mcp/supabase-oauth';
import { sustituirPermisos } from 'faro/plataforma';
import { configOauth, guardarVolver, idAutorizacion, leerPermiso, olvidarPermiso, secreto } from '@/lib/oauth';
import { hedge } from '@/lib/servidor';
import { cerrarSesion, leerSesion, leerVisita } from '@/lib/sesion';

const aviso = (m: string) => `/empezar?aviso=${encodeURIComponent(m)}`;
/** Solo se vuelve a una dirección http(s): la que dio Supabase, con el código o con el error. */
const segura = (u: string) => (/^https?:\/\//i.test(u) ? u : aviso('El asistente dio una dirección de vuelta que no es válida.'));

/**
 * La persona decide. Si lo permite, primero queda apuntado como acceso suyo (se ve y se retira en /conectar) y después
 * se aprueba en Supabase Auth, que devuelve el código al asistente. Si no, se deniega y el asistente recibe el error.
 */
export async function decidirPermiso(f: FormData): Promise<void> {
  const id = idAutorizacion(f.get('id'));
  const permitir = f.get('decision') === 'permitir';
  const c = configOauth();
  const s = await leerSesion();
  if (!id || !c || !s || (s.rol !== 'cliente' && s.rol !== 'gestor')) redirect(aviso('No hay ningún permiso que dar ahora.'));
  const p = await leerPermiso(id, { espacio: s.espacio, persona: s.usuario });
  if (!p) redirect(aviso('El permiso ha caducado (vale diez minutos): vuelve a conectar el asistente.'));
  let destino: string;
  try {
    let motivo: string | null = null;
    if (permitir) {
      // El nombre lo dice Supabase (lo registró el asistente), no el formulario.
      const a = await verAutorizacion(c, p.jwt, id);
      const nombre = 'pedir' in a ? a.pedir.asistente.nombre.slice(0, 60) : 'Un asistente';
      const nota = `${nombre} (conectado con OAuth)`;
      const accesos = (await hedge()).accesos;
      // Claude registra un cliente nuevo cada vez que se conecta: el permiso nuevo de ese asistente sustituye al anterior,
      // en lugar de acumularse hasta el tope de cinco (decisión 95). Los tokens de «Tu asistente» no se tocan.
      await sustituirPermisos(accesos, nota);
      const r = await accesos.vincular(huellaOauth(secreto(), p.usuario), { nota, dias: 30 });
      if (!r.ok) motivo = r.motivo;
    }
    destino = motivo ? aviso(motivo) : segura(await decidirAutorizacion(c, p.jwt, id, permitir ? 'approve' : 'deny'));
  } catch (e) {
    console.error('OAuth:', e instanceof Error ? e.message : e);
    destino = aviso('Supabase no ha aceptado la respuesta. Vuelve a conectar el asistente.');
  }
  await olvidarPermiso();
  redirect(destino);
}

/**
 * «Entra como otra persona» con un asistente esperando (decisión 102): se cierra la sesión, se recuerda la petición del
 * asistente y se va a elegir quién; al entrar, Hedge vuelve solo a esta pregunta, ya como esa persona. Antes el enlace
 * llevaba a /empezar sin recordarla, y al elegir a otra persona se acababa en la web, con el asistente esperando.
 */
export async function entrarComoOtra(f: FormData): Promise<void> {
  const id = idAutorizacion(f.get('id'));
  const s = await leerSesion();
  const ejemplo = (await leerVisita('ejemplo'))?.espacio;
  // El permiso en curso se queda (su usuario anónimo es el que Supabase espera); al volver se pone a nombre de la otra persona.
  if (id) await guardarVolver(id);
  else await olvidarPermiso();
  await cerrarSesion();
  redirect(s && s.espacio === ejemplo ? '/entrar' : '/empezar');
}
