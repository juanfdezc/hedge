'use server';

import { cuandoTexto, ejecutarHerramientaGestor, enlaceVideollamada, enviarAviso, ErrorHerramienta, memoriaDe, MODOS } from 'faro/herramientas';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { alternarPausaGeneral, cambiarControles, datos } from '@/lib/servidor';
import { directorio, leerSesion } from '@/lib/sesion';

async function gestor() {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') throw new Error('Solo el gestor puede hacer esto.');
  return s;
}

/** Solo sus clientes: uno de otro gestor, o uno que invierte por su cuenta, no es suyo. */
async function esSuyo(c: string, gestor: string) {
  const u = (await directorio()).usuario(c);
  return u?.rol === 'cliente' && u.gestor === gestor;
}

/** Interruptores de Faro por cliente (decisión 16). Se aplican en el guardián, en el chat y en el MCP de la web. */
export async function cambiarControl(formData: FormData) {
  const s = await gestor();
  const cliente = String(formData.get('cliente'));
  const control = String(formData.get('control'));
  if (!(await esSuyo(cliente, s.usuario)) || !['proponer', 'fiscalidad', 'eventos', 'pausado'].includes(control)) return;
  // De una vez: dos pestañas de la gestora (o dos gestoras) no se pisan.
  await cambiarControles(cliente, (c) => {
    if (control === 'pausado') return { ...c, pausado: !c.pausado };
    const k = control as 'proponer' | 'fiscalidad' | 'eventos';
    return { ...c, [k]: c[k] === false };
  });
  revalidatePath('/gestor');
}

/** «Pausar Faro»: lo para (o lo reactiva) con todos los clientes a la vez. */
export async function cambiarPausaGeneral() {
  await gestor();
  await alternarPausaGeneral();
  revalidatePath('/gestor');
}

/** El gestor ha leído el hilo (nuevo → visto). */
export async function marcarVisto(formData: FormData) {
  const s = await gestor();
  const d = await datos();
  const id = String(formData.get('id'));
  const hilo = (await d.hilos()).find((x) => x.id === id);
  if (!hilo || !(await esSuyo(hilo.cliente, s.usuario))) return;
  await d.verHilo(id, s.usuario);
  revalidatePath('/gestor');
}

/**
 * El gestor contesta al cliente; la respuesta le aparece en su chat. Si hay que hacer algo, lo hace él en el banco:
 * Faro no ejecuta, y lo da por hecho cuando el siguiente extracto de la entidad trae la operación.
 */
export async function responder(formData: FormData) {
  const s = await gestor();
  const texto = String(formData.get('texto') ?? '').trim().slice(0, 1200);
  if (!texto) return;
  const d = await datos();
  const id = String(formData.get('id'));
  const hilo = (await d.hilos()).find((x) => x.id === id);
  if (!hilo || !(await esSuyo(hilo.cliente, s.usuario))) return;
  const h = await d.responderHilo(id, { quien: s.usuario, texto });
  // «Me comprometo a… antes del…» (decisión 60): queda apuntado, lo ve el cliente y Hedge lo vigila. Si el hilo lleva una
  // propuesta, lo da por hecho el extracto que la trae.
  const compromiso = String(formData.get('compromiso') ?? '').trim().slice(0, 200);
  const vence = String(formData.get('vence') ?? '');
  if (h && compromiso.length >= 3 && /^\d{4}-\d{2}-\d{2}$/.test(vence) && vence > hoy()) {
    await memoriaDe(d).apuntarCompromiso({ cliente: h.cliente, gestor: s.usuario, texto: compromiso, vence, hilo: id, comprobar: h.propuesta ? 'extracto' : 'manual' });
  }
  revalidatePath('/gestor');
}

const hoy = () => new Date().toISOString().slice(0, 10);
const campo = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

/** Un compromiso con un cliente, desde su ficha: él lo verá en «Tus objetivos», junto a lo suyo, y Hedge lo vigila. */
export async function apuntarCompromiso(f: FormData) {
  const s = await gestor();
  const cliente = campo(f, 'cliente');
  const texto = campo(f, 'texto').slice(0, 200);
  const vence = campo(f, 'vence');
  if (!(await esSuyo(cliente, s.usuario)) || texto.length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(vence) || vence <= hoy()) return;
  await memoriaDe(await datos()).apuntarCompromiso({ cliente, gestor: s.usuario, texto, vence, comprobar: 'manual' });
  revalidatePath('/gestor');
}

/**
 * Cierra la reunión con un cliente (decisión 76): deja el acta que los dos ven igual. Pasa por la herramienta de la gestora,
 * como lo haría Hedge: la hoja de cifras la pone el código y lo que promete queda como compromiso vigilado.
 */
export interface ReunionSinCerrar { error: string; escrito: Record<string, string> }
export async function cerrarReunion(_antes: ReunionSinCerrar | null, f: FormData): Promise<ReunionSinCerrar | null> {
  const dir = await directorio();
  const s = await gestor();
  const cliente = campo(f, 'cliente');
  // Si algo falla, lo escrito vuelve al formulario: no se pierde.
  const escrito = Object.fromEntries([...f.entries()].filter(([k, v]) => typeof v === 'string' && /^(resumen|acuerdo\d|quien\d|para\d)$/.test(k)).map(([k, v]) => [k, String(v)]));
  if (!(await esSuyo(cliente, s.usuario))) return { error: 'Ese cliente no es tuyo.', escrito };
  const acuerdos = [1, 2, 3]
    .map((i) => ({ texto: campo(f, `acuerdo${i}`), quien: campo(f, `quien${i}`) === 'cliente' ? 'cliente' : 'gestora', para: campo(f, `para${i}`) }))
    .filter((a) => a.texto)
    .map(({ para, ...a }) => ({ ...a, ...(para ? { para } : {}) }));
  const r = await ejecutarHerramientaGestor('cerrar_reunion', { cliente, resumen: campo(f, 'resumen'), acuerdos }, { datos: await datos(), gestor: s.usuario, clientes: dir.clientesDe(s.usuario) });
  if (!r.ok) return { error: r.motivo === 'entrada_invalida' && /resumen/.test(r.mensaje) ? 'Escribe en un par de frases lo que se habló.' : r.mensaje, escrito };
  revalidatePath('/gestor');
  redirect((r.datos.acta as { enlace: string }).enlace);
}

/** Lo marca hecho, o lo retira (ya no aplica). Solo los suyos. */
export async function cerrarCompromiso(f: FormData) {
  const s = await gestor();
  const como = campo(f, 'como') === 'retirado' ? 'retirado' : 'hecho';
  await memoriaDe(await datos()).cerrarCompromiso(s.usuario, campo(f, 'id'), como);
  revalidatePath('/gestor');
}

/** Una nota suya sobre un cliente: solo la ve ella. Nada de contraseñas ni números de cuenta. */
export async function apuntarNota(f: FormData) {
  const s = await gestor();
  const cliente = campo(f, 'cliente');
  const texto = campo(f, 'texto').slice(0, 600);
  if (!(await esSuyo(cliente, s.usuario)) || texto.length < 3) return;
  if (/\b(contrase[nñ]a|password|pin|cvv)\b|\bES\d{2}[\s\d]{20,}/i.test(texto)) return;
  await memoriaDe(await datos()).apuntarNota({ cliente, gestor: s.usuario, texto });
  revalidatePath('/gestor');
}

export async function borrarNota(f: FormData) {
  const s = await gestor();
  await memoriaDe(await datos()).borrarNota(s.usuario, campo(f, 'id'));
  revalidatePath('/gestor');
}

/**
 * La gestora confirma una cita que le ha pedido un cliente: queda en su agenda y el texto le llega al cliente, con la cita
 * para añadir a su calendario. Si no escribe nada, se manda una confirmación con la hora.
 */
export async function confirmarCita(formData: FormData) {
  const s = await gestor();
  const id = String(formData.get('id'));
  const d = await datos();
  const h = (await d.hilos()).find((x) => x.id === id);
  if (!h?.cita || !(await esSuyo(h.cliente, s.usuario))) return;
  // El enlace de la videollamada (decisión 81): el que pega ella o, si la entidad ha conectado su calendario, el que este crea.
  // Uno que no sea de un servicio de videollamada no sale.
  let enlace: string | undefined;
  if (h.cita.modo === 'videollamada') {
    const pegado = String(formData.get('enlace') ?? '').trim();
    const agenda = await d.agendaGestor?.(h.cliente);
    const dado = pegado || (await agenda?.crearReunion?.({ inicio: h.cita.inicio, fin: h.cita.fin, tema: h.cita.tema, cliente: h.cliente }).catch(() => null)) || '';
    if (dado) {
      const v = enlaceVideollamada(dado);
      // El formulario ya lo comprueba antes de enviar; si aun así llega uno que no vale, no se confirma nada.
      if ('error' in v) return;
      enlace = v.enlace;
    }
  }
  const texto = String(formData.get('texto') ?? '').trim().slice(0, 1200) || `Confirmada: ${cuandoTexto(h.cita.inicio)}, ${MODOS[h.cita.modo]}. ${enlace ? 'Te dejo el enlace para entrar. ' : ''}Hablamos entonces.`;
  await d.decidirCita?.(id, { quien: s.usuario, decision: 'confirmar', texto, ...(enlace ? { enlace } : {}) });
  revalidatePath('/gestor');
}

/** La hora no le va: la propone en su texto (obligatorio) y la hora pedida queda libre. */
export async function otraHora(formData: FormData) {
  const s = await gestor();
  const id = String(formData.get('id'));
  const texto = String(formData.get('texto') ?? '').trim().slice(0, 1200);
  const d = await datos();
  const h = (await d.hilos()).find((x) => x.id === id);
  if (!texto || !h?.cita || !(await esSuyo(h.cliente, s.usuario))) return;
  await d.decidirCita?.(id, { quien: s.usuario, decision: 'otra_hora', texto });
  revalidatePath('/gestor');
}

export interface AvisoEstado { error?: string; texto: string; para: string[]; enviado?: { nombres: string[]; cuando: string } }

/**
 * Un aviso de la gestora a sus clientes (decisión 79): sus palabras, tal cual, al chat de cada uno. Las comprobaciones
 * (solo sus clientes, sin secretos, y nada que recomiende a quien no tiene una cartera asesorada) las hace el núcleo.
 */
export async function enviarAvisoClientes(_antes: AvisoEstado | null, f: FormData): Promise<AvisoEstado> {
  const dir = await directorio();
  const s = await gestor();
  const texto = campo(f, 'texto');
  const para = f.getAll('para').filter((x): x is string => typeof x === 'string');
  const nombre = (a: string) => dir.usuario(a)?.nombre ?? a;
  try {
    const r = await enviarAviso(await datos(), { gestor: s.usuario, clientes: dir.clientesDe(s.usuario), para, texto });
    revalidatePath('/gestor');
    return { texto: '', para, enviado: { nombres: r.enviados.map((e) => nombre(e.cliente)), cuando: new Date().toISOString() } };
  } catch (e) {
    if (!(e instanceof ErrorHerramienta)) throw e;
    // El núcleo habla de alias; la gestora lee nombres.
    return { error: dir.clientesDe(s.usuario).reduce((t, a) => t.replaceAll(a, nombre(a)), e.message), texto, para };
  }
}
