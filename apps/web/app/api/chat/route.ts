import {
  type Conversacion, enrutarConClaude, escribirConClaude, llamarConSdk, MODELO_PLANTILLA, type Novedades, nuevaConversacion, plantillaCliente, plantillaGestora, type Respuesta, responder, responderApertura, responderGestora,
  responderCliente, responderPlantilla, responderPlantillaGestor, textoOferta,
  type Recibo,
} from 'faro/agente';
import { CIFRA_DEL_CLIENTE, FuentesCliente, glosarioDe, terminosEn, textoEvidencia } from 'faro/herramientas';
import { type CierreTurno, mantenerTurno } from 'faro/plataforma';
import { alDia, gasto, hedgeDe, novedadesPara, topeDe } from '@/lib/servidor';
import { directorio, leerSesion, renovarCookies } from '@/lib/sesion';
import { enrutarSimulado, escribirSimulado, llamarSimulado } from '@/lib/simulado';

export const dynamic = 'force-dynamic';

const simulado = () => process.env.FARO_CLAUDE === 'simulado';

/**
 * Una pregunta del cliente, con la respuesta por SSE: los eventos de `responder()` tal cual
 * (texto, herramienta, resultado, reescribiendo, fin) y `error`. El cliente sale de la sesión, nunca del cuerpo.
 * Hay dos carriles. Lo que el cliente escribe va a Claude con las herramientas, salvo que el código reconozca la pregunta
 * (`responderCliente`: «¿cuánto tengo en renta fija?» se contesta con datos). Los botones (`{plantilla}`) y el saludo de
 * entrada (`{apertura: true}`, «Mientras no mirabas») se responden con plantillas fijas, sin modelo: mismas herramientas,
 * mismo guardián y mismo auditor, pero inmediatos, gratis y siempre iguales. Si no hay nada que contar al abrir, o la
 * conversación ya ha empezado, responde 204. Con sesión de gestora, la pregunta va a su Faro (todos sus clientes).
 *
 * La conversación no vive en este proceso: es de la persona (faro/plataforma). Cada pregunta toma la que está en marcha (si
 * ya hay otra pregunta en ella, 409), trabaja con una copia y, al terminar y **antes** de decir `fin`, cierra el turno de una
 * vez: la conversación con lo que vio la persona, el recibo, el apunte de cumplimiento y lo que quede para la cola de
 * trabajos (decisión 88). Si algo falla, la suelta como estaba y no queda nada a medias.
 */
/** El cliente del que habla una respuesta de la gestora, si habla de uno solo y es suyo. */
function unSoloCliente(r: Recibo, suyos: string[], nombre: (alias: string) => string) {
  if (!r.cifras.length || !r.llamadas.length) return null;
  const de = [...new Set(r.llamadas.map((l) => (l.entrada as { cliente?: unknown } | null)?.cliente))];
  const alias = de.length === 1 && typeof de[0] === 'string' ? de[0] : null;
  return alias && suyos.includes(alias) ? { alias, nombre: nombre(alias) } : null;
}

export async function POST(req: Request) {
  const s = await leerSesion();
  if (!s) return Response.json({ error: 'Entra primero.' }, { status: 401 });
  // Cumplimiento solo revisa el registro: ni pregunta, ni sube, ni descarga lo de un cliente (decisión 75).
  if (s.rol === 'cumplimiento') return Response.json({ error: 'Cumplimiento solo revisa el registro.' }, { status: 403 });
  const gestora = s.rol === 'gestor';
  const dir = await directorio();
  // Todo lo de esta petición, por la misma puerta: lo de este espacio, como quien ha entrado.
  await alDia();
  const h = await hedgeDe(s.usuario, s.espacio);
  const cuerpo = (await req.json().catch(() => ({}))) as { pregunta?: unknown; apertura?: unknown; plantilla?: unknown };
  const apertura = cuerpo.apertura === true;
  const plantilla = typeof cuerpo.plantilla === 'string' ? cuerpo.plantilla : null;
  if (apertura && gestora) return new Response(null, { status: 204 });
  // Un botón que no existe (o no vale para sus carteras) se trata como una pregunta escrita: va al modelo.
  const fija = plantilla && (gestora ? plantillaGestora(plantilla) : await plantillaCliente(h.datos, s.usuario, plantilla)) ? plantilla : null;
  const pregunta = typeof cuerpo.pregunta === 'string' ? cuerpo.pregunta.trim() : '';
  if (!apertura && !fija && (!pregunta || pregunta.length > 2000)) return Response.json({ error: 'Escribe una pregunta (hasta 2.000 caracteres).' }, { status: 400 });

  // Una pregunta a la vez por conversación: quien la toma es el único que puede guardarla.
  const turno = await h.conversaciones.tomar(s.usuario);
  if (!turno) return Response.json({ error: 'Hedge aún está respondiendo a la pregunta anterior.' }, { status: 409 });
  const conv = turno.conv;
  let novedades: Novedades | null = null;
  if (apertura) {
    // Hedge abre una conversación como mucho una vez, y solo si aún no ha empezado.
    const ya = turno.abierta || conv.mensajes.length > 0;
    turno.abierta = true;
    // Si mirar las novedades falla, Hedge no abre (y la conversación no se queda tomada).
    novedades = ya ? null : await novedadesPara(s.id, s.usuario).catch((e) => {
      console.error('Mientras no mirabas:', e);
      return null;
    });
    if (!novedades) {
      await turno.soltar();
      return new Response(null, { status: 204 });
    }
  }

  const enc = new TextEncoder();
  const cuerpoSse = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      // Mientras responde, la cesión se renueva: una respuesta larga no la pierde, y si esta instancia cae, la conversación
      // queda libre en un minuto como mucho.
      const dejarDeRenovar = mantenerTurno(turno);
      const enviar = (evento: string, d: unknown) => ctrl.enqueue(enc.encode(`event: ${evento}\ndata: ${JSON.stringify(d)}\n\n`));
      enviar('inicio', { simulado: simulado(), conversacion: turno.id });
      try {
        let fin: Respuesta | null = null;
        const d = h.datos;
        const ficha = gestora ? null : await d.cliente(s.usuario);
        // Cada llamada de verdad a un modelo apunta lo que cuesta (los topes de gasto). El simulado no gasta.
        const contando = await gasto();
        const comun = {
          hoy: new Date().toISOString().slice(0, 10),
          // Antes de gastar en un modelo se pide sitio: por visita y por día. Lo que no gasta (botones, respuestas fijas) no pide nada.
          tope: topeDe(s.id),
          llamar: simulado() ? llamarSimulado : contando.llamar(llamarConSdk()),
          // Sus conversaciones anteriores: de qué se habló, sin cifras (decisión 88).
          historial: h.conversaciones,
          // El carril barato: un modelo pequeño elige una respuesta fija para lo escrito; FARO_ENRUTADOR=no lo apaga.
          ...(process.env.FARO_ENRUTADOR === 'no' ? {} : { enrutar: simulado() ? enrutarSimulado : contando.enrutar(enrutarConClaude()) }),
          frases: h.frases,
          // Lo que el modelo contesta dos veces se escribe como fijo; si el código no sabe generalizarlo, lo intenta un modelo.
          escritas: h.escritas,
          escribir: simulado() ? escribirSimulado : contando.escribir(escribirConClaude()),
          alEvento(e: Parameters<NonNullable<Parameters<typeof responder>[2]['alEvento']>>[0]) {
            if (e.tipo === 'texto') enviar('texto', { delta: e.delta });
            else if (e.tipo === 'herramienta') enviar('herramienta', { id: e.id, nombre: e.nombre, entrada: e.entrada });
            else if (e.tipo === 'resultado') enviar('resultado', { id: e.id, nombre: e.nombre, ok: e.ok, mensaje: e.mensaje, cifras: e.cifras.length });
            else if (e.tipo === 'reescribiendo') enviar('reescribiendo', { huerfanos: e.huerfanos });
            else fin = e.respuesta;
          },
        };
        const delCliente = { ...comun, datos: d, cliente: s.usuario, controles: await h.controles.de(s.usuario) };
        const deLaGestora = { ...comun, datos: d, gestor: s.usuario, clientes: dir.clientesDe(s.usuario) };
        if (novedades) await responderApertura(conv, novedades, delCliente);
        // La ficha de un producto se pide desde el panel: en la historia queda con el nombre que vio el cliente.
        else if (fija) await (gestora ? responderPlantillaGestor(conv, fija, deLaGestora) : responderPlantilla(conv, fija, { ...delCliente, ...(/^(ficha|cita|termino):/.test(fija) && pregunta && pregunta.length <= 200 ? { pregunta } : {}) }));
        else if (gestora) await responderGestora(conv, pregunta, deLaGestora);
        // Lo escrito: si el código reconoce la pregunta, plantilla sin modelo; si no, Claude.
        else await responderCliente(conv, pregunta, delCliente);
        if (fin) {
          const r: Respuesta = fin;
          // De dónde sale cada cifra: en palabras para el cliente y, para el gestor, el fichero y las filas (con las que abre el extracto).
          const fuentes = ficha ? await FuentesCliente.crear(d, ficha) : null;
          const vista = {
            // Con su recibo se puede repetir la cuenta y ver que sale lo mismo (decisión 57).
            recibo: r.recibo?.id ?? null,
            texto: r.texto,
            // Con cada cifra marcada donde la puso el código: el chat la subraya sin buscarla (decisión 55).
            marcado: r.marcado ?? null,
            cifras: r.cifrasCitadas.map((c) => ({
              id: c.id, nombre: c.nombre ?? null, etiqueta: c.etiqueta, valor: c.valor, unidad: c.unidad, calculo: c.calculo,
              fuente: c.evidencias.map(textoEvidencia).join(' · '),
              explicacion: fuentes?.explicar(c) ?? [],
              evidencias: c.evidencias,
            })),
            // La gestora puede compartir con su cliente una respuesta que habla solo de él (decisión 84). Aquí solo se dice a
            // quién iría el botón; si de verdad se puede lo comprueba el núcleo al pulsarlo.
            compartirCon: gestora && r.recibo && !r.traza.bloqueada ? unSoloCliente(r.recibo, dir.clientesDe(s.usuario), (a) => dir.nombre(a)) : null,
            // Lo que Faro acaba de ofrecer: el chat lo enseña como botón, que responde sin modelo.
            oferta: !gestora && conv.oferta ? { plantilla: conv.oferta, texto: textoOferta(conv.oferta) } : null,
            opciones: !gestora ? conv.opciones ?? [] : [],
            // Las palabras del glosario de la respuesta: el cliente las toca y ve qué significan, sin modelo (decisión 61).
            // No en una aclaración, que ya las explica, ni para la gestora.
            palabras: !gestora && r.traza.via !== 'aclaracion' && !r.traza.bloqueada
              ? terminosEn(await glosarioDe(d), r.texto).map((p) => ({ id: p.id, termino: p.termino, definicion: p.definicion, forma: p.forma, conCifra: !!CIFRA_DEL_CLIENTE[p.id] }))
              : [],
            traza: { llamadas: r.traza.llamadas.map((l) => ({ nombre: l.nombre, ok: l.ok })), reescrituras: r.traza.reescrituras, bloqueada: r.traza.bloqueada, auditadas: r.auditoria.numeros.length, ms: r.traza.ms, modelo: r.traza.modelo === MODELO_PLANTILLA || !simulado() ? r.traza.modelo : 'simulado', via: r.traza.via, enrutador: r.traza.enrutador?.modelo ?? null },
          };
          // Un botón no trae texto: la pregunta es la que quedó en la conversación.
          const laPregunta = novedades ? null : pregunta || ultimaPregunta(conv);
          const cierre: CierreTurno = {
            // Lo que vio, tal cual: al volver se le enseña igual, sin calcular nada otra vez.
            cierre: { visto: { cuando: new Date().toISOString(), pregunta: laPregunta, ...(novedades ? { apertura: true } : {}), vista }, consultas: r.traza.llamadas.map((l) => l.nombre) },
            // Con su recibo se puede repetir la cuenta, compartirla o que la gestora la comparta.
            ...(r.recibo ? { recibo: { recibo: r.recibo, pregunta: novedades ? null : pregunta || null } } : {}),
            // Cada respuesta deja su apunte para cumplimiento, tal como la vio quien preguntó (decisión 75).
            cumplimiento: { quien: gestora ? { gestor: s.usuario } : { cliente: s.usuario }, respuesta: r, apertura: !!novedades, pregunta: laPregunta },
          };
          // Todo de una vez, antes de decir que ha terminado: si no queda guardado, no ha pasado.
          if (!(await h.cerrarTurno(turno, cierre))) throw new Error('esta pregunta ha tardado demasiado y otra ha ocupado su sitio. Vuelve a hacerla.');
          enviar('fin', vista);
        } else if (!(await h.cerrarTurno(turno, { cierre: {} }))) {
          throw new Error('esta pregunta ha tardado demasiado y otra ha ocupado su sitio. Vuelve a hacerla.');
        }
      } catch (err) {
        const m = err instanceof Error ? err.message : String(err);
        if (process.env.NODE_ENV === 'production') console.error('[chat] error al responder:', err);
        enviar('error', {
          mensaje: /api.?key|auth|credential|401/i.test(m)
            // Desplegada sin clave de Claude, quien lo lee es un visitante: se le dice qué sí funciona, no cómo configurarlo.
            ? process.env.NODE_ENV === 'production'
              ? 'Hedge aún no tiene conectado el modelo que contesta las preguntas libres. De momento responde a los botones y a las preguntas que reconoce: prueba con una de las sugerencias.'
              : 'Faltan credenciales de Claude: pon ANTHROPIC_API_KEY en el .env de la raíz, o arranca la web con FARO_CLAUDE=simulado para probarla sin API.'
            : process.env.NODE_ENV === 'production' && !m.startsWith('esta pregunta ha tardado demasiado')
              ? 'No he podido responder ahora mismo. Vuelve a intentarlo en un momento.'
              : `No he podido responder: ${m}`,
        });
      } finally {
        dejarDeRenovar();
        // Si no se llegó a guardar (algo falló), la conversación queda como estaba: sin una pregunta a medias en la historia.
        await turno.soltar().catch(() => {});
        ctrl.close();
      }
    },
  });
  return new Response(cuerpoSse, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' } });
}

/** Lo último que preguntó la persona, tal como quedó en la historia (un botón deja ahí su pregunta). */
function ultimaPregunta(conv: Conversacion): string | null {
  for (let i = conv.mensajes.length - 1; i >= 0; i--) {
    const m = conv.mensajes[i]!;
    if (m.role === 'user' && typeof m.content === 'string') return m.content;
  }
  return null;
}

/**
 * Las conversaciones de quien ha entrado (decisión 88). Sin `id`: la que está en marcha, con lo que vio (para pintarla al
 * volver), y su lista. Con `id`: esa, para leerla.
 */
export async function GET(req: Request) {
  const s = await leerSesion();
  if (!s || s.rol === 'cumplimiento') return Response.json({ error: 'Sin sesión.' }, { status: 401 });
  const h = await hedgeDe(s.usuario, s.espacio);
  // Abrir el chat es usar Hedge: el espacio de un visitante sigue vivo otros días desde hoy, y sus cookies con él.
  const hasta = await h.seguirEspacio().catch(() => null);
  if (hasta && hasta !== 'siempre') await renovarCookies(s.usuario, s.espacio, hasta);
  const cs = h.conversaciones;
  const id = new URL(req.url).searchParams.get('id');
  const c = id ? await cs.ver(s.usuario, id) : await cs.actual(s.usuario);
  if (id && !c) return Response.json({ error: 'Esa conversación no existe.' }, { status: 404 });
  return Response.json({
    conversacion: c ? { id: c.id, titulo: c.titulo, creada: c.creada, cambiada: c.cambiada, archivada: c.archivada ?? null, vistos: c.vistos } : null,
    lista: await cs.lista(s.usuario),
  });
}

/** Vuelve a una conversación de la lista (`{seguir: id}`): la siguiente pregunta sigue en ella. */
export async function PATCH(req: Request) {
  const s = await leerSesion();
  if (!s || s.rol === 'cumplimiento') return Response.json({ error: 'Sin sesión.' }, { status: 401 });
  const { seguir } = (await req.json().catch(() => ({}))) as { seguir?: unknown };
  if (typeof seguir !== 'string' || seguir.length > 100) return Response.json({ error: 'Petición no válida.' }, { status: 400 });
  const ok = await (await hedgeDe(s.usuario, s.espacio)).conversaciones.seguir(s.usuario, seguir);
  return ok ? new Response(null, { status: 204 }) : Response.json({ error: 'Esa conversación no existe.' }, { status: 404 });
}

/**
 * Sin `id`: «Nueva conversación» (la que está en marcha pasa a su lista). Con `id`: la borra, entera; el registro de
 * cumplimiento no se toca (es de la entidad, y solo se añade).
 */
export async function DELETE(req: Request) {
  const s = await leerSesion();
  if (!s || s.rol === 'cumplimiento') return Response.json({ error: 'Sin sesión.' }, { status: 401 });
  const cs = (await hedgeDe(s.usuario, s.espacio)).conversaciones;
  const id = new URL(req.url).searchParams.get('id');
  if (id) return (await cs.borrar(s.usuario, id)) ? new Response(null, { status: 204 }) : Response.json({ error: 'Esa conversación no existe.' }, { status: 404 });
  await cs.nueva(s.usuario);
  return new Response(null, { status: 204 });
}
