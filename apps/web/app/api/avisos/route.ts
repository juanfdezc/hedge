import { formaCifra } from '@/lib/forma-cifra';
import { datos } from '@/lib/servidor';
import { directorio, leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/**
 * Respuestas del gestor (y avisos de Faro, como que el extracto ya trae la operación) que el cliente aún no ha visto. El chat las pide cada pocos segundos y las enseña solas:
 * no pasan por el modelo (son palabras del gestor, tal cual). Cuando las ha enseñado, lo confirma con POST.
 */
export async function GET() {
  const dir = await directorio();
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') return Response.json({ error: 'Entra como cliente.' }, { status: 401 });
  const d = await datos();
  const nuevos = await d.avisosCliente(s.usuario);
  if (!nuevos.length) return Response.json({ avisos: [] });
  // El Hedge de la gestora habla de sus clientes por su alias; quien lee es la persona.
  const yo = dir.usuario(s.usuario)?.nombre ?? s.usuario;
  const hilos = new Map((await d.hilos({ cliente: s.usuario })).map((h) => [h.id, h]));
  return Response.json({
    avisos: nuevos.map((m) => {
      const h = hilos.get(m.hilo);
      return {
        id: m.id, hilo: m.hilo, de: m.de, quien: m.de === 'faro' ? 'Hedge' : (dir.usuario(m.quien)?.nombre ?? m.quien), texto: m.texto, cuando: m.cuando,
        // Un aviso de su gestora (decisión 79) no contesta a nada: no tiene «sobre» ni mensaje original.
        ...(h?.tipo === 'aviso' ? { sobre: '', original: '' } : { sobre: h?.tipo === 'propuesta' ? 'tu propuesta' : h?.tipo === 'cita' ? 'tu cita' : 'tu mensaje', original: h?.mensajes[0]?.texto ?? '' }),
        // Una respuesta de Hedge que su gestora le comparte (decisión 84): el texto y cada cifra con su fuente en sus palabras.
        ...(m.compartida ? { compartida: { pregunta: m.compartida.pregunta, texto: m.compartida.texto.replaceAll(s.usuario, yo), comprobada: m.compartida.comprobada, cifras: m.compartida.cifras.map((x) => ({ id: `${x.id}-${x.valor}`, etiqueta: x.etiqueta, forma: formaCifra(x), fuentes: x.fuentes, ...(x.calculo ? { calculo: x.calculo } : {}) })) } } : {}),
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
