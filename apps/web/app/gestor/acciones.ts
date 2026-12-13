'use server';

import { apuntarObjetivoDeGestora, cuandoTexto, memoriaDe, MODOS } from 'faro/herramientas';
import { revalidatePath } from 'next/cache';
import { controlesPropios, datos, pausaGeneral, ponerControles, ponerPausaGeneral } from '@/lib/servidor';
import { leerSesion, usuario } from '@/lib/sesion';

async function gestor() {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') throw new Error('Solo el gestor puede hacer esto.');
  return s;
}

/** Solo sus clientes: uno de otro gestor, o uno que invierte por su cuenta, no es suyo. */
const esSuyo = (c: string, gestor: string) => usuario(c)?.rol === 'cliente' && usuario(c)?.gestor === gestor;

/** Interruptores de Faro por cliente (decisión 16). Se aplican en el guardián, en el chat y en el MCP de la web. */
export async function cambiarControl(formData: FormData) {
  const s = await gestor();
  const cliente = String(formData.get('cliente'));
  const control = String(formData.get('control'));
  if (!esSuyo(cliente, s.usuario) || !['proponer', 'fiscalidad', 'eventos', 'pausado'].includes(control)) return;
  const c = { ...controlesPropios(cliente) };
  if (control === 'pausado') c.pausado = !c.pausado;
  else c[control as 'proponer' | 'fiscalidad' | 'eventos'] = c[control as 'proponer' | 'fiscalidad' | 'eventos'] === false;
  ponerControles(cliente, c);
  revalidatePath('/gestor');
}

/** «Pausar Faro»: lo para (o lo reactiva) con todos los clientes a la vez. */
export async function cambiarPausaGeneral() {
  await gestor();
  ponerPausaGeneral(!pausaGeneral());
  revalidatePath('/gestor');
}

/** El gestor ha leído el hilo (nuevo → visto). */
export async function marcarVisto(formData: FormData) {
  const s = await gestor();
  await (await datos()).verHilo(String(formData.get('id')), s.usuario);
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

/** Un compromiso con un cliente, desde su ficha: lo verá en «Tus objetivos» y Hedge lo vigila. */
export async function apuntarCompromiso(f: FormData) {
  const s = await gestor();
  const cliente = campo(f, 'cliente');
  const texto = campo(f, 'texto').slice(0, 200);
  const vence = campo(f, 'vence');
  if (!esSuyo(cliente, s.usuario) || texto.length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(vence) || vence <= hoy()) return;
  await memoriaDe(await datos()).apuntarCompromiso({ cliente, gestor: s.usuario, texto, vence, comprobar: 'manual' });
  revalidatePath('/gestor');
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
  if (!esSuyo(cliente, s.usuario) || texto.length < 3) return;
  if (/\b(contrase[nñ]a|password|pin|cvv)\b|\bES\d{2}[\s\d]{20,}/i.test(texto)) return;
  await memoriaDe(await datos()).apuntarNota({ cliente, gestor: s.usuario, texto });
  revalidatePath('/gestor');
}

export async function borrarNota(f: FormData) {
  const s = await gestor();
  await memoriaDe(await datos()).borrarNota(s.usuario, campo(f, 'id'));
  revalidatePath('/gestor');
}

/** Un objetivo que ha hablado con su cliente («origen: gestora»): las mismas comprobaciones que si lo apuntara él. */
export async function apuntarObjetivoCliente(_antes: { ok: boolean; mensaje: string } | null, f: FormData) {
  const s = await gestor();
  const cliente = campo(f, 'cliente');
  if (!esSuyo(cliente, s.usuario)) return { ok: false, mensaje: 'No es uno de tus clientes.' };
  const tipo = campo(f, 'tipo');
  const entrada: Record<string, unknown> = { tipo, titulo: campo(f, 'titulo'), importe: Number(campo(f, 'importe').replace(/\./g, '').replace(',', '.')) };
  if (campo(f, 'fecha')) entrada.fecha = campo(f, 'fecha');
  if (tipo === 'aportacion') entrada.cada = campo(f, 'cada') || 'mes';
  const r = await apuntarObjetivoDeGestora(await datos(), cliente, s.usuario, entrada);
  if (!r.ok) return r;
  revalidatePath('/gestor');
  return { ok: true, mensaje: `Apuntado. ${usuario(cliente)?.nombre ?? cliente} lo verá en «Tus objetivos».` };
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
  if (!h?.cita || !esSuyo(h.cliente, s.usuario)) return;
  const texto = String(formData.get('texto') ?? '').trim().slice(0, 1200) || `Confirmada: ${cuandoTexto(h.cita.inicio)}, ${MODOS[h.cita.modo]}. Hablamos entonces.`;
  await d.decidirCita?.(id, { quien: s.usuario, decision: 'confirmar', texto });
  revalidatePath('/gestor');
}

/** La hora no le va: la propone en su texto (obligatorio) y la hora pedida queda libre. */
export async function otraHora(formData: FormData) {
  const s = await gestor();
  const id = String(formData.get('id'));
  const texto = String(formData.get('texto') ?? '').trim().slice(0, 1200);
  const d = await datos();
  const h = (await d.hilos()).find((x) => x.id === id);
  if (!texto || !h?.cita || !esSuyo(h.cliente, s.usuario)) return;
  await d.decidirCita?.(id, { quien: s.usuario, decision: 'otra_hora', texto });
  revalidatePath('/gestor');
}
