import { carteraExcel } from 'faro/informe';
import { controlesDe, datos } from '@/lib/servidor';
import { directorio, leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/**
 * La cartera en Excel (.xlsx), sin modelo: resumen, posiciones, movimientos y fiscalidad (si el interruptor lo permite).
 * El cliente descarga el suyo (sin ficheros ni filas). La gestora, el de uno de sus clientes (?cliente=alias), solo de
 * su entidad y con la pestaña técnica de fuentes. Todo pasa por el guardián, igual que el chat y el PDF.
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
  try {
    const res = await carteraExcel(
      { datos: await datos(), cliente, controles: await controlesDe(cliente) },
      { para: s.rol === 'gestor' ? 'gestora' : 'cliente', nombre: dir.usuario(cliente)?.nombre ?? cliente },
    );
    return new Response(new Blob([res.buffer as BlobPart]), {
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(res.nombreFichero)}`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'No se ha podido preparar el Excel.' }, { status: 422 });
  }
}
