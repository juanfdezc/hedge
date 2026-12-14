import { datos } from '@/lib/servidor';
import { leerSesion, usuario } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/**
 * Respuestas del gestor (y avisos de Faro, como que el extracto ya trae la operación) que el cliente aún no ha visto. El chat las pide cada pocos segundos y las enseña solas:
 * no pasan por el modelo (son palabras del gestor, tal cual). Cuando las ha enseñado, lo confirma con POST.
 */
export async function GET() {
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') return Response.json({ error: 'Entra como cliente.' }, { status: 401 });
  const d = await datos();
  const nuevos = await d.avisosCliente(s.usuario);
  if (!nuevos.length) return Response.json({ avisos: [] });
  const hilos = new Map((await d.hilos({ cliente: s.usuario })).map((h) => [h.id, h]));
  return Response.json({
    avisos: nuevos.map((m) => {
      const h = hilos.get(m.hilo);
      return {
        id: m.id, hilo: m.hilo, de: m.de, quien: m.de === 'faro' ? 'Hedge' : (usuario(m.quien)?.nombre ?? m.quien), texto: m.texto, cuando: m.cuando,
        // Un aviso de su gestora (decisión 79) no contesta a nada: no tiene «sobre» ni mensaje original.
        ...(h?.tipo === 'aviso' ? { sobre: '', original: '' } : { sobre: h?.tipo === 'propuesta' ? 'tu propuesta' : h?.tipo === 'cita' ? 'tu cita' : 'tu mensaje', original: h?.mensajes[0]?.texto ?? '' }),
        // Una cita confirmada se puede añadir a su calendario (.ics).
        ...(h?.cita?.estado === 'confirmada' ? { calendario: `/api/cita?hilo=${encodeURIComponent(h.id)}`, ...(h.cita.enlace ? { videollamada: h.cita.enlace } : {}) } : {}),
      };
    }),
  });
}

/** El chat confirma qué respuestas del gestor ha enseñado: { ids: string[] }. */
export async function POST(req: Request) {
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') return Response.json({ error: 'Entra como cliente.' }, { status: 401 });
  const { ids } = (await req.json().catch(() => ({}))) as { ids?: unknown };
  if (!Array.isArray(ids) || ids.length > 100 || !ids.every((x) => typeof x === 'string')) return Response.json({ error: 'ids no válidos' }, { status: 400 });
  await (await datos()).marcarEntregados(s.usuario, ids);
  return new Response(null, { status: 204 });
}
