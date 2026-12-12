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

/** Lo que Faro prepara cuando el cliente quiere proponer cambios (solo en carteras asesoradas). */
export interface PropuestaHilo {
  operaciones: unknown[];
  /** Lo que calculó el motor al prepararla: operaciones con nombres, impuestos y pesos antes y después. */
  datos: Record<string, unknown>;
  cifras: Cifra[];
}

/**
 * Hilo entre el cliente y su gestor. Faro lo abre cuando el cliente quiere comunicar algo (una propuesta o una consulta);
 * el gestor lo ve, contesta y, si hay que hacer algo, lo tramita él en el banco. Faro nunca ejecuta.
 * nuevo → visto → respondido → tramitado. Cada paso queda en `historial` (MiFID II, decisión 10).
 */
export type EstadoHilo = 'nuevo' | 'visto' | 'respondido' | 'tramitado';

export interface MensajeHilo {
  id: string;
  de: 'cliente' | 'gestor';
  /** Quién lo escribe: el alias del cliente (por boca de Faro) o el usuario del gestor. */
  quien: string;
  texto: string;
  cuando: string;
  /** El gestor marca con él que lo ha tramitado en el banco. */
  tramitado?: boolean;
  /** Ya se le ha enseñado al cliente en su chat (solo mensajes del gestor). */
  entregado?: boolean;
}

export interface PasoHilo {
  estado: EstadoHilo;
  quien: string;
  cuando: string;
}

export interface HiloNuevo {
  cliente: string;
  cartera: string | null;
  tipo: 'propuesta' | 'consulta';
  /** propuesta: por qué; consulta: pide_gestor, recomendacion, faltan_datos, queja u otro. */
  motivo: string;
  /** Lo que el cliente quiere decir a su gestor, redactado por Faro. */
  texto: string;
  propuesta?: PropuestaHilo;
}

export interface Hilo extends Omit<HiloNuevo, 'texto'> {
  id: string;
  estado: EstadoHilo;
  mensajes: MensajeHilo[];
  historial: PasoHilo[];
  creado: string;
  actualizado: string;
}

/** Acceso a datos. Hay una versión local (ficheros del repo) y habrá otra contra Supabase. */
export interface Datos {
  cliente(alias: string): Promise<FichaCliente | null>;
  movimientos(cartera: string): Promise<{ fichero: string; movimientos: Movimiento[] } | null>;
  productos(): Promise<Catalogo>;
  valoraciones(cartera: string): Promise<ValoracionInforme[]>;
  carteraModelo(perfil: Perfil): Promise<CarteraModelo | null>;
  /** Abre un hilo con el gestor (estado nuevo). */
  abrirHilo(h: HiloNuevo): Promise<{ id: string }>;
  /** Hilos, del más reciente al más antiguo; de un cliente si se indica. */
  hilos(filtro?: { cliente?: string }): Promise<Hilo[]>;
  /** El gestor lo ha visto (solo pasa de nuevo a visto). */
  verHilo(id: string, quien: string): Promise<Hilo | null>;
  /** El gestor contesta. Con `tramitado`, dice que ya lo ha hecho en el banco y el hilo se cierra. */
  responderHilo(id: string, m: { quien: string; texto: string; tramitado?: boolean }): Promise<Hilo | null>;
  /** Mensajes del gestor que el cliente aún no ha visto en su chat, del más antiguo al más reciente. No cambia nada. */
  avisosCliente(cliente: string): Promise<(MensajeHilo & { hilo: string })[]>;
  /** El chat del cliente confirma que ya los ha enseñado. Solo marca mensajes del gestor de ese cliente. */
  marcarEntregados(cliente: string, ids: string[]): Promise<void>;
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
