import { type Cajon, cajonEnFichero, cajonEnMemoria, type FormaFichero } from '../almacen';

/**
 * Qué empresa es cada nombre (decisión 68). Un mismo valor se escribe de muchas formas: «Acc BBVA», «BBVA SA», «Banco Bilbao
 * Vizcaya Argentaria SA». Hedge lo reconoce, en este orden:
 *
 * 1. Por el **ISIN**, si el documento lo da (un extracto lo da siempre).
 * 2. Por la **tabla de empresas** (`datos/ref/empresas.json`): el Ibex 35, el Euro Stoxx 50 y las mayores del mundo, con
 *    su nombre, sus alias revisados a mano y el nombre oficial de OpenFIGI. `pnpm empresas` la comprueba.
 * 3. Por lo **aprendido**: lo que una fuente externa (OpenFIGI) o el modelo propusieron, comprobado y guardado
 *    (`EmpresasAprendidas`). Lo dudoso no vale hasta que la gestora lo aprueba.
 * 4. Si no, por el **nombre** limpio (sin «S.A.», «plc», «Acc»…), y se dice que es por el nombre.
 *
 * Las herramientas solo leen la tabla y lo aprendido: nunca llaman a un modelo ni a la red, así una respuesta se repite igual.
 */

export interface EmpresaConocida {
  /** Identificador estable (el nombre en minúsculas, sin tildes ni signos). */
  id: string;
  nombre: string;
  alias: string[];
  isins: string[];
  tickers: { ticker: string; mercado: string }[];
  /** FIGI compuesto (OpenFIGI): el mismo para todas las bolsas de un país. */
  figis: string[];
  /** El nombre en OpenFIGI (en mayúsculas y cortado a 28 caracteres). */
  oficial?: string;
  pais?: string;
  sector?: string;
  /** De qué lista sale y su enlace. */
  fuente: { texto: string; url: string };
}

export interface CatalogoEmpresas {
  descripcion: string;
  generado: string;
  empresas: EmpresaConocida[];
}

export type ViaEmpresa = 'isin' | 'tabla' | 'aprendida' | 'nombre';

export interface Reconocida {
  /** La empresa, o null si solo hay el nombre. */
  empresa: EmpresaConocida | null;
  /** La clave con que se compara: el id de la empresa, o el nombre limpio. */
  clave: string;
  via: ViaEmpresa;
  /** En palabras, para la evidencia: «por su ISIN», «por la tabla de empresas (Ibex 35)»… */
  como: string;
}

// ---- Nombres --------------------------------------------------------------------------------------------------

const sinTildes = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');
/** Palabras que no distinguen una empresa: la forma jurídica, la clase de la acción, «Acc» de los informes del banco… */
const RUIDO_NOMBRE = new Set(['sa', 's', 'a', 'b', 'c', 'inc', 'corp', 'corporation', 'plc', 'ag', 'nv', 'se', 'ltd', 'limited', 'co', 'class', 'cl', 'adr', 'acc', 'the', 'group', 'holding', 'holdings', 'spa', 'asa', 'ab', 'oyj', 'reg', 'ord', 'shs', 'de', 'y', 'and', 'cia', 'socimi', 'sme', 'kgaa', 'npv', 'bearer', 'registered']);
/** El nombre limpio de una empresa: minúsculas, sin tildes, signos ni palabras de ruido. */
export const claveEmpresa = (s: string) => sinTildes(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !RUIDO_NOMBRE.has(w)).join(' ');
/** Dos nombres limpios son la misma empresa si coinciden o uno empieza por el otro (palabra entera). Solo sin tabla. */
export const mismaEmpresa = (a: string, b: string) => !!a && !!b && (a === b || (a.length >= 4 && b.startsWith(`${a} `)) || (b.length >= 4 && a.startsWith(`${b} `)));
export const idEmpresa = (nombre: string) => claveEmpresa(nombre).replace(/\s+/g, '_');

// ---- Lo aprendido ---------------------------------------------------------------------------------------------

/**
 * `verificada`: la confirmó una fuente externa (OpenFIGI devolvió esa empresa para ese nombre o ese ticker): vale ya.
 * `propuesta`: la propuso el modelo y nada la confirma: no vale hasta que la gestora la aprueba (en Fuentes).
 */
export type EstadoEmpresa = 'verificada' | 'propuesta' | 'aprobada' | 'descartada';

export interface EmpresaAprendida {
  /** El nombre tal cual lo escribe el documento. */
  nombre: string;
  clave: string;
  /** La empresa de la tabla, si es una de ellas. */
  empresa?: string;
  /** Una empresa que no está en la tabla, con lo que dijo la fuente externa. */
  nueva?: { nombre: string; ticker: string; mercado: string; figi?: string; oficial?: string };
  estado: EstadoEmpresa;
  /** Quién la propuso y quién la comprobó: «OpenFIGI», «claude-haiku-5-5, comprobado con OpenFIGI»… */
  propuso: string;
  porque: string;
  primera: string;
  decidida?: string;
}

const USABLE: EstadoEmpresa[] = ['verificada', 'aprobada'];

const FORMA: FormaFichero<EmpresaAprendida> = {
  leer: (j) => (j as { empresas: EmpresaAprendida[] }).empresas,
  escribir: (empresas) => ({ version: 1, empresas }),
  clave: (e) => e.clave,
};

/** Lo aprendido, sobre un cajón (src/almacen): una ruta, null (solo en memoria: tests y evals) o el cajón donde guardarlo. */
export class EmpresasAprendidas {
  private readonly cajon: Cajon<EmpresaAprendida>;

  constructor(donde: string | null | Cajon<EmpresaAprendida> = null) {
    this.cajon = donde === null ? cajonEnMemoria() : typeof donde === 'string' ? cajonEnFichero(donde, FORMA) : donde;
  }

  async todas(): Promise<EmpresaAprendida[]> {
    return (await this.cajon.todos()).sort((a, b) => a.nombre.localeCompare(b.nombre));
  }

  buscar(nombre: string): Promise<EmpresaAprendida | null> {
    return this.cajon.leer(claveEmpresa(nombre));
  }

  /** Lo que vale sin preguntar a nadie. */
  async usable(nombre: string): Promise<EmpresaAprendida | null> {
    const a = await this.buscar(nombre);
    return a && USABLE.includes(a.estado) ? a : null;
  }

  /** Todo lo que vale sin preguntar a nadie: con esto se arma un reconocedor (`ReconocedorEmpresas.con`). */
  async usables(): Promise<EmpresaAprendida[]> {
    return (await this.todas()).filter((a) => USABLE.includes(a.estado));
  }

  /** Apunta lo propuesto. Lo ya decidido por la gestora no se pisa. */
  async apuntar(a: Omit<EmpresaAprendida, 'clave' | 'primera'>, ahora = new Date().toISOString()): Promise<EmpresaAprendida> {
    const clave = claveEmpresa(a.nombre);
    return (await this.cajon.cambiar(clave, (ya) => (ya && (ya.estado === 'aprobada' || ya.estado === 'descartada') ? ya : { ...a, clave, primera: ya?.primera ?? ahora })))!;
  }

  decidir(clave: string, estado: 'aprobada' | 'descartada', ahora = new Date().toISOString()): Promise<EmpresaAprendida | null> {
    return this.cajon.cambiar(clave, (a) => (a ? { ...a, estado, decidida: ahora } : null));
  }
}

// ---- El reconocedor -------------------------------------------------------------------------------------------

/** Las claves de una empresa de la tabla: su nombre, sus alias y su nombre oficial. */
export function clavesDe(e: EmpresaConocida): string[] {
  return [...new Set([e.nombre, ...e.alias, ...(e.oficial ? [e.oficial] : [])].map(claveEmpresa).filter(Boolean))];
}

/** OpenFIGI corta los nombres a 28 caracteres: «BANCO BILBAO VIZCAYA ARGENTA». */
const OFICIAL_CORTADO = 28;

export class ReconocedorEmpresas {
  private porIsin = new Map<string, EmpresaConocida>();
  private porClave = new Map<string, EmpresaConocida>();
  private cortados: { prefijo: string; empresa: EmpresaConocida }[] = [];
  private porId = new Map<string, EmpresaConocida>();
  /** Claves que la tabla da a dos empresas distintas: no se usan. */
  readonly ambiguas: string[] = [];

  /** Lo aprendido que vale (verificado o aprobado), por su clave: una foto de cuando se armó el reconocedor. */
  private aprendidas = new Map<string, EmpresaAprendida>();

  /** El reconocedor con lo aprendido hasta ahora. Lo que se aprenda después pide armar otro. */
  static async con(catalogo: CatalogoEmpresas | null, aprendidas: EmpresasAprendidas | null = null): Promise<ReconocedorEmpresas> {
    return new ReconocedorEmpresas(catalogo, (await aprendidas?.usables()) ?? []);
  }

  constructor(private readonly catalogo: CatalogoEmpresas | null, usables: EmpresaAprendida[] = []) {
    for (const a of usables) if (USABLE.includes(a.estado)) this.aprendidas.set(a.clave, a);
    for (const e of catalogo?.empresas ?? []) {
      this.porId.set(e.id, e);
      for (const i of e.isins) this.porIsin.set(i, e);
      for (const k of clavesDe(e)) {
        const ya = this.porClave.get(k);
        if (ya && ya.id !== e.id) this.ambiguas.push(k);
        else this.porClave.set(k, e);
      }
      if (e.oficial && e.oficial.length >= OFICIAL_CORTADO) this.cortados.push({ prefijo: claveEmpresa(e.oficial), empresa: e });
    }
    for (const k of this.ambiguas) this.porClave.delete(k);
  }

  get conTabla(): boolean {
    return !!this.catalogo?.empresas.length;
  }

  empresa(id: string): EmpresaConocida | null {
    return this.porId.get(id) ?? null;
  }

  /** De la tabla, sin mirar lo aprendido ni el parecido. */
  deLaTabla(nombre: string, isin?: string | null): EmpresaConocida | null {
    if (isin && this.porIsin.has(isin)) return this.porIsin.get(isin)!;
    const k = claveEmpresa(nombre);
    if (!k) return null;
    const e = this.porClave.get(k);
    if (e) return e;
    const c = this.cortados.find((x) => k.length > x.prefijo.length && k.startsWith(x.prefijo));
    return c?.empresa ?? null;
  }

  reconocer(nombre: string, isin?: string | null): Reconocida {
    if (isin && this.porIsin.has(isin)) {
      const e = this.porIsin.get(isin)!;
      return { empresa: e, clave: e.id, via: 'isin', como: `por su ISIN (${isin}), en la tabla de empresas` };
    }
    const t = this.deLaTabla(nombre);
    if (t) return { empresa: t, clave: t.id, via: 'tabla', como: `por la tabla de empresas (${t.fuente.texto})` };
    const a = this.aprendidas.get(claveEmpresa(nombre));
    if (a) {
      const e = a.empresa ? this.porId.get(a.empresa) ?? null : null;
      const clave = e?.id ?? (a.nueva ? idEmpresa(a.nueva.nombre) : a.clave.replace(/\s+/g, '_'));
      return { empresa: e, clave, via: 'aprendida', como: `${a.estado === 'aprobada' ? 'aprobado por la gestora' : `comprobado con ${a.propuso.includes('OpenFIGI') ? 'OpenFIGI' : 'una fuente externa'}`}: ${a.porque}` };
    }
    return { empresa: null, clave: claveEmpresa(nombre), via: 'nombre', como: 'por el nombre, sin más comprobación' };
  }

  /** Si dos nombres son la misma empresa, y cómo se sabe. Sin empresa en ninguno de los dos, por el parecido del nombre. */
  misma(a: Reconocida, b: Reconocida): boolean {
    if (a.via !== 'nombre' && b.via !== 'nombre') return a.clave === b.clave;
    if (a.via === 'nombre' && b.via === 'nombre') return mismaEmpresa(a.clave, b.clave);
    // Uno conocido y otro solo por el nombre: el nombre limpio tiene que ser una clave de esa empresa.
    const [conocida, suelta] = a.via === 'nombre' ? [b, a] : [a, b];
    return !!conocida.empresa && clavesDe(conocida.empresa).includes(suelta.clave);
  }
}
