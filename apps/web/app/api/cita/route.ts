import { citaIcs } from 'faro/herramientas';
import { datos } from '@/lib/servidor';
import { directorio, leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/**
 * Una cita confirmada como fichero de calendario (.ics), para añadirla a Outlook, Google o el calendario del móvil.
 * Solo la ve el cliente de la cita o su gestora.
 */
export async function GET(req: Request) {
  const dir = await directorio();
  const s = await leerSesion();
  if (!s) return Response.json({ error: 'Entra primero.' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('hilo') ?? '';
  const d = await datos();
  const h = (await d.hilos()).find((x) => x.id === id);
  const suya = h && (s.rol === 'cliente' ? h.cliente === s.usuario : dir.usuario(h.cliente)?.gestor === s.usuario);
  if (!h || !suya || h.cita?.estado !== 'confirmada') return Response.json({ error: 'No hay ninguna cita confirmada con ese número.' }, { status: 404 });
  const agenda = await d.agendaGestor?.(h.cliente);
  if (!agenda) return Response.json({ error: 'No hay agenda.' }, { status: 404 });
  const con = s.rol === 'cliente' ? agenda.nombre : (dir.usuario(h.cliente)?.nombre ?? h.cliente);
  return new Response(citaIcs(h, agenda, con), {
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `attachment; filename="cita-${h.cita.inicio.slice(0, 10)}.ics"` },
  });
}
