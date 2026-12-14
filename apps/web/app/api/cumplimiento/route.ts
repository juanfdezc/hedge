import { comprobarRecibo, csvCumplimiento, rehacerFija } from 'faro/agente';
import { datos, plantillasEscritas, registroCumplimiento } from '@/lib/servidor';
import { leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

const soloCumplimiento = async () => {
  const s = await leerSesion();
  return s?.rol === 'cumplimiento' ? s : null;
};
const NO = () => Response.json({ error: 'Solo para cumplimiento normativo.' }, { status: 403 });

/**
 * El registro de cumplimiento (decisión 75), solo para quien tiene ese papel.
 * `?n=<apunte>`: una respuesta entera (lo que vio el cliente y las consultas al motor). `?formato=csv` o `json`: todo el
 * registro, para guardarlo. Las dos cosas dejan su apunte: queda dicho quién miró qué.
 */
export async function GET(req: Request) {
  const s = await soloCumplimiento();
  if (!s) return NO();
  const q = new URL(req.url).searchParams;
  const reg = await registroCumplimiento();
  const formato = q.get('formato');
  if (formato === 'csv' || formato === 'json') {
    await reg.apuntarAcceso(s.usuario, 'exportacion');
    const dia = new Date().toISOString().slice(0, 10);
    if (formato === 'csv') {
      return new Response(csvCumplimiento((await reg.respuestas()).reverse()), {
        headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="hedge-registro-${dia}.csv"`, 'cache-control': 'no-store' },
      });
    }
    // En JSON va todo, con cada recibo: cualquiera puede repetir las cuentas con `pnpm recibo` y comprobar la cadena.
    return new Response(JSON.stringify({ version: 1, exportado: new Date().toISOString(), cadena: await reg.cadena(), apuntes: await reg.todos() }, null, 2), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="hedge-registro-${dia}.json"`, 'cache-control': 'no-store' },
    });
  }
  const r = await reg.una(Number(q.get('n')));
  if (!r) return Response.json({ error: 'No hay ninguna respuesta con ese número.' }, { status: 404 });
  await reg.apuntarAcceso(s.usuario, 'respuesta', r.n);
  return Response.json({ n: r.n, texto: r.texto, herramientas: r.herramientas, versiones: r.versiones, modelo: r.modelo, recibo: r.recibo?.id ?? null, huella: r.huella }, { headers: { 'cache-control': 'no-store' } });
}

/** `?n=<apunte>`: repite la cuenta de esa respuesta con su recibo, sin modelo, y dice si sale igual. */
export async function POST(req: Request) {
  const s = await soloCumplimiento();
  if (!s) return NO();
  const r = await (await registroCumplimiento()).una(Number(new URL(req.url).searchParams.get('n')));
  if (!r?.recibo) return Response.json({ error: 'Esa respuesta no tiene recibo.' }, { status: 404 });
  const d = await datos();
  return Response.json({ comprobacion: await comprobarRecibo(r.recibo, d, rehacerFija(d, await plantillasEscritas())) }, { headers: { 'cache-control': 'no-store' } });
}
