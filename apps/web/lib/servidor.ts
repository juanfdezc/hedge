import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Conversacion, FrasesAprendidas, type Novedades, pideAtencion, PlantillasEscritas, type Recibo, RegistroCumplimiento, Sellos } from 'faro/agente';
import { CarpetaEntidad, type Controles, DatosLocales, ejecutarHerramienta, type Novedad, porSuCuenta, semanaDe } from 'faro/herramientas';
import { FormatosLocales, proponerConClaude } from 'faro/ingesta';
import { AlmacenLunes, type Lunes, lunesAlDia, lunesDeUnaVez, lotesSimulados, VERSION_LUNES } from 'faro/lunes';
import { registrarCliente } from './sesion';

/**
 * Estado del servidor de la demo, en memoria. Los datos salen de datos/ (los mismos que en Supabase);
 * las conversaciones, hilos e interruptores se pierden al reiniciar hasta que exista DatosSupabase.
 */
interface Estado {
  datos: Promise<DatosLocales>;
  conversaciones: Map<string, Conversacion>;
  /** Interruptores del gestor por cliente. */
  controles: Map<string, Controles>;
  /** «Pausar Faro»: el gestor lo para con todos sus clientes de un toque. */
  pausaGeneral?: boolean;
  /** Las respuestas que Hedge escribe como fijas (decisión 58). */
  escritas?: PlantillasEscritas;
  /** Los recibos de las respuestas (decisión 57), por su huella: para repetir la cuenta desde el chat. */
  recibos?: Map<string, Recibo>;
  /** Última vez que cada cliente abrió su página, para «Mientras no mirabas». */
  visitas?: Map<string, string>;
  /** Por sesión, la visita anterior a la que empezó con ella (recargar la página no la cambia). */
  desde?: Map<string, string | null>;
  /** La carpeta de entrada de la entidad (lib/fuentes): lo que le pasa a Faro, sincronizado solo. */
  fuentes?: CarpetaEntidad;
  sincronizando?: Promise<void> | null;
  ultimaVez?: number;
  /** Clientes que han entrado o se han puesto al día con un fichero de la entidad, con su hora. */
  novedades?: (Novedad & { cuando: string })[];
  /** Las preguntas que Hedge aprende: el enrutador las propone y la entidad las aprueba en Fuentes. */
  frases?: FrasesAprendidas;
  /** El lunes de cada gestora (decisión 63): lo prepara de noche la API por lotes (pnpm lunes --real). */
  lunes?: AlmacenLunes;
  /** Las respuestas que un cliente ha compartido con sello (decisión 74). */
  sellos?: Sellos;
  /** La pregunta de cada respuesta, por la huella de su recibo: el sello la enseña tal como se hizo. */
  preguntas?: Map<string, string>;
  /** El registro de cumplimiento (decisión 75): un apunte por respuesta, encadenados. */
  cumplimiento?: RegistroCumplimiento;
  /** Las peticiones de ejemplo de la demo (decisión 79): se preparan una vez. */
  semana?: Promise<void>;
}

// La raíz del repo: apps/web está dos niveles por debajo. FARO_RAIZ la cambia en el despliegue.
export const RAIZ = process.env.FARO_RAIZ ?? resolve(process.cwd(), '../..');
// Las claves (ANTHROPIC_API_KEY…) están en el .env de la raíz, como para pnpm chat. No pisa lo que ya venga del entorno.
if (existsSync(resolve(RAIZ, '.env'))) process.loadEnvFile(resolve(RAIZ, '.env'));

// En desarrollo Next recarga los módulos: el estado vive en globalThis para no perderlo en cada cambio.
const g = globalThis as typeof globalThis & { __faro?: Estado };
// Lo que Hedge recuerda (decisión 60): FARO_MEMORIA cambia el fichero (por defecto datos/memoria/memoria.json, fuera de git);
// si aún no existe, parte de la demo (datos/memoria/demo.json).
const estado: Estado = (g.__faro ??= {
  datos: DatosLocales.crear(RAIZ, { memoria: resolve(RAIZ, process.env.FARO_MEMORIA ?? 'datos/memoria/memoria.json'), dudas: resolve(RAIZ, process.env.FARO_DUDAS ?? 'datos/dudas/dudas.jsonl'), empresas: resolve(RAIZ, process.env.FARO_EMPRESAS ?? 'datos/empresas/aprendidas.json'), actas: resolve(RAIZ, process.env.FARO_REUNIONES ?? 'datos/reuniones/actas.json') }),
  conversaciones: new Map(), controles: new Map(),
});

// Fuentes de la entidad: FARO_ENTRADA cambia la carpeta (por defecto datos/entrada).
estado.fuentes ??= new CarpetaEntidad(resolve(RAIZ, process.env.FARO_ENTRADA ?? 'datos/entrada'), {
  formatos: new FormatosLocales(resolve(RAIZ, 'datos/formatos')),
  // Un formato que el código no entiende lo propone un modelo y el código lo comprueba. Con Claude simulado, no.
  ...(process.env.FARO_CLAUDE === 'simulado' ? {} : { proponer: (muestra: string, correccion?: string) => proponerConClaude()(muestra, correccion) }),
});
estado.novedades ??= [];
// FARO_FRASES cambia el fichero (por defecto datos/frases/aprendidas.json).
estado.frases ??= new FrasesAprendidas(resolve(RAIZ, process.env.FARO_FRASES ?? 'datos/frases/aprendidas.json'));
export const frasesAprendidas = () => estado.frases!;
// FARO_ESCRITAS cambia el fichero (por defecto datos/plantillas/escritas.json).
estado.escritas ??= new PlantillasEscritas(resolve(RAIZ, process.env.FARO_ESCRITAS ?? 'datos/plantillas/escritas.json'));
export const plantillasEscritas = () => estado.escritas!;
export const fuentes = () => estado.fuentes!;
export const novedades = () => estado.novedades!;
// FARO_LUNES cambia la carpeta (por defecto datos/lunes, fuera de git).
estado.lunes ??= new AlmacenLunes(resolve(RAIZ, process.env.FARO_LUNES ?? 'datos/lunes'));

/**
 * El lunes de una gestora, al día: el que preparó el lote de la noche (pnpm lunes) con lo que haya cambiado después contado
 * por el código. Con Claude simulado, si nadie lo ha preparado, se simula la noche con el lote simulado y se guarda.
 */
export async function lunesDe(gestor: string, clientes: string[], hoy = new Date().toISOString().slice(0, 10)): Promise<Lunes & { cambiados: string[] }> {
  const ctx = { datos: await datos(), gestor, clientes, hoy };
  let guardado = await estado.lunes!.leer(gestor, semanaDe(hoy).desde);
  // Uno preparado con otras reglas (otra versión) ya no vale: sus motivos no son los de ahora.
  if (guardado && guardado.version !== VERSION_LUNES) guardado = null;
  if (!guardado && process.env.FARO_CLAUDE === 'simulado') {
    guardado = await lunesDeUnaVez(ctx, lotesSimulados());
    await estado.lunes!.guardar(guardado);
  }
  return lunesAlDia(guardado, ctx);
}

/** Guarda el recibo de una respuesta (en memoria: como mucho los 2.000 últimos). */
export function guardarRecibo(r: Recibo, pregunta?: string | null) {
  const m = (estado.recibos ??= new Map());
  m.delete(r.id);
  m.set(r.id, r);
  const p = (estado.preguntas ??= new Map());
  if (pregunta) p.set(r.id, pregunta);
  if (m.size > 2000) {
    const viejo = m.keys().next().value!;
    m.delete(viejo);
    p.delete(viejo);
  }
}
export const preguntaDe = (recibo: string) => estado.preguntas?.get(recibo) ?? null;

/** Los sellos (decisión 74): en `datos/sellos/sellos.json` (FARO_SELLOS), fuera de git; así un enlace compartido sobrevive a un reinicio. */
export const sellos = () => (estado.sellos ??= new Sellos(resolve(RAIZ, process.env.FARO_SELLOS ?? 'datos/sellos/sellos.json')));
export const reciboDe = (id: string) => estado.recibos?.get(id) ?? null;

/**
 * El registro de cumplimiento (decisión 75): en `datos/cumplimiento/registro.jsonl` (FARO_CUMPLIMIENTO), fuera de git.
 * Una línea por apunte y solo se añade: sobrevive a un reinicio y se nota si alguien lo toca.
 */
export const registroCumplimiento = () => (estado.cumplimiento ??= new RegistroCumplimiento(resolve(RAIZ, process.env.FARO_CUMPLIMIENTO ?? 'datos/cumplimiento/registro.jsonl')));

/** Sincroniza la carpeta de la entidad como mucho cada 3 segundos; las peticiones a la vez esperan a la misma. */
async function sincronizar(d: DatosLocales) {
  if (estado.sincronizando) return estado.sincronizando;
  if (Date.now() - (estado.ultimaVez ?? 0) < 3000) return;
  estado.sincronizando = (async () => {
    for (const n of await estado.fuentes!.sincronizar(d)) {
      registrarCliente(n.alias, n.nombre, `Datos de la entidad · ${n.fichero}`);
      estado.novedades!.push({ ...n, cuando: new Date().toISOString() });
    }
  })().finally(() => {
    estado.sincronizando = null;
    estado.ultimaVez = Date.now();
  });
  return estado.sincronizando;
}

/** Los datos, al día con lo que la entidad haya dejado en su carpeta. */
export async function datos() {
  const d = await estado.datos;
  await sincronizar(d).catch((e) => console.error('Fuentes de la entidad:', e));
  await (estado.semana ??= sembrarSemana(d).catch((e) => console.error('[demo] no se han podido preparar las peticiones de ejemplo:', e)));
  return d;
}

/**
 * Para la demo (solo con Claude simulado y si aún no hay ningún mensaje): dos clientes piden algo a su gestora, de verdad y
 * por el guardián, como lo harían desde su chat. Así «Tu semana» enseña lo que es: quién la espera. Una vez por arranque.
 */
async function sembrarSemana(d: DatosLocales): Promise<void> {
  if (process.env.FARO_CLAUDE !== 'simulado' || (await d.hilos()).length) return;
  const de = (cliente: string) => ({ datos: d, cliente, controles: {} });
  await ejecutarHerramienta('derivar_a_gestor', { cartera: 'lucia', motivo: 'pide_gestor', resumen: 'Quiere hablar contigo de su fondo de deuda antes de fin de año: no sabe si dejarlo como está o traspasar una parte.' }, de('lucia-m'));
  const huecos = await ejecutarHerramienta('huecos_gestor', {}, de('cliente-b'));
  const inicio = huecos.ok ? (huecos.datos.dias as { huecos: { inicio: string }[] }[]).flatMap((x) => x.huecos)[0]?.inicio : undefined;
  if (inicio) await ejecutarHerramienta('pedir_cita', { inicio, tema: 'Qué hacer con el depósito cuando venza', modo: 'videollamada' }, de('cliente-b'));
}
export const conversaciones = estado.conversaciones;
/** Los interruptores de un cliente, con la pausa general encima. */
export const controlesDe = (cliente: string): Controles => {
  const c = estado.controles.get(cliente) ?? {};
  return estado.pausaGeneral ? { ...c, pausado: true } : c;
};
/** Solo los del cliente, sin la pausa general (para la consola). */
export const controlesPropios = (cliente: string): Controles => estado.controles.get(cliente) ?? {};
export const pausaGeneral = () => !!estado.pausaGeneral;
/** Apunta que el cliente ha entrado ahora y devuelve cuándo entró la vez anterior (null la primera). */
export function visita(cliente: string): string | null {
  estado.visitas ??= new Map();
  const antes = estado.visitas.get(cliente) ?? null;
  estado.visitas.set(cliente, new Date().toISOString());
  return antes;
}
/** La visita anterior a esta sesión: se fija la primera vez que la sesión abre la página. */
export function inicioVisita(sesion: string, cliente: string): string | null {
  estado.desde ??= new Map();
  if (!estado.desde.has(sesion)) estado.desde.set(sesion, visita(cliente));
  return estado.desde.get(sesion) ?? null;
}

const DIAS_APERTURA = 7;
/**
 * Lo que ha pasado desde la visita anterior, para que Faro abra la conversación: extractos que ha mandado la entidad
 * y citas del calendario del banco (si el gestor deja avisar de eventos). Null si no hay nada que contar:
 * entonces Faro no habla primero (y no se llama al modelo).
 */
export async function novedadesPara(sesion: string, cliente: string): Promise<Novedades | null> {
  const c = controlesDe(cliente);
  if (c.pausado) return null;
  const desde = inicioVisita(sesion, cliente);
  const extractos = novedades()
    .filter((n) => n.alias === cliente && !n.nuevo && (!desde || n.cuando > desde))
    .map((n) => ({
      fichero: n.fichero, cuando: n.cuando, movimientos: n.movimientos.length, confirmaPropuesta: n.confirmados.length > 0,
      ...(n.movimientos.length ? { nuevos: { carteras: n.carteras, desde: n.movimientos.map((m) => m.fecha).sort()[0]!, filas: n.movimientos.map((m) => m.fila) } } : {}),
    }));
  let citas: number | null = null;
  // El calendario es del banco: a quien invierte por su cuenta no se le avisa de él (no tiene «su banco» que opine).
  const ficha = await (await datos()).cliente(cliente);
  if (c.eventos !== false && ficha && !porSuCuenta(ficha)) {
    const hoy = new Date().toISOString().slice(0, 10);
    const hasta = new Date(Date.now() + DIAS_APERTURA * 864e5).toISOString().slice(0, 10);
    citas = ((await (await datos()).calendario())?.eventos ?? []).filter((e) => e.fecha >= hoy && e.fecha <= hasta).length;
  }
  // Lo apuntado que pide atención (decisión 60): un objetivo que se tuerce o algo que prometió su gestora.
  const vigilado = await ejecutarHerramienta('objetivos', {}, { datos: await datos(), cliente, controles: c });
  const atencion = pideAtencion(vigilado.ok ? vigilado.datos : null, desde);
  const memoria = atencion.objetivos.length + atencion.compromisos.length + atencion.vigias.length;
  if (!extractos.length && !citas && !memoria) return null;
  return { ultimaVisita: desde, extractos, citas, dias: DIAS_APERTURA, ...(memoria ? { memoria } : {}) };
}
export const ponerPausaGeneral = (v: boolean) => void (estado.pausaGeneral = v);
export const ponerControles = (cliente: string, c: Controles) => void estado.controles.set(cliente, c);
