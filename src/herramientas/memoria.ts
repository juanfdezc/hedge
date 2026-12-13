import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { aportaciones, CERO, cubre, D, pasoMeta, procesarMovimientos, valorar } from '../motor';
import { cargarCartera, fechaEs } from './cartera';
import { apuntado, excel, pdf, Registro } from './cifras';
import { vigilarVigias } from './vigias';
import {
  type CarteraInfo, type Cifra, type Compromiso, type CompromisoNuevo, type ContextoResuelto, type Datos, definir, ErrorHerramienta, type Evidencia, type Hilo,
  type Memoria, type Nota, type Objetivo, type ObjetivoNuevo, type OrigenMemoria, type TipoObjetivo, type Vigia, type VigiaNuevo,
} from './tipos';

/**
 * Memoria con propósito (decisión 60). Hedge no recuerda la conversación: recuerda lo que alguien apunta para que se vigile,
 * y nada más. Cada cosa tiene dueño, fuente y estado, y el código la compara con los datos del banco.
 */

/** Como mucho, objetivos vivos por cliente: más ya no se vigilan, se acumulan. */
export const MAX_OBJETIVOS = 8;
/** Días antes de que venza un compromiso en que se avisa a la gestora. */
export const DIAS_AVISO_COMPROMISO = 7;
/** Días antes de una retirada en que se avisa si la liquidez no la cubre. */
export const DIAS_AVISO_RETIRADA = 90;

interface FicheroMemoria {
  version: 1;
  objetivos: Objetivo[];
  compromisos: Compromiso[];
  notas: Nota[];
  /** Los vigías del cliente (decisión 73). Opcional: los ficheros de antes no lo traen. */
  vigias?: Vigia[];
}

/** La memoria en el proceso, y en un fichero si se le da uno (fuera de git: es de cada instalación). */
export class MemoriaLocal implements Memoria {
  private f: FicheroMemoria;

  /** `ruta` null: solo en memoria (tests y evals). `semilla`: lo de partida si el fichero aún no existe (la demo). */
  constructor(private readonly ruta: string | null = null, semilla?: FicheroMemoria) {
    const leido = ruta && existsSync(ruta) ? (JSON.parse(readFileSync(ruta, 'utf8')) as FicheroMemoria) : null;
    const base = leido ?? semilla ?? { version: 1, objetivos: [], compromisos: [], notas: [] };
    this.f = structuredClone(base);
  }

  private id(prefijo: string, usados: { id: string }[]) {
    const n = Math.max(0, ...usados.map((x) => Number(x.id.split('-').at(-1)) || 0)) + 1;
    return `${prefijo}-${n}`;
  }

  private guardar() {
    if (!this.ruta) return;
    mkdirSync(dirname(this.ruta), { recursive: true });
    writeFileSync(this.ruta, `${JSON.stringify(this.f, null, 2)}\n`);
  }

  async objetivos(cliente: string) {
    return this.f.objetivos.filter((o) => o.cliente === cliente).map((o) => structuredClone(o));
  }

  async apuntarObjetivo(o: ObjetivoNuevo) {
    const nuevo: Objetivo = { ...o, id: this.id('obj', this.f.objetivos), creado: new Date().toISOString() };
    this.f.objetivos.push(nuevo);
    this.guardar();
    return structuredClone(nuevo);
  }

  async olvidarObjetivo(cliente: string, id: string) {
    const i = this.f.objetivos.findIndex((o) => o.id === id && o.cliente === cliente);
    if (i < 0) return null;
    const [o] = this.f.objetivos.splice(i, 1);
    this.guardar();
    return o!;
  }

  async vigias(cliente: string) {
    return (this.f.vigias ?? []).filter((v) => v.cliente === cliente).map((v) => structuredClone(v));
  }

  async apuntarVigia(v: VigiaNuevo) {
    const todos = (this.f.vigias ??= []);
    const nuevo: Vigia = { ...v, id: this.id('vig', todos), creado: new Date().toISOString() };
    todos.push(nuevo);
    this.guardar();
    return structuredClone(nuevo);
  }

  async quitarVigia(cliente: string, id: string) {
    const todos = this.f.vigias ?? [];
    const i = todos.findIndex((v) => v.id === id && v.cliente === cliente);
    if (i < 0) return null;
    const [v] = todos.splice(i, 1);
    this.guardar();
    return v!;
  }

  async compromisos(filtro: { cliente?: string; gestor?: string } = {}) {
    return this.f.compromisos.filter((c) => (!filtro.cliente || c.cliente === filtro.cliente) && (!filtro.gestor || c.gestor === filtro.gestor)).map((c) => structuredClone(c));
  }

  async apuntarCompromiso(c: CompromisoNuevo) {
    const nuevo: Compromiso = { ...c, id: this.id('comp', this.f.compromisos), creado: new Date().toISOString() };
    this.f.compromisos.push(nuevo);
    this.guardar();
    return structuredClone(nuevo);
  }

  async cerrarCompromiso(gestor: string, id: string, como: 'hecho' | 'retirado') {
    const c = this.f.compromisos.find((x) => x.id === id && x.gestor === gestor);
    if (!c || c.hecho || c.retirado) return null;
    c[como] = new Date().toISOString();
    this.guardar();
    return structuredClone(c);
  }

  async notas(cliente: string, gestor: string) {
    return this.f.notas.filter((n) => n.cliente === cliente && n.gestor === gestor).map((n) => structuredClone(n)).sort((a, b) => b.creado.localeCompare(a.creado));
  }

  async apuntarNota(n: Omit<Nota, 'id' | 'creado'>) {
    const nueva: Nota = { ...n, id: this.id('nota', this.f.notas), creado: new Date().toISOString() };
    this.f.notas.push(nueva);
    this.guardar();
    return structuredClone(nueva);
  }

  async borrarNota(gestor: string, id: string) {
    const i = this.f.notas.findIndex((n) => n.id === id && n.gestor === gestor);
    if (i < 0) return null;
    const [n] = this.f.notas.splice(i, 1);
    this.guardar();
    return n!;
  }
}

export function memoriaDe(datos: Datos): Memoria {
  if (!datos.memoria) throw new ErrorHerramienta('no_encontrada', 'Esta instalación de Hedge no guarda objetivos ni compromisos.');
  return datos.memoria;
}

// ——— Lo que dice el extracto ———

const hoyDe = (ctx: { hoy?: string }) => ctx.hoy ?? new Date().toISOString().slice(0, 10);
const dia = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
export const diasHasta = (desde: string, hasta: string) => Math.round(dia(hasta) - dia(desde));

/** Valor, liquidez y su fuente de una cartera: del extracto (el motor) o, sin él, del informe del banco (sin liquidez). */
async function situacion(ctx: ContextoResuelto, k: CarteraInfo) {
  const m = await ctx.datos.movimientos(k.id);
  if (m) {
    const c = await cargarCartera({ ...ctx, cartera: k });
    return { valor: c.val.total, liquidez: c.val.efectivo as Decimal | null, fecha: c.st.fechaUltimoMovimiento, ev: [c.todas], movs: c.movs, productos: c.productos, fichero: c.fichero };
  }
  const v = (await ctx.datos.valoraciones(k.id)).at(-1);
  if (!v) return null;
  return { valor: D(v.valor), liquidez: null, fecha: v.fecha, ev: [pdf(v.fichero, v.pagina)] as Evidencia[], movs: null, productos: null, fichero: v.fichero };
}

type Situacion = NonNullable<Awaited<ReturnType<typeof situacion>>>;

/** El valor de la cartera al cerrar el día anterior a `desde`, con el mismo motor (null sin extracto). */
function valorAntesDe(s: Situacion, desde: string): Decimal | null {
  if (!s.movs || !s.productos) return null;
  const antes = s.movs.filter((x) => x.fecha < desde);
  return antes.length ? valorar(procesarMovimientos(antes, s.productos), s.productos).total : CERO;
}

const QUIEN: Record<OrigenMemoria, string> = { cliente: 'el cliente', gestora: 'su gestora', entidad: 'la entidad' };
const CADA: Record<string, string> = { mes: 'al mes', trimestre: 'al trimestre', una_vez: 'una vez' };

/**
 * Un objetivo, comparado con los datos: su estado, si pide atención y sus cifras (con su fuente). `reg` apunta las cifras con
 * el id del objetivo, así el modelo y las respuestas fijas las citan igual.
 */
export async function vigilarObjetivo(ctx: ContextoResuelto, o: Objetivo, reg: Registro) {
  const hoy = hoyDe(ctx);
  const p = o.id;
  const meta: Evidencia = apuntado(o.origen, `«${o.titulo}», apuntado el ${fechaEs(o.creado.slice(0, 10))}`);
  const base = {
    id: o.id, tipo: o.tipo, titulo: o.titulo, cartera: o.cartera, origen: o.origen, apuntado: o.creado.slice(0, 10), desde: o.desde,
    ...(o.fecha ? { fecha: o.fecha } : {}), ...(o.cada ? { cada: o.cada } : {}),
    importe: reg.eur(`${p}.importe`, `${o.titulo}: ${o.tipo === 'aportacion' ? `aportación ${CADA[o.cada ?? 'mes']}` : o.tipo === 'retirada' ? 'retirada prevista' : o.tipo === 'colchon' ? 'colchón en liquidez' : 'meta'} (apuntado por ${QUIEN[o.origen]})`, o.importe, [meta]),
  };
  const carteras = o.cartera ? ctx.ficha.carteras.filter((k) => k.id === o.cartera) : ctx.ficha.carteras;
  if (!carteras.length) return { ...base, estado: 'sin_datos' as const, atencion: false, motivo: `La cartera ${o.cartera} ya no está entre las del cliente.` };
  const sits: Situacion[] = [];
  for (const k of carteras) {
    const s = await situacion(ctx, k);
    if (s) sits.push(s);
  }
  if (sits.length < carteras.length) return { ...base, estado: 'sin_datos' as const, atencion: false, motivo: 'No hay datos de alguna de sus carteras.' };
  const fechaDatos = sits.map((s) => s.fecha).sort()[0]!;
  const ev = sits.flatMap((s) => s.ev);
  const importe = D(o.importe);

  if (o.tipo === 'meta') {
    const valor = sits.reduce((t, s) => t.add(s.valor), CERO);
    const antes = sits.map((s) => valorAntesDe(s, o.desde));
    const valorBase = antes.every((x) => x !== null) ? antes.reduce<Decimal>((t, x) => t.add(x!), CERO) : null;
    const m = pasoMeta({ objetivo: importe, valor, fechaDatos, fecha: o.fecha!, hoy, base: valorBase ? { valor: valorBase, fecha: o.desde } : null });
    const calc = 'meta − valor de la cartera';
    return {
      ...base, estado: m.estado, atencion: m.estado === 'por_detras' || m.estado === 'vencido', fechaDatos,
      valor: reg.eur(`${p}.valor`, `Valor de la cartera para «${o.titulo}»`, valor, ev),
      falta: reg.eur(`${p}.falta`, `Lo que falta para «${o.titulo}»`, m.falta, [meta, ...ev], calc),
      llevasPct: reg.pct(`${p}.llevas`, `Parte de la meta «${o.titulo}» que ya tiene`, m.llevas, [meta, ...ev], 'valor ÷ meta'),
      ...(valorBase !== null && m.progreso && m.tiempo ? {
        valorInicial: reg.eur(`${p}.inicial`, `Valor de la cartera al empezar «${o.titulo}» (${fechaEs(o.desde)})`, valorBase, sits.flatMap((s) => (s.movs ? [excel(s.fichero, s.movs.filter((x) => x.fecha < o.desde).map((x) => x.fila))] : []))),
        caminoPct: reg.pct(`${p}.camino`, `Parte del camino hacia «${o.titulo}» recorrida desde el ${fechaEs(o.desde)}`, m.progreso, [meta, ...ev], '(valor − valor al empezar) ÷ (meta − valor al empezar)'),
        plazoPct: reg.pct(`${p}.plazo`, `Parte del plazo de «${o.titulo}» pasada hasta el ${fechaEs(fechaDatos)}`, m.tiempo, [meta], 'días desde el inicio hasta los datos ÷ días del plazo'),
      } : {}),
      ...(m.estado === 'vencido' ? {} : { meses: reg.nivel(`${p}.meses`, `Meses que quedan para «${o.titulo}» (desde los datos del ${fechaEs(fechaDatos)})`, m.meses, [meta], 'meses de calendario') }),
      ...(m.alMes ? { alMes: reg.eur(`${p}.al_mes`, `Lo que habría que aportar cada mes para «${o.titulo}» si la cartera no ganara ni perdiera nada`, m.alMes, [meta, ...ev], 'lo que falta ÷ meses que quedan') } : {}),
    };
  }

  if (o.tipo === 'aportacion') {
    if (sits.some((s) => !s.movs)) return { ...base, estado: 'sin_datos' as const, atencion: false, motivo: 'Sin extracto de movimientos no se ven los ingresos.' };
    // Periodo a periodo, cada cartera con su extracto (sus filas son suyas) y luego juntas.
    const params = { desde: o.desde, cada: o.cada ?? 'mes', importe, fechaDatos, hoy, ...(o.fecha ? { fin: o.fecha } : {}) } as const;
    const porCartera = sits.map((s) => ({ s, ps: aportaciones(s.movs!, params) }));
    const ps = porCartera[0]!.ps.map((x, i) => {
      const aportado = porCartera.reduce((t, c) => t.add(c.ps[i]!.aportado), CERO);
      const estado = aportado.gte(importe) ? 'cumple' as const : x.hasta <= fechaDatos ? 'no_cumple' as const : x.desde <= fechaDatos ? 'en_curso' as const : 'sin_datos' as const;
      const fuentes = porCartera.filter((c) => c.ps[i]!.filas.length).map((c) => excel(c.s.fichero, c.ps[i]!.filas));
      return { desde: x.desde, hasta: x.hasta, aportado, estado, fuentes };
    });
    const periodos = ps.map((x) => ({
      desde: x.desde, hasta: x.hasta, estado: x.estado,
      aportado: reg.eur(`${p}.periodo.${x.desde.slice(0, 7)}`, `Ingresado del ${fechaEs(x.desde)} al ${fechaEs(x.hasta)} para «${o.titulo}»`, x.aportado, x.fuentes.length ? x.fuentes : ev),
    }));
    const juzgados = ps.filter((x) => x.estado === 'cumple' || x.estado === 'no_cumple');
    const ultimo = juzgados.at(-1);
    const total = ps.reduce((t, x) => t.add(x.aportado), CERO);
    const cumplidos = ps.filter((x) => x.estado === 'cumple').length;
    const incumplidos = ps.filter((x) => x.estado === 'no_cumple').length;
    const estado = !juzgados.length ? 'en_curso' : incumplidos === 0 ? 'al_dia' : ultimo?.estado === 'no_cumple' ? 'por_detras' : 'al_dia';
    return {
      ...base, estado, atencion: ultimo?.estado === 'no_cumple', fechaDatos,
      cumplidos: reg.nivel(`${p}.cumplidos`, `Periodos en que se aportó lo acordado para «${o.titulo}»`, cumplidos, ev),
      incumplidos: reg.nivel(`${p}.incumplidos`, `Periodos ya cerrados sin la aportación acordada para «${o.titulo}»`, incumplidos, ev),
      total: reg.eur(`${p}.total`, `Ingresado en total desde el ${fechaEs(o.desde)} para «${o.titulo}»`, total, ev),
      periodos,
    };
  }

  // Retirada y colchón: la liquidez de hoy. Vender algo para cubrirlo sería una operación, con sus impuestos: eso se simula aparte.
  if (sits.some((s) => s.liquidez === null)) return { ...base, estado: 'sin_datos' as const, atencion: false, motivo: 'El informe del banco no separa la liquidez: no se puede vigilar.' };
  const liquidez = sits.reduce((t, s) => t.add(s.liquidez!), CERO);
  const c = cubre(liquidez, importe);
  const comun = {
    fechaDatos,
    liquidez: reg.eur(`${p}.liquidez`, `Liquidez (efectivo sin invertir) para «${o.titulo}»`, liquidez, ev),
    ...(c.cubre ? {} : { falta: reg.eur(`${p}.falta`, `Lo que falta en liquidez para «${o.titulo}»`, c.falta, [meta, ...ev], 'importe − liquidez') }),
  };
  if (o.tipo === 'colchon') return { ...base, ...comun, estado: c.cubre ? 'cumple' : 'por_debajo', atencion: !c.cubre };
  const dias = diasHasta(hoy, o.fecha!);
  const estado = dias < 0 ? 'pasada' : c.cubre ? 'cubierta' : 'no_cubierta';
  return {
    ...base, ...comun, estado, atencion: estado === 'no_cubierta' && dias <= DIAS_AVISO_RETIRADA,
    ...(dias >= 0 ? { dias: reg.dias(`${p}.dias`, `Días que quedan para «${o.titulo}»`, dias, [meta], 'desde hoy') } : {}),
  };
}

export type ObjetivoVigilado = Awaited<ReturnType<typeof vigilarObjetivo>>;

/** El estado de un compromiso de la gestora, con lo que lo prueba si ya está hecho. */
export function estadoCompromiso(c: Compromiso, hilos: Hilo[], hoy: string, reg?: Registro) {
  const dias = diasHasta(hoy, c.vence);
  const enDias = (n: number, etiqueta: string) => (reg ? reg.dias(`${c.id}.dias`, etiqueta, n, [apuntado('gestora', `«${c.texto}», antes del ${fechaEs(c.vence)}`)], 'desde hoy') : String(n));
  const comun = { id: c.id, texto: c.texto, gestora: c.gestor, vence: c.vence, apuntado: c.creado.slice(0, 10), ...(c.hilo ? { hilo: c.hilo } : {}), comprobar: c.comprobar };
  if (c.retirado) return { ...comun, estado: 'retirado' as const, cuando: c.retirado.slice(0, 10), atencion: false };
  if (c.hecho) return { ...comun, estado: 'hecho' as const, cuando: c.hecho.slice(0, 10), como: 'lo marcó la gestora', atencion: false };
  const h = c.hilo ? hilos.find((x) => x.id === c.hilo) : null;
  if (c.comprobar === 'extracto' && h?.estado === 'confirmado') {
    const m = [...h.mensajes].reverse().find((x) => x.de === 'faro' && x.evidencia);
    return { ...comun, estado: 'hecho' as const, cuando: (m?.cuando ?? h.actualizado).slice(0, 10), como: 'lo trae el extracto del banco', ...(m?.evidencia ? { extracto: m.evidencia } : {}), atencion: false };
  }
  if (dias < 0) return { ...comun, estado: 'vencido' as const, dias: enDias(-dias, `Días que lleva vencido «${c.texto}»`), atencion: true };
  return { ...comun, estado: dias <= DIAS_AVISO_COMPROMISO ? ('vence_pronto' as const) : ('pendiente' as const), dias: enDias(dias, `Días que quedan para «${c.texto}»`), atencion: dias <= DIAS_AVISO_COMPROMISO };
}

export type CompromisoVigilado = ReturnType<typeof estadoCompromiso>;

/** Todo lo que Hedge vigila de un cliente: sus objetivos y los compromisos de su gestora con él (sin las notas, que son de ella). */
export async function vigilarCliente(ctx: ContextoResuelto, reg: Registro, regCompromisos = new Registro('compromiso'), regVigias = new Registro('vigia')) {
  const mem = memoriaDe(ctx.datos);
  const hoy = hoyDe(ctx);
  const objetivos = [];
  for (const o of (await mem.objetivos(ctx.ficha.alias)).filter((x) => !ctx.cartera || !x.cartera || x.cartera === ctx.cartera.id)) objetivos.push(await vigilarObjetivo(ctx, o, reg));
  const hilos = await ctx.datos.hilos({ cliente: ctx.ficha.alias });
  const compromisos = (await mem.compromisos({ cliente: ctx.ficha.alias })).map((c) => estadoCompromiso(c, hilos, hoy, regCompromisos)).filter((c) => c.estado !== 'retirado')
    .sort((a, b) => a.vence.localeCompare(b.vence));
  return { hoy, objetivos, compromisos, vigias: await vigilarVigias(ctx, regVigias) };
}

/**
 * Lo que la gestora ve de lo apuntado de un cliente (decisión 70): solo lo que ella le prometió. Los objetivos son del
 * cliente y no salen de aquí, ni ellos ni sus cifras.
 */
export async function compromisosDelCliente(ctx: ContextoResuelto) {
  const reg = new Registro('compromiso');
  const hilos = await ctx.datos.hilos({ cliente: ctx.ficha.alias });
  const compromisos = (await memoriaDe(ctx.datos).compromisos({ cliente: ctx.ficha.alias })).map((c) => estadoCompromiso(c, hilos, hoyDe(ctx), reg)).filter((c) => c.estado !== 'retirado')
    .sort((a, b) => a.vence.localeCompare(b.vence));
  return { compromisos, cifras: reg.cifras };
}

const RECUERDA = 'Hedge solo recuerda lo que está apuntado aquí (los objetivos del cliente y los compromisos de su gestora). No guarda lo que se habla en el chat.';

export const objetivos = definir({
  nombre: 'objetivos',
  descripcion:
    'Lo que Hedge recuerda y vigila del cliente: sus objetivos (llegar a una cifra en una fecha, aportar cada mes, tener liquidez para una retirada o un colchón) comparados con su extracto, con lo que falta y si va al día; y los compromisos de su gestora con él, con su fecha y si ya están hechos. Para "¿cómo van mis objetivos?", "¿llegaré a…?", "¿he aportado lo que dije?", "¿qué recuerdas de mí?" o "¿qué me prometió mi gestora?".',
  entrada: z.object({ cartera: z.string().optional().describe('Solo los de una cartera (si no, todos)') }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  async ejecutar(_e, ctx) {
    const reg = new Registro('objetivo');
    const regC = new Registro('compromiso');
    const regV = new Registro('vigia');
    const v = await vigilarCliente(ctx, reg, regC, regV);
    const avisos = [RECUERDA];
    if (v.objetivos.length) {
      avisos.push('«Al mes» es lo que faltaría aportar si la cartera no ganara ni perdiera nada: no es una previsión. «Al día» quiere decir que no va más de 10 puntos por detrás de una línea recta entre el punto de partida y la meta.');
      avisos.push('Las metas las ha puesto quien las apuntó (origen): di quién. No digas que llegará o no llegará: di lo que falta y lo que dicen los datos.');
      if (ctx.ficha.carteras.every((k) => k.servicio !== 'asesorada')) avisos.push('No tiene asesoramiento: no le digas qué hacer para llegar (ni vender, ni cambiar de producto). Puedes calcular lo que plantee.');
    } else avisos.push('No tiene objetivos apuntados. Si quiere, puede apuntar uno diciéndolo (con su importe y su fecha) o en «Tus objetivos».');
    if (v.compromisos.length) avisos.push('Los compromisos los escribió su gestora: transmítelos tal cual, con su fecha.');
    if (comparten(v.objetivos)) avisos.push(COMPARTEN);
    return { datos: { ...v, recuerda: RECUERDA, ...(comparten(v.objetivos) ? { comparten: COMPARTEN } : {}) }, cifras: [...reg.cifras, ...regC.cifras, ...regV.cifras], avisos };
  },
});

// ——— Apuntar y olvidar ———

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'una fecha AAAA-MM-DD');

/** Varias metas sobre el mismo dinero (la misma cartera, o todas): cada una se mide con la cartera entera. */
const COMPARTEN = 'Cada meta se mide con la cartera entera, y varias metas comparten el mismo dinero: no se suman ni se reparten.';
const comparten = (os: { tipo: string; cartera?: string | null }[]) => {
  const metas = os.filter((o) => o.tipo === 'meta');
  return metas.length > 1 && (metas.some((o) => !o.cartera) || new Set(metas.map((o) => o.cartera)).size < metas.length);
};

export const ENTRADA_OBJETIVO = z.object({
  cartera: z.string().optional().describe('Id de la cartera que vigila; sin ella, todas juntas'),
  tipo: z.enum(['meta', 'aportacion', 'retirada', 'colchon']).describe('meta: llegar a un importe en una fecha; aportacion: aportar un importe cada mes, cada trimestre o una vez; retirada: sacar un importe en una fecha; colchon: tener siempre un importe en liquidez'),
  titulo: z.string().trim().min(3).max(80).describe('Para qué, con las palabras del cliente («Entrada de un piso»)'),
  importe: z.number().positive().max(100_000_000).describe('Euros, tal como los dice el cliente'),
  fecha: FECHA.optional().describe('meta y retirada: para cuándo; aportacion: hasta cuándo (obligatoria si es una vez)'),
  cada: z.enum(['mes', 'trimestre', 'una_vez']).optional().describe('Solo en aportacion'),
  desde: FECHA.optional().describe('Desde cuándo cuenta (hoy si no se indica)'),
});

/** Comprueba un objetivo nuevo (el de la herramienta y el de la consola de la gestora) y lo deja listo para guardarlo. */
export async function nuevoObjetivo(e: z.infer<typeof ENTRADA_OBJETIVO>, q: { ctx: ContextoResuelto; origen: OrigenMemoria; quien: string }): Promise<ObjetivoNuevo> {
  const hoy = hoyDe(q.ctx);
  const mal = (m: string) => new ErrorHerramienta('entrada_invalida', m);
  if (e.cartera && !q.ctx.ficha.carteras.some((k) => k.id === e.cartera)) throw new ErrorHerramienta('no_encontrada', `No hay ninguna cartera "${e.cartera}".`);
  if ((e.tipo === 'meta' || e.tipo === 'retirada') && !e.fecha) throw mal(`Un objetivo de tipo ${e.tipo} necesita su fecha: ¿para cuándo?`);
  if (e.tipo === 'aportacion' && !e.cada) throw mal('Una aportación necesita decir cada cuánto (mes, trimestre o una vez).');
  if (e.tipo === 'aportacion' && e.cada === 'una_vez' && !e.fecha) throw mal('Una aportación única necesita su fecha: ¿antes de cuándo?');
  if (e.tipo === 'colchon' && e.fecha) throw mal('Un colchón no tiene fecha: es lo que quiere tener siempre en liquidez.');
  if (e.fecha && e.fecha <= hoy) throw mal(`La fecha (${fechaEs(e.fecha)}) ya ha pasado: tiene que ser después de hoy.`);
  const desde = e.desde ?? hoy;
  if (e.fecha && desde >= e.fecha) throw mal('Tiene que empezar antes de su fecha.');
  if ((await memoriaDe(q.ctx.datos).objetivos(q.ctx.ficha.alias)).length >= MAX_OBJETIVOS) throw mal(`Ya tiene ${MAX_OBJETIVOS} objetivos apuntados: para apuntar otro, que olvide alguno.`);
  const importe = new Decimal(e.importe).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  return {
    cliente: q.ctx.ficha.alias, cartera: e.cartera ?? null, tipo: e.tipo as TipoObjetivo, titulo: e.titulo.replace(/\s+/g, ' '), importe,
    ...(e.fecha ? { fecha: e.fecha } : {}), ...(e.tipo === 'aportacion' ? { cada: e.cada } : {}), desde, origen: q.origen, quien: q.quien,
  };
}

export const apuntarObjetivo = definir({
  nombre: 'apuntar_objetivo',
  descripcion:
    'Apunta un objetivo del cliente para que Hedge lo vigile con su extracto: una meta (un importe para una fecha), una aportación (cada mes, cada trimestre o una vez), una retirada prevista (un importe en una fecha) o un colchón en liquidez. Solo cuando el cliente lo pide con claridad y con su importe (y su fecha, si la tiene); si falta algo, pregúntaselo antes. No apuntes nada más de la conversación.',
  entrada: ENTRADA_OBJETIVO,
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const o = await memoriaDe(ctx.datos).apuntarObjetivo(await nuevoObjetivo(e, { ctx, origen: 'cliente', quien: ctx.ficha.alias }));
    const reg = new Registro('objetivo');
    const v = await vigilarObjetivo(ctx, o, reg);
    return {
      datos: { apuntado: v },
      cifras: reg.cifras,
      avisos: ['Apuntado. Díselo con sus palabras y cómo va ahora. Lo verá en «Tus objetivos» y puede olvidarlo cuando quiera. Hedge no hace previsiones: dile lo que falta, no si llegará.'],
    };
  },
});

export const olvidarObjetivo = definir({
  nombre: 'olvidar_objetivo',
  descripcion: 'Olvida un objetivo del cliente (deja de vigilarlo y lo borra), cuando el cliente lo pide. Indica su id (ver objetivos).',
  entrada: z.object({ id: z.string().describe('El id del objetivo (obj-…)') }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const o = await memoriaDe(ctx.datos).olvidarObjetivo(ctx.ficha.alias, e.id);
    if (!o) throw new ErrorHerramienta('no_encontrada', `No hay ningún objetivo "${e.id}" del cliente.`);
    return { datos: { olvidado: { id: o.id, titulo: o.titulo } }, cifras: [] as Cifra[], avisos: ['Olvidado: Hedge ya no lo vigila ni lo guarda.'] };
  },
});

