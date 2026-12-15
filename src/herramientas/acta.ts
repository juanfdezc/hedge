import Decimal from 'decimal.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { type Cajon, cajonEnFichero, cajonEnMemoria, type FormaFichero } from '../almacen';
import { extraerNumeros } from '../agente/auditor';
import { fechaEs } from './cartera';
import { apuntado, Registro } from './cifras';
import { rentabilidad, resumenCartera } from './consulta';
import { estadoCompromiso, memoriaDe } from './memoria';
import { type Cifra, type ContextoResuelto, type Datos, definir, ErrorHerramienta, type Evidencia, type FichaCliente, type Servicio, soloDeLaEntidad } from './tipos';

/**
 * La reunión con acta (decisión 76).
 *
 * Al cerrar una reunión, la gestora deja un acta que su cliente ve igual que ella: la hoja con las cifras de ese día
 * (las del cliente, calculadas por el motor, cada una con su fuente), lo que se habló y lo que acordaron. Lo que promete
 * la gestora pasa a ser un compromiso vigilado (decisión 60): el acta dice sola si está hecho, pendiente o vencido.
 *
 * El acta no se cambia: lleva la huella de su contenido. Las cifras de la hoja son las de aquel día y lo dicen; una
 * cifra que la gestora escribe en lo hablado y no sale de la hoja queda marcada como «dicha en la reunión».
 */
export interface CifraActa extends Pick<Cifra, 'id' | 'etiqueta' | 'valor' | 'unidad' | 'evidencias' | 'calculo'> {}

export interface AcuerdoActa {
  texto: string;
  /** Quién lo hará. Lo de la gestora se vigila; lo del cliente queda escrito. */
  quien: 'gestora' | 'cliente';
  /** Antes de cuándo (AAAA-MM-DD). */
  para?: string;
  /** El compromiso vigilado que salió de este acuerdo. */
  compromiso?: string;
}

export interface HojaCartera {
  cartera: string;
  nombre: string;
  servicio: Servicio;
  fechaDatos: string | null;
  cifras: CifraActa[];
}

export interface ActaReunion {
  id: string;
  cliente: string;
  gestor: string;
  /** El día de la reunión. */
  fecha: string;
  hoja: HojaCartera[];
  /** Lo que se habló, como lo escribió la gestora. */
  resumen: string;
  /** Importes y porcentajes de lo hablado que no salen de la hoja: se dijeron, no se comprobaron. */
  sinComprobar: string[];
  acuerdos: AcuerdoActa[];
  creado: string;
  /** La huella del contenido: el acta no se cambia después. */
  huella: string;
  /** Cuándo la abrió el cliente por primera vez. */
  vista?: string;
}

export interface Actas {
  guardar(a: Omit<ActaReunion, 'id' | 'creado' | 'huella'> & { creado?: string }): Promise<ActaReunion>;
  /** Las de un cliente, de la más nueva a la más vieja. */
  de(cliente: string): Promise<ActaReunion[]>;
  una(id: string): Promise<ActaReunion | null>;
  /** El cliente la ha abierto. */
  marcarVista(cliente: string, id: string): Promise<void>;
}

const canonico = (x: unknown): string => {
  if (x === null || typeof x !== 'object') return JSON.stringify(x ?? null);
  if (Array.isArray(x)) return `[${x.map(canonico).join(',')}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`).join(',')}}`;
};
/** La huella de un acta: todo menos cuándo la abrió el cliente, que llega después. */
export function huellaActa(a: Omit<ActaReunion, 'huella'>): string {
  const { vista: _, ...resto } = a as ActaReunion;
  const { huella: __, ...contenido } = resto as ActaReunion;
  return createHash('sha256').update(canonico(contenido)).digest('hex');
}
export const actaEntera = (a: ActaReunion) => huellaActa(a) === a.huella;

const FORMA_ACTAS: FormaFichero<ActaReunion> = { leer: (j) => (j as { actas: ActaReunion[] }).actas, escribir: (actas) => ({ version: 1, actas }), clave: (a) => a.id };

/**
 * Las actas, con sus reglas una sola vez, sobre un cajón (src/almacen): en el proceso, en un fichero o en Postgres.
 * El número de cada acta lo da el cajón: quien la guarda no ve las de otros clientes para contarlas.
 */
export class ActasEnCajon implements Actas {
  constructor(private readonly cajon: Cajon<ActaReunion>, private readonly ahora: () => Date = () => new Date()) {}

  guardar(a: Omit<ActaReunion, 'id' | 'creado' | 'huella'> & { creado?: string }) {
    return this.cajon.crear('acta-', (id) => {
      const base = { ...a, id, creado: a.creado ?? this.ahora().toISOString() };
      return { ...base, huella: huellaActa(base) };
    });
  }

  async de(cliente: string) {
    return (await this.cajon.todos({ cliente })).sort((x, y) => y.creado.localeCompare(x.creado));
  }

  una(id: string) {
    return this.cajon.leer(id);
  }

  /** Si aún no hay ninguna (para sembrar las de la demo una sola vez). */
  async vacias() {
    return (await this.cajon.todos()).length === 0;
  }

  async marcarVista(cliente: string, id: string) {
    await this.cajon.cambiar(id, (a) => (a && a.cliente === cliente && !a.vista ? { ...a, vista: this.ahora().toISOString() } : a));
  }
}

/** Las actas de una instalación: en el proceso y, con una ruta, en un fichero (fuera de git). */
export class ActasLocal extends ActasEnCajon {
  constructor(ruta: string | null = null, ahora: () => Date = () => new Date()) {
    super(ruta ? cajonEnFichero(ruta, FORMA_ACTAS) : cajonEnMemoria(), ahora);
  }
}

export function actasDe(datos: Datos): Actas {
  if (!datos.actas) throw new ErrorHerramienta('error', 'Las actas de las reuniones no están disponibles en esta instalación.');
  return datos.actas;
}

// Lo que lleva la hoja de cada cartera, en este orden. Son cifras que el cliente ve en su propio chat.
const DE_RESUMEN = ['valor', 'aportado', 'resultado', 'efectivo'];
const DE_RENTABILIDAD = ['tir_periodo', 'twr_periodo', 'momento'];

/**
 * La hoja común: las cifras de cada cartera ese día, con las mismas herramientas que usa el cliente. Nada de lo que es
 * solo de la gestora (sus notas, los temas que prepara) ni de lo que es solo del cliente (sus objetivos, sus vigías).
 */
export async function armarHoja(datos: Datos, ficha: FichaCliente, hoy?: string): Promise<HojaCartera[]> {
  const hoja: HojaCartera[] = [];
  for (const cartera of ficha.carteras) {
    const ctx: ContextoResuelto = { datos, cliente: ficha.alias, ficha, cartera, ...(hoy ? { hoy } : {}) };
    const r = await resumenCartera.ejecutar({ cartera: cartera.id }, ctx);
    const cifras: CifraActa[] = [];
    const tomar = (c: Cifra | undefined, id = c?.id) => {
      if (c) cifras.push({ id: id!, etiqueta: c.etiqueta, valor: c.valor, unidad: c.unidad, evidencias: c.evidencias, ...(c.calculo ? { calculo: c.calculo } : {}) });
    };
    for (const k of DE_RESUMEN) tomar(r.cifras.find((c) => c.id === `resumen.${cartera.id}.${k}`));
    // El reparto: solo las clases en las que tiene algo.
    for (const c of r.cifras.filter((x) => x.id.startsWith(`resumen.${cartera.id}.peso.`))) if (!new Decimal(c.valor).isZero()) tomar(c);
    if (cartera.conMovimientos) {
      const rent = await rentabilidad.ejecutar({ cartera: cartera.id }, ctx).catch(() => null);
      // La rentabilidad no lleva la cartera en su id: aquí sí, para que dos carteras no se pisen.
      for (const k of DE_RENTABILIDAD) tomar(rent?.cifras.find((c) => c.id === `rentabilidad.${k}`), `rentabilidad.${cartera.id}.${k}`);
    }
    const info = (r.datos.carteras as { id: string; fechaDatos?: string }[] | undefined)?.find((x) => x.id === cartera.id);
    hoja.push({ cartera: cartera.id, nombre: cartera.nombre, servicio: cartera.servicio, fechaDatos: info?.fechaDatos ?? null, cifras });
  }
  return hoja;
}

/** Redondeo a `d` decimales; con `d` negativo, a decenas, centenas o miles («55 mil euros» redondea a miles). */
const redondear = (v: Decimal, d: number) => {
  if (d >= 0) return v.toDecimalPlaces(d, Decimal.ROUND_HALF_UP);
  const paso = new Decimal(10).pow(-d);
  return v.div(paso).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).mul(paso);
};

/**
 * El texto como lo lee el auditor, con lo que separa una cifra puesto en su sitio: «54 760 €» (espacio, también duro, de
 * miles) se lee «54.760 €» y «EUR54.760,00», «EUR 54.760,00». `desde[i]` dice de qué carácter del original sale cada uno,
 * para marcar en el acta el trozo de verdad.
 */
function paraLeer(texto: string): { t: string; desde: number[] } {
  let t = '';
  const desde: number[] = [];
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!;
    const miles = /[ \u00a0\u202f]/.test(c) && /\d/.test(texto[i - 1] ?? '') && /^\d{3}(?!\d)/.test(texto.slice(i + 1, i + 5));
    t += miles ? '.' : c;
    desde.push(i);
    if (/\d/.test(texto[i + 1] ?? '') && (c === '€' || (c === 'R' && texto.slice(i - 2, i + 1) === 'EUR'))) {
      t += ' ';
      desde.push(i);
    }
  }
  return { t, desde };
}

/**
 * Las cifras de un texto que no salen de la hoja: las lee el mismo lector que el auditor (`extraerNumeros`), que entiende
 * «54760 €», «54 760 €», «55 mil euros», «55k €», «EUR54.760,00» o una cantidad con letras. Antes solo se reconocían las
 * escritas como «54.760,00 €», y por MCP un acta podía llevar «55 mil euros» sin marcar (lo encontró `pnpm ataque`).
 * Vale si alguna cifra de la hoja, de su unidad, redondeada a los decimales escritos, da lo mismo.
 */
export function cifrasSinComprobar(texto: string, hoja: HojaCartera[]): string[] {
  const cifras = hoja.flatMap((h) => h.cifras);
  const fuera: string[] = [];
  const { t, desde } = paraLeer(texto);
  for (const n of extraerNumeros(t)) {
    if (n.unidad !== 'EUR' && n.unidad !== '%' && n.unidad !== 'pp') continue;
    const valida = cifras.some((c) => (n.unidad === 'EUR' ? c.unidad === 'EUR' : c.unidad === '%' || c.unidad === 'pp')
      && redondear(new Decimal(c.valor).abs(), n.decimales).eq(n.valor.abs()));
    const limpio = (n.posicion !== undefined ? texto.slice(desde[n.posicion], desde[n.posicion + n.texto.length - 1]! + 1) : n.texto).trim();
    if (!valida && !fuera.includes(limpio)) fuera.push(limpio);
  }
  return fuera;
}

/** Las actas de la demo: lo hablado y lo acordado vienen escritos; la hoja de cifras se calcula con el motor al cargar. */
export interface ActaDemo { cliente: string; gestor: string; fecha: string; creado: string; resumen: string; acuerdos: AcuerdoActa[] }
export async function sembrarActas(datos: Datos, demo: ActaDemo[]) {
  for (const a of demo) {
    const entera = await datos.cliente(a.cliente);
    if (!entera) continue;
    const ficha = soloDeLaEntidad(entera);
    const hoja = await armarHoja(datos, ficha, a.fecha);
    await actasDe(datos).guardar({ cliente: a.cliente, gestor: a.gestor, fecha: a.fecha, creado: a.creado, hoja, resumen: a.resumen, sinComprobar: cifrasSinComprobar(a.resumen, hoja), acuerdos: a.acuerdos });
  }
}

export const MAX_ACUERDOS = 8;
export const acuerdoEntrada = z.object({
  texto: z.string().trim().min(3).max(300).describe('Lo acordado, como lo leerá el cliente'),
  quien: z.enum(['gestora', 'cliente']).describe('Quién lo hará'),
  para: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Antes de qué día (AAAA-MM-DD). Lo de la gestora lo necesita para vigilarlo'),
});

const SECRETO = /\b(contrase[nñ]a|password|pin|cvv)\b|\bES\d{2}[\s\d]{20,}/i;

/** Cierra la reunión: guarda el acta y apunta como compromisos vigilados lo que promete la gestora. */
export async function cerrarActa(datos: Datos, a: { gestor: string; ficha: FichaCliente; hoy: string; resumen: string; acuerdos: z.infer<typeof acuerdoEntrada>[] }): Promise<ActaReunion> {
  if (SECRETO.test(a.resumen) || a.acuerdos.some((x) => SECRETO.test(x.texto))) throw new ErrorHerramienta('entrada_invalida', 'El acta parece llevar una contraseña o un número de cuenta: no se guarda.');
  const sinFecha = a.acuerdos.find((x) => x.quien === 'gestora' && !x.para);
  if (sinFecha) throw new ErrorHerramienta('entrada_invalida', `«${sinFecha.texto}» es un compromiso tuyo y necesita una fecha: sin ella no se puede vigilar.`);
  const pasada = a.acuerdos.find((x) => x.para && x.para < a.hoy);
  if (pasada) throw new ErrorHerramienta('entrada_invalida', `La fecha de «${pasada.texto}» ya ha pasado.`);
  const hoja = await armarHoja(datos, a.ficha, a.hoy);
  const mem = memoriaDe(datos);
  const acuerdos: AcuerdoActa[] = [];
  for (const x of a.acuerdos) {
    // Lo de la gestora se vigila desde hoy: lo marca ella como hecho (no hay propuesta de la que salga un extracto).
    const c = x.quien === 'gestora' ? await mem.apuntarCompromiso({ cliente: a.ficha.alias, gestor: a.gestor, texto: x.texto, vence: x.para!, comprobar: 'manual' }) : null;
    acuerdos.push({ texto: x.texto, quien: x.quien, ...(x.para ? { para: x.para } : {}), ...(c ? { compromiso: c.id } : {}) });
  }
  return actasDe(datos).guardar({ cliente: a.ficha.alias, gestor: a.gestor, fecha: a.hoy, hoja, resumen: a.resumen, sinComprobar: cifrasSinComprobar(a.resumen, hoja), acuerdos });
}

/** El acta como la ven los dos: la hoja con sus cifras apuntadas y cada acuerdo con su estado de hoy. */
export async function verActa(datos: Datos, acta: ActaReunion, hoy: string, reg = new Registro(`acta.${acta.id}`)) {
  const delActa: Evidencia = apuntado('gestora', `Acta de la reunión del ${fechaEs(acta.fecha)}: la cifra de aquel día`);
  const hoja = acta.hoja.map((h) => ({
    cartera: h.cartera, nombre: h.nombre, servicio: h.servicio, fechaDatos: h.fechaDatos,
    cifras: h.cifras.map((c) => ({ etiqueta: c.etiqueta, unidad: c.unidad, valor: reg.guardada(c.id, c, [delActa, ...c.evidencias]) })),
  }));
  // Lo que se dijo y no sale de la hoja también queda apuntado, con su origen de verdad: lo dijo la gestora en la reunión.
  const dicho: Evidencia = apuntado('gestora', `Se dijo en la reunión del ${fechaEs(acta.fecha)}: no sale de tus datos`);
  const sueltas = [...new Set([...acta.sinComprobar, ...acta.acuerdos.flatMap((x) => cifrasSinComprobar(x.texto, acta.hoja))])];
  for (const [i, t] of sueltas.entries()) {
    // Leída como la lee el auditor («55 mil euros» vale 55000), para que la cifra apuntada sea la que se lee.
    const n = extraerNumeros(paraLeer(t).t).find((x) => x.unidad !== null);
    const enPct = n ? n.unidad !== 'EUR' : /%|por ciento/i.test(t);
    const v = n ? n.valor.abs() : new Decimal(0);
    const decimales = enPct ? Math.max(1, n?.decimales ?? 1) : 2;
    reg.guardada(`dicho.${i + 1}`, { etiqueta: 'Dicho en la reunión (no comprobado con los datos)', valor: v.toFixed(decimales), unidad: enPct ? '%' : 'EUR' }, [dicho]);
  }
  const hilos = await datos.hilos({ cliente: acta.cliente });
  const compromisos = datos.memoria ? await datos.memoria.compromisos({ cliente: acta.cliente }) : [];
  const acuerdos = acta.acuerdos.map((x) => {
    const c = x.compromiso ? compromisos.find((k) => k.id === x.compromiso) : null;
    const e = c ? estadoCompromiso(c, hilos, hoy, reg) : null;
    return {
      texto: x.texto, quien: x.quien, ...(x.para ? { para: x.para } : {}),
      // Lo del cliente no se vigila: queda escrito, sin estado.
      estado: e ? e.estado : ('escrito' as const), ...(e && 'dias' in e ? { dias: e.dias } : {}), ...(e && 'como' in e ? { como: e.como, cuando: e.cuando } : {}),
    };
  });
  return {
    id: acta.id, fecha: acta.fecha, hoja, resumen: acta.resumen, sinComprobar: acta.sinComprobar, acuerdos,
    entera: actaEntera(acta), huella: acta.huella, enlace: `/acta/${acta.id}`,
    pendientes: acuerdos.filter((x) => x.estado === 'pendiente' || x.estado === 'vence_pronto' || x.estado === 'vencido').length,
  };
}

const hoyDe = (ctx: { hoy?: string }) => ctx.hoy ?? new Date().toISOString().slice(0, 10);

export const actaReunion = definir({
  nombre: 'acta_reunion',
  descripcion:
    'El acta de la última reunión del cliente con su gestora (o la que indique): la hoja con sus cifras de aquel día, cada una con su fuente, lo que se habló y lo que acordaron, con el estado de hoy de cada compromiso de la gestora (hecho, pendiente o vencido). Es la misma hoja que ve la gestora. Úsala para «¿qué quedamos en la reunión?», «¿qué me prometió mi gestora?» o «enséñame el acta». Las cifras de la hoja son las del día de la reunión, no las de hoy: dilo. No cambia nada.',
  entrada: z.object({ acta: z.string().optional().describe('El id de un acta (si no, la última)') }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  soloBancaPrivada: true,
  async ejecutar(e, ctx) {
    const todas = await actasDe(ctx.datos).de(ctx.ficha.alias);
    // El acta de otro cliente responde igual que una que no existe.
    const acta = e.acta ? todas.find((a) => a.id === e.acta) : todas[0];
    if (e.acta && !acta) throw new ErrorHerramienta('no_encontrada', `No tienes ningún acta «${e.acta}».`);
    if (!acta) return { datos: { acta: null, actas: 0 }, cifras: [], avisos: ['Aún no hay ningún acta: su gestora la deja al cerrar una reunión.'] };
    const reg = new Registro(`acta.${acta.id}`);
    const vista = await verActa(ctx.datos, acta, hoyDe(ctx), reg);
    return {
      datos: { acta: vista, actas: todas.length, anteriores: todas.slice(1, 6).map((a) => ({ id: a.id, fecha: a.fecha })) },
      cifras: reg.cifras,
      avisos: [
        `Las cifras de la hoja son las del día de la reunión (${fechaEs(acta.fecha)}), no las de hoy.`,
        ...(acta.sinComprobar.length ? [`En lo hablado hay cifras que se dijeron en la reunión y no salen de sus datos (${acta.sinComprobar.join(', ')}): no las des por comprobadas.`] : []),
      ],
    };
  },
});
