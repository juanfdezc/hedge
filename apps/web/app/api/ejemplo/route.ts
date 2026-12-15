import { type Ejemplo, fichaDeEjemplo, mensajeTope } from 'faro/plataforma';
import { MAX_SUBIDA } from 'faro/ingesta';
import { espacioParaEntrar, hedgeDe, plataforma } from '@/lib/servidor';
import { leerVisita } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/**
 * Los clientes de ejemplo de quien visita la demo (fase 5 de la plataforma, decisión 89). Solo con espacios por visitante:
 * cada uno sube a su espacio, y lo que sube solo lo ve él. Leerlo lo hace el trabajador (`pnpm trabajos`), en otro
 * proceso; aquí solo se mira qué es el fichero y se deja en la cola.
 */

/** Lo que ve el visitante de cada uno: sin la huella ni nada interno. */
const paraVer = (e: Ejemplo) => ({
  id: e.id, fichero: e.fichero, nombre: e.ficha.nombre, tipo: e.ficha.tipo, estado: e.estado, alias: e.alias ?? null,
  contenido: e.contenido ?? null, filas: e.filas ?? null, errores: e.errores, avisos: e.avisos.slice(0, 5),
});

/** Lo que sube cada uno va a su espacio de tus datos (decisión 93), nunca al de los ejemplos. */
async function suEspacio(): Promise<string | null> {
  return (await leerVisita('tuyo'))?.espacio ?? null;
}

export async function GET() {
  const p = await plataforma();
  if (p.espacios !== 'por_visitante') return Response.json({ abierto: false, ejemplos: [] });
  const espacio = await suEspacio();
  if (!espacio) return Response.json({ abierto: true, ejemplos: [] });
  return Response.json({ abierto: true, ejemplos: (await (await hedgeDe(null, espacio)).ejemplos.todos()).map(paraVer) });
}

export async function POST(req: Request) {
  const p = await plataforma();
  if (p.espacios !== 'por_visitante') {
    return Response.json({ error: 'En esta instalación no se suben clientes desde la web: la entidad los deja en su carpeta.' }, { status: 403 });
  }
  const largo = Number(req.headers.get('content-length') ?? 0);
  if (largo > MAX_SUBIDA + 64 * 1024) return Response.json({ error: 'El fichero ocupa demasiado: como mucho 8 MB.' }, { status: 413 });
  const form = await req.formData().catch(() => null);
  const f = form?.get('fichero');
  if (!(f instanceof File)) return Response.json({ error: 'No ha llegado ningún fichero.' }, { status: 400 });
  if (f.size > MAX_SUBIDA) return Response.json({ error: 'El fichero ocupa demasiado: como mucho 8 MB.' }, { status: 413 });
  const ficha = fichaDeEjemplo({ nombre: form?.get('nombre'), perfil: form?.get('perfil'), tipo: form?.get('tipo') });
  if (typeof ficha === 'string') return Response.json({ error: ficha }, { status: 400 });
  // Su espacio con sus datos, o uno nuevo y vacío si aún no tiene.
  const sitio = await espacioParaEntrar('tuyo');
  if ('error' in sitio) return Response.json({ error: sitio.error }, { status: 503 });
  // Leer un fichero cuesta CPU: las subidas tienen su tope por visita (su espacio) y por día.
  const tope = await p.topes.pedir('subida', sitio.espacio);
  if (!tope.ok) return Response.json({ error: mensajeTope(tope) }, { status: 429 });
  const nombre = f.name.replace(/[^\p{L}\p{N} ._()-]+/gu, '').slice(0, 120) || 'fichero';
  const r = await (await hedgeDe(null, sitio.espacio)).subirEjemplo(nombre, new Uint8Array(await f.arrayBuffer()), ficha);
  if (!r.ok) return Response.json({ error: r.motivo }, { status: 422 });
  return Response.json({ ejemplo: paraVer(r.ejemplo) }, { status: 202 });
}
