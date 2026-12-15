import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import type { Cajon } from '../almacen';
import { auditar, type Auditoria, type Evidencias } from '../agente/auditor';
import { cifrasParaElModelo, nombrarCifras, ponerCifras, REFERENCIA } from '../agente/referencias';
import { huella } from '../agente/recibo';
import { textoEvidencia } from '../herramientas/cifras';
import { ejecutarHerramientaGestor, type ContextoGestor, type Motivo } from '../herramientas/gestor';

/**
 * Hedge prepara el lunes de la gestora (decisión 63). El domingo por la noche:
 * 1. El código decide quién la necesita esta semana y por qué (mi_semana) y prepara la hoja de cada uno (preparar_reunion).
 * 2. Un lote de la API de lotes (la mitad de precio, sin prisa) escribe una nota corta por cliente, citando las cifras por
 *    referencia como en el chat.
 * 3. Al recogerlo, cada nota pasa por el mismo auditor que el chat (cifras, afirmaciones y acciones). La que no pasa, o la de
 *    un cliente cuyos datos han cambiado desde que se pidió, se cambia por la que escribe el código con los motivos.
 * Nada de esto llega al cliente: es para la gestora, que decide qué hace con ello.
 */
export const VERSION_LUNES = '2026-12-14.l2';
export const MODELO_LUNES = 'claude-opus-5-5';
/** Como mucho, tantas notas por noche: las de más prioridad. Las demás quedan con los motivos del código. */
export const MAXIMO_NOTAS = 12;

export interface ClienteLunes {
  cliente: string;
  prioridad: number;
  motivos: Motivo[];
  /** La huella de lo que se mandó a escribir: si cambia, la nota ya no vale. */
  huella: string;
}

export interface PeticionCliente extends ClienteLunes {
  /** Lo que lee el modelo: los motivos, la hoja de la reunión y sus cifras con referencia. */
  contenido: string;
  ev: Evidencias;
}

export interface Preparado {
  gestor: string;
  hoy: string;
  semana: { desde: string; hasta: string };
  clientes: PeticionCliente[];
  /** Los que no necesitan nada esta semana. */
  tranquilos: string[];
  /** Los que la esperan pero pasan del máximo de notas: van con los motivos del código. */
  sinNota: { cliente: string; prioridad: number; motivos: Motivo[] }[];
}

export interface CifraNota { nombre: string; id: string; etiqueta: string; valor: string; unidad: string; fuente: string }

export interface NotaLunes {
  texto: string;
  /** Con cada cifra marcada, como en el chat (⟦nombre⟧…⟦/⟧). */
  marcado: string;
  de: 'modelo' | 'codigo';
  /** Por qué la escribió el código: no hubo lote, el auditor la paró o los datos cambiaron. */
  porque?: string;
  cifras: CifraNota[];
}

export interface Lunes {
  version: string;
  gestor: string;
  hoy: string;
  semana: { desde: string; hasta: string };
  /** Cuándo se preparó (ISO). */
  preparado: string;
  estado: 'enviado' | 'listo';
  lote?: { id: string; via: string; modelo: string };
  tokens?: { entrada: number; salida: number; cacheLeida: number };
  clientes: (ClienteLunes & { nota?: NotaLunes })[];
  tranquilos: string[];
}

type Obj = Record<string, any>;

// ---------------------------------------------------------------------------------------------------------------------
// 1. Lo que decide el código.

/** La hoja de cada cliente que necesita a la gestora, con sus cifras nombradas como las verá el modelo. */
export async function prepararLunes(ctx: ContextoGestor, op: { maximo?: number } = {}): Promise<Preparado> {
  const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);
  const s = await ejecutarHerramientaGestor('mi_semana', {}, { ...ctx, hoy });
  if (!s.ok) throw new Error(`No he podido preparar la semana: ${s.mensaje}`);
  const lista = (s.datos.clientes as { cliente: string; prioridad: number; motivos: Motivo[] }[]).map(({ cliente, prioridad, motivos }) => ({ cliente, prioridad, motivos }));
  const maximo = op.maximo ?? MAXIMO_NOTAS;
  const clientes: PeticionCliente[] = [];
  for (const c of lista.slice(0, maximo)) {
    const r = await ejecutarHerramientaGestor('preparar_reunion', { cliente: c.cliente }, { ...ctx, hoy });
    if (!r.ok) throw new Error(`No he podido preparar la hoja de ${c.cliente}: ${r.mensaje}`);
    const ev: Evidencias = { cifras: [...r.cifras], datos: [{ herramienta: 'preparar_reunion', datos: r.datos }], usuario: [], refs: {}, turno: 0 };
    const nombres = nombrarCifras(ev, 0);
    const contenido = JSON.stringify({
      cliente: c.cliente,
      semana: s.datos.semana,
      motivos: c.motivos.map((m) => m.texto),
      hoja: r.datos,
      cifras: cifrasParaElModelo(r.cifras, nombres),
    });
    clientes.push({
      ...c,
      huella: huella({ motivos: c.motivos, hoja: r.datos, cifras: r.cifras.map((x) => [x.id, x.valor, x.unidad]) }),
      contenido,
      ev,
    });
  }
  return {
    gestor: ctx.gestor, hoy, semana: s.datos.semana as Preparado['semana'], clientes,
    tranquilos: s.datos.tranquilos as string[], sinNota: lista.slice(maximo),
  };
}

/** La nota que escribe el código con los motivos, sin modelo: siempre está, y es la que queda si la del lote no vale. */
export function notaDelCodigo(c: Pick<ClienteLunes, 'motivos'>, porque?: string): NotaLunes {
  const [primero, ...resto] = c.motivos;
  const minus = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
  const texto = !primero ? 'Nada pendiente esta semana.'
    : `Empieza por aquí: ${minus(primero.texto)}${resto.length ? ` También: ${resto.slice(0, 3).map((m, i) => (i ? m.texto : minus(m.texto))).join(' ')}` : ''}`;
  return { texto, marcado: texto, de: 'codigo', ...(porque ? { porque } : {}), cifras: [] };
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. El lote.

export const SISTEMA_LUNES = `Eres Hedge, el asistente de una gestora de banca privada. El domingo por la noche preparas su lunes: para cada cliente que la espera esta semana (le ha escrito, le ha pedido una cita o ella le prometió algo), una nota corta que ella leerá antes de contestarle.

Recibes, en JSON, los motivos por los que este cliente la espera (ya en orden de urgencia; los decide el código), la hoja de su reunión ("hoja") y sus cifras ("cifras"), cada una con su referencia y su valor.

Cómo escribes:
- Para ella, de tú, en español y con frases cortas: de tres a cinco frases, en un solo párrafo, sin títulos ni listas.
- Empieza por el motivo más urgente. Di qué le espera y lo que le conviene tener delante de su cartera para contestarle o para la reunión, solo con lo que está en los datos. No repases toda la cartera: lo justo para ese motivo.
- No escribas números de dinero, porcentajes ni puntos: cítalos con su referencia entre llaves, {referencia}, tal como aparece en "cifras", y el código pondrá el número con su fuente. Detrás de una barra puedes pedir otra forma: {…|+} con signo, {…|abs} sin él, {…|0} o {…|1} con menos decimales. Si una cifra no está en "cifras", no la tienes: no la calcules ni la estimes.
- Lo que digas de una cifra tiene que ser verdad con su valor exacto (si es una ganancia o una pérdida, si es mayor o menor que otra). Un auditor lo comprueba y, si algo no cuadra, tu nota se cambia por la del código.
- Sin previsiones de mercado ni recomendaciones de productos. En una cartera no asesorada solo se informa al cliente; en una discrecional decide ella.
- Hedge no envía nada a los clientes ni ejecuta operaciones: no digas que has enviado, avisado, escrito o hecho nada. Tú solo preparas.
- Sus notas privadas y las palabras que le cuestan al cliente son para ella: úsalas para preparar la reunión, no para juzgar al cliente.`;

/** Una petición del lote: el custom_id es el alias del cliente (letras, números y guiones). */
export interface PeticionLote { custom_id: string; params: Anthropic.MessageCreateParamsNonStreaming }

export function peticionesLote(p: Preparado, op: { modelo?: string; esfuerzo?: 'low' | 'medium' | 'high' } = {}): PeticionLote[] {
  return p.clientes.map((c) => ({
    custom_id: c.cliente,
    params: {
      model: op.modelo ?? MODELO_LUNES,
      max_tokens: 8000,
      // El sistema es el mismo para todo el lote: se cachea y las demás peticiones lo leen a una décima parte.
      system: [{ type: 'text', text: SISTEMA_LUNES, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: op.esfuerzo ?? 'medium' },
      messages: [{ role: 'user', content: c.contenido }],
    },
  }));
}

export type ResultadoLote = { id: string; texto: string } | { id: string; fallo: string };
export interface Tokens { entrada: number; salida: number; cacheLeida: number }

/** Dónde se escribe el lote: la API de lotes de verdad o un escritor simulado. La interfaz es la misma. */
export interface Lotes {
  via: string;
  enviar(ps: PeticionLote[]): Promise<string>;
  estado(id: string): Promise<{ terminado: boolean; detalle: string }>;
  resultados(id: string): Promise<{ resultados: ResultadoLote[]; tokens: Tokens }>;
}

/** La API de lotes de Anthropic: la mitad de precio y sin prisa (suelen acabar en menos de una hora; como mucho, 24). */
export function lotesClaude(cliente = new Anthropic()): Lotes {
  return {
    via: 'lotes',
    async enviar(ps) {
      const b = await cliente.messages.batches.create({ requests: ps });
      return b.id;
    },
    async estado(id) {
      const b = await cliente.messages.batches.retrieve(id);
      const n = b.request_counts;
      return { terminado: b.processing_status === 'ended', detalle: `${b.processing_status}: ${n.succeeded} escritas, ${n.processing} en curso, ${n.errored} con error, ${n.expired} caducadas` };
    },
    async resultados(id) {
      const resultados: ResultadoLote[] = [];
      const tokens: Tokens = { entrada: 0, salida: 0, cacheLeida: 0 };
      // Llegan en cualquier orden: se casan por custom_id, nunca por posición.
      for await (const r of await cliente.messages.batches.results(id)) {
        if (r.result.type !== 'succeeded') {
          resultados.push({ id: r.custom_id, fallo: r.result.type === 'errored' ? `error de la API (${r.result.error.error.type})` : r.result.type === 'expired' ? 'caducó sin escribirse' : 'cancelada' });
          continue;
        }
        const m = r.result.message;
        tokens.entrada += m.usage.input_tokens + (m.usage.cache_creation_input_tokens ?? 0);
        tokens.salida += m.usage.output_tokens;
        tokens.cacheLeida += m.usage.cache_read_input_tokens ?? 0;
        if (m.stop_reason === 'refusal') { resultados.push({ id: r.custom_id, fallo: 'el modelo no quiso escribirla' }); continue; }
        if (m.stop_reason === 'max_tokens') { resultados.push({ id: r.custom_id, fallo: 'se cortó a medias' }); continue; }
        const texto = m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
        resultados.push(texto ? { id: r.custom_id, texto } : { id: r.custom_id, fallo: 'vino vacía' });
      }
      return { resultados, tokens };
    },
  };
}

/** Un lote simulado, en memoria: para los tests, los evals y la web sin API. Escribe al momento con la función que se le pase. */
export function lotesSimulados(escribir: (p: PeticionLote) => string | null = escribirSimulado): Lotes {
  const lotes = new Map<string, PeticionLote[]>();
  return {
    via: 'simulado',
    async enviar(ps) {
      const id = `lote_simulado_${lotes.size + 1}`;
      lotes.set(id, ps);
      return id;
    },
    async estado(id) {
      return { terminado: lotes.has(id), detalle: lotes.has(id) ? 'ended' : 'no existe' };
    },
    async resultados(id) {
      const ps = lotes.get(id) ?? [];
      return {
        resultados: ps.map((p) => {
          const t = escribir(p);
          return t ? { id: p.custom_id, texto: t } : { id: p.custom_id, fallo: 'el modelo no quiso escribirla' };
        }),
        tokens: { entrada: 0, salida: 0, cacheLeida: 0 },
      };
    },
  };
}

/** El escritor simulado: los dos primeros motivos y el valor de su cartera por referencia, como lo haría el modelo. */
export function escribirSimulado(p: PeticionLote): string {
  const m = p.params.messages[0]!;
  const c = JSON.parse(typeof m.content === 'string' ? m.content : '') as { motivos: string[]; cifras: Record<string, string>; hoja: Obj };
  const minus = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
  const partes = [`Lo primero: ${minus(c.motivos[0] ?? 'repasa su cartera.')}`];
  if (c.motivos[1]) partes.push(`Después, ${minus(c.motivos[1])}`);
  const valor = Object.keys(c.cifras).find((k) => /\.resumen\.total$/.test(k)) ?? Object.keys(c.cifras).find((k) => /\.resumen\.[^.]+\.valor$/.test(k));
  if (valor) partes.push(`Su cartera vale {${valor}} con sus últimos datos.`);
  if ((c.hoja.temas as string[] | undefined)?.length) partes.push('Tienes los temas en la hoja de la reunión.');
  return partes.join(' ');
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. Al recogerlo: cada nota, por el auditor.

/** Por qué no vale una nota, en palabras (lo que el auditor encontró). */
function porqueNoVale(a: Auditoria): string {
  const p: string[] = [];
  if (a.huerfanos.length) p.push(`cifras sin origen (${a.huerfanos.map((h) => h.texto).join(', ')})`);
  if (a.aMano.length) p.push(`cifras copiadas a mano (${a.aMano.map((x) => x.texto).join(', ')})`);
  if (a.desconocidas.length) p.push(`referencias que no existen (${a.desconocidas.join(', ')})`);
  if (a.afirmaciones.length) p.push(`afirmaciones falsas (${a.afirmaciones.map((x) => `«${x.frase}»: ${x.porque}`).join('; ')})`);
  if (a.acciones.length) p.push(`dice que Hedge ha hecho algo que no hace (${a.acciones.join(', ')})`);
  if (a.enlaces.length) p.push(`enlaces que nadie ha dado (${a.enlaces.join(', ')})`);
  if (a.graficos.errores.length) p.push('un gráfico que no cuadra');
  return `El auditor la paró: ${p.join('; ') || 'no pasó la comprobación'}.`;
}

/** Comprueba la nota del modelo contra las cifras de su hoja. Devuelve la nota con los números puestos o la del código. */
export function revisarNota(c: PeticionCliente, texto: string): NotaLunes {
  if (texto.length > 1600) return notaDelCodigo(c, 'La nota era demasiado larga para leerla de un vistazo.');
  if (/^\s*(#|[-*] |\d+\. )/m.test(texto)) return notaDelCodigo(c, 'La nota venía con títulos o listas, y tiene que ser un párrafo.');
  const pc = ponerCifras(texto, c.ev);
  const a = auditar(pc.texto, c.ev, 'gestor', { puestas: pc.puestas, desconocidas: pc.desconocidas, estricto: true });
  if (!a.ok) return notaDelCodigo(c, porqueNoVale(a));
  const vistas = new Set<string>();
  const cifras: CifraNota[] = [];
  for (const p of pc.puestas) {
    if (vistas.has(p.nombre)) continue;
    vistas.add(p.nombre);
    cifras.push({ nombre: p.nombre, id: p.cifra.id, etiqueta: p.cifra.etiqueta, valor: p.cifra.valor, unidad: p.cifra.unidad, fuente: p.cifra.evidencias.map(textoEvidencia).join('; ') });
  }
  return { texto: pc.texto, marcado: pc.marcado, de: 'modelo', cifras };
}

/** Las notas del lote, casadas por cliente y revisadas; lo que falta, del código. */
export function cerrarLunes(p: Preparado, rs: ResultadoLote[], meta: { lote?: Lunes['lote']; tokens?: Tokens; enviadas?: Record<string, string> } = {}): Lunes {
  const porCliente = new Map(rs.map((r) => [r.id, r]));
  const clientes: Lunes['clientes'] = p.clientes.map((c) => {
    const { contenido: _contenido, ev: _ev, ...base } = c;
    const enviada = meta.enviadas?.[c.cliente];
    if (enviada !== undefined && enviada !== c.huella) {
      return { ...base, nota: notaDelCodigo(c, 'Sus datos han cambiado desde que se pidió la nota: la escribe el código con lo de ahora.') };
    }
    const r = porCliente.get(c.cliente);
    if (!r) return { ...base, nota: notaDelCodigo(c, meta.lote ? 'El lote no trajo su nota.' : 'Esta noche no se ha escrito con el modelo.') };
    if ('fallo' in r) return { ...base, nota: notaDelCodigo(c, `No se pudo escribir: ${r.fallo}.`) };
    return { ...base, nota: revisarNota(c, r.texto) };
  });
  return {
    version: VERSION_LUNES, gestor: p.gestor, hoy: p.hoy, semana: p.semana, preparado: new Date().toISOString(), estado: 'listo',
    ...(meta.lote ? { lote: meta.lote } : {}), ...(meta.tokens ? { tokens: meta.tokens } : {}),
    clientes: [...clientes, ...p.sinNota.map((c) => ({ ...c, huella: '' }))],
    tranquilos: p.tranquilos,
  };
}

/** Envía el lote y apunta qué se mandó (las huellas): al recogerlo, lo que haya cambiado lo escribe el código. */
export async function enviarLunes(p: Preparado, lotes: Lotes, op: { modelo?: string; esfuerzo?: 'low' | 'medium' | 'high' } = {}): Promise<Lunes> {
  const ps = peticionesLote(p, op);
  const id = ps.length ? await lotes.enviar(ps) : '';
  return {
    version: VERSION_LUNES, gestor: p.gestor, hoy: p.hoy, semana: p.semana, preparado: new Date().toISOString(), estado: ps.length ? 'enviado' : 'listo',
    ...(ps.length ? { lote: { id, via: lotes.via, modelo: op.modelo ?? MODELO_LUNES } } : {}),
    clientes: p.clientes.map(({ contenido: _c, ev: _e, ...base }) => base),
    tranquilos: p.tranquilos,
  };
}

/** Recoge un lote enviado: vuelve a preparar con los datos de ahora y revisa cada nota. Null si aún no ha terminado. */
export async function recogerLunes(enviado: Lunes, ctx: ContextoGestor, lotes: Lotes): Promise<Lunes | null> {
  if (!enviado.lote) return enviado;
  const e = await lotes.estado(enviado.lote.id);
  if (!e.terminado) return null;
  const { resultados, tokens } = await lotes.resultados(enviado.lote.id);
  const ahora = await prepararLunes({ ...ctx, hoy: enviado.hoy });
  const enviadas = Object.fromEntries(enviado.clientes.map((c) => [c.cliente, c.huella]));
  return cerrarLunes(ahora, resultados, { lote: enviado.lote, tokens, enviadas });
}

/** Todo de una vez, con un lote que termina al momento (el simulado). */
export async function lunesDeUnaVez(ctx: ContextoGestor, lotes: Lotes = lotesSimulados()): Promise<Lunes> {
  const p = await prepararLunes(ctx);
  const enviado = await enviarLunes(p, lotes);
  const listo = await recogerLunes(enviado, ctx, lotes);
  if (!listo) throw new Error('El lote no ha terminado: recógelo más tarde.');
  return listo;
}

/**
 * Lo que ve la gestora: el lunes guardado, pero al día. Si los datos de un cliente han cambiado desde la noche (un extracto
 * nuevo, un mensaje), su nota la escribe el código con lo de ahora; si aparece alguien nuevo, también.
 */
export async function lunesAlDia(guardado: Lunes | null, ctx: ContextoGestor): Promise<Lunes & { cambiados: string[] }> {
  const ahora = await prepararLunes(ctx);
  const antes = new Map((guardado?.estado === 'listo' ? guardado.clientes : []).map((c) => [c.cliente, c]));
  const cambiados: string[] = [];
  const clientes = ahora.clientes.map(({ contenido: _c, ev: _e, ...c }) => {
    const g = antes.get(c.cliente);
    if (g?.nota && g.huella === c.huella) return { ...c, nota: g.nota };
    if (g) cambiados.push(c.cliente);
    return { ...c, nota: notaDelCodigo(c, g ? 'Ha cambiado algo desde esta noche: lo de ahora lo cuenta el código.' : guardado ? 'No necesitaba nada cuando se preparó el lunes.' : 'Esta noche no se ha preparado el lunes con el modelo.') };
  });
  return {
    version: VERSION_LUNES, gestor: ahora.gestor, hoy: ahora.hoy, semana: ahora.semana,
    preparado: guardado?.preparado ?? new Date().toISOString(), estado: 'listo',
    ...(guardado?.lote ? { lote: guardado.lote } : {}), ...(guardado?.tokens ? { tokens: guardado.tokens } : {}),
    clientes: [...clientes, ...ahora.sinNota.map((c) => ({ ...c, huella: '' }))],
    tranquilos: ahora.tranquilos, cambiados,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// 4. Dónde se guarda (fuera de git): un fichero por gestora y semana.

/** La clave de un lunes: gestora y lunes de su semana. No acepta nada que no sea eso (va a un nombre de fichero). */
export function claveLunes(gestor: string, desde: string): string {
  if (!/^[a-z0-9-]+$/.test(gestor) || !/^\d{4}-\d{2}-\d{2}$/.test(desde)) throw new Error('Gestora o semana no válidas.');
  return `${gestor}-${desde}`;
}

/**
 * Con una carpeta: un fichero por gestora y semana, que se lee cada vez (lo escribe `pnpm lunes` y lo lee la web, que son
 * dos procesos). Con un cajón (src/almacen): un documento por gestora y semana, donde diga el cajón (Postgres en la web).
 */
export class AlmacenLunes {
  constructor(private readonly donde: string | Cajon<Lunes>) {}
  /** Dónde queda guardado: la ruta del fichero o, con un cajón, su clave. */
  ruta(gestor: string, desde: string): string {
    const clave = claveLunes(gestor, desde);
    return typeof this.donde === 'string' ? join(this.donde, `${clave}.json`) : clave;
  }
  async leer(gestor: string, desde: string): Promise<Lunes | null> {
    const r = this.ruta(gestor, desde);
    let l: Lunes | null = null;
    if (typeof this.donde === 'string') {
      if (existsSync(r)) {
        try {
          l = JSON.parse(readFileSync(r, 'utf8')) as Lunes;
        } catch {
          return null;
        }
      }
    } else l = await this.donde.leer(r);
    return l?.version && /^\d{4}-/.test(l.version) ? l : null;
  }
  async guardar(l: Lunes): Promise<string> {
    const r = this.ruta(l.gestor, l.semana.desde);
    if (typeof this.donde === 'string') {
      mkdirSync(dirname(r), { recursive: true });
      const tmp = `${r}.${process.pid}.${Date.now()}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(l, null, 2)}\n`);
      renameSync(tmp, r);
    } else await this.donde.cambiar(r, () => l);
    return r;
  }
}

/** Las referencias que quedan sin poner en un texto (para los tests). */
export const referenciasEn = (t: string) => [...t.matchAll(REFERENCIA)].map((m) => m[1]!);
