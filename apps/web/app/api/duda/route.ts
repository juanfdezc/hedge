import { glosarioDe } from 'faro/herramientas';
import { conversaciones, datos } from '@/lib/servidor';
import { leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/**
 * El cliente ha tocado una palabra subrayada para ver qué significa (decisión 61). Se apunta como duda, con el id del
 * glosario y tras qué respuesta, nunca lo que escribió. Solo clientes; la gestora no deja dudas.
 */
export async function POST(req: Request) {
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') return new Response(null, { status: 204 });
  const { termino } = (await req.json().catch(() => ({}))) as { termino?: unknown };
  const d = await datos();
  const g = await glosarioDe(d);
  if (typeof termino !== 'string' || !g.terminos.some((t) => t.id === termino)) return Response.json({ error: 'No es una palabra del glosario.' }, { status: 400 });
  const cs = await conversaciones();
  const actual = await cs.actual(s.usuario);
  const ultima = actual?.conv.ultima;
  // Ya la ha visto: si luego dice «no lo entiendo», Hedge no se la vuelve a dar igual.
  if (actual) {
    await cs.retocar(s.usuario, actual.id, ({ conv }) => {
      if (!conv.explicadas?.includes(termino)) conv.explicadas = [...(conv.explicadas ?? []), termino];
    });
  }
  await d.dudas?.apuntar({ cliente: s.usuario, tipo: 'toca', terminos: [termino], ...(ultima ? { tras: ultima } : {}) });
  return new Response(null, { status: 204 });
}
