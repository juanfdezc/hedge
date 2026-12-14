import { fuentesInforme, informePdf, prepararInforme } from 'faro/informe';
import { RAIZ, controlesDe, datos } from '@/lib/servidor';
import { directorio, leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/**
 * El informe del trimestre en PDF, sin modelo: ?trimestre=2026-T3 (por defecto, el de los últimos datos).
 * El cliente descarga el suyo. La gestora, el de uno de sus clientes (&cliente=alias), con el fichero y las filas de cada
 * cifra en las notas. Lo arman las mismas herramientas que el chat, con los mismos interruptores.
 */
export async function GET(req: Request) {
  const dir = await directorio();
  const s = await leerSesion();
  if (!s) return Response.json({ error: 'Entra primero.' }, { status: 401 });
  // Cumplimiento solo revisa el registro: ni pregunta, ni sube, ni descarga lo de un cliente (decisión 75).
  if (s.rol === 'cumplimiento') return Response.json({ error: 'Cumplimiento solo revisa el registro.' }, { status: 403 });
  const u = new URL(req.url);
  const cliente = s.rol === 'cliente' ? s.usuario : (u.searchParams.get('cliente') ?? '');
  if (s.rol === 'gestor' && !dir.clientesDe(s.usuario).includes(cliente)) return Response.json({ error: 'No es cliente tuyo.' }, { status: 404 });
  const trimestre = u.searchParams.get('trimestre') ?? undefined;
  if (trimestre && !/^\d{4}-T[1-4]$/.test(trimestre)) return Response.json({ error: 'El trimestre va como 2026-T3.' }, { status: 400 });
  try {
    const inf = await prepararInforme(
      { datos: await datos(), cliente, controles: await controlesDe(cliente) },
      { trimestre, para: s.rol === 'gestor' ? 'gestora' : 'cliente', nombre: dir.usuario(cliente)?.nombre ?? cliente },
    );
    const nombre = `Hedge - ${inf.cliente.nombre} - ${inf.trimestre ?? inf.fechaDatos}.pdf`;
    return new Response(new Blob([(await informePdf(inf, { fuentes: await fuentesInforme(RAIZ) })) as BlobPart]), {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `${u.searchParams.get('ver') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(nombre)}`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'No se ha podido preparar el informe.' }, { status: 422 });
  }
}
