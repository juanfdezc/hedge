import { type Cajon, cajonEnMemoria } from '../almacen';
import { PRECIOS, type PrecioModelo, type Uso } from '../agente/modelos';

/**
 * Los topes de gasto (docs/plataforma.md §11): que la clave de quien despliega Hedge no se pueda vaciar. Se cuenta lo que
 * cuesta (cada pregunta que llega a un modelo, cada audio, cada fichero subido) en dos ventanas: la de quien pide (hoy, su
 * sesión; con espacios, su espacio) y la del día entre todos. Y además se cuenta dinero: lo gastado en el día con la tabla
 * de precios, contra un presupuesto diario.
 *
 * Lo que no gasta no se cuenta: los botones y las respuestas fijas siguen funcionando con el tope alcanzado.
 */
export const RECURSOS = ['modelo', 'enrutador', 'escritor', 'mapeo', 'voz', 'subida', 'espacio'] as const;
/**
 * - `modelo`: una pregunta que contesta el modelo grande.
 * - `enrutador`: una pregunta que mira el modelo pequeño para elegir una respuesta fija.
 * - `escritor`: una respuesta que un modelo reescribe como fija.
 * - `mapeo`: un fichero que un modelo ayuda a leer (el formato de un banco, las empresas de una ficha).
 * - `voz`: un audio que se pasa a texto.
 * - `subida`: un fichero subido (leerlo cuesta CPU, no dinero).
 * - `espacio`: un espacio de visitante abierto (una copia de la plantilla en la base).
 */
export type Recurso = (typeof RECURSOS)[number];

/** Los que gastan de la clave de Claude: con el presupuesto del día agotado, no se piden. */
const CON_PRESUPUESTO: ReadonlySet<Recurso> = new Set(['modelo', 'enrutador', 'escritor', 'mapeo']);

export interface Limites {
  /** Por quien pide y día. `Infinity`, sin tope. */
  porSesion: Record<Recurso, number>;
  /** Entre todos, por día. */
  porDia: Record<Recurso, number>;
  /** El presupuesto del día en dólares, entre todos. */
  usdDia: number;
}

/** Los topes si nadie dice otros: holgados para una persona que prueba la demo, cortos para un bucle que la vacía. */
export const LIMITES: Limites = {
  porSesion: { modelo: 25, enrutador: 60, escritor: 10, mapeo: 3, voz: 40, subida: 20, espacio: 5 },
  porDia: { modelo: 300, enrutador: 800, escritor: 60, mapeo: 30, voz: 300, subida: 300, espacio: 1000 },
  usdDia: 15,
};

/** Sin topes: los tests, los evals y la línea de comandos, donde quien gasta es quien lo lanza. */
export const SIN_LIMITES: Limites = {
  porSesion: Object.fromEntries(RECURSOS.map((r) => [r, Infinity])) as Record<Recurso, number>,
  porDia: Object.fromEntries(RECURSOS.map((r) => [r, Infinity])) as Record<Recurso, number>,
  usdDia: Infinity,
};

/**
 * Los topes, por variable de entorno: `FARO_TOPE_<RECURSO>_SESION` y `FARO_TOPE_<RECURSO>_DIA` (un entero, o `sin` para no
 * poner tope) y `FARO_TOPE_USD_DIA` (dólares, con decimales). Lo que no se dice queda en su valor por defecto. Un valor que
 * no se entiende es un error claro al arrancar: un tope mal escrito no puede acabar siendo «sin tope».
 */
export function limitesDeEntorno(env: Record<string, string | undefined> = process.env, base: Limites = LIMITES): Limites {
  const leer = (nombre: string, defecto: number, entero: boolean): number => {
    const v = env[nombre]?.trim();
    if (!v) return defecto;
    if (v.toLowerCase() === 'sin') return Infinity;
    const n = Number(v.replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || (entero && !Number.isInteger(n))) {
      throw new Error(`${nombre} tiene que ser ${entero ? 'un número entero' : 'una cantidad en dólares'} (o «sin» para no poner tope). Es «${v}».`);
    }
    return n;
  };
  const ventana = (sufijo: 'SESION' | 'DIA', defecto: Record<Recurso, number>) =>
    Object.fromEntries(RECURSOS.map((r) => [r, leer(`FARO_TOPE_${r.toUpperCase()}_${sufijo}`, defecto[r], true)])) as Record<Recurso, number>;
  return { porSesion: ventana('SESION', base.porSesion), porDia: ventana('DIA', base.porDia), usdDia: leer('FARO_TOPE_USD_DIA', base.usdDia, false) };
}

/** Si se puede o no; si no, qué ventana se ha llenado. */
export type Permiso = { ok: true } | { ok: false; recurso: Recurso; ventana: 'sesion' | 'dia' | 'presupuesto' };

/** Lo que se le dice a quien pregunta cuando el modelo ya no puede contestar más. Sin cifras: no hay nada que auditar. */
export function mensajeTope(p: Extract<Permiso, { ok: false }>): string {
  const sigue = 'Lo demás sigue funcionando: los botones y las preguntas que Hedge reconoce no gastan.';
  if (p.recurso === 'voz') return p.ventana === 'sesion' ? 'Has dictado mucho hoy. Escríbelo, o usa el dictado de tu navegador.' : 'Hoy ya no se pueden dictar más preguntas en esta demo. Escríbelo.';
  if (p.recurso === 'espacio') return p.ventana === 'sesion' ? 'Ya has abierto varios espacios de prueba hoy. Sigue con el que tienes, o vuelve mañana para empezar de cero.' : 'Hoy ya no se pueden abrir más espacios de prueba. Mañana vuelve a estar abierto.';
  if (p.recurso === 'subida') return p.ventana === 'sesion' ? 'Has subido muchos documentos hoy. Mañana puedes subir más.' : 'Hoy ya no se pueden subir más documentos en esta demo. Mañana vuelve a estar abierto.';
  if (p.ventana === 'sesion') return `En esta demo, las preguntas abiertas (las que contesta el modelo) tienen un tope por visita y por día, y ya lo has alcanzado. ${sigue} Mañana puedes volver a preguntar lo que quieras.`;
  return `Hoy esta demo ya ha contestado todas las preguntas abiertas que puede: hay un tope diario entre todos los visitantes. ${sigue} Mañana vuelve a estar abierta.`;
}

interface Cuenta {
  n: number;
}

/** El consumo del día, para enseñarlo. */
export interface ConsumoDelDia {
  dia: string;
  recursos: { recurso: Recurso; hoy: number; tope: number | null }[];
  usd: number;
  usdTope: number | null;
}

/** El precio más caro conocido de cada tipo de token: lo que se cobra a un modelo cuyo precio no está en la tabla. */
const MAS_CARO: PrecioModelo = Object.values(PRECIOS).reduce((m, p) => ({
  entrada: Math.max(m.entrada, p.entrada), salida: Math.max(m.salida, p.salida), cacheLeida: Math.max(m.cacheLeida, p.cacheLeida), cacheEscrita: Math.max(m.cacheEscrita, p.cacheEscrita),
}));

/** Lo que cuentan esos tokens para el presupuesto, en dólares. Un modelo sin precio conocido cuenta como el más caro. */
export function costeParaTope(uso: Partial<Uso>, modelo: string): number {
  const p = PRECIOS[modelo] ?? MAS_CARO;
  return ((uso.entrada ?? 0) * p.entrada + (uso.salida ?? 0) * p.salida + (uso.cacheLeida ?? 0) * p.cacheLeida + (uso.cacheEscrita ?? 0) * p.cacheEscrita) / 1e6;
}

/** Lo que se apunta por una llamada de la que no se conocen los tokens (el escritor, el mapeo), en dólares: por lo alto. */
export const COSTE_ESTIMADO: Partial<Record<Recurso, number>> = { escritor: 0.05, mapeo: 0.1 };

/**
 * El contador. Debajo, un cajón: cada cuenta (un recurso, un día, una ventana) es un documento, y sumar y comprobar es un
 * solo `cambiar`, que es atómico. Con Postgres, vale con las instancias que haya.
 */
export class Topes {
  constructor(
    private readonly cajon: Cajon<Cuenta> = cajonEnMemoria<Cuenta>([], { max: 20_000 }),
    readonly limites: Limites = LIMITES,
    private readonly ahora: () => Date = () => new Date(),
  ) {}

  private dia(): string {
    return this.ahora().toISOString().slice(0, 10);
  }

  /** Suma uno si no pasa del tope. Devuelve si cabía. */
  private async sumarSiCabe(clave: string, tope: number): Promise<boolean> {
    let cabe = false;
    await this.cajon.cambiar(clave, (c) => {
      const n = c?.n ?? 0;
      cabe = n < tope;
      return cabe ? { n: n + 1 } : c;
    });
    return cabe;
  }

  /**
   * Pide una unidad de un recurso para quien pregunta. Si cabe en su ventana y en la del día (y queda presupuesto), la
   * apunta y dice que sí. Si no, no apunta nada y dice qué ventana se ha llenado.
   */
  async pedir(recurso: Recurso, quien: string): Promise<Permiso> {
    const dia = this.dia();
    if (CON_PRESUPUESTO.has(recurso) && Number.isFinite(this.limites.usdDia)) {
      const micro = (await this.cajon.leer(`${dia}|usd`))?.n ?? 0;
      if (micro >= this.limites.usdDia * 1e6) return { ok: false, recurso, ventana: 'presupuesto' };
    }
    const suya = `${dia}|${recurso}|de|${quien}`;
    if (!(await this.sumarSiCabe(suya, this.limites.porSesion[recurso]))) return { ok: false, recurso, ventana: 'sesion' };
    if (!(await this.sumarSiCabe(`${dia}|${recurso}`, this.limites.porDia[recurso]))) {
      // No cabía en el día: se le devuelve la suya, que ya se había apuntado.
      await this.cajon.cambiar(suya, (c) => (c && c.n > 0 ? { n: c.n - 1 } : c));
      return { ok: false, recurso, ventana: 'dia' };
    }
    return { ok: true };
  }

  /** Apunta dinero gastado hoy (dólares). Se guarda en millonésimas, entero: sumar no pierde céntimos. */
  async gastar(usd: number): Promise<void> {
    if (!Number.isFinite(usd) || usd <= 0) return;
    const micro = Math.ceil(usd * 1e6);
    if (!(micro > 0)) return;
    await this.cajon.cambiar(`${this.dia()}|usd`, (c) => ({ n: (c?.n ?? 0) + micro }));
  }

  /** Apunta lo que han costado unos tokens con un modelo. */
  async gastarUso(uso: Partial<Uso>, modelo: string): Promise<void> {
    await this.gastar(costeParaTope(uso, modelo));
  }

  /** Lo consumido hoy entre todos, con sus topes. */
  async hoy(): Promise<ConsumoDelDia> {
    const dia = this.dia();
    const tope = (n: number) => (Number.isFinite(n) ? n : null);
    const recursos = await Promise.all(RECURSOS.map(async (recurso) => ({ recurso, hoy: (await this.cajon.leer(`${dia}|${recurso}`))?.n ?? 0, tope: tope(this.limites.porDia[recurso]) })));
    return { dia, recursos, usd: ((await this.cajon.leer(`${dia}|usd`))?.n ?? 0) / 1e6, usdTope: tope(this.limites.usdDia) };
  }

  /** Lo que lleva hoy quien pregunta, de un recurso. */
  async lleva(recurso: Recurso, quien: string): Promise<number> {
    return (await this.cajon.leer(`${this.dia()}|${recurso}|de|${quien}`))?.n ?? 0;
  }
}
