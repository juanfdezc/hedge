import { cifrasSelladas, sePuedeSellar } from 'faro/agente';
import { datos, preguntaDe, reciboDe, sellos } from '@/lib/servidor';
import { directorio, leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/**
 * Respuesta con sello (decisión 74). POST `{recibo}`: el cliente comparte una respuesta suya; devuelve el enlace. Solo el
 * cliente, solo sus respuestas, solo las que se pueden repetir. La pregunta que se enseña es la que se hizo de verdad (la
 * guarda el servidor): quien comparte no puede escribir otra.
 * GET: sus sellos vigentes. DELETE `?id=`: lo retira; el enlace deja de enseñar la respuesta al momento.
 */
export async function POST(req: Request) {
  const dir = await directorio();
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') return Response.json({ error: 'Solo el cliente puede compartir sus respuestas.' }, { status: 403 });
  const cuerpo = (await req.json().catch(() => null)) as { recibo?: unknown } | null;
  const r = typeof cuerpo?.recibo === 'string' ? await reciboDe(cuerpo.recibo) : null;
  if (!r) return Response.json({ error: 'No encuentro esa respuesta. Pregúntamelo otra vez y compártela entonces.' }, { status: 404 });
  const pega = sePuedeSellar(r, s.usuario);
  if (pega) return Response.json({ error: pega }, { status: 422 });
  const cifras = await cifrasSelladas(r, await datos());
  if (!cifras) return Response.json({ error: 'Tus datos han cambiado desde esta respuesta. Pregúntamelo otra vez y comparte la nueva.' }, { status: 409 });
  try {
    const sello = await (await sellos()).crear({ cliente: s.usuario, nombre: dir.usuario(s.usuario)?.nombre ?? s.usuario, pregunta: await preguntaDe(r.id), recibo: r, cifras });
    return Response.json({ id: sello.id, ruta: `/sello/${sello.id}`, caduca: sello.caduca });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'No he podido compartirla.' }, { status: 422 });
  }
}

export async function GET() {
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') return Response.json({ error: 'Solo el cliente.' }, { status: 403 });
  return Response.json({ sellos: await (await sellos()).de(s.usuario) });
}

export async function DELETE(req: Request) {
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') return Response.json({ error: 'Solo el cliente.' }, { status: 403 });
  const id = new URL(req.url).searchParams.get('id') ?? '';
  // El de otro responde igual que uno que no existe.
  if (!(await (await sellos()).retirar(s.usuario, id))) return Response.json({ error: 'No hay ningún enlace tuyo con ese código.' }, { status: 404 });
  return Response.json({ retirado: true });
}
