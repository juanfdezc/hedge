import type { z } from 'zod';
import type { Perfil } from '../ingesta/comun';
import type { Catalogo } from '../ingesta/productos';
import type { Movimiento, Producto } from '../motor';

export type Servicio = 'asesorada' | 'no_asesorada' | 'discrecional';
export type Clase = Producto['clase'];
export const CLASES: Clase[] = ['liquidez', 'renta_fija', 'renta_variable', 'alternativos', 'oro'];

/** De dónde sale una cifra. Lo que ve el cliente como "chip" de cita. */
export type Evidencia =
  | { tipo: 'excel'; fichero: string; filas: number[] }
  | { tipo: 'pdf'; fichero: string; pagina: number }
  | { tipo: 'norma'; texto: string }
  | { tipo: 'supuesto'; texto: string };

/** Una cifra que el agente puede decir. El auditor rechaza cualquier número del texto que no esté aquí. */
export interface Cifra {
  id: string;
  etiqueta: string;
  /** Redondeada como se muestra: euros con 2 decimales, porcentajes y puntos con 1. */
  valor: string;
  unidad: 'EUR' | '%' | 'pp' | 'participaciones' | 'dias';
  evidencias: Evidencia[];
  /** Cómo se obtiene, si no es un dato leído tal cual. */
  calculo?: string;
}

export type ResultadoHerramienta =
  | { ok: true; herramienta: string; datos: Record<string, unknown>; cifras: Cifra[]; avisos: string[] }
  | { ok: false; herramienta: string; motivo: 'no_permitida' | 'entrada_invalida' | 'no_encontrada' | 'error'; mensaje: string };

export interface CarteraInfo {
  id: string;
  nombre: string;
  servicio: Servicio;
  /** El tipo de servicio no viene del banco: hay que decirlo como supuesto. */
  servicioSupuesto: boolean;
}

/** Lo que las herramientas saben del cliente. Sin nombre: solo viaja el alias. */
export interface FichaCliente {
  alias: string;
  perfil: Perfil;
  perfilEscala?: string;
  carteras: CarteraInfo[];
}

export interface ValoracionInforme {
  fecha: string;
  valor: string;
  rentAnioPct: string | null;
  fichero: string;
  pagina: number;
  /** Posiciones del informe, ya cuadradas con su total (src/ingesta/informe-pdf.ts). */
  posiciones?: PosicionDeInforme[];
}

export interface PosicionDeInforme {
  producto: string;
  /** El PDF no traía el nombre en su línea: se tomó de un texto suelto de la página. */
  nombreSupuesto?: boolean;
  grupo: string | null;
  fecha: string;
  divisa: string;
  valor: string;
  pesoPct: string;
  rentAnioPct: string | null;
  pagina: number;
}

export interface CarteraModelo {
  comite: string;
  fichero: string;
  pagina: number;
  pesos: Record<Clase, number>;
}

export interface Operacion {
  tipo: 'venta' | 'traspaso' | 'aportacion' | 'retirada';
  isin?: string;
  destino?: string;
  importe?: number;
  participaciones?: number;
  todo?: boolean;
}

export interface PropuestaNueva {
  cliente: string;
  cartera: string;
  motivo: string;
  operaciones: unknown[];
  /** Lo que calculó el motor al prepararla: operaciones con nombres, impuestos y pesos antes y después. */
  datos: Record<string, unknown>;
  cifras: Cifra[];
}

export type EstadoPropuesta = 'pendiente_gestor' | 'aprobada' | 'rechazada';

/** Cada paso de una propuesta: quién, cuándo y por qué (registro para MiFID II, decisión 10). */
export interface PasoPropuesta {
  estado: EstadoPropuesta;
  quien: string;
  cuando: string;
  nota?: string;
}

export interface Propuesta extends PropuestaNueva {
  id: string;
  estado: EstadoPropuesta;
  historial: PasoPropuesta[];
}

export interface ConsultaGestor {
  cliente: string;
  cartera: string | null;
  motivo: string;
  resumen: string;
}

export interface Consulta extends ConsultaGestor {
  id: string;
  cuando: string;
}

/** Acceso a datos. Hay una versión local (ficheros del repo) y habrá otra contra Supabase. */
export interface Datos {
  cliente(alias: string): Promise<FichaCliente | null>;
  movimientos(cartera: string): Promise<{ fichero: string; movimientos: Movimiento[] } | null>;
  productos(): Promise<Catalogo>;
  valoraciones(cartera: string): Promise<ValoracionInforme[]>;
  carteraModelo(perfil: Perfil): Promise<CarteraModelo | null>;
  guardarPropuesta(p: PropuestaNueva): Promise<{ id: string }>;
  guardarConsulta(c: ConsultaGestor): Promise<{ id: string }>;
  /** Bandeja del gestor, de la más reciente a la más antigua. */
  propuestas(): Promise<Propuesta[]>;
  consultas(): Promise<Consulta[]>;
  /** El gestor aprueba o rechaza una propuesta pendiente. Devuelve null si no existe o ya estaba decidida. */
  decidirPropuesta(id: string, decision: { estado: Exclude<EstadoPropuesta, 'pendiente_gestor'>; quien: string; nota?: string }): Promise<Propuesta | null>;
}

/** Interruptores del gestor (decisión 16). */
export interface Controles {
  pausado?: boolean;
  proponer?: boolean;
  fiscalidad?: boolean;
}

export interface Contexto {
  datos: Datos;
  /** Cliente de la conversación: las herramientas solo ven sus carteras. */
  cliente: string;
  controles?: Controles;
}

export interface Herramienta<E extends z.ZodType = z.ZodType> {
  nombre: string;
  descripcion: string;
  entrada: E;
  /** Tipos de servicio en los que se puede usar. */
  servicios: Servicio[];
  /** obligatoria: trabaja sobre una cartera (si el cliente tiene una sola, se toma esa). opcional: sin cartera, todas. */
  porCartera: 'obligatoria' | 'opcional';
  /** Interruptor del gestor que la apaga. */
  control?: keyof Omit<Controles, 'pausado'>;
  ejecutar(entrada: z.infer<E>, ctx: ContextoResuelto): Promise<Omit<Extract<ResultadoHerramienta, { ok: true }>, 'ok' | 'herramienta'>>;
}

export type HerramientaAlguna = Herramienta<z.ZodType<any>>;

/** Define una herramienta conservando el tipo de su entrada dentro de `ejecutar`. */
export const definir = <E extends z.ZodType>(h: Herramienta<E>) => h as unknown as HerramientaAlguna;

/** Contexto ya comprobado por el guardián: cliente cargado y, si la herramienta la pide, su cartera. */
export interface ContextoResuelto extends Contexto {
  ficha: FichaCliente;
  cartera?: CarteraInfo;
}

/** Error que una herramienta lanza para explicar algo al cliente (no es un fallo del programa). */
export class ErrorHerramienta extends Error {
  constructor(
    public motivo: Extract<ResultadoHerramienta, { ok: false }>['motivo'],
    mensaje: string,
  ) {
    super(mensaje);
  }
}
