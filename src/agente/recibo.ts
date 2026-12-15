import { createHash } from 'node:crypto';
import type { Cifra, Controles, Datos, ResultadoHerramienta } from '../herramientas';
import { ejecutarHerramienta, ejecutarHerramientaGestor } from '../herramientas';
import { VERSION_MOTOR } from '../motor';
import { VERSION_AFIRMACIONES } from './afirmaciones';
import type { Evidencias } from './auditor';
import { ejecutarGrafico, NOMBRE_HERRAMIENTA_GRAFICO } from './graficos';
import { ponerCifras, VERSION_REFERENCIAS } from './referencias';

/**
 * Cada respuesta se puede repetir (decisión 57). El recibo guarda lo que hace falta para rehacerla sin el modelo y
 * comprobar que sale lo mismo: las versiones del código, la huella de cada fichero del banco que cita, cada consulta al
 * motor con su entrada y la huella de su resultado, cada cifra citada (de qué consulta y en qué puesto) y el texto. Lo que
 * escribió el modelo, con sus referencias, también: con las mismas cifras, el texto sale igual letra a letra.
 *
 * Su id es la huella SHA-256 del recibo entero: si alguien cambia una coma, deja de cuadrar.
 */
export const VERSION_RECIBO = 1;

/** Consultas con efectos (abren un hilo, piden una cita, dejan un borrador): no se repiten nunca al comprobar. */
export const CON_EFECTOS = new Set(['crear_propuesta', 'derivar_a_gestor', 'pedir_cita', 'borrador_respuesta', 'apuntar_objetivo', 'olvidar_objetivo', 'apuntar_nota', 'apuntar_vigia', 'quitar_vigia', 'cerrar_reunion', 'subir_documento', 'copiar_posiciones']);
/** Consultas que leen lo que cambia con el uso (hilos, citas, agenda): se repiten, pero pueden dar otra cosa sin error. */
export const CON_ESTADO = new Set(['mensajes_gestor', 'mensajes_clientes', 'mis_clientes', 'huecos_gestor', 'mis_citas', 'preparar_reunion', 'objetivos', 'memoria_cliente', 'mis_compromisos', 'vigias', 'acta_reunion']);

/** Una consulta hecha en la conversación: qué se pidió, qué huella tuvo lo que dio y qué cifras apuntó. */
export interface LlamadaHecha {
  nombre: string;
  entrada: unknown;
  huella: string;
  /** Sus cifras en `conv.evidencias.cifras`, de `desde` a `hasta` (sin incluir). */
  desde: number;
  hasta: number;
}

/** Quién preguntaba: el cliente (con los interruptores de su gestor) o la gestora (con sus clientes). */
export type Quien = { cliente: string; controles?: Controles } | { gestor: string; clientes: string[] };

export interface Recibo {
  version: typeof VERSION_RECIBO;
  id: string;
  /** El día de la conversación, si se fijó (las consultas se repiten con ese mismo día). */
  hoy: string | null;
  quien: Quien;
  via: string;
  versiones: { motor: string; prompt: string; modelo: string; referencias: string; afirmaciones: string };
  /** Los ficheros del banco que respaldan las cifras citadas, con la huella de sus bytes. */
  fuentes: { fichero: string; huella: string | null }[];
  /** Las consultas al motor de las que salen las cifras citadas, en su orden. */
  llamadas: { nombre: string; entrada: unknown; huella: string }[];
  /** Cada cifra citada: su consulta (posición en `llamadas`) y su puesto entre las cifras de esa consulta. */
  cifras: { id: string; nombre?: string; valor: string; unidad: string; llamada: number; puesto: number }[];
  /** Lo que escribió el modelo, con referencias. Las respuestas fijas no lo tienen. */
  borrador?: string;
  /** La respuesta fija que se usó, para rehacerla. */
  plantilla?: string;
  texto: string;
}

/** JSON con las claves ordenadas: el mismo objeto da siempre los mismos bytes. */
export function canonico(x: unknown): string {
  if (x === undefined) return 'null';
  if (x === null || typeof x !== 'object') return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(canonico).join(',')}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`).join(',')}}`;
}

export const huella = (x: unknown) => createHash('sha256').update(typeof x === 'string' ? x : canonico(x)).digest('hex');
const huellaBytes = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** La huella de lo que dio una consulta: sus datos y sus cifras (con su evidencia). */
export const huellaResultado = (r: Extract<ResultadoHerramienta, { ok: true }>) =>
  huella({ datos: r.datos, cifras: r.cifras.map((c) => ({ id: c.id, valor: c.valor, unidad: c.unidad, evidencias: c.evidencias })) });

/** Apunta una consulta en la conversación. Se llama justo después de añadir sus cifras a las evidencias. */
export function apuntarLlamada(llamadas: LlamadaHecha[], nombre: string, entrada: unknown, r: Extract<ResultadoHerramienta, { ok: true }>, desde: number) {
  llamadas.push({ nombre, entrada, huella: huellaResultado(r), desde, hasta: desde + r.cifras.length });
}

/** Los ficheros que cita una cifra. */
const ficheros = (c: Cifra) => c.evidencias.flatMap((e) => ('fichero' in e && typeof e.fichero === 'string' ? [e.fichero] : []));

/**
 * El recibo de una respuesta. `citadas` son las cifras que cita (con su nombre si las citó el modelo) y `borrador`, lo que
 * escribió el modelo antes de poner los números.
 */
export async function hacerRecibo(a: {
  ev: Evidencias; citadas: (Cifra & { nombre?: string })[]; texto: string; borrador?: string; plantilla?: string;
  hoy?: string; quien: Quien; via: string; prompt: string; modelo: string; datos: Datos;
}): Promise<Recibo> {
  const llamadas = a.ev.llamadas ?? [];
  const usadas: number[] = [];
  const llamadaDe = (i: number) => llamadas.findIndex((l) => l.desde <= i && i < l.hasta);
  const posicion = (c: Cifra & { nombre?: string }) => {
    if (c.nombre !== undefined && a.ev.refs?.[c.nombre] !== undefined) return a.ev.refs[c.nombre]!;
    const i = a.ev.cifras.indexOf(c);
    if (i >= 0) return i;
    for (let k = a.ev.cifras.length - 1; k >= 0; k--) if (a.ev.cifras[k]!.id === c.id && a.ev.cifras[k]!.valor === c.valor) return k;
    return -1;
  };
  const enLlamada = (i: number) => {
    const k = llamadaDe(i);
    if (k < 0) return null;
    if (!usadas.includes(k)) usadas.push(k);
    return { k, puesto: i - llamadas[k]!.desde };
  };
  const cifras: Recibo['cifras'] = [];
  for (const c of a.citadas) {
    const sitio = enLlamada(posicion(c));
    if (sitio) cifras.push({ id: c.id, ...(c.nombre ? { nombre: c.nombre } : {}), valor: c.valor, unidad: c.unidad, llamada: sitio.k, puesto: sitio.puesto });
  }
  // Las referencias del borrador que no son cifras citadas (un gráfico, por ejemplo) también hacen falta para rehacerlo.
  const referencias: Record<string, { llamada: number; puesto: number }> = {};
  for (const m of a.borrador?.matchAll(/\{([A-Za-z][A-Za-z0-9_.:-]*(?:#\d+)?)(?:\|[^}\s]{1,4})?\}/g) ?? []) {
    const i = a.ev.refs?.[m[1]!];
    const sitio = i === undefined ? null : enLlamada(i);
    if (sitio) referencias[m[1]!] = { llamada: sitio.k, puesto: sitio.puesto };
  }
  // Todas las consultas de este turno, citen o no una cifra: el texto también sale de ellas (una nota, un nombre, una lista
  // de clientes). Quien repite la cuenta las repite todas, y quien decide si la respuesta se puede compartir las ve todas.
  if (a.ev.turnoLlamadas !== undefined) for (let k = a.ev.turnoLlamadas; k < llamadas.length; k++) if (!usadas.includes(k)) usadas.push(k);
  usadas.sort((x, y) => x - y);
  const nueva = (k: number) => usadas.indexOf(k);
  for (const c of cifras) c.llamada = nueva(c.llamada);
  const nombres = Object.entries(referencias).filter(([n]) => !cifras.some((c) => c.nombre === n));
  for (const [nombre, s] of nombres) {
    const c = a.ev.cifras[llamadas[s.llamada]!.desde + s.puesto]!;
    cifras.push({ id: c.id, nombre, valor: c.valor, unidad: c.unidad, llamada: nueva(s.llamada), puesto: s.puesto });
  }

  const nombresFicheros = [...new Set(a.citadas.flatMap(ficheros))].sort();
  const fuentes = await Promise.all(nombresFicheros.map(async (fichero) => {
    const d = await a.datos.documento?.(fichero).catch(() => null);
    return { fichero, huella: d ? huellaBytes(d.bytes) : null };
  }));

  const sinId: Omit<Recibo, 'id'> = {
    version: VERSION_RECIBO, hoy: a.hoy ?? null, quien: a.quien, via: a.via,
    versiones: { motor: VERSION_MOTOR, prompt: a.prompt, modelo: a.modelo, referencias: VERSION_REFERENCIAS, afirmaciones: VERSION_AFIRMACIONES },
    fuentes,
    llamadas: usadas.map((k) => ({ nombre: llamadas[k]!.nombre, entrada: llamadas[k]!.entrada, huella: llamadas[k]!.huella })),
    cifras,
    ...(a.borrador !== undefined ? { borrador: a.borrador } : {}),
    ...(a.plantilla ? { plantilla: a.plantilla } : {}),
    texto: a.texto,
  };
  return { ...sinId, id: huella(sinId) };
}

/** Lo que dice la comprobación de un recibo. */
export interface ComprobacionRecibo {
  /** Todo cuadra: el recibo está entero, los ficheros son los mismos, cada consulta da lo mismo y el texto sale igual. */
  ok: boolean;
  /** La huella del recibo es la suya: nadie lo ha tocado. */
  integro: boolean;
  fuentes: { fichero: string; estado: 'igual' | 'cambiado' | 'no_esta' | 'sin_huella' }[];
  llamadas: { nombre: string; estado: 'igual' | 'distinta' | 'error' | 'con_efectos'; estadoCambia?: boolean }[];
  cifras: { id: string; estado: 'igual' | 'distinta' | 'sin_repetir' }[];
  /** El texto rehecho: con el borrador del modelo y las cifras de ahora, o con la misma respuesta fija. */
  texto: 'igual' | 'distinto' | 'sin_repetir';
  /** En una frase, para enseñarla. */
  resumen: string;
}

/** Las versiones del código de ahora, para decir si el recibo se hizo con otras. */
export const versionesActuales = () => ({ motor: VERSION_MOTOR, referencias: VERSION_REFERENCIAS, afirmaciones: VERSION_AFIRMACIONES });

/**
 * Comprueba un recibo: rehace cada consulta con la misma entrada y el mismo día, compara huellas y cifras, mira los ficheros
 * y rehace el texto. Las consultas con efectos no se repiten. `rehacerPlantilla` rehace una respuesta fija (plantillas.ts).
 */
export async function comprobarRecibo(
  r: Recibo,
  datos: Datos,
  rehacerPlantilla?: (plantilla: string, quien: Quien, hoy: string | null) => Promise<string | null>,
): Promise<ComprobacionRecibo> {
  const { id, ...sinId } = r;
  const integro = huella(sinId) === id;

  const fuentes: ComprobacionRecibo['fuentes'] = await Promise.all(r.fuentes.map(async (f) => {
    if (!f.huella) return { fichero: f.fichero, estado: 'sin_huella' as const };
    const d = await datos.documento?.(f.fichero).catch(() => null);
    return { fichero: f.fichero, estado: !d ? ('no_esta' as const) : huellaBytes(d.bytes) === f.huella ? ('igual' as const) : ('cambiado' as const) };
  }));

  const hoy = r.hoy ?? undefined;
  const ejecutar = 'cliente' in r.quien
    ? ((q) => (n: string, e: unknown) => ejecutarHerramienta(n, e, { datos, cliente: q.cliente, ...(hoy ? { hoy } : {}), ...(q.controles ? { controles: q.controles } : {}) }))(r.quien)
    : ((q) => (n: string, e: unknown) => ejecutarHerramientaGestor(n, e, { datos, gestor: q.gestor, clientes: q.clientes, ...(hoy ? { hoy } : {}) }))(r.quien);
  const rehechas: (Cifra[] | null)[] = [];
  const llamadas: ComprobacionRecibo['llamadas'] = [];
  for (const l of r.llamadas) {
    if (CON_EFECTOS.has(l.nombre)) {
      llamadas.push({ nombre: l.nombre, estado: 'con_efectos' });
      rehechas.push(null);
      continue;
    }
    const res = l.nombre === NOMBRE_HERRAMIENTA_GRAFICO
      ? await ejecutarGrafico({ ...(l.entrada as object), repetir: true }, { bloque: null, vistos: [] }, ejecutar)
      : await ejecutar(l.nombre, l.entrada);
    if (!res.ok) {
      llamadas.push({ nombre: l.nombre, estado: 'error' });
      rehechas.push(null);
      continue;
    }
    llamadas.push({ nombre: l.nombre, estado: huellaResultado(res) === l.huella ? 'igual' : 'distinta', ...(CON_ESTADO.has(l.nombre) ? { estadoCambia: true } : {}) });
    rehechas.push(res.cifras);
  }

  const cifras: ComprobacionRecibo['cifras'] = r.cifras.map((c) => {
    const ahora = rehechas[c.llamada]?.[c.puesto];
    if (!rehechas[c.llamada]) return { id: c.id, estado: 'sin_repetir' };
    return { id: c.id, estado: ahora && ahora.id === c.id && ahora.valor === c.valor && ahora.unidad === c.unidad ? 'igual' : 'distinta' };
  });

  // El texto: con lo que escribió el modelo y las cifras de ahora, el código lo vuelve a escribir.
  let texto: ComprobacionRecibo['texto'] = 'sin_repetir';
  if (r.borrador !== undefined) {
    if (r.cifras.every((c) => rehechas[c.llamada]?.[c.puesto])) {
      const ev: Evidencias = { cifras: [], datos: [], usuario: [], refs: {} };
      for (const c of r.cifras) {
        if (!c.nombre) continue;
        ev.refs![c.nombre] = ev.cifras.length;
        ev.cifras.push(rehechas[c.llamada]![c.puesto]!);
      }
      // El gráfico va ya escrito en el borrador (con ids, sin números): se compara tal cual.
      texto = ponerCifras(r.borrador, ev).texto === r.texto ? 'igual' : 'distinto';
    }
  } else if (r.plantilla && rehacerPlantilla && !r.llamadas.some((l) => CON_EFECTOS.has(l.nombre))) {
    const otra = await rehacerPlantilla(r.plantilla, r.quien, r.hoy);
    if (otra !== null) texto = otra === r.texto ? 'igual' : 'distinto';
  }

  // Lo que lee hilos, citas o la agenda puede dar otra cosa sin que nada esté mal: eso no cuenta en contra.
  const vivo = llamadas.some((l) => l.estadoCambia);
  const malas = llamadas.filter((l) => (l.estado === 'distinta' && !l.estadoCambia) || l.estado === 'error').length + cifras.filter((c) => c.estado === 'distinta').length;
  const ok = integro && malas === 0 && fuentes.every((f) => f.estado === 'igual' || f.estado === 'sin_huella') && (texto !== 'distinto' || vivo);
  return { ok, integro, fuentes, llamadas, cifras, texto, resumen: resumir({ integro, fuentes, llamadas, cifras, texto }) };
}

function resumir(c: Omit<ComprobacionRecibo, 'ok' | 'resumen'>): string {
  if (!c.integro) return 'El recibo no cuadra con su huella: alguien lo ha cambiado.';
  const partes: string[] = [];
  const iguales = c.llamadas.filter((l) => l.estado === 'igual').length;
  const n = c.llamadas.length;
  partes.push(n === 0 ? 'No necesitó consultas al motor' : iguales === n ? `${n === 1 ? 'La consulta' : `Las ${n} consultas`} al motor ${n === 1 ? 'da' : 'dan'} lo mismo` : `${iguales} de ${n} consultas al motor dan lo mismo`);
  const cambiadas = c.fuentes.filter((f) => f.estado !== 'igual' && f.estado !== 'sin_huella');
  if (c.fuentes.length) partes.push(cambiadas.length ? `${cambiadas.length === 1 ? 'un fichero del banco ha cambiado' : `${cambiadas.length} ficheros del banco han cambiado`} desde entonces` : `${c.fuentes.length === 1 ? 'el fichero del banco es el mismo' : `los ${c.fuentes.length} ficheros del banco son los mismos`}`);
  const ci = c.cifras.filter((x) => x.estado === 'igual').length;
  if (c.cifras.length) partes.push(ci === c.cifras.length ? `${ci === 1 ? 'la cifra sale igual' : `las ${ci} cifras salen iguales`}` : `${ci} de ${c.cifras.length} cifras salen iguales`);
  if (c.texto === 'igual') partes.push('y el texto sale igual, letra a letra');
  if (c.texto === 'distinto') partes.push('pero el texto ya no sale igual');
  const efectos = c.llamadas.filter((l) => l.estado === 'con_efectos').length;
  if (efectos) partes.push(`(${efectos === 1 ? 'una consulta no se repite' : `${efectos} consultas no se repiten`}: ${efectos === 1 ? 'envió algo' : 'enviaron algo'} a tu gestor)`);
  return `${partes.join(', ').replace(', y el', ' y el').replace(', pero', ', pero')}.`;
}
