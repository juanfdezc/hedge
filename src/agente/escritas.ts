import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { type Cajon, cajonEnFichero, cajonEnMemoria, type FormaFichero } from '../almacen';
import type { CarteraInfo, FichaCliente, ResultadoHerramienta } from '../herramientas';
import type { Para } from './aprendidas';
import { auditar, type Evidencias, type Voz } from './auditor';
import { normalizar } from './intencion';
import { CON_EFECTOS, huella, type Recibo } from './recibo';
import { nombrarCifras, ponerCifras, REFERENCIA } from './referencias';

/**
 * Plantillas que se escriben solas (decisión 58). Cuando el modelo grande contesta varias veces la misma pregunta, su propia
 * respuesta, que ya escribe las cifras por referencia (decisión 55), se convierte en una respuesta fija declarativa: qué
 * consultas hacer al motor y qué texto escribir con sus cifras. La gestora la ve probada con cada cliente y la aprueba; desde
 * entonces, esa pregunta se contesta sin modelo.
 *
 * Por qué es seguro para un cliente que no es el que la originó:
 * - las cifras las pone el código con las consultas de ese cliente, y si una referencia no existe para él, no se usa;
 * - lo que el texto afirma de ellas («has ganado», «la que más pesa») lo comprueba el auditor cada vez (decisión 56): si para
 *   este cliente es falso, no se usa y contesta el modelo;
 * - el texto no puede llevar palabras de los datos del cliente que la originó (sus productos, su perfil, su cartera): serían
 *   falsas para otro. El nombre de la cartera se escribe con `$nombre`, que se rellena con el de cada uno.
 */
export const VERSION_ESCRITAS = '2026-12-13.p1';
/** Veces que tiene que llegar la misma pregunta al modelo para proponer su respuesta como fija. */
export const MINIMO_VECES = 2;

/** El formato declarativo: lo que se guarda, se enseña a la gestora y se ejecuta. Nada de código. */
export const FormatoEscrito = z.object({
  /** Consultas al motor; `$cartera` en una entrada la repite con cada cartera del cliente. */
  llamadas: z.array(z.object({ herramienta: z.string().regex(/^[a-z_]{3,40}$/), entrada: z.record(z.string(), z.unknown()) })).max(8),
  /**
   * El texto, en markdown, con las cifras por referencia (`{resumen.$cartera.valor}`, con su modo: `|+`, `|abs`, `|0`…).
   * `[[cada cartera]]…[[/cada]]` lo repite con cada cartera; dentro, `$cartera` es su id y `$nombre` su nombre. Fuera de un
   * bloque, `$cartera` y `$nombre` solo valen si el cliente tiene una cartera.
   */
  texto: z.string().min(1).max(4000),
});
export type FormatoEscrito = z.infer<typeof FormatoEscrito>;

export type EstadoEscrita = 'observada' | 'sin_formato' | 'propuesta' | 'aprobada' | 'descartada';

export interface PlantillaEscrita {
  /** `escrita:<huella corta de la pregunta>`: el id de la respuesta fija (va en el recibo). */
  id: string;
  para: Para;
  /** La pregunta normalizada: la clave. */
  frase: string;
  /** Como la escribió alguien, para leerla bien. */
  ejemplo: string;
  estado: EstadoEscrita;
  /** Cuántas veces ha llegado (al modelo, o ya como fija). */
  veces: number;
  formato?: FormatoEscrito;
  /** Por qué no se pudo escribir como fija (`sin_formato`). */
  motivo?: string;
  /** Quién la escribió como fija: el código (generalizando la respuesta) o un modelo. */
  escritaPor?: string;
  /** La respuesta de la que sale: quién preguntó y la huella de su recibo. */
  origen?: { quien: string; recibo: string };
  /** La última respuesta del modelo a esta pregunta, para escribirla (no se enseña). */
  ultimaRespuesta?: { quien: string; borrador: string; llamadas: { nombre: string; entrada: unknown }[]; recibo: string };
  version: string;
  primera: string;
  ultima: string;
  decidida?: string;
}

/** Claves de los datos que nombran cosas de un cliente: un texto general no puede llevar sus valores. */
const CLAVES_PROPIAS = new Set(['nombre', 'producto', 'isin', 'perfil', 'alias', 'gestor', 'gestora', 'ticker', 'servicio', 'cliente', 'titulo', 'emisor', 'gestora_producto']);
/** Palabras que pueden salir en los datos y en cualquier texto general sin decir nada de un cliente. */
const COMUNES = new Set(['asesorada', 'no asesorada', 'discrecional', 'liquidez', 'efectivo', 'renta fija', 'renta variable', 'global', 'total', 'otros']);

/** Las palabras de los datos de un cliente que no pueden ir en un texto general: nombres de productos, perfil, cartera, alias… */
export function palabrasPropias(datos: unknown[], ficha?: FichaCliente | null): string[] {
  const out = new Set<string>();
  const ver = (x: unknown, clave?: string) => {
    if (typeof x === 'string') {
      const v = x.trim();
      // Una fecha de los datos (la de su extracto, la de una operación) es de este cliente: escrita como la lee él.
      const f = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
      if (f) {
        out.add(`${f[3]}/${f[2]}/${f[1]}`);
        out.add(`${f[3]}/${f[2]}`);
      }
      if (clave && CLAVES_PROPIAS.has(clave.toLowerCase()) && v.length >= 3 && !COMUNES.has(v.toLowerCase())) out.add(v);
      return;
    }
    if (Array.isArray(x)) for (const y of x) ver(y, clave);
    else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) ver(y, k);
  };
  for (const d of datos) ver(d);
  if (ficha) {
    out.add(ficha.alias);
    if (ficha.perfil) out.add(ficha.perfil);
    for (const c of ficha.carteras) {
      out.add(c.nombre);
      if (c.id.length >= 3) out.add(c.id);
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** ¿Sale la palabra en el texto, entera (no dentro de otra)? Sin mirar las referencias. */
function nombra(texto: string, palabra: string): boolean {
  const sinRefs = texto.replace(REFERENCIA, ' ');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapar(palabra)}(?![\\p{L}\\p{N}])`, 'iu').test(sinRefs);
}

/** Lo que se sabe de una respuesta del modelo para escribirla como fija. */
export interface Muestra {
  para: Para;
  pregunta: string;
  borrador: string;
  /** Las consultas de las que salen sus cifras, con lo que dieron (se repiten para tenerlo). */
  resultados: { nombre: string; entrada: unknown; datos: unknown }[];
  ficha?: FichaCliente | null;
}

export type Escrito = { ok: true; formato: FormatoEscrito; escritaPor: string } | { ok: false; motivo: string };

/** Un modelo que reescribe una respuesta como fija general. Lo que diga se comprueba igual que lo del código. */
export type Escribir = (m: Muestra, motivo: string) => Promise<{ texto: string } | null>;

/** El formato general, si el texto no nombra nada propio del cliente. */
function comprobarGeneral(texto: string, llamadas: FormatoEscrito['llamadas'], m: Muestra): Escrito {
  const propia = palabrasPropias(m.resultados.map((r) => r.datos), m.ficha).find((p) => nombra(texto.replaceAll('$nombre', ' '), p));
  if (propia) return { ok: false, motivo: `nombra «${propia}», que es de este cliente: para otro sería falso` };
  if (/```grafico|\[\[grafico\]\]/.test(texto)) return { ok: false, motivo: 'lleva un gráfico (todavía no se escriben como fijos)' };
  const f = FormatoEscrito.safeParse({ llamadas, texto });
  return f.success ? { ok: true, formato: f.data, escritaPor: 'código' } : { ok: false, motivo: f.error.issues[0]!.message };
}

/**
 * Lo que el código sabe generalizar: quita los `#2` de las referencias y, si el cliente tiene una cartera, cambia su id por
 * `$cartera` (en las referencias y en las entradas) y su nombre por `$nombre`.
 */
function generalizador(m: Muestra) {
  const una = m.para === 'cliente' && m.ficha?.carteras.length === 1 ? m.ficha.carteras[0]! : null;
  const seg = una ? new RegExp(`(?<=[{.])${escapar(una.id)}(?=[.}|#])`, 'g') : null;
  const texto = (t: string) => {
    let x = t.replace(REFERENCIA, (_r, nombre: string, modo?: string) => `{${nombre.replace(/#\d+$/, '')}${modo ? `|${modo}` : ''}}`);
    if (una) {
      x = x.replace(REFERENCIA, (r) => r.replace(seg!, '$cartera'));
      x = x.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapar(una.nombre)}(?![\\p{L}\\p{N}])`, 'gu'), '$nombre');
    }
    return x;
  };
  const llamadas = m.resultados.map((r) => ({
    herramienta: r.nombre,
    entrada: Object.fromEntries(Object.entries((r.entrada ?? {}) as Record<string, unknown>).map(([k, v]) => [k, una && k === 'cartera' && v === una.id ? '$cartera' : v])),
  }));
  return { texto, llamadas };
}

/** El código generaliza la respuesta y mira que no quede nada propio del cliente. */
export function generalizar(m: Muestra): Escrito {
  if (m.resultados.some((r) => CON_EFECTOS.has(r.nombre))) return { ok: false, motivo: 'envía algo: eso nunca es una respuesta fija' };
  const g = generalizador(m);
  return comprobarGeneral(g.texto(m.borrador), g.llamadas, m);
}

/** Escribe la respuesta como fija: primero el código; si no puede, un modelo (si lo hay), y lo suyo se comprueba igual. */
export async function escribirFija(m: Muestra, escribir?: Escribir): Promise<Escrito> {
  const g = generalizar(m);
  if (g.ok || !escribir || m.resultados.some((r) => CON_EFECTOS.has(r.nombre))) return g;
  const propuesta = await escribir(m, g.motivo).catch(() => null);
  if (!propuesta) return g;
  const gen = generalizador(m);
  const c = comprobarGeneral(gen.texto(propuesta.texto), gen.llamadas, m);
  return c.ok ? { ...c, escritaPor: 'modelo' } : { ok: false, motivo: `${g.motivo}; reescrita por el modelo, ${c.motivo}` };
}

/** Ejecuta una consulta por la puerta de quien pregunta (el guardián). */
export type Ejecutar = (nombre: string, entrada: unknown) => Promise<ResultadoHerramienta>;

export type Rellenada =
  | { ok: true; texto: string; llamadas: [string, Record<string, unknown>][] }
  | { ok: false; motivo: string };

/** La primera frase de un mensaje del guardián, sin el punto: lo que se enseña a la gestora. */
const primeraFrase = (m: string) => (m.split(/(?<=[.:])\s/)[0] ?? m).replace(/[.:]$/, '');

const conCartera = (x: unknown) => JSON.stringify(x).includes('$cartera');
const ponerEn = (entrada: Record<string, unknown>, c: CarteraInfo) => JSON.parse(JSON.stringify(entrada).replaceAll('$cartera', c.id)) as Record<string, unknown>;

/**
 * Rellena una respuesta escrita para quien pregunta: hace sus consultas, pone las cifras y la pasa por el auditor estricto,
 * con las afirmaciones. Si algo no encaja para este cliente, no vale (y contesta el modelo).
 */
export async function rellenarEscrita(f: FormatoEscrito, ejecutar: Ejecutar, carteras: CarteraInfo[], voz: Voz): Promise<Rellenada> {
  const llamadas: [string, Record<string, unknown>][] = [];
  for (const l of f.llamadas) {
    if (conCartera(l.entrada)) for (const c of carteras) llamadas.push([l.herramienta, ponerEn(l.entrada, c)]);
    else llamadas.push([l.herramienta, l.entrada]);
  }
  const ev: Evidencias = { cifras: [], datos: [], usuario: [], refs: {} };
  for (const [nombre, entrada] of llamadas) {
    const r = await ejecutar(nombre, entrada);
    if (!r.ok) return { ok: false, motivo: primeraFrase(r.mensaje) };
    const desde = ev.cifras.length;
    ev.cifras.push(...r.cifras);
    nombrarCifras(ev, desde);
    ev.datos.push({ herramienta: r.herramienta, datos: r.datos });
  }
  // Los bloques de cada cartera, y lo que queda fuera con la única cartera.
  let texto = f.texto.replace(/\[\[cada cartera\]\]([\s\S]*?)\[\[\/cada\]\]/g, (_t, bloque: string) =>
    carteras.map((c) => bloque.replaceAll('$cartera', c.id).replaceAll('$nombre', c.nombre)).join(''));
  if (/\$cartera|\$nombre/.test(texto)) {
    if (carteras.length !== 1) return { ok: false, motivo: `tiene ${carteras.length} carteras y la respuesta habla de una` };
    texto = texto.replaceAll('$cartera', carteras[0]!.id).replaceAll('$nombre', carteras[0]!.nombre);
  }
  const p = ponerCifras(texto, ev);
  if (p.desconocidas.length) return { ok: false, motivo: `no tiene ${p.desconocidas.slice(0, 2).join(', ')}` };
  const sinAsesorar = voz === 'cliente' && carteras.length > 0 && carteras.every((c) => c.servicio !== 'asesorada');
  const a = auditar(p.texto, ev, voz, { puestas: p.puestas, estricto: true, ...(sinAsesorar ? { sinAsesorar: true } : {}) });
  if (a.afirmaciones.length) return { ok: false, motivo: `para este cliente sería falso: ${a.afirmaciones[0]!.porque}` };
  if (!a.ok) return { ok: false, motivo: 'el auditor no la da por buena' };
  return { ok: true, texto: p.texto, llamadas };
}

/** ¿Se puede aprender de esta respuesta? Del modelo, sin bloquear, con su borrador y sin enviar nada. */
export function aprendible(r: { recibo?: Recibo; traza: { bloqueada: boolean; via?: string } }): r is { recibo: Recibo & { borrador: string }; traza: { bloqueada: boolean } } {
  return !!r.recibo?.borrador && !r.traza.bloqueada && (r.traza.via ?? 'modelo') === 'modelo' && !r.recibo.llamadas.some((l) => CON_EFECTOS.has(l.nombre));
}

/** Palabras que apuntan a lo hablado antes: la pregunta no se entiende sola. */
const DEPENDE = /^y |\b(eso|esto|ese|esa|esos|esas|aquel|aquello|lo anterior|lo de antes|lo que (me )?has dicho|entonces|tambien)\b/;

/**
 * ¿Se entiende la pregunta sola? No empieza por «y…», no señala lo anterior («eso», «lo de antes») y sus cifras salen de
 * consultas de este turno (no de lo hablado antes). Solo esas se pueden escribir como fijas.
 */
export function autonoma(pregunta: string, r: { recibo?: Recibo }, ev: Evidencias): boolean {
  if (DEPENDE.test(normalizar(pregunta))) return false;
  const delTurno = new Set((ev.llamadas ?? []).filter((l) => l.desde >= (ev.turno ?? 0)).map((l) => l.huella));
  return (r.recibo?.llamadas ?? []).every((l) => delTurno.has(l.huella));
}

interface Fichero {
  version: 1;
  escritas: PlantillaEscrita[];
}

const clave = (para: Para, frase: string) => `${para}|${frase}`;
const FORMA: FormaFichero<PlantillaEscrita> = {
  leer: (j) => (j as Fichero).escritas,
  escribir: (escritas): Fichero => ({ version: 1, escritas }),
  clave: (e) => clave(e.para, e.frase),
};
const idDe = (para: Para, frase: string) => `escrita:${huella(clave(para, frase)).slice(0, 12)}`;

/** Lo que hace falta para escribir una fija desde lo que vio el modelo. */
/** El trabajo de la cola que escribe una fija: la clave en el cajón, para quién y quién preguntó (con su puerta se repite). */
export const TRABAJO_ESCRIBIR = 'escribir_plantilla';
export interface TrabajoEscribir {
  tipo: typeof TRABAJO_ESCRIBIR;
  carga: { clave: string; para: Para; quien: string };
}

export interface Escritura {
  /** Repite las consultas de la respuesta para tener sus datos (por la puerta de quien preguntó). */
  ejecutar: Ejecutar;
  ficha?: FichaCliente | null;
  escribir?: Escribir;
}

/**
 * Las respuestas que Hedge escribe como fijas, guardadas como las preguntas aprendidas (`aprendidas.ts`): cada pregunta del
 * modelo se apunta; a la segunda vez se escribe como fija y queda **propuesta**; la gestora la **aprueba** o la **descarta**.
 */
export class PlantillasEscritas {
  private readonly cajon: Cajon<PlantillaEscrita>;
  private pendientes: Promise<unknown>[] = [];

  /**
   * Una ruta: en ese fichero. Null: solo en memoria (tests y evals). O el cajón donde guardarlas (src/almacen).
   * `encolar`: escribir una fija no se hace en este proceso, sino en la cola de trabajos (la web sin estado, decisión 88);
   * el trabajador la escribe con `escribirAhora`. Sin él, en segundo plano aquí mismo.
   */
  constructor(donde: string | null | Cajon<PlantillaEscrita> = null, private readonly encolar?: (t: TrabajoEscribir) => void | Promise<void>) {
    this.cajon = donde === null ? cajonEnMemoria() : typeof donde === 'string' ? cajonEnFichero(donde, FORMA) : donde;
  }

  /** Las mismas plantillas (el mismo cajón), pero lo que haya que escribir va a esa cola. */
  conCola(encolar: (t: TrabajoEscribir) => void | Promise<void>): PlantillasEscritas {
    return new PlantillasEscritas(this.cajon, encolar);
  }

  async todas(): Promise<PlantillaEscrita[]> {
    return (await this.cajon.todos()).sort((a, b) => b.veces - a.veces || a.frase.localeCompare(b.frase));
  }

  /** Las que se enseñan a la gestora: propuestas, aprobadas y descartadas (las solo vistas, no). */
  async paraRevisar(): Promise<PlantillaEscrita[]> {
    return (await this.todas()).filter((e) => e.estado === 'propuesta' || e.estado === 'aprobada' || e.estado === 'descartada');
  }

  async porId(id: string): Promise<PlantillaEscrita | null> {
    return (await this.todas()).find((e) => e.id === id) ?? null;
  }

  async buscar(para: Para, pregunta: string): Promise<PlantillaEscrita | null> {
    return this.cajon.leer(clave(para, normalizar(pregunta)));
  }

  /** La aprobada para esta pregunta, si la hay. */
  async aprobada(para: Para, pregunta: string): Promise<PlantillaEscrita | null> {
    const e = await this.buscar(para, pregunta);
    return e?.estado === 'aprobada' && e.formato ? e : null;
  }

  /** Una vez más contestada como fija. */
  async contar(e: PlantillaEscrita, ahora = new Date().toISOString()): Promise<void> {
    await this.cajon.cambiar(clave(e.para, e.frase), (ya) => ({ ...(ya ?? e), veces: (ya ?? e).veces + 1, ultima: ahora }));
  }

  /**
   * Apunta una respuesta del modelo. A la vez que hace `MINIMO_VECES`, la escribe como fija (en segundo plano: no retrasa la
   * respuesta; `esperar()` la espera). Lo descartado, lo aprobado y lo propuesto solo se cuentan.
   */
  async observar(para: Para, pregunta: string, r: { recibo?: Recibo; traza: { bloqueada: boolean; via?: string } }, quien: string, w: Escritura, ahora = new Date().toISOString()): Promise<PlantillaEscrita | null> {
    if (!aprendible(r)) return null;
    const frase = normalizar(pregunta);
    if (!frase) return null;
    const k = clave(para, frase);
    const ultimaRespuesta = { quien, borrador: r.recibo.borrador, llamadas: r.recibo.llamadas.map((l) => ({ nombre: l.nombre, entrada: l.entrada })), recibo: r.recibo.id };
    const e = (await this.cajon.cambiar(k, (ya): PlantillaEscrita => ya
      ? { ...ya, veces: ya.veces + 1, ultima: ahora, ...(ya.estado === 'observada' || ya.estado === 'sin_formato' ? { ultimaRespuesta } : {}) }
      : { id: idDe(para, frase), para, frase, ejemplo: pregunta.trim(), estado: 'observada', veces: 1, ultimaRespuesta, version: VERSION_ESCRITAS, primera: ahora, ultima: ahora }))!;
    if ((e.estado === 'observada' || e.estado === 'sin_formato') && e.veces >= MINIMO_VECES) {
      if (this.encolar) await this.encolar({ tipo: TRABAJO_ESCRIBIR, carga: { clave: k, para, quien } });
      else this.pendientes.push(this.escribir(k, w).catch((err) => console.error('Plantillas escritas:', (err as Error).message)));
    }
    return e;
  }

  /** Lo que hace el trabajador con un trabajo de la cola: escribirla ya, con la puerta de quien preguntó. */
  escribirAhora(clave: string, w: Escritura): Promise<void> {
    return this.escribir(clave, w);
  }

  /** Escribe como fija la última respuesta del modelo a esa pregunta y la comprueba con quien preguntó. */
  private async escribir(k: string, w: Escritura): Promise<void> {
    const e = await this.cajon.leer(k);
    const u = e?.ultimaRespuesta;
    if (!e || !u) return;
    const resultados: Muestra['resultados'] = [];
    for (const l of u.llamadas) {
      const r = await w.ejecutar(l.nombre, l.entrada);
      if (!r.ok) {
        await this.poner(k, { estado: 'sin_formato', motivo: `${l.nombre} ya no se puede repetir: ${r.mensaje}` });
        return;
      }
      resultados.push({ nombre: l.nombre, entrada: l.entrada, datos: r.datos });
    }
    const m: Muestra = { para: e.para, pregunta: e.ejemplo, borrador: u.borrador, resultados, ficha: w.ficha ?? null };
    const escrito = await escribirFija(m, w.escribir);
    if (!escrito.ok) {
      await this.poner(k, { estado: 'sin_formato', motivo: escrito.motivo });
      return;
    }
    // La prueba: con quien la originó tiene que valer.
    const prueba = await rellenarEscrita(escrito.formato, w.ejecutar, w.ficha?.carteras ?? [], e.para === 'gestora' ? 'gestor' : 'cliente');
    if (!prueba.ok) {
      await this.poner(k, { estado: 'sin_formato', motivo: `ni con quien preguntó: ${prueba.motivo}` });
      return;
    }
    await this.poner(k, { estado: 'propuesta', formato: escrito.formato, escritaPor: escrito.escritaPor, origen: { quien: u.quien, recibo: u.recibo }, motivo: undefined });
  }

  /** Cambia solo esos campos de la que haya; lo que otro haya contado entre medias (las veces) no se pierde. */
  private poner(k: string, cambio: Partial<PlantillaEscrita>): Promise<PlantillaEscrita | null> {
    return this.cajon.cambiar(k, (e) => {
      if (!e) return null;
      const n = { ...e, ...cambio };
      if (cambio.motivo === undefined && 'motivo' in cambio) delete n.motivo;
      return n;
    });
  }

  /** Espera a que acaben las que se están escribiendo (tests y evals). */
  async esperar(): Promise<void> {
    const p = this.pendientes;
    this.pendientes = [];
    await Promise.all(p);
  }

  async decidir(id: string, estado: 'aprobada' | 'descartada', ahora = new Date().toISOString()): Promise<PlantillaEscrita | null> {
    const e = await this.porId(id);
    if (!e) return null;
    let hecho = false;
    const n = await this.cajon.cambiar(clave(e.para, e.frase), (ya) => {
      // Aprobar exige que tenga formato en el momento de guardar, no cuando se miró.
      if (!ya || (estado === 'aprobada' && !ya.formato)) return ya;
      hecho = true;
      return { ...ya, estado, decidida: ahora };
    });
    return hecho ? n : null;
  }
}

export const MODELO_ESCRITOR = 'claude-opus-5-5';

const SISTEMA_ESCRITOR = `Eres el escritor de respuestas fijas de Hedge, un asistente de inversión.

Recibes una pregunta que llega a menudo, la respuesta que se dio a un cliente concreto (con las cifras por referencia, entre llaves) y los datos de las consultas de las que salen. Reescríbela para que valga para cualquier cliente:
- Conserva las referencias tal cual (puedes quitar alguna, nunca inventar otra ni escribir un número).
- Quita todo lo que sea de ese cliente: nombres de productos, su perfil, el nombre de su cartera, su gestora. Usa palabras generales («tu cartera», «tu perfil», «el producto que más pesa»).
- Si hablas del nombre de la cartera, escribe $nombre. Si una referencia lleva el id de la cartera, cámbialo por $cartera.
- No añadas nada que no dijera la respuesta: ni consejos, ni previsiones.
- Mismo tono y longitud: frases cortas, en español, de tú.`;

/** Un modelo que reescribe una respuesta como general cuando el código no puede. Lo que diga se comprueba igual. */
export function escribirConClaude(cliente = new Anthropic(), modelo = process.env.FARO_MODELO_ESCRITOR ?? MODELO_ESCRITOR): Escribir {
  return async (m, motivo) => {
    const Salida = z.object({ texto: z.string().describe('La respuesta general, con las referencias entre llaves') });
    const datos = JSON.stringify(m.resultados.map((r) => ({ consulta: r.nombre, entrada: r.entrada, datos: r.datos }))).slice(0, 30_000);
    const r = await cliente.beta.messages.parse({
      model: modelo,
      max_tokens: 4000,
      output_config: { effort: 'low', format: betaZodOutputFormat(Salida) },
      system: SISTEMA_ESCRITOR,
      messages: [{ role: 'user', content: `Pregunta: ${m.pregunta}\n\nPor qué no vale tal cual: ${motivo}\n\nRespuesta:\n${m.borrador}\n\nDatos de las consultas:\n${datos}` }],
    });
    return r.stop_reason === 'refusal' ? null : r.parsed_output ?? null;
  };
}
