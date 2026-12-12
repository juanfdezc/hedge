import { llamarConSdk, nuevaConversacion, responder } from 'faro/agente';
import { textoEvidencia } from 'faro/herramientas';
import { conversaciones, controlesDe, datos } from '@/lib/servidor';
import { leerSesion } from '@/lib/sesion';
import { llamarSimulado } from '@/lib/simulado';

export const dynamic = 'force-dynamic';

const simulado = () => process.env.FARO_CLAUDE === 'simulado';
const ocupadas = new Set<string>();

/**
 * Una pregunta del cliente, con la respuesta por SSE: los eventos de `responder()` tal cual
 * (texto, herramienta, resultado, reescribiendo, fin) y `error`. El cliente sale de la sesión, nunca del cuerpo.
 */
export async function POST(req: Request) {
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') return Response.json({ error: 'Entra como cliente.' }, { status: 401 });
  const cuerpo = (await req.json().catch(() => ({}))) as { pregunta?: unknown };
  const pregunta = typeof cuerpo.pregunta === 'string' ? cuerpo.pregunta.trim() : '';
  if (!pregunta || pregunta.length > 2000) return Response.json({ error: 'Escribe una pregunta (hasta 2.000 caracteres).' }, { status: 400 });
  if (ocupadas.has(s.id)) return Response.json({ error: 'Faro aún está respondiendo a la pregunta anterior.' }, { status: 409 });

  const conv = conversaciones.get(s.id) ?? nuevaConversacion();
  conversaciones.set(s.id, conv);
  // Si algo falla a mitad, la conversación vuelve a como estaba: no queda una pregunta sin respuesta en la historia.
  const antes = { mensajes: conv.mensajes.length, cifras: conv.evidencias.cifras.length, datos: conv.evidencias.datos.length, usuario: conv.evidencias.usuario.length };
  const deshacer = () => {
    conv.mensajes.length = antes.mensajes;
    conv.evidencias.cifras.length = antes.cifras;
    conv.evidencias.datos.length = antes.datos;
    conv.evidencias.usuario.length = antes.usuario;
  };

  const enc = new TextEncoder();
  ocupadas.add(s.id);
  const cuerpoSse = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const enviar = (evento: string, d: unknown) => ctrl.enqueue(enc.encode(`event: ${evento}\ndata: ${JSON.stringify(d)}\n\n`));
      enviar('inicio', { simulado: simulado() });
      try {
        await responder(conv, pregunta, {
          datos: await datos(), cliente: s.usuario, controles: controlesDe(s.usuario), hoy: new Date().toISOString().slice(0, 10),
          llamar: simulado() ? llamarSimulado : llamarConSdk(),
          alEvento(e) {
            if (e.tipo === 'texto') enviar('texto', { delta: e.delta });
            else if (e.tipo === 'herramienta') enviar('herramienta', { id: e.id, nombre: e.nombre, entrada: e.entrada });
            else if (e.tipo === 'resultado') enviar('resultado', { id: e.id, nombre: e.nombre, ok: e.ok, mensaje: e.mensaje, cifras: e.cifras.length });
            else if (e.tipo === 'reescribiendo') enviar('reescribiendo', { huerfanos: e.huerfanos });
            else {
              const r = e.respuesta;
              enviar('fin', {
                texto: r.texto,
                // Las cifras que cita el texto, con su fuente: la interfaz las convierte en chips.
                cifras: r.cifrasCitadas.map((c) => ({ id: c.id, etiqueta: c.etiqueta, valor: c.valor, unidad: c.unidad, fuente: c.evidencias.map(textoEvidencia).join(' · '), calculo: c.calculo })),
                traza: { llamadas: r.traza.llamadas.map((l) => ({ nombre: l.nombre, ok: l.ok })), reescrituras: r.traza.reescrituras, bloqueada: r.traza.bloqueada, auditadas: r.auditoria.numeros.length, ms: r.traza.ms, modelo: simulado() ? 'simulado' : r.traza.modelo },
              });
            }
          },
        });
      } catch (err) {
        deshacer();
        const m = err instanceof Error ? err.message : String(err);
        enviar('error', {
          mensaje: /api.?key|auth|credential|401/i.test(m)
            ? 'Faltan credenciales de Claude: pon ANTHROPIC_API_KEY en el .env de la raíz, o arranca la web con FARO_CLAUDE=simulado para probarla sin API.'
            : `No he podido responder: ${m}`,
        });
      } finally {
        ocupadas.delete(s.id);
        ctrl.close();
      }
    },
  });
  return new Response(cuerpoSse, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' } });
}

/** Empieza una conversación nueva. */
export async function DELETE() {
  const s = await leerSesion();
  if (!s) return Response.json({ error: 'Sin sesión.' }, { status: 401 });
  conversaciones.delete(s.id);
  return new Response(null, { status: 204 });
}
