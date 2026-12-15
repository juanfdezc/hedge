import type { SeccionesInforme } from '../ingesta/informe-secciones';
import type { z } from 'zod';
import type { Perfil } from '../ingesta/comun';
import type { Catalogo } from '../ingesta/productos';
import type { Movimiento, Producto } from '../motor';
import type { CatalogoFichas } from './fichas';

export type Servicio = 'asesorada' | 'no_asesorada' | 'discrecional';
export type Clase = Producto['clase'];
export const CLASES: Clase[] = ['liquidez', 'renta_fija', 'renta_variable', 'alternativos', 'oro'];

/** De dónde sale una cifra. Lo que ve el cliente como "chip" de cita. */
export type Evidencia =
  | { tipo: 'excel'; fichero: string; filas: number[] }
  | { tipo: 'pdf'; fichero: string; pagina: number }
  | { tipo: 'norma'; texto: string }
  | { tipo: 'supuesto'; texto: string }
  /** Un dato que pasa la entidad sin documento que enseñar (lo pendiente de la última declaración del cliente). */
  | { tipo: 'entidad'; texto: string }
  /** Lo apuntó alguien en la memoria de Hedge (decisión 60): la meta de un objetivo, que la fija quien la apunta. */
  | { tipo: 'apuntado'; quien: OrigenMemoria; texto: string }
  /** Un dato público oficial (decisión 67): el IPC del INE o un tipo de cambio del BCE, con su serie y su mes. */
  | { tipo: 'publico'; organismo: string; texto: string; url: string };

/** Una cifra que el agente puede decir. El auditor rechaza cualquier número del texto que no esté aquí. */
export interface Cifra {
  id: string;
  etiqueta: string;
  /** Redondeada como se muestra: euros con 2 decimales, porcentajes y puntos con 1. */
  valor: string;
  unidad: 'EUR' | '%' | 'pp' | 'participaciones' | 'dias' | 'nivel';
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
  /** Sus datos vienen de un informe de cartera del banco con más secciones (informe_del_banco). */
  conInforme?: boolean;
  /** Tiene extracto de movimientos: se conocen sus ventas, sus costes y sus rendimientos (lo fiscal). */
  conMovimientos?: boolean;
  /** En qué entidad está, si el cliente tiene dinero en más de una (decisión 77). */
  entidad?: string;
  /**
   * Está en otra entidad: el cliente ha traído su extracto para verlo todo junto. Es suya: su gestora no la ve, y Hedge
   * solo informa y simula sobre ella (siempre no asesorada).
   */
  externa?: boolean;
}

/**
 * Un saldo negativo de la base del ahorro que queda de años anteriores, según la última declaración del cliente. Lo pasa la
 * entidad (no está en ningún extracto): sin él, Hedge no sabe si hay pérdidas antiguas que compensar.
 */
export interface PerdidaAnterior {
  /** Año en que se generó. */
  ejercicio: number;
  bloque: 'ganancias' | 'rendimientos';
  /** Lo que queda por compensar, en positivo («412.30»). */
  importe: string;
  /** De dónde lo sabe la entidad («Declaración de la renta de 2025»). */
  fuente: string;
}

/** Lo que las herramientas saben del cliente. Sin nombre: solo viaja el alias. */
/**
 * Cómo llega el cliente a Faro.
 * - banca_privada: su entidad le da un gestor; Faro le lleva a su gestor lo que quiera decirle y explica la visión de la casa.
 * - por_su_cuenta: invierte solo (un bróker o un neobanco que ofrece Faro a sus clientes). No hay gestor ni asesoramiento:
 *   Faro informa, calcula y simula, y nada más. Todas sus carteras son no asesoradas.
 */
export type Canal = 'banca_privada' | 'por_su_cuenta';

export interface FichaCliente {
  alias: string;
  perfil: Perfil;
  perfilEscala?: string;
  /** Sin valor: banca_privada. */
  canal?: Canal;
  carteras: CarteraInfo[];
  perdidasAnteriores?: PerdidaAnterior[];
}

export const porSuCuenta = (f: Pick<FichaCliente, 'canal'>) => f.canal === 'por_su_cuenta';
/** Tiene carteras en más de una entidad: alguna la ha traído de fuera (decisión 77). */
export const variasEntidades = (f: Pick<FichaCliente, 'carteras'>) => f.carteras.some((k) => k.externa) && f.carteras.some((k) => !k.externa);
/** La ficha como la ve la entidad (su gestora, sus informes): sin lo que el cliente tiene en otra. */
export const soloDeLaEntidad = <F extends Pick<FichaCliente, 'carteras'>>(f: F): F => (f.carteras.some((k) => k.externa) ? { ...f, carteras: f.carteras.filter((k) => !k.externa) } : f);

export interface ValoracionInforme {
  fecha: string;
  valor: string;
  rentAnioPct: string | null;
  fichero: string;
  pagina: number;
  /** Posiciones del informe, ya cuadradas con su total (src/ingesta/informe-pdf.ts). */
  posiciones?: PosicionDeInforme[];
  /** El resto del informe (idoneidad, evolución, repartos, depósitos…), cada tabla ya cuadrada (src/ingesta/informe-secciones.ts). */
  secciones?: SeccionesInforme;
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
  /** Lo que trae el informe de otro banco, si lo trae (src/ingesta/informe-general.ts). */
  isin?: string;
  titulos?: string;
  precio?: string;
}

/** Una cita del calendario del banco (informe de estrategia), sin cifras: el texto es del comité. */
export interface EventoCalendario {
  fecha: string;
  /** El documento solo dice «inicio» o «mediados» de mes. */
  aproximada?: boolean;
  evento: string;
  esperamos: string;
  impacto: string;
  /** Lo mismo en lenguaje claro, para el cliente (sin cifras). Si falta, se usan `esperamos` e `impacto`. */
  paraCliente?: string;
  tipo: 'banco_central' | 'comite' | 'dato' | 'mercado' | 'politica';
  clases: Clase[];
}

export interface Calendario {
  fichero: string;
  pagina: number;
  publicado: string;
  eventos: EventoCalendario[];
  /** Lo ha leído el código del PDF del banco (decisión 80), no está repasado a mano: sus textos son los del documento, tal cual. */
  leido?: boolean;
}

export type Vision = 'infraponderar' | 'neutral' | 'sobreponderar';

/** Una línea de la matriz de preferencias del comité. `palabras` (regex) asigna productos por su nombre: es un supuesto. */
export interface VistaComite {
  id: string;
  activo: string;
  vision: Vision;
  antes: Vision;
  motivo: string;
  pagina: number;
  clase?: Clase;
  palabras: string[];
}

export interface Comite {
  fichero: string;
  fecha: string;
  resumen: { texto: string; pagina: number };
  mensaje: { texto: string; pagina: number };
  proximo: { fecha: string; texto: string; pagina: number };
  vistas: VistaComite[];
  ideas: { entra: boolean; idea: string; perfilMinimo?: Perfil; motivo?: string; pagina: number }[];
}

/**
 * Un tema de mercado. `pregunta` (regex) lo reconoce en lo que escribe el cliente o la gestora; `productos` (regex sobre el
 * nombre) y `clases` dicen qué posiciones tienen exposición directa (supuesto: por el nombre). `vistas` son las líneas del
 * comité que hablan de él. `porque` e `indirecta` son explicaciones generales, sin cifras ni previsiones.
 */
/** Lo que dice el banco de una clase de activo en un escenario: un rango en %, los niveles de unos índices o solo palabras. */
export interface EscenarioClase {
  texto: string;
  pagina: number;
  /** Rango en % a doce meses, si el banco lo da. */
  desde?: string;
  hasta?: string;
  /** Niveles de hoy y objetivo de unos índices: el rango sale de lo que suben (el código lo calcula). */
  indices?: { nombre: string; desde: string; hasta: string }[];
  nota?: string;
}

/** Los escenarios del banco a doce meses (datos/ref/escenarios.json). */
export interface Escenarios {
  fichero: string;
  fecha: string;
  horizonte: string;
  escenarios: {
    id: string; nombre: string; probabilidad: number; pagina: number; relato: string; queHace: string;
    clases: Partial<Record<Clase, EscenarioClase>>;
  }[];
  cambiar: { pagina: number; texto: string[] };
}

/** Una señal de alerta del comité: el riesgo, la señal medible y la respuesta decidida de antemano (datos/ref/senales.json). */
export interface Senal {
  id: string;
  riesgo: string;
  senal: string;
  /** Si la señal tiene umbral numérico: la variable de mercado, el sentido y el umbral. */
  variable?: string;
  operador?: '>' | '<';
  umbral?: string;
  calculoUmbral?: string;
  durante?: string;
  /** Lo que dice el banco del nivel actual cuando no hay número que comparar. */
  nivelTexto?: string;
  respuesta: string;
  /** Temas (temas.json) para saber qué clientes tocan. */
  temas: string[];
  /** Divisa a la que se refiere (JPY): toca a quien la tiene, según el reparto por divisa del informe del banco. */
  divisa?: string;
  fichero: string;
  pagina: number;
  tambien?: { fichero: string; pagina: number; texto: string };
}

export interface Senales {
  fecha: string;
  principio: { fichero: string; pagina: number; texto: string };
  senales: Senal[];
}

/** El último nivel de una variable de mercado que ha pasado la entidad, con su fuente. */
export interface NivelMercado {
  variable: string;
  nombre: string;
  valor: string;
  unidad: string;
  fecha: string;
  aproximado?: boolean;
  nota?: string;
  fichero: string;
  pagina: number;
}

export interface Tema {
  id: string;
  nombre: string;
  pregunta: string[];
  productos: string[];
  clases?: Clase[];
  vistas: string[];
  porque: string;
  indirecta: string;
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
 * el gestor lo ve, contesta y, si hay que hacer algo, lo hace él en el banco. Faro nunca ejecuta.
 * nuevo → visto → respondido, y confirmado cuando el siguiente extracto de la entidad trae la operación propuesta
 * (lo dice el dato, no un botón). Cada paso queda en `historial` (MiFID II, decisión 10).
 */
export type EstadoHilo = 'nuevo' | 'visto' | 'respondido' | 'confirmado';

/** Qué hilos se piden: de un cliente, en unos estados y, de esos, los últimos abiertos. */
export interface FiltroHilos {
  cliente?: string;
  estado?: readonly EstadoHilo[];
  ultimos?: number;
}

export interface MensajeHilo {
  id: string;
  /** faro: aviso automático, por ejemplo que el extracto ya trae la operación. */
  de: 'cliente' | 'gestor' | 'faro';
  /** Quién lo escribe: el alias del cliente (por boca de Faro), el usuario del gestor o «faro». */
  quien: string;
  texto: string;
  cuando: string;
  /** Si lo confirma un extracto: el fichero y sus filas. */
  evidencia?: { fichero: string; filas: number[] };
  /** Ya se le ha enseñado al cliente en su chat (mensajes del gestor y de Faro). */
  entregado?: boolean;
  /** Una respuesta de Hedge que la gestora comparte con su cliente (decisión 84). */
  compartida?: RespuestaCompartidaHilo;
}

/**
 * Lo que le llega al cliente cuando su gestora le comparte una respuesta de su Hedge: el texto, cada cifra con su fuente en
 * palabras (las del cliente, no las de la gestora) y cuándo se comprobó que, vista como él, sale igual.
 */
export interface RespuestaCompartidaHilo {
  /** El recibo de la respuesta de la gestora. */
  recibo: string;
  pregunta: string | null;
  texto: string;
  cifras: { id: string; etiqueta: string; valor: string; unidad: string; fuentes: string[]; calculo?: string }[];
  comprobada: string;
}

export interface PasoHilo {
  estado: EstadoHilo;
  quien: string;
  cuando: string;
}

/** Cómo quiere el cliente la cita con su gestor. */
export type ModoCita = 'videollamada' | 'telefono' | 'oficina';

/**
 * Una cita que el cliente pide a su gestor en una hora libre de su agenda. Faro no la reserva: la pide en un hilo y es el
 * gestor quien la confirma (o propone otra hora). Horas en hora local de la agenda, «AAAA-MM-DDTHH:MM».
 */
export interface CitaHilo {
  inicio: string;
  fin: string;
  modo: ModoCita;
  tema: string;
  /** pedida: espera al gestor (y ocupa la hora); confirmada: está en su agenda; otra_hora: el gestor propone otra y la hora queda libre. */
  estado: 'pedida' | 'confirmada' | 'otra_hora';
  /** El enlace de la videollamada (Meet, Teams, Zoom…): lo pone el gestor al confirmar, o el calendario de la entidad (decisión 81). */
  enlace?: string;
}

export interface HiloNuevo {
  cliente: string;
  cartera: string | null;
  /** aviso: lo escribe la gestora a sus clientes, sin que nadie se lo haya pedido (decisión 79). */
  tipo: 'propuesta' | 'consulta' | 'cita' | 'aviso';
  /** propuesta: por qué; consulta: pide_gestor, recomendacion, faltan_datos, queja u otro; cita: cita; aviso: aviso, o compartida si lleva una respuesta de Hedge. */
  motivo: string;
  /** Lo que el cliente quiere decir a su gestor, redactado por Faro. */
  texto: string;
  propuesta?: PropuestaHilo;
  cita?: CitaHilo;
}

export interface Hilo extends Omit<HiloNuevo, 'texto'> {
  id: string;
  estado: EstadoHilo;
  mensajes: MensajeHilo[];
  historial: PasoHilo[];
  creado: string;
  actualizado: string;
  /** Respuesta que Faro ha preparado para el gestor. No se envía: el gestor la revisa, la cambia si quiere y la manda él. */
  borrador?: { texto: string; cuando: string };
}

/** Un fichero original que pasó la entidad (extracto, informe o informe de estrategia), para enseñarlo tal cual. */
export interface Documento {
  fichero: string;
  tipo: 'xlsx' | 'csv' | 'pdf';
  bytes: Uint8Array;
}

/** Un informe del banco (estrategia, mercado, calendario), con el texto de cada página para buscar en él. */
export interface InformeBanco {
  fichero: string;
  titulo: string;
  /** AAAA-MM-DD si la primera página lo dice. */
  publicado: string | null;
  /** Texto de cada página (la 1 es paginas[0]), sin cabeceras ni pies repetidos. */
  paginas: string[];
}

/** Una franja de una agenda, en hora local («AAAA-MM-DDTHH:MM»). */
export interface Franja {
  inicio: string;
  fin: string;
}

/**
 * La agenda del gestor de un cliente: su horario de atención y lo que tiene ocupado. Faro solo ve horas, nunca qué hay en
 * ellas. Hoy es un fichero de la demo; con la entidad conectada, su calendario (Microsoft 365 o Google) con la misma interfaz.
 */
export interface AgendaGestor {
  gestor: string;
  nombre: string;
  /** De dónde salen las horas, en palabras. */
  fuente: string;
  /** Zona horaria de las horas («Europe/Madrid»). */
  zona: string;
  duracionMin: number;
  /** Franjas de atención por día de la semana (1 = lunes … 7 = domingo): «09:00-14:00». */
  horario: Record<string, string[]>;
  festivos: string[];
  /** Lo ocupado entre dos días (AAAA-MM-DD, los dos incluidos). */
  ocupado(desde: string, hasta: string): Promise<Franja[]>;
  /**
   * Crea la reunión en el calendario de verdad de la entidad y devuelve su enlace (decisión 81): Google Calendar con Meet,
   * o Microsoft Graph con Teams. Sin conectar en la demo: allí el enlace lo pega la gestora al confirmar.
   */
  crearReunion?(c: { inicio: string; fin: string; tema: string; cliente: string }): Promise<string | null>;
}

/**
 * La memoria de Hedge, con propósito (decisión 60). Hedge no guarda lo que se habla: solo lo que alguien apunta para que se
 * vigile. Tres cosas, cada una con su dueño:
 * - objetivos del cliente (los apunta él o su gestora): el motor los compara con su extracto;
 * - compromisos de la gestora con un cliente, con fecha: los cumple el extracto (si van con una propuesta) o ella;
 * - notas de la gestora sobre un cliente: solo las ve ella.
 */
export type OrigenMemoria = 'cliente' | 'gestora' | 'entidad';
export type TipoObjetivo = 'meta' | 'aportacion' | 'retirada' | 'colchon';

export interface ObjetivoNuevo {
  cliente: string;
  /** Cartera que vigila; null: todas las del cliente juntas. */
  cartera: string | null;
  tipo: TipoObjetivo;
  /** Para qué, con sus palabras («Entrada de un piso»). */
  titulo: string;
  /** Euros, como texto («40000.00»). meta: a cuánto llegar; aportacion: cuánto cada vez; retirada: cuánto sacar; colchon: cuánto tener en liquidez. */
  importe: string;
  /** meta: para cuándo; retirada: cuándo; aportacion: hasta cuándo (opcional; en una_vez, obligatoria). */
  fecha?: string;
  /** aportacion: cada cuánto. */
  cada?: 'mes' | 'trimestre' | 'una_vez';
  /** Desde cuándo cuenta: el punto de partida de una meta o el primer periodo de una aportación. */
  desde: string;
  origen: OrigenMemoria;
  /** Alias de quien lo apuntó. */
  quien: string;
}
export interface Objetivo extends ObjetivoNuevo {
  id: string;
  creado: string;
}

export interface CompromisoNuevo {
  cliente: string;
  gestor: string;
  /** Lo que la gestora se compromete a hacer, como lo leerá el cliente. */
  texto: string;
  /** Antes de cuándo (AAAA-MM-DD). */
  vence: string;
  /** El hilo del que sale, si sale de uno. */
  hilo?: string;
  /** extracto: lo da por hecho el extracto que confirma la propuesta del hilo; manual: lo marca la gestora. */
  comprobar: 'extracto' | 'manual';
}
export interface Compromiso extends CompromisoNuevo {
  id: string;
  creado: string;
  /** Lo marcó la gestora como hecho (los de extracto los da por hechos el extracto, no se marcan). */
  hecho?: string;
  /** Lo retiró la gestora: ya no se vigila. */
  retirado?: string;
}

export interface Nota {
  id: string;
  cliente: string;
  gestor: string;
  texto: string;
  creado: string;
}

/**
 * Un vigía del cliente (decisión 73): «avísame si mi renta variable pasa del 80 %». Es suyo: lo pone él, lo ve él y lo quita
 * él. El código lo comprueba con los datos del día; no prevé nada.
 */
export type MetricaVigia = 'peso_clase' | 'peso_producto' | 'resultado_producto' | 'valor' | 'liquidez';
export interface VigiaNuevo {
  cliente: string;
  /** La cartera que mira (siempre una). */
  cartera: string;
  metrica: MetricaVigia;
  /** peso_clase: qué clase de activo. */
  clase?: Clase;
  /** peso_producto y resultado_producto: qué producto. */
  isin?: string;
  /** Avisa cuando el dato pasa por encima (mayor) o baja por debajo (menor) del umbral. */
  cuando: 'mayor' | 'menor';
  /** En la unidad de la métrica: % (pesos y resultado) o euros (valor y liquidez), como texto. */
  umbral: string;
}
export interface Vigia extends VigiaNuevo {
  id: string;
  creado: string;
}

/** Dónde vive la memoria. Hoy, en memoria del proceso o en un fichero; mañana, en `agent.*` de Supabase con la misma interfaz. */
export interface Memoria {
  /** Los vigías del cliente: solo él los ve (decisión 73). */
  vigias(cliente: string): Promise<Vigia[]>;
  apuntarVigia(v: VigiaNuevo): Promise<Vigia>;
  quitarVigia(cliente: string, id: string): Promise<Vigia | null>;
  objetivos(cliente: string): Promise<Objetivo[]>;
  apuntarObjetivo(o: ObjetivoNuevo): Promise<Objetivo>;
  /** Solo los del cliente: el id de otro responde igual que uno que no existe. */
  olvidarObjetivo(cliente: string, id: string): Promise<Objetivo | null>;
  compromisos(filtro?: { cliente?: string; gestor?: string }): Promise<Compromiso[]>;
  apuntarCompromiso(c: CompromisoNuevo): Promise<Compromiso>;
  /** La gestora lo marca como hecho o lo retira. Solo los suyos. */
  cerrarCompromiso(gestor: string, id: string, como: 'hecho' | 'retirado'): Promise<Compromiso | null>;
  notas(cliente: string, gestor: string): Promise<Nota[]>;
  apuntarNota(n: Omit<Nota, 'id' | 'creado'>): Promise<Nota>;
  borrarNota(gestor: string, id: string): Promise<Nota | null>;
}

/** Acceso a datos. Hay una versión local (ficheros del repo) y habrá otra contra Supabase. */
export interface Datos {
  cliente(alias: string): Promise<FichaCliente | null>;
  /** El fichero original por su nombre, tal como lo citan las evidencias. Solo los que Faro conoce: nunca una ruta. */
  documento?(fichero: string): Promise<Documento | null>;
  /** Los informes del banco en los que se puede buscar (buscar_informes). */
  informes?(): Promise<InformeBanco[]>;
  movimientos(cartera: string): Promise<{ fichero: string; movimientos: Movimiento[] } | null>;
  productos(): Promise<Catalogo>;
  valoraciones(cartera: string): Promise<ValoracionInforme[]>;
  carteraModelo(perfil: Perfil): Promise<CarteraModelo | null>;
  /** Calendario de eventos del último informe de estrategia del banco. */
  calendario(): Promise<Calendario | null>;
  /** Decisiones del último comité de inversiones (matriz de preferencias, mensaje e ideas). */
  comite(): Promise<Comite | null>;
  /** El glosario de Hedge (datos/ref/glosario.json): palabras de sus respuestas dichas en claro (decisión 61). */
  glosario?(): Promise<Glosario | null>;
  /** Cuándo un cliente se ha perdido en el chat y con qué palabra, sin lo que escribió (decisión 61). */
  dudas?: import('./dudas').Dudas;
  /** Los documentos de fondos que sube cada persona en el chat (analizar_fondo, estilo_fondo; decisión 65). */
  fondosSubidos?: import('./fondos').FondosSubidos;
  /** Las propuestas de su banco que sube cada persona en el chat (antes_de_firmar; decisión 72). */
  propuestasSubidas?: import('./firmar').PropuestasSubidas;
  /** El estilo de cada fondo conocido (value, growth, quality…) con la frase de su gestora y su enlace (estilo_fondo). */
  estilosFondos?(): Promise<import('./fondos').CatalogoEstilos | null>;
  /** Fichas de producto (riesgo y costes de cada KID) que pasa la entidad: ficha_producto, comparar_productos y costes_cartera. */
  fichasProducto?(): Promise<CatalogoFichas | null>;
  /** Temas de mercado («el petróleo», «los tipos»…) y qué productos tocan, para como_me_afecta y a_quien_llamar. */
  temas?(): Promise<Tema[]>;
  /** Los escenarios del banco a doce meses (escenarios_banco). */
  escenarios?(): Promise<Escenarios | null>;
  /** Las señales de alerta del comité y el último nivel de mercado (vigia_senales). */
  senales?(): Promise<Senales | null>;
  mercado?(): Promise<NivelMercado[]>;
  /** El IPC del INE, mes a mes (datos/ref/ipc.json, lo baja `pnpm publicos`; decisión 67). */
  ipc?(): Promise<import('./publicos').SerieIpc | null>;
  /** Los tipos de cambio de referencia del BCE a fin de cada mes (datos/ref/tipos-cambio.json). */
  tiposCambio?(): Promise<import('./publicos').TiposCambio | null>;
  /** Las reuniones de los bancos centrales, de su calendario oficial (decisión 80; datos/ref/bancos-centrales.json). */
  bancosCentrales?(): Promise<import('./bancos-centrales').BancosCentrales | null>;
  /** En qué monedas invierte cada producto del catálogo, con su fuente (datos/ref/divisas-productos.json). */
  divisasProductos?(): Promise<import('./divisas').DivisasProductos | null>;
  /** La tabla de empresas cotizadas (datos/ref/empresas.json, la comprueba `pnpm empresas`; decisión 68). */
  empresas?(): Promise<import('./empresas').CatalogoEmpresas | null>;
  /** Las empresas que Hedge ha aprendido a reconocer con una fuente externa o el modelo, comprobadas (decisión 68). */
  empresasAprendidas?(): import('./empresas').EmpresasAprendidas;
  /** La agenda del gestor de este cliente (null si invierte por su cuenta o la entidad no la comparte). */
  agendaGestor?(cliente: string): Promise<AgendaGestor | null>;
  /** La gestora escribe a un cliente sin que él lo haya pedido (decisión 79): un hilo nuevo, ya contestado, que le llega al chat. */
  avisar?(a: { gestor: string; cliente: string; texto: string }): Promise<{ id: string }>;
  /** La gestora comparte con su cliente una respuesta de su Hedge: un mensaje suyo en un hilo, con la respuesta dentro (decisión 84). */
  compartir?(a: { gestor: string; cliente: string; texto: string; compartida: RespuestaCompartidaHilo }): Promise<{ id: string }>;
  /** El gestor confirma la cita pedida o propone otra hora; su texto le llega al cliente. */
  decidirCita?(id: string, d: { quien: string; decision: 'confirmar' | 'otra_hora'; texto: string; enlace?: string }): Promise<Hilo | null>;
  /** Lo que se ha apuntado para vigilar: objetivos, compromisos y notas (decisión 60). */
  memoria?: Memoria;
  /** ¿Es el extracto de una cartera que el cliente tiene en otra entidad (decisión 77)? La gestora no lo abre. */
  deOtraEntidad?(fichero: string): Promise<boolean>;
  /** Las actas de las reuniones (decisión 76): la misma hoja para el cliente y su gestora. */
  actas?: import('./acta').Actas;
  /** Abre un hilo con el gestor (estado nuevo). */
  abrirHilo(h: HiloNuevo): Promise<{ id: string }>;
  /**
   * Hilos, del más reciente al más antiguo; de un cliente si se indica, en esos estados si se indican, y solo los últimos
   * abiertos si se pide (con miles de hilos, la consola no los trae todos).
   */
  hilos(filtro?: FiltroHilos): Promise<Hilo[]>;
  /** El gestor lo ha visto (solo pasa de nuevo a visto). */
  verHilo(id: string, quien: string): Promise<Hilo | null>;
  /** Faro deja preparada una respuesta para el gestor. No cambia el estado ni la ve el cliente. */
  guardarBorrador(id: string, texto: string): Promise<Hilo | null>;
  /** El gestor contesta. */
  responderHilo(id: string, m: { quien: string; texto: string }): Promise<Hilo | null>;
  /** Un extracto de la entidad trae la operación propuesta: el hilo queda confirmado, con sus filas. */
  confirmarHilo(id: string, c: { texto: string; fichero: string; filas: number[] }): Promise<Hilo | null>;
  /** Mensajes del gestor y avisos de Faro que el cliente aún no ha visto en su chat, del más antiguo al más reciente. No cambia nada. */
  avisosCliente(cliente: string): Promise<(MensajeHilo & { hilo: string })[]>;
  /** El chat del cliente confirma que ya los ha enseñado. Solo marca mensajes del gestor de ese cliente. */
  marcarEntregados(cliente: string, ids: string[]): Promise<void>;
}

/** Interruptores del gestor (decisión 16). */
/** Lo que el gestor deja hacer a Faro con un cliente («Faro, bajo control»). Sin valor, está permitido. */
export interface Controles {
  /** Faro no contesta nada (ni en el chat ni por MCP) hasta que el gestor lo reactive. */
  pausado?: boolean;
  /** Preparar propuestas de cambio (solo en carteras asesoradas). */
  proponer?: boolean;
  /** Responder sobre impuestos y simular operaciones, con el motor fiscal y su fuente. */
  fiscalidad?: boolean;
  /** Avisar al cliente, sin que pregunte, del calendario del banco (comité, bancos centrales) y de desvíos de su perfil («Mientras no mirabas»). */
  eventos?: boolean;
}

export interface Contexto {
  datos: Datos;
  /** Cliente de la conversación: las herramientas solo ven sus carteras. */
  cliente: string;
  controles?: Controles;
  /** Fecha de hoy (AAAA-MM-DD) para lo que depende del calendario; si falta, la del sistema. */
  hoy?: string;
  /** Quién sube documentos en esta conversación (la gestora en su Faro); sin él, el cliente. */
  subidoPor?: string;
  /** Quien mira es la entidad (la consola de la gestora, su informe): lo que el cliente tiene en otra entidad no existe aquí. */
  soloDeLaEntidad?: boolean;
  /**
   * Las conversaciones anteriores de quien pregunta (docs/plataforma.md §8b): de qué se habló, nunca las cifras. Solo la
   * web las guarda; por MCP no hay, y entonces `conversaciones_anteriores` no está en el catálogo.
   */
  historial?: Historial;
}

/**
 * Lo que Hedge recuerda de una conversación anterior: de qué se habló, sin un solo número. Lo escribe el código al cerrar
 * cada turno; para decir una cifra, Hedge la vuelve a pedir a su herramienta, con los datos de hoy.
 */
export interface RecuerdoConversacion {
  id: string;
  /** Cuándo empezó y cuándo se habló por última vez (AAAA-MM-DD). */
  desde: string;
  hasta: string;
  /** La primera pregunta, sin números. */
  titulo: string | null;
  /** Lo que se preguntó, sin números (las últimas). */
  preguntas: string[];
  /** Las consultas que se hicieron (nombres de herramientas), sin repetir. */
  consultas: string[];
  /** Lo que quedó ofrecido o pendiente al final (una respuesta fija que se ofreció), si algo. */
  pendiente: string | null;
}

/** Las conversaciones de una persona, para recordar de qué se habló (nunca las de otra: lo dice la base). */
export interface Historial {
  /** Las conversaciones anteriores de esa persona (no la que está en marcha), de la más reciente a la más antigua. */
  anteriores(persona: string, op?: { buscar?: string; max?: number }): Promise<RecuerdoConversacion[]>;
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
  /** Solo para clientes de banca privada: necesita un gestor o la visión de la casa. */
  soloBancaPrivada?: boolean;
  /** Solo para quien tiene carteras en más de una entidad (decisión 77): los demás no la ven en su catálogo. */
  soloVariasEntidades?: boolean;
  /** Solo para clientes con un informe de cartera del banco: a los demás no se les ofrece (ahorra tokens y llamadas inútiles). */
  soloConInforme?: boolean;
  /** Solo para clientes con alguna cartera con movimientos: sin ventas ni cobros no hay nada fiscal que calcular. */
  soloConMovimientos?: boolean;
  /** Solo donde se guardan las conversaciones (la web): por MCP no hay historial y no se ofrece. */
  soloConHistorial?: boolean;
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

/** Una palabra del glosario de Hedge (decisión 61). */
export interface TerminoGlosario {
  id: string;
  termino: string;
  /** Cómo puede escribirla el cliente al preguntar («¿qué es la base?»). */
  variantes: string[];
  /** Cómo aparece en las respuestas de Hedge, para marcarla: solo las formas técnicas, no «base» ni «bolsa». */
  marcar: string[];
  definicion: string;
  /** El artículo de la ley, si lo es. */
  fuente?: string;
}
export interface Glosario {
  fuente: string;
  terminos: TerminoGlosario[];
}
