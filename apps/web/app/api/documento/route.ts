import { hojasParaVisor } from 'faro/herramientas';
import { datos } from '@/lib/servidor';
import { leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

const TIPOS = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv; charset=utf-8' } as const;

/**
 * El original de donde sale una cifra, para el gestor: ?fichero=Movimientos.xlsx&filas=3,7.
 * Un extracto vuelve como hojas (JSON) con las filas citadas marcadas; un PDF, tal cual, para abrirlo en su página.
 * Con &original=1 se descarga el fichero sin tocar. El nombre se busca entre los que Faro conoce: nunca es una ruta.
 */
export async function GET(req: Request) {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') return Response.json({ error: 'Solo para el gestor.' }, { status: 401 });
  const u = new URL(req.url);
  const fichero = u.searchParams.get('fichero') ?? '';
  const d = await datos();
  // El extracto que un cliente ha traído de otra entidad es suyo: para la gestora no existe (decisión 77).
  const doc = (await d.deOtraEntidad?.(fichero)) ? null : ((await d.documento?.(fichero)) ?? null);
  if (!doc) return Response.json({ error: 'Hedge no tiene ese fichero.' }, { status: 404 });
  const nombre = encodeURIComponent(doc.fichero);
  if (doc.tipo === 'pdf' || u.searchParams.get('original')) {
    return new Response(new Blob([doc.bytes as BlobPart]), {
      headers: {
        'content-type': TIPOS[doc.tipo],
        'content-disposition': `${doc.tipo === 'pdf' && !u.searchParams.get('original') ? 'inline' : 'attachment'}; filename*=UTF-8''${nombre}`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  }
  const filas = (u.searchParams.get('filas') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return Response.json({ fichero: doc.fichero, tipo: doc.tipo, hojas: await hojasParaVisor(doc, filas) }, { headers: { 'cache-control': 'private, no-store' } });
}
