import { comprobarRecibo, type Recibo, rehacerFija } from 'faro/agente';
import { datos, plantillasEscritas, reciboDe } from '@/lib/servidor';
import { directorio, leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/** ¿Es suyo el recibo? El cliente, los de sus respuestas; la gestora, los suyos y los de sus clientes. */
async function suyo(r: Recibo) {
  const dir = await directorio();
  const s = await leerSesion();
  if (!s) return false;
  if ('cliente' in r.quien) return s.rol === 'cliente' ? r.quien.cliente === s.usuario : dir.usuario(r.quien.cliente)?.gestor === s.usuario;
  return s.rol === 'gestor' && r.quien.gestor === s.usuario;
}

/** Repite la cuenta: las mismas consultas al motor, los mismos ficheros y el texto, sin modelo. */
async function comprobar(r: Recibo) {
  const d = await datos();
  return comprobarRecibo(r, d, rehacerFija(d, await plantillasEscritas()));
}

/**
 * GET `?id=<huella>`: comprueba el recibo de una respuesta de esta sesión. Con `&descargar=1`, el recibo en JSON para
 * guardarlo. POST con un recibo guardado: lo comprueba igual (el recibo no tiene que estar en memoria).
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const r = await reciboDe(q.get('id') ?? '');
  if (!r || !(await suyo(r))) return Response.json({ error: 'No hay ningún recibo con esa huella.' }, { status: 404 });
  if (q.get('descargar')) {
    return new Response(JSON.stringify(r, null, 2), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="recibo-hedge-${r.id.slice(0, 12)}.json"` },
    });
  }
  return Response.json({ id: r.id, hoy: r.hoy, versiones: r.versiones, comprobacion: await comprobar(r) });
}

export async function POST(req: Request) {
  const r = (await req.json().catch(() => null)) as Recibo | null;
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.quien || !Array.isArray(r.llamadas) || !Array.isArray(r.cifras)) {
    return Response.json({ error: 'Eso no es un recibo de Hedge.' }, { status: 400 });
  }
  if (!(await suyo(r))) return Response.json({ error: 'Ese recibo no es de tus respuestas.' }, { status: 403 });
  return Response.json({ id: r.id, hoy: r.hoy, versiones: r.versiones, comprobacion: await comprobar(r) });
}
