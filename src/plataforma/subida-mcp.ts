/**
 * El MCP con tus datos (decisión 95): un asistente no puede pasar los bytes de un PDF, así que `subir_documento` da un
 * enlace de un solo uso donde la persona lo sube desde el navegador (también desde el móvil, sin entrar en Hedge). El
 * enlace es la llave: firmado, de un espacio y una persona, caduca a los 30 minutos y solo sube un documento. Abre una
 * puerta para escribir uno, nunca para leer nada.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { comprobarCopia, copiaPdf, nombreCopia } from '../ingesta/copia-asistente';
import { leerInformeDeCartera } from '../ingesta/informe-pdf';
import { leerPdf } from '../ingesta/pdf';
import type { EstadoSubida, SubidaMcp } from '../mcp/subida';
import type { FichaEjemplo } from './ejemplos';
import type { Plataforma } from './hedge';

export const MINUTOS_ENLACE = 30;

export interface EnlaceSubida {
  espacio: string;
  persona: string;
  /** Cuándo deja de valer (ms desde 1970). */
  hasta: number;
  /** Lo que lo hace único: la clave con la que se apunta el documento, así no se puede usar dos veces. */
  clave: string;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const firma = (secreto: string | Uint8Array, cuerpo: string) => createHmac('sha256', secreto).update(`subida:${cuerpo}`).digest();

/** Un enlace nuevo: el código que va en la dirección (`/subir/<código>`) y lo que dice. */
export function firmarEnlace(secreto: string | Uint8Array, quien: { espacio: string; persona: string }, ahora = Date.now()): { codigo: string; enlace: EnlaceSubida } {
  const enlace: EnlaceSubida = { ...quien, hasta: ahora + MINUTOS_ENLACE * 60_000, clave: `enlace-${randomBytes(12).toString('hex')}` };
  const cuerpo = b64(JSON.stringify([enlace.espacio, enlace.persona, enlace.hasta, enlace.clave]));
  return { codigo: `${cuerpo}.${b64(firma(secreto, cuerpo))}`, enlace };
}

/** Lo que dice un código, si es nuestro y no ha caducado. Si no, por qué no vale, en palabras. */
export function leerEnlace(secreto: string | Uint8Array, codigo: string, ahora = Date.now()): { ok: true; enlace: EnlaceSubida } | { ok: false; motivo: string } {
  const mal = { ok: false as const, motivo: 'Este enlace no es válido. Pide otro a tu asistente.' };
  const [cuerpo, sello, ...resto] = String(codigo ?? '').split('.');
  if (!cuerpo || !sello || resto.length || cuerpo.length > 600) return mal;
  const esperado = firma(secreto, cuerpo);
  const dado = Buffer.from(sello, 'base64url');
  if (dado.length !== esperado.length || !timingSafeEqual(dado, esperado)) return mal;
  let x: unknown;
  try {
    x = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8'));
  } catch {
    return mal;
  }
  if (!Array.isArray(x) || x.length !== 4) return mal;
  const [espacio, persona, hasta, clave] = x as [unknown, unknown, unknown, unknown];
  if (typeof espacio !== 'string' || typeof persona !== 'string' || typeof hasta !== 'number' || typeof clave !== 'string' || !/^enlace-[0-9a-f]{24}$/.test(clave)) return mal;
  if (ahora > hasta) return { ok: false, motivo: `Este enlace ha caducado (vale ${MINUTOS_ENLACE} minutos). Pide otro a tu asistente.` };
  return { ok: true, enlace: { espacio, persona, hasta, clave } };
}

// ---------------------------------------------------------------------------------------------------------------------
// La puerta: lo que usan el MCP (subir_documento, copiar_posiciones) y la página del enlace.

/** Solo un cliente de un espacio de visitante trae sus documentos: en la plantilla o en el de una entidad, los pone la entidad. */
async function puedeSubir(p: Plataforma, espacio: string, persona: string): Promise<{ ok: true; ficha: FichaEjemplo } | { ok: false; motivo: string }> {
  const vivo = await p.espacioVivo(espacio);
  if (vivo === null) return { ok: false, motivo: 'Este espacio ha caducado o se ha borrado: vuelve a empezar en la web.' };
  if (vivo === 'siempre') return { ok: false, motivo: 'Aquí los documentos los pone la entidad, no se suben desde el asistente. Para probar con los tuyos, empieza en la web con «Pruébalo con tus datos».' };
  const sistema = p.para({ espacio, persona: null });
  const yo = (await sistema.personas.directorio()).usuario(persona);
  const ficha = await sistema.datos.cliente(persona);
  if (yo?.rol !== 'cliente' || !ficha) return { ok: false, motivo: 'Solo un cliente puede traer sus documentos.' };
  const servicio = ficha.carteras[0]?.servicio ?? 'no_asesorada';
  return { ok: true, ficha: { nombre: yo.nombre, perfil: ficha.perfil, tipo: ficha.canal === 'por_su_cuenta' ? 'por_su_cuenta' : servicio } };
}

/**
 * Los documentos de un cliente con su estado: lo que subió desde la web (con él se dio de alta) y lo que ha traído desde
 * su asistente. Lo último primero, como mucho cinco.
 */
async function estadoDe(p: Plataforma, espacio: string, persona: string): Promise<EstadoSubida[]> {
  const todos = await p.para({ espacio, persona: null }).ejemplos.todos();
  return todos
    .filter((e) => e.para === persona || (!e.para && e.alias === persona))
    .slice(0, 5)
    .map((e) => ({ fichero: e.fichero, via: e.via_mcp ?? 'web', estado: e.estado, cuando: e.leido ?? e.creado, errores: e.errores.slice(0, 5), avisos: e.avisos.slice(0, 5) }));
}

export interface OpcionesSubidaMcp {
  /** La dirección pública de la web (para el enlace). */
  base: string;
  /** El secreto con que se firman los enlaces (el de la sesión). */
  secreto: string | Uint8Array;
  hoy?: () => string;
}

/** La puerta de subida del MCP para un cliente (decisión 95). */
export function subidaMcpDe(p: Plataforma, quien: { espacio: string; persona: string }, op: OpcionesSubidaMcp): SubidaMcp {
  const hoy = op.hoy ?? (() => new Date().toISOString().slice(0, 10));
  return {
    async enlace() {
      const puede = await puedeSubir(p, quien.espacio, quien.persona);
      if (!puede.ok) return puede;
      const { codigo, enlace } = firmarEnlace(op.secreto, quien);
      // Nunca más allá de su espacio: un enlace de un espacio caducado no tiene dónde dejar nada.
      const vivo = await p.espacioVivo(quien.espacio);
      const hasta = vivo && vivo !== 'siempre' ? Math.min(enlace.hasta, Date.parse(vivo)) : enlace.hasta;
      return { ok: true, enlace: `${op.base.replace(/\/+$/, '')}/subir/${codigo}`, caduca: new Date(hasta).toISOString() };
    },
    async copiar(c) {
      const puede = await puedeSubir(p, quien.espacio, quien.persona);
      if (!puede.ok) return { ok: false, motivos: [puede.motivo] };
      const comprobada = comprobarCopia(c, hoy());
      if (!comprobada.ok) return comprobada;
      const copia = comprobada.copia;
      const bytes = await copiaPdf(copia);
      // La copia se lee aquí mismo como la leerá el trabajador: si el lector no la entiende igual, no se guarda.
      const leida = leerInformeDeCartera(await leerPdf(bytes));
      const pos = leida.subcarteras.flatMap((k) => k.posiciones);
      const igual = leida.cuadra && leida.total?.valor === copia.total && pos.length === copia.posiciones.length && pos.every((x, i) => x.valor === copia.posiciones[i]!.valor);
      if (!igual) return { ok: false, motivos: ['No he podido escribir la copia de forma que se lea igual (quizá un nombre empieza por «Total»). Usa el enlace de subir_documento.'] };
      const fichero = nombreCopia(copia.documento);
      const r = await p.para({ espacio: quien.espacio, persona: null }).subirEjemplo(fichero, bytes, puede.ficha, { para: quien.persona, via: 'copia' });
      return r.ok ? { ok: true, fichero } : { ok: false, motivos: [r.motivo] };
    },
    estado: () => estadoDe(p, quien.espacio, quien.persona),
  };
}

/** Lo que pasa al abrir un enlace: de quién es y qué ha subido ya, o por qué no vale. */
export async function abrirEnlace(p: Plataforma, secreto: string | Uint8Array, codigo: string): Promise<{ ok: true; enlace: EnlaceSubida; nombre: string; usado: boolean } | { ok: false; motivo: string }> {
  const l = leerEnlace(secreto, codigo);
  if (!l.ok) return l;
  const puede = await puedeSubir(p, l.enlace.espacio, l.enlace.persona);
  if (!puede.ok) return puede;
  const usado = (await p.para({ espacio: l.enlace.espacio, persona: null }).ejemplos.uno(l.enlace.clave)) !== null;
  return { ok: true, enlace: l.enlace, nombre: puede.ficha.nombre, usado };
}

/** Sube un documento con un enlace: una vez, para su cliente, y a la cola como cualquier otro. */
export async function subirConEnlace(p: Plataforma, secreto: string | Uint8Array, codigo: string, fichero: string, bytes: Uint8Array): Promise<{ ok: true } | { ok: false; motivo: string }> {
  const l = leerEnlace(secreto, codigo);
  if (!l.ok) return l;
  const puede = await puedeSubir(p, l.enlace.espacio, l.enlace.persona);
  if (!puede.ok) return puede;
  const r = await p.para({ espacio: l.enlace.espacio, persona: null }).subirEjemplo(fichero, bytes, puede.ficha, { para: l.enlace.persona, unaVez: l.enlace.clave, via: 'enlace' });
  return r.ok ? { ok: true } : r;
}

/** Cómo va lo que se subió con un enlace (para la página, que no sabe nada más). */
export async function estadoDelEnlace(p: Plataforma, secreto: string | Uint8Array, codigo: string): Promise<EstadoSubida | null> {
  const l = leerEnlace(secreto, codigo, 0);
  if (!l.ok) return null;
  const e = await p.para({ espacio: l.enlace.espacio, persona: null }).ejemplos.uno(l.enlace.clave);
  return e ? { fichero: e.fichero, via: 'enlace', estado: e.estado, cuando: e.leido ?? e.creado, errores: e.errores.slice(0, 5), avisos: e.avisos.slice(0, 5) } : null;
}
