import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { FrasesAprendidas, type Novedades, type PedirTope, pideAtencion, PlantillasEscritas, type Recibo, RegistroCumplimiento, Sellos } from 'faro/agente';
import { CarpetaEntidad, type Controles, DatosLocales, ejecutarHerramienta, porSuCuenta, semanaDe } from 'faro/herramientas';
import { FormatosLocales, proponerConClaude } from 'faro/ingesta';
import { AlmacenLunes, type Lunes, lunesAlDia, lunesDeUnaVez, lotesSimulados, VERSION_LUNES } from 'faro/lunes';
import { contarGasto, type EstadoWeb, estadoEnMemoria, inicialesDe, limitesDeEntorno, mensajeTope } from 'faro/plataforma';
import { GESTORA_DEMO, PERSONAS_DEMO } from './personas-demo';

/**
 * Lo que este proceso tiene a mano. Los datos salen de datos/ (los mismos que en Supabase). Lo que la web recuerda entre
 * una petición y la siguiente (conversaciones, interruptores, recibos, visitas, novedades) está en `web` (faro/plataforma):
 * hoy, en la memoria del proceso; con Postgres detrás, la web no guarda nada y puede haber las instancias que hagan falta.
 */
interface Estado {
  datos: Promise<DatosLocales>;
  /** Conversaciones, interruptores de la gestora, recibos, visitas y novedades (faro/plataforma). */
  web: EstadoWeb;
  /** Las respuestas que Hedge escribe como fijas (decisión 58). */
  escritas?: PlantillasEscritas;
  /** La carpeta de entrada de la entidad (lib/fuentes): lo que le pasa a Faro, sincronizado solo. */
  fuentes?: CarpetaEntidad;
  sincronizando?: Promise<void> | null;
  ultimaVez?: number;
  /** Las preguntas que Hedge aprende: el enrutador las propone y la entidad las aprueba en Fuentes. */
  frases?: FrasesAprendidas;
  /** El lunes de cada gestora (decisión 63): lo prepara de noche la API por lotes (pnpm lunes --real). */
  lunes?: AlmacenLunes;
  /** Las respuestas que un cliente ha compartido con sello (decisión 74). */
  sellos?: Sellos;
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
/** Los topes de gasto salen del entorno (FARO_TOPE_…): uno mal escrito para el arranque, no se queda «sin tope». */
const nuevoEstadoWeb = () => estadoEnMemoria({ personas: PERSONAS_DEMO, limites: limitesDeEntorno() });

const g = globalThis as typeof globalThis & { __faro?: Estado };
// Lo que Hedge recuerda (decisión 60): FARO_MEMORIA cambia el fichero (por defecto datos/memoria/memoria.json, fuera de git);
// si aún no existe, parte de la demo (datos/memoria/demo.json).
const estado: Estado = (g.__faro ??= {
  datos: DatosLocales.crear(RAIZ, { memoria: resolve(RAIZ, process.env.FARO_MEMORIA ?? 'datos/memoria/memoria.json'), dudas: resolve(RAIZ, process.env.FARO_DUDAS ?? 'datos/dudas/dudas.jsonl'), empresas: resolve(RAIZ, process.env.FARO_EMPRESAS ?? 'datos/empresas/aprendidas.json'), actas: resolve(RAIZ, process.env.FARO_REUNIONES ?? 'datos/reuniones/actas.json') }),
  web: nuevoEstadoWeb(),
});
// En desarrollo, un estado creado antes de un cambio no trae `web` (o lo trae sin alguna de sus piezas).
if (!estado.web?.personas || !estado.web.topes) estado.web = nuevoEstadoWeb();
export const estadoWeb = () => estado.web;

/** Los topes de gasto (faro/plataforma): lo que cuesta se pide aquí antes de gastar. */
export const topes = () => estado.web.topes;
/** Lo que el agente pregunta antes de gastar en un modelo, para quien pregunta: null si cabe; si no, lo que se le dice. */
export const topeDe = (quien: string): PedirTope => async (recurso) => {
  const p = await estado.web.topes.pedir(recurso, quien);
  return p.ok ? null : mensajeTope(p);
};
/** Envuelve las llamadas a los modelos para que apunten lo que cuestan. */
export const gasto = () => contarGasto(estado.web.topes);

// Fuentes de la entidad: FARO_ENTRADA cambia la carpeta (por defecto datos/entrada).
estado.fuentes ??= new CarpetaEntidad(resolve(RAIZ, process.env.FARO_ENTRADA ?? 'datos/entrada'), {
  formatos: new FormatosLocales(resolve(RAIZ, 'datos/formatos')),
  // Un formato que el código no entiende lo propone un modelo y el código lo comprueba. Con Claude simulado, no.
  ...(process.env.FARO_CLAUDE === 'simulado' ? {} : { proponer: (muestra: string, correccion?: string) => proponerConClaude()(muestra, correccion) }),
});
// FARO_FRASES cambia el fichero (por defecto datos/frases/aprendidas.json).
estado.frases ??= new FrasesAprendidas(resolve(RAIZ, process.env.FARO_FRASES ?? 'datos/frases/aprendidas.json'));
export const frasesAprendidas = () => estado.frases!;
// FARO_ESCRITAS cambia el fichero (por defecto datos/plantillas/escritas.json).
estado.escritas ??= new PlantillasEscritas(resolve(RAIZ, process.env.FARO_ESCRITAS ?? 'datos/plantillas/escritas.json'));
export const plantillasEscritas = () => estado.escritas!;
export const fuentes = () => estado.fuentes!;
/** Los ficheros de la entidad que han puesto al día a un cliente o lo han dado de alta, del más antiguo al más nuevo. */
export const novedades = () => estado.web.novedades.todas();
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

/** Guarda el recibo de una respuesta, con su pregunta: para repetir la cuenta, compartirla o que la gestora la comparta. */
export const guardarRecibo = (r: Recibo, pregunta?: string | null) => estado.web.turnos.guardar(r, pregunta);
export const preguntaDe = (recibo: string) => estado.web.turnos.pregunta(recibo);

/** Los sellos (decisión 74): en `datos/sellos/sellos.json` (FARO_SELLOS), fuera de git; así un enlace compartido sobrevive a un reinicio. */
export const sellos = () => (estado.sellos ??= new Sellos(resolve(RAIZ, process.env.FARO_SELLOS ?? 'datos/sellos/sellos.json')));
export const reciboDe = (id: string) => estado.web.turnos.recibo(id);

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
      // La carpeta de la entidad es la de la banca privada de la demo: sus clientes son de su gestora. A quien ya está, no lo pisa.
      await estado.web.personas.alta(n.alias, { rol: 'cliente', nombre: n.nombre, iniciales: inicialesDe(n.nombre), detalle: `Datos de la entidad · ${n.fichero}`, gestor: GESTORA_DEMO });
      await estado.web.novedades.anadir(() => ({ ...n, cuando: new Date().toISOString() }));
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
/** Las conversaciones del chat: cada pregunta la toma, trabaja con una copia y la guarda o la suelta. */
export const conversaciones = () => estado.web.conversaciones;
/** Los interruptores de un cliente, con la pausa general encima. */
export const controlesDe = (cliente: string): Promise<Controles> => estado.web.controles.de(cliente);
/** Solo los del cliente, sin la pausa general (para la consola). */
export const controlesPropios = (cliente: string): Promise<Controles> => estado.web.controles.propios(cliente);
export const pausaGeneral = () => estado.web.controles.pausaGeneral();
/** La visita anterior a esta sesión: se fija la primera vez que la sesión abre la página. */
export const inicioVisita = (sesion: string, cliente: string): Promise<string | null> => estado.web.visitas.inicio(sesion, cliente);

const DIAS_APERTURA = 7;
/**
 * Lo que ha pasado desde la visita anterior, para que Faro abra la conversación: extractos que ha mandado la entidad
 * y citas del calendario del banco (si el gestor deja avisar de eventos). Null si no hay nada que contar:
 * entonces Faro no habla primero (y no se llama al modelo).
 */
export async function novedadesPara(sesion: string, cliente: string): Promise<Novedades | null> {
  const c = await controlesDe(cliente);
  if (c.pausado) return null;
  const desde = await inicioVisita(sesion, cliente);
  const extractos = (await novedades())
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
/** Da la vuelta a la pausa general; devuelve cómo queda. */
export const alternarPausaGeneral = () => estado.web.controles.alternarPausaGeneral();
/** Cambia los interruptores de un cliente, de una vez. */
export const cambiarControles = (cliente: string, f: (c: Controles) => Controles) => estado.web.controles.cambiar(cliente, f);
