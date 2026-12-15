import { estadoDelEnlace, mensajeTope, subirConEnlace } from 'faro/plataforma';
import { MAX_SUBIDA } from 'faro/ingesta';
import { secreto } from '@/lib/oauth';
import { plataforma } from '@/lib/servidor';

export const dynamic = 'force-dynamic';

/**
 * El enlace de un solo uso que da `subir_documento` a un asistente (decisión 95). El enlace es la llave: no hace falta
 * entrar en Hedge. POST sube el documento (una vez); GET dice cómo va. Nada de lo que tiene el cliente se lee por aquí.
 */
type Ctx = { params: Promise<{ codigo: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const e = await estadoDelEnlace(await plataforma(), secreto(), (await params).codigo);
  return Response.json({ documento: e ? { fichero: e.fichero, estado: e.estado, errores: e.errores } : null }, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: Request, { params }: Ctx) {
  const largo = Number(req.headers.get('content-length') ?? 0);
  if (largo > MAX_SUBIDA + 64 * 1024) return Response.json({ error: 'El fichero ocupa demasiado: como mucho 8 MB.' }, { status: 413 });
  const form = await req.formData().catch(() => null);
  const f = form?.get('fichero');
  if (!(f instanceof File)) return Response.json({ error: 'No ha llegado ningún fichero.' }, { status: 400 });
  if (f.size > MAX_SUBIDA) return Response.json({ error: 'El fichero ocupa demasiado: como mucho 8 MB.' }, { status: 413 });
  const p = await plataforma();
  const codigo = (await params).codigo;
  // Leer un fichero cuesta CPU: el mismo tope de subidas que la web, por el enlace (cada uno sube una vez) y por día.
  const tope = await p.topes.pedir('subida', codigo.slice(-24));
  if (!tope.ok) return Response.json({ error: mensajeTope(tope) }, { status: 429 });
  const nombre = f.name.replace(/[^\p{L}\p{N} ._()-]+/gu, '').slice(0, 120) || 'fichero';
  const r = await subirConEnlace(p, secreto(), codigo, nombre, new Uint8Array(await f.arrayBuffer()));
  if (!r.ok) return Response.json({ error: r.motivo }, { status: 422 });
  return Response.json({ ok: true }, { status: 202 });
}
