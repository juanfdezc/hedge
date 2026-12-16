import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { cache } from 'react';
import { type Novedades, type PedirTope, pideAtencion } from 'faro/agente';
import { type Controles, type Datos, ejecutarHerramienta, porSuCuenta, semanaDe } from 'faro/herramientas';
import { proponerConClaude } from 'faro/ingesta';
import { type Lunes, lunesAlDia, lunesDeUnaVez, lotesSimulados, VERSION_LUNES } from 'faro/lunes';
import { contarGasto, DemasiadosEspacios, type EspacioAbierto, type Hedge, limitesDeEntorno, mensajeTope, type Plataforma, plataformaEnFicheros } from 'faro/plataforma';
import { GESTORA_DEMO, PERSONAS_DEMO } from './personas-demo';
import { type ClaseVisita, guardarVisita, leerSesion, leerVisita, marcaDelNavegador } from './sesion';

/**
 * Lo que la web tiene a mano: una **plataforma** (faro/plataforma) que da, para cada petición, lo de un espacio como una
 * persona (`hedge()`). La web no guarda nada en su proceso:
 *
 * - `FARO_DATOS=ficheros` (por defecto): los ficheros de `datos/` y el estado en la memoria de este proceso. Una sola
 *   instancia; lo que recuerda la web se pierde al reiniciar. La carpeta de la entidad la lee la propia web.
 * - `FARO_DATOS=postgres`: la base de `FARO_BASE_URL_APP` o `FARO_BASE_URL` (o la local, `pnpm base lista`), con el rol `faro_app`. Las instancias
 *   que hagan falta; la carpeta de la entidad y la cola de trabajos las lleva `pnpm trabajos`. Cada visitante recibe su
 *   espacio (una copia de la plantilla: vive `FARO_ESPACIO_HORAS` al abrirse, 168 por defecto, y cada uso lo alarga a
 *   `FARO_ESPACIO_SIN_USO_HORAS` desde ese momento, 14 días por defecto; como mucho
 *   `FARO_ESPACIOS_MAXIMO` a la vez, 300). Con `FARO_ESPACIOS=uno` o `FARO_ESPACIO`, todos en el mismo.
 */

// La raíz del repo: apps/web está dos niveles por debajo. FARO_RAIZ la cambia en el despliegue.
export const RAIZ = process.env.FARO_RAIZ ?? resolve(process.cwd(), '../..');
// Las claves (ANTHROPIC_API_KEY…) están en el .env de la raíz, como para pnpm chat. No pisa lo que ya venga del entorno.
if (existsSync(resolve(RAIZ, '.env'))) process.loadEnvFile(resolve(RAIZ, '.env'));

const simulado = () => process.env.FARO_CLAUDE === 'simulado';
export const enPostgres = () => process.env.FARO_DATOS === 'postgres';

async function crearPlataforma(): Promise<Plataforma> {
  // Los topes de gasto salen del entorno (FARO_TOPE_…): uno mal escrito para el arranque, no se queda «sin tope».
  const limites = limitesDeEntorno();
  if (enPostgres()) {
    // Va aparte: quien usa ficheros no carga el cliente de Postgres.
    const { conectar, direccionApp, originalesDeEntorno, plataformaEnPostgres } = await import('faro/plataforma/postgres');
    return plataformaEnPostgres({
      // Desplegada, entra como faro_app con su contraseña (FARO_BASE_URL_APP); los originales, en Storage (FARO_ORIGINALES=storage).
      app: conectar(direccionApp(), { max: Number(process.env.FARO_BASE_CONEXIONES ?? 6), como: 'faro_app' }),
      originales: originalesDeEntorno(RAIZ),
      limites,
      ...(process.env.FARO_ESPACIO ? { espacio: process.env.FARO_ESPACIO } : {}),
      porVisitante: process.env.FARO_ESPACIOS !== 'uno' && !process.env.FARO_ESPACIO,
      visitas: {
        horas: Number(process.env.FARO_ESPACIO_HORAS ?? 168), maximo: Number(process.env.FARO_ESPACIOS_MAXIMO ?? 300),
        ...(process.env.FARO_ESPACIO_SIN_USO_HORAS ? { seguirHoras: Number(process.env.FARO_ESPACIO_SIN_USO_HORAS) } : {}),
      },
    });
  }
  return plataformaEnFicheros({
    raiz: RAIZ, personas: PERSONAS_DEMO, limites, gestora: GESTORA_DEMO,
    rutas: Object.fromEntries(Object.entries({
      memoria: (process.env.FARO_MEMORIA), dudas: (process.env.FARO_DUDAS), empresas: (process.env.FARO_EMPRESAS), actas: (process.env.FARO_REUNIONES),
      frases: (process.env.FARO_FRASES), escritas: (process.env.FARO_ESCRITAS), sellos: (process.env.FARO_SELLOS), cumplimiento: (process.env.FARO_CUMPLIMIENTO),
      lunes: (process.env.FARO_LUNES), entrada: (process.env.FARO_ENTRADA),
    }).filter(([, v]) => v)),
    // Un formato que el código no entiende lo propone un modelo y el código lo comprueba. Con Claude simulado, no.
    ...(simulado() ? {} : { fuentes: { proponer: (muestra: string, correccion?: string) => proponerConClaude()(muestra, correccion) } }),
  });
}

/** Lo de este proceso: la plataforma (una conexión a la base, o los ficheros) y cuándo miró la carpeta por última vez. */
interface Proceso {
  plataforma: Promise<Plataforma>;
  modo: string;
  sincronizando?: Promise<void> | null;
  ultimaVez?: number;
  semana?: Promise<void>;
}
// En desarrollo Next recarga los módulos: lo del proceso vive en globalThis para no abrir otra conexión en cada cambio.
const g = globalThis as typeof globalThis & { __faroProceso?: Proceso };
if (g.__faroProceso && g.__faroProceso.modo !== (process.env.FARO_DATOS ?? 'ficheros')) delete g.__faroProceso;
const proceso: Proceso = (g.__faroProceso ??= { plataforma: crearPlataforma(), modo: process.env.FARO_DATOS ?? 'ficheros' });
export const plataforma = () => proceso.plataforma;

/** Lo de un espacio como esa persona (o como el sistema, con null). */
export async function hedgeDe(persona: string | null, espacio: string): Promise<Hedge> {
  return (await plataforma()).para({ espacio, persona });
}
/**
 * La sala de los ejemplos (/entrar) mira su propio espacio aunque haya una sesión en el tuyo: la página lo pide al empezar
 * (`enLaSalaDeEjemplos`) y vale para esa petición. Una caja por petición: `cache` de React solo vive dentro de una página.
 */
const sala = cache(() => ({ ejemplos: false }));
export function enLaSalaDeEjemplos() {
  sala().ejemplos = true;
}
/**
 * El espacio de quien pide: en la sala de los ejemplos, el de los ejemplos; si no, el de su sesión, el de sus datos, el de
 * los ejemplos o, si aún no tiene ninguno, el de la demo (solo para mirar).
 */
export const espacioActual = cache(async (): Promise<string> => {
  const demo = async () => (await plataforma()).espacioDemo();
  if (sala().ejemplos) return (await leerVisita('ejemplo'))?.espacio ?? demo();
  return (await leerSesion())?.espacio ?? (await leerVisita('tuyo'))?.espacio ?? (await leerVisita('ejemplo'))?.espacio ?? demo();
});
/** Lo de quien ha entrado (por su sesión); sin sesión, el sistema de su espacio. Dentro de una página, una vez por petición. */
export const hedge = cache(async (): Promise<Hedge> => {
  if (sala().ejemplos) return hedgeDe(null, await espacioActual());
  const s = await leerSesion();
  return hedgeDe(s?.usuario ?? null, s?.espacio ?? (await espacioActual()));
});
/** El sistema del espacio de quien pide: lo que no es de nadie (quién es quién en él). */
export const sistema = cache(async () => hedgeDe(null, await espacioActual()));

/**
 * El espacio de una visita: el que ya tiene si sigue vivo y, si no, uno nuevo (con espacios por visitante; cuenta para su
 * tope). Tus datos (`tuyo`) abre uno vacío, sin clientes (decisión 93); los ejemplos, una copia de la plantilla. Lo apunta
 * en la cookie de esa visita.
 */
export async function espacioParaEntrar(clase: ClaseVisita): Promise<EspacioAbierto | { error: string }> {
  const p = await plataforma();
  if (p.espacios === 'uno') return { espacio: await p.espacioDemo(), hasta: null };
  const ya = (await leerVisita(clase))?.espacio;
  if (ya) {
    const hasta = await p.espacioVivo(ya);
    if (hasta) return { espacio: ya, hasta: hasta === 'siempre' ? null : hasta };
  }
  // Cinco al día por navegador (su marca anónima), y los topes del día para todos juntos.
  const sitio = await p.topes.pedir('espacio', `navegador:${await marcaDelNavegador()}`);
  if (!sitio.ok) return { error: mensajeTope(sitio) };
  try {
    const nuevo = await p.abrirEspacio({ vacio: clase === 'tuyo' });
    await guardarVisita(clase, nuevo.espacio, nuevo.hasta);
    if (clase === 'ejemplo') await sembrarSemana(nuevo.espacio, true).catch((e) => console.error('[demo] no se han podido preparar las peticiones de ejemplo:', e));
    return nuevo;
  } catch (e) {
    if (e instanceof DemasiadosEspacios) return { error: e.message };
    throw e;
  }
}

/** Los topes de gasto (faro/plataforma): lo que cuesta se pide aquí antes de gastar. */
export const topes = async () => (await plataforma()).topes;
/** Lo que el agente pregunta antes de gastar en un modelo, para quien pregunta: null si cabe; si no, lo que se le dice. */
export const topeDe = (quien: string): PedirTope => async (recurso) => {
  const p = await (await topes()).pedir(recurso, quien);
  return p.ok ? null : mensajeTope(p);
};
/** Envuelve las llamadas a los modelos para que apunten lo que cuestan. */
export const gasto = async () => contarGasto(await topes());

export const frasesAprendidas = async () => (await hedge()).frases;
export const plantillasEscritas = async () => (await hedge()).escritas;
/** Lo que se sabe de la carpeta de la entidad: qué ha entrado y qué no (solo lo ve la entidad). */
export const carpeta = async () => (await hedge()).carpeta();
/** Los ficheros de la entidad que han puesto al día a un cliente o lo han dado de alta, del más antiguo al más nuevo. */
export const novedades = async () => (await hedge()).novedades.todas();

/**
 * El lunes de una gestora, al día: el que preparó el lote de la noche (pnpm lunes) con lo que haya cambiado después contado
 * por el código. Con Claude simulado, si nadie lo ha preparado, se simula la noche con el lote simulado y se guarda.
 */
export async function lunesDe(gestor: string, clientes: string[], hoy = new Date().toISOString().slice(0, 10)): Promise<Lunes & { cambiados: string[] }> {
  const h = await hedge();
  const ctx = { datos: await datos(), gestor, clientes, hoy };
  let guardado = await h.lunes.leer(gestor, semanaDe(hoy).desde);
  // Uno preparado con otras reglas (otra versión) ya no vale: sus motivos no son los de ahora.
  if (guardado && guardado.version !== VERSION_LUNES) guardado = null;
  if (!guardado && simulado()) {
    guardado = await lunesDeUnaVez(ctx, lotesSimulados());
    await h.lunes.guardar(guardado);
  }
  return lunesAlDia(guardado, ctx);
}

export const preguntaDe = async (recibo: string) => (await hedge()).turnos.pregunta(recibo);
export const reciboDe = async (id: string) => (await hedge()).turnos.recibo(id);
/** Los sellos (decisión 74): un enlace compartido sobrevive a un reinicio. */
export const sellos = async () => (await hedge()).sellos;
/** El registro de cumplimiento (decisión 75): un apunte por respuesta, encadenados; solo se añade. */
export const registroCumplimiento = async () => (await hedge()).cumplimiento;

/** En ficheros, la web lee la carpeta de la entidad como mucho cada 3 segundos; las peticiones a la vez esperan a la misma. */
async function sincronizar(p: Plataforma) {
  if (!p.sincronizar || p.modo === 'postgres') return;
  if (proceso.sincronizando) return proceso.sincronizando;
  if (Date.now() - (proceso.ultimaVez ?? 0) < 3000) return;
  proceso.sincronizando = p.sincronizar().then(() => undefined).finally(() => {
    proceso.sincronizando = null;
    proceso.ultimaVez = Date.now();
  });
  return proceso.sincronizando;
}

/** Los datos de quien ha entrado, al día con lo que la entidad haya dejado en su carpeta. */
export async function datos(): Promise<Datos> {
  await alDia();
  return (await hedge()).datos;
}

/** Antes de contestar: lo de la carpeta de la entidad leído (en ficheros) y, en la demo simulada, las peticiones de ejemplo. */
export async function alDia(): Promise<void> {
  const p = await plataforma();
  await sincronizar(p).catch((e) => console.error('Fuentes de la entidad:', e));
  // Con un solo espacio, una vez por arranque; con espacios por visitante, al abrir cada uno (espacioParaEntrar).
  if (p.espacios === 'uno') {
    await (proceso.semana ??= p.espacioDemo().then(sembrarSemana).catch((e) => console.error('[demo] no se han podido preparar las peticiones de ejemplo:', e)));
  }
}

/**
 * Para la demo (si aún no hay ningún mensaje): dos clientes piden algo a su gestora, de verdad y por el guardián, cada uno
 * como quien es. Así «Tu semana» enseña lo que es: quién la espera, y la cita por videollamada deja ver dónde va su enlace.
 * En un espacio de ejemplo, siempre (no usa el modelo); en el espacio único de la web local, solo con Claude simulado.
 */
async function sembrarSemana(espacio: string, deEjemplo = false): Promise<void> {
  if ((!deEjemplo && !simulado()) || (await (await hedgeDe(GESTORA_DEMO, espacio)).datos.hilos()).length) return;
  const de = async (cliente: string) => ({ datos: (await hedgeDe(cliente, espacio)).datos, cliente, controles: {} });
  await ejecutarHerramienta('derivar_a_gestor', { cartera: 'lucia', motivo: 'pide_gestor', resumen: 'Quiere hablar contigo de su fondo de deuda antes de fin de año: no sabe si dejarlo como está o traspasar una parte.' }, await de('lucia-m'));
  const huecos = await ejecutarHerramienta('huecos_gestor', {}, await de('cliente-b'));
  const inicio = huecos.ok ? (huecos.datos.dias as { huecos: { inicio: string }[] }[]).flatMap((x) => x.huecos)[0]?.inicio : undefined;
  if (inicio) await ejecutarHerramienta('pedir_cita', { inicio, tema: 'Qué hacer con el depósito cuando venza', modo: 'videollamada' }, await de('cliente-b'));
}
/** Las conversaciones de quien ha entrado: cada pregunta toma la que está en marcha, trabaja con una copia y la guarda o la suelta. */
export const conversaciones = async () => (await hedge()).conversaciones;
/** Los interruptores de un cliente, con la pausa general encima. */
export const controlesDe = async (cliente: string): Promise<Controles> => (await hedge()).controles.de(cliente);
/** Solo los del cliente, sin la pausa general (para la consola). */
export const controlesPropios = async (cliente: string): Promise<Controles> => (await hedge()).controles.propios(cliente);
export const pausaGeneral = async () => (await hedge()).controles.pausaGeneral();
/** La visita anterior a esta sesión: se fija la primera vez que la sesión abre la página. */
export const inicioVisita = async (sesion: string, cliente: string): Promise<string | null> => (await hedge()).visitas.inicio(sesion, cliente);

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
  const d = await datos();
  // El calendario es del banco: a quien invierte por su cuenta no se le avisa de él (no tiene «su banco» que opine).
  const ficha = await d.cliente(cliente);
  if (c.eventos !== false && ficha && !porSuCuenta(ficha)) {
    const hoy = new Date().toISOString().slice(0, 10);
    const hasta = new Date(Date.now() + DIAS_APERTURA * 864e5).toISOString().slice(0, 10);
    citas = ((await d.calendario())?.eventos ?? []).filter((e) => e.fecha >= hoy && e.fecha <= hasta).length;
  }
  // Lo apuntado que pide atención (decisión 60): un objetivo que se tuerce o algo que prometió su gestora.
  const vigilado = await ejecutarHerramienta('objetivos', {}, { datos: d, cliente, controles: c });
  const atencion = pideAtencion(vigilado.ok ? vigilado.datos : null, desde);
  const memoria = atencion.objetivos.length + atencion.compromisos.length + atencion.vigias.length;
  if (!extractos.length && !citas && !memoria) return null;
  return { ultimaVisita: desde, extractos, citas, dias: DIAS_APERTURA, ...(memoria ? { memoria } : {}) };
}
/** Da la vuelta a la pausa general; devuelve cómo queda. */
export const alternarPausaGeneral = async () => (await hedge()).controles.alternarPausaGeneral();
/** Cambia los interruptores de un cliente, de una vez. */
export const cambiarControles = async (cliente: string, f: (c: Controles) => Controles) => (await hedge()).controles.cambiar(cliente, f);
