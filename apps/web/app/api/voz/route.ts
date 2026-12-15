import { configVoz, MAX_BYTES_VOZ, transcribir, vocabulario } from 'faro/voz';
import { mensajeTope } from 'faro/plataforma';
import { datos, topes } from '@/lib/servidor';
import { leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

let vocab: string[] | null = null;

/** ¿Transcribe el servidor? Si no, el navegador usa su propio dictado. */
export async function GET() {
  const c = configVoz();
  return Response.json({ servidor: !!c, ...(c ? { proveedor: c.proveedor === 'vertex' ? `Vertex AI (${c.region})` : 'Gemini API' } : {}) });
}

/**
 * La voz del chat (decisión 66): llega un WAV de 16 kHz y mono grabado en el navegador y vuelve el texto, que va a la caja
 * del chat para que la persona lo revise antes de enviarlo. El audio no se guarda.
 */
export async function POST(req: Request) {
  const s = await leerSesion();
  if (!s) return Response.json({ error: 'Entra primero.' }, { status: 401 });
  // Cumplimiento solo revisa el registro: ni pregunta, ni sube, ni descarga lo de un cliente (decisión 75).
  if (s.rol === 'cumplimiento') return Response.json({ error: 'Cumplimiento solo revisa el registro.' }, { status: 403 });
  const c = configVoz();
  if (!c) return Response.json({ error: 'La transcripción no está configurada: usa el dictado del navegador.' }, { status: 501 });
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES_VOZ) return Response.json({ error: 'Es demasiado largo: como mucho un minuto.' }, { status: 413 });
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_BYTES_VOZ) return Response.json({ error: 'Es demasiado largo: como mucho un minuto.' }, { status: 413 });
  // Cada transcripción cuesta: tiene su tope por visita y por día (faro/plataforma). Se pide cuando el audio ya es válido.
  const sitio = await (await topes()).pedir('voz', s.id);
  if (!sitio.ok) return Response.json({ error: mensajeTope(sitio) }, { status: 429 });
  if (!vocab) {
    const d = await datos();
    const fichas = (await d.fichasProducto?.())?.fichas ?? [];
    const estilos = (await d.estilosFondos?.())?.fondos ?? [];
    vocab = vocabulario([...fichas.map((f) => f.nombre), ...estilos.flatMap((f) => [f.nombre, f.gestora])]);
  }
  try {
    const t = await transcribir(bytes, c, { vocabulario: vocab });
    return Response.json({ texto: t.texto, segundos: t.segundos });
  } catch (e) {
    if (process.env.NODE_ENV === 'production') console.error('[voz] error al transcribir:', e);
    return Response.json({ error: process.env.NODE_ENV === 'production' ? 'No se ha podido transcribir el audio.' : (e as Error).message }, { status: 422 });
  }
}
