import { leerDocumentoFondo, MAX_BYTES_FONDO } from 'faro/ingesta';
import { datos } from '@/lib/servidor';
import { leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/** Subidas por sesión en la última hora: leer un PDF cuesta CPU, y nadie sube treinta fichas en una hora. */
const recientes = new Map<string, number[]>();
const POR_HORA = 30;

/**
 * Alguien sube la ficha de un fondo (KID, KIID o ficha comercial en PDF) desde el chat (decisión 65). El código la lee, con la
 * página de cada dato, y la guarda para quien la subió (el cliente o la gestora de la sesión, nunca otro). Devuelve la respuesta
 * fija que la analiza (`fondo:<id>`), sin modelo. Si no es la ficha de un fondo, lo dice.
 */
export async function POST(req: Request) {
  const s = await leerSesion();
  if (!s) return Response.json({ error: 'Entra primero.' }, { status: 401 });
  const ahora = Date.now();
  const suyas = (recientes.get(s.id) ?? []).filter((t) => ahora - t < 3_600_000);
  if (suyas.length >= POR_HORA) return Response.json({ error: 'Has subido muchos documentos en poco tiempo. Prueba dentro de un rato.' }, { status: 429 });
  const form = await req.formData().catch(() => null);
  const f = form?.get('fichero');
  if (!(f instanceof File)) return Response.json({ error: 'No ha llegado ningún fichero.' }, { status: 400 });
  if (f.size > MAX_BYTES_FONDO) return Response.json({ error: 'Ocupa demasiado: como mucho 15 MB.' }, { status: 413 });
  recientes.set(s.id, [...suyas, ahora]);
  const bytes = new Uint8Array(await f.arrayBuffer());
  const nombre = f.name.replace(/[^\p{L}\p{N} ._()-]+/gu, '').slice(0, 120) || 'ficha.pdf';
  const r = await leerDocumentoFondo(nombre, bytes);
  if (!r.ok || !r.doc) return Response.json({ error: r.errores.join(' ') }, { status: 422 });
  const d = await datos();
  if (!d.fondosSubidos) return Response.json({ error: 'Esta instalación de Hedge no guarda documentos subidos.' }, { status: 501 });
  const sub = d.fondosSubidos.guardar(s.usuario, nombre, r.doc, bytes);
  return Response.json({ id: sub.id, fichero: nombre, nombre: r.doc.nombre?.valor ?? null, plantilla: `fondo:${sub.id}` });
}
