import { comprobarRecibo, type Recibo, rehacerFija } from 'faro/agente';
import { controlesDe, datos, plantillasEscritas, reciboDe } from '@/lib/servidor';
import { directorio, leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

const MAX_LLAMADAS = 20;
const MAX_CIFRAS = 200;

/** ¿Es suyo el recibo? Cada persona comprueba solo sus propias respuestas (para no exponer datos privados del cliente). */
async function suyo(r: Recibo) {
  const dir = await directorio();
  const s = await leerSesion();
  if (!s || !r.quien || typeof r.quien !== 'object') return false;
  if ('cliente' in r.quien) return s.rol === 'cliente' && r.quien.cliente === s.usuario;
  if ('gestor' in r.quien && s.rol === 'gestor' && r.quien.gestor === s.usuario) {
    if (!Array.isArray(r.quien.clientes)) return false;
    const suyos = new Set(dir.clientesDe(s.usuario));
    return r.quien.clientes.every((c) => typeof c === 'string' && suyos.has(c));
  }
  return false;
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
  if (
    !r || typeof r !== 'object' || typeof r.id !== 'string' || !r.quien || typeof r.quien !== 'object'
    || !Array.isArray(r.llamadas) || r.llamadas.length > MAX_LLAMADAS
    || !Array.isArray(r.cifras) || r.cifras.length > MAX_CIFRAS
    || !Array.isArray(r.fuentes)
  ) {
    return Response.json({ error: 'Eso no es un recibo de Hedge.' }, { status: 400 });
  }
  if (!(await suyo(r))) return Response.json({ error: 'Ese recibo no es de tus respuestas.' }, { status: 403 });
  const s = await leerSesion();
  if (s?.rol === 'cliente' && (await controlesDe(s.usuario)).pausado) {
    return Response.json({ error: 'Tu gestora ha pausado Hedge temporalmente.' }, { status: 403 });
  }
  return Response.json({ id: r.id, hoy: r.hoy, versiones: r.versiones, comprobacion: await comprobar(r) });
}
