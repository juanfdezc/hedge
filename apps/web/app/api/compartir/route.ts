import { compartirConCliente } from 'faro/agente';
import { ErrorHerramienta } from 'faro/herramientas';
import { controlesDe, datos, preguntaDe, reciboDe, registroCumplimiento } from '@/lib/servidor';
import { directorio, leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

/**
 * La gestora comparte con su cliente una respuesta de su Hedge (decisión 84). POST `{recibo, nota?}`. Solo la gestora, solo
 * sus respuestas y solo con el cliente del que habla la respuesta: a quién le llega lo dice el recibo, no el formulario.
 * Las reglas (un solo cliente suyo, solo lo que él puede ver, cada cifra igual, sin recomendar a quien no asesora) las
 * comprueba el núcleo. Llega por el hilo, a su chat; no hay enlace. Queda apuntado para cumplimiento.
 */
export async function POST(req: Request) {
  const dir = await directorio();
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') return Response.json({ error: 'Solo la gestora puede compartir con sus clientes.' }, { status: 403 });
  const cuerpo = (await req.json().catch(() => null)) as { recibo?: unknown; nota?: unknown } | null;
  const r = typeof cuerpo?.recibo === 'string' ? await reciboDe(cuerpo.recibo) : null;
  if (!r) return Response.json({ error: 'No encuentro esa respuesta. Pregúntalo otra vez y compártela entonces.' }, { status: 404 });
  const nombre = (c: string) => dir.usuario(c)?.nombre ?? c;
  const pregunta = await preguntaDe(r.id);
  try {
    const hecho = await compartirConCliente(await datos(), {
      gestor: s.usuario, clientes: dir.clientesDe(s.usuario), recibo: r, pregunta, nombre, controles: controlesDe,
      nota: typeof cuerpo?.nota === 'string' ? cuerpo.nota : undefined,
    });
    await (await registroCumplimiento()).apuntarCompartida({ quien: s.usuario, cliente: hecho.cliente, hilo: hecho.hilo, recibo: r.id, pregunta, nota: hecho.nota });
    return Response.json({ cliente: hecho.cliente, nombre: nombre(hecho.cliente), hilo: hecho.hilo });
  } catch (e) {
    if (!(e instanceof ErrorHerramienta)) throw e;
    // El núcleo habla de alias; la gestora lee nombres.
    return Response.json({ error: dir.clientesDe(s.usuario).reduce((t, a) => t.replaceAll(a, nombre(a)), e.message) }, { status: 422 });
  }
}
