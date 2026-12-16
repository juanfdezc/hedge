import { NextResponse } from 'next/server';
import { usuarioAnonimo } from 'faro/mcp/supabase-oauth';
import { mensajeTope } from 'faro/plataforma';
import { configOauth, guardarPermiso, guardarVolver, idAutorizacion, leerPermiso, permisoDeLaPeticion } from '@/lib/oauth';
import { topes } from '@/lib/servidor';
import { leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/**
 * Adonde Supabase Auth manda a la persona cuando un asistente pide permiso (la «authorization path» del proyecto,
 * decisión D4). Si aún no ha elegido quién es, la lleva a /entrar y vuelve aquí. Después prepara el permiso (un usuario
 * anónimo de Supabase con el que aprobar) y enseña la pregunta en /oauth/permiso.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = idAutorizacion(url.searchParams.get('authorization_id'));
  const aqui = (ruta: string) => NextResponse.redirect(new URL(ruta, publica(url)), 303);
  if (!id) return aqui('/empezar?aviso=' + encodeURIComponent('La petición del asistente no es válida: vuelve a conectarlo desde él.'));
  const c = configOauth();
  if (!c) return aqui('/empezar?aviso=' + encodeURIComponent('Este Hedge aún no deja conectar asistentes con OAuth: usa un token de «Tu asistente».'));
  const s = await leerSesion();
  if (!s) {
    await guardarVolver(id);
    return aqui('/empezar');
  }
  if (s.rol !== 'cliente' && s.rol !== 'gestor') return aqui(`/oauth/permiso?authorization_id=${encodeURIComponent(id)}`);
  // Si ya hay un permiso en curso para esta misma autorización, se reutiliza sin crear otro usuario anónimo.
  if (await leerPermiso(id, { espacio: s.espacio, persona: s.usuario })) {
    return aqui(`/oauth/permiso?authorization_id=${encodeURIComponent(id)}`);
  }
  // Ha elegido otra persona para la misma petición: el mismo usuario anónimo, ahora como ella.
  const previo = await permisoDeLaPeticion(id);
  if (previo) {
    await guardarPermiso({ ...previo, espacio: s.espacio, persona: s.usuario });
    return aqui(`/oauth/permiso?authorization_id=${encodeURIComponent(id)}`);
  }
  const sitio = await (await topes()).pedir('espacio', `oauth:${s.id}`);
  if (!sitio.ok) return aqui('/empezar?aviso=' + encodeURIComponent(mensajeTope(sitio)));
  try {
    const anonimo = await usuarioAnonimo(c);
    await guardarPermiso({ id, usuario: anonimo.usuario, jwt: anonimo.jwt, espacio: s.espacio, persona: s.usuario });
  } catch (e) {
    console.error('OAuth:', e instanceof Error ? e.message : e);
    return aqui('/empezar?aviso=' + encodeURIComponent('No he podido preparar el permiso. Vuelve a intentarlo desde el asistente.'));
  }
  return aqui(`/oauth/permiso?authorization_id=${encodeURIComponent(id)}`);
}

/** Detrás de Cloud Run, la dirección de la petición puede no ser la pública: se usa FARO_URL_PUBLICA si está. */
function publica(url: URL): string {
  return process.env.FARO_URL_PUBLICA?.trim() || url.origin;
}
