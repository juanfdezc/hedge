import Decimal from 'decimal.js';
import { eur, nivel, pct } from 'faro/formato';
import type { CifraCompartida } from './RespuestaCompartida';

export type Evidencia =
  | { tipo: 'excel'; fichero: string; filas: number[] }
  | { tipo: 'pdf'; fichero: string; pagina: number }
  | { tipo: 'norma' | 'supuesto' | 'entidad'; texto: string }
  | { tipo: 'apuntado'; quien: string; texto: string }
  | { tipo: 'publico'; organismo: string; texto: string; url: string };

/** Una cifra citada: `fuente` es la versión técnica (gestor) y `explicacion`, la misma en palabras (cliente). */
export interface CifraCitada {
  id: string;
  nombre?: string | null;
  etiqueta: string;
  valor: string;
  unidad: string;
  fuente: string;
  explicacion?: string[];
  evidencias?: Evidencia[];
  calculo?: string;
}

export interface Paso { id: string; nombre: string; ok?: boolean; mensaje?: string }

/** Una palabra del glosario en la respuesta (decisión 61): se toca y dice qué significa, sin modelo. */
export interface Palabra { id: string; termino: string; definicion: string; forma: string; conCifra: boolean }

export interface Traza {
  llamadas: { nombre: string; ok: boolean }[];
  reescrituras: number;
  bloqueada: boolean;
  auditadas: number;
  ms: number;
  modelo: string;
  via?: string;
  enrutador?: string | null;
}

/** Respuesta del gestor que llega sola al chat: palabras suyas, tal cual, sin pasar por el modelo. */
export interface AvisoGestor {
  id: string;
  hilo: string;
  de: 'gestor' | 'faro';
  quien: string;
  texto: string;
  cuando: string;
  sobre: string;
  original: string;
  calendario?: string;
  videollamada?: string;
  compartida?: { pregunta: string | null; texto: string; comprobada: string; cifras: CifraCompartida[] };
}

export interface Turno {
  aviso?: AvisoGestor;
  /** Faro ha abierto la conversación sin que el cliente preguntara («Mientras no mirabas»). */
  apertura?: boolean;
  pregunta: string;
  texto: string;
  pasos: Paso[];
  reescrituras: string[][];
  cifras: CifraCitada[];
  traza?: Traza;
  /** La huella de su recibo: con ella se repite la cuenta (decisión 57). */
  recibo?: string | null;
  /** El cliente con el que la gestora puede compartir esta respuesta, si habla solo de él (decisión 84). */
  compartirCon?: { alias: string; nombre: string } | null;
  /** Lo que Faro acaba de ofrecer («¿Quieres ver…?»): un botón con el «sí» ya escrito, que responde sin modelo. */
  oferta?: { plantilla: string; texto: string } | null;
  /** Varias respuestas fijas para elegir (las horas libres de su gestora): un botón cada una. */
  opciones?: { plantilla: string; texto: string }[];
  /** El cliente ha dicho «Ahora no»: el botón se va. */
  sinOferta?: boolean;
  /** Las palabras del glosario de la respuesta y la que tiene abierta. */
  palabras?: Palabra[];
  abierta?: string | null;
  error?: string;
  hecho: boolean;
}

/** Una conversación de la lista (decisión 88). */
export interface EnLista { id: string; titulo: string; creada: string; cambiada: string; archivada: string | null; turnos: number }

/** Lo que vio en un turno, tal cual lo guardó el servidor: al volver se pinta igual, sin calcular nada. */
export interface Visto { cuando: string; pregunta: string | null; apertura?: boolean; vista: Record<string, unknown> }

export interface Comprobada {
  ok: boolean;
  resumen: string;
  fuentes: { fichero: string; estado: string }[];
  llamadas: { estado: string }[];
  texto: string;
}

export function turnoDeVisto(v: Visto, ultimo: boolean): Turno {
  const d = v.vista as {
    texto?: string; marcado?: string | null; cifras?: CifraCitada[]; traza?: Traza;
    recibo?: string | null; compartirCon?: Turno['compartirCon']; oferta?: Turno['oferta'];
    opciones?: Turno['opciones']; palabras?: Palabra[];
  };
  return {
    ...(v.apertura ? { apertura: true } : {}),
    pregunta: v.pregunta ?? '',
    texto: d.marcado ?? d.texto ?? '',
    pasos: (d.traza?.llamadas ?? []).map((l, i) => ({ id: `${i}`, nombre: l.nombre, ok: l.ok })),
    reescrituras: [],
    cifras: d.cifras ?? [],
    ...(d.traza ? { traza: d.traza } : {}),
    recibo: d.recibo ?? null,
    compartirCon: d.compartirCon ?? null,
    // Solo la última respuesta deja su oferta a la vista: las de antes ya no esperan un «sí».
    oferta: ultimo ? (d.oferta ?? null) : null,
    opciones: ultimo ? (d.opciones ?? []) : [],
    palabras: d.palabras ?? [],
    hecho: true,
  };
}

export function cuandoFue(iso: string): string {
  const d = new Date(iso);
  const hoy = new Date();
  const ayer = new Date(hoy.getTime() - 86_400_000);
  const hora = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === hoy.toDateString()) return `hoy, ${hora}`;
  if (d.toDateString() === ayer.toDateString()) return `ayer, ${hora}`;
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

export const NOMBRES: Record<string, string> = {
  resumen_cartera: 'Resumen de la cartera',
  posiciones: 'Posiciones y lotes',
  movimientos: 'Movimientos',
  rentabilidad: 'Rentabilidad',
  fiscalidad: 'Fiscalidad del año',
  comparar_con_modelo: 'Comparación con la cartera modelo',
  simular_operacion: 'Simulación con el motor',
  crear_propuesta: 'Propuesta para tu gestor',
  derivar_a_gestor: 'Mensaje para tu gestor',
  mensajes_gestor: 'Mensajes con tu gestor',
  eventos: 'Calendario del banco',
  vision_comite: 'Visión del comité',
  mis_clientes: 'Tus clientes de un vistazo',
  mensajes_clientes: 'Mensajes de tus clientes',
  borrador_respuesta: 'Borrador para que lo revises',
  quien_tiene: 'Quién lo tiene',
  oportunidades_fiscales: 'Ganancias y pérdidas por compensar',
  ficha_producto: 'Ficha del producto (KID)',
  comparar_productos: 'Comparación de costes',
  costes_cartera: 'Costes de tus productos',
  huecos_gestor: 'Agenda de tu gestora',
  pedir_cita: 'Petición de cita',
  mis_citas: 'Tus citas',
};

/** Faro de la gestora: habla de sus clientes por alias (el modelo no ve nombres) y la pantalla pone el nombre. */
export function conNombres(texto: string, nombres: Record<string, string>): string {
  // Las marcas de las cifras llevan el alias en su nombre («⟦lucia-m.resumen…⟧»): esas no se tocan. Sin mirar mayúsculas:
  // a principio de frase el modelo escribe «Lucia-m».
  return texto.split(/(⟦[^⟧]*⟧)/).map((trozo) => (trozo.startsWith('⟦') ? trozo : Object.entries(nombres).reduce(
    (t, [alias, nombre]) => t.replace(new RegExp(`\\b${alias.replace(/[-]/g, '\\-')}\\b`, 'gi'), nombre), trozo,
  ))).join('');
}

/** Una cifra que el código puso en el texto, con su marca: «⟦nombre⟧28.910,04 €⟦/⟧». */
export const MARCA = /⟦([^⟧/][^⟧]*)⟧(.*?)⟦\/⟧/;

/**
 * Las formas en que una cifra del motor ("28910.04") puede aparecer en el texto: la exacta ("28.910,04") y la redondeada
 * ("28.910"). Una cifra entera ("25") solo tiene la exacta: así el «25 %» de una probabilidad no se lo lleva un −25,0 %.
 */
export function formas(c: CifraCitada): { f: string; exacta: boolean }[] {
  const v = new Decimal(c.valor).abs();
  const dec = c.valor.split('.')[1]?.length ?? 0;
  // La exacta y después cada redondeo que se puede leer (3,97 → «4,0» y «4»), de la mitad hacia arriba como el formato.
  const f = Array.from({ length: dec + 1 }, (_, i) => {
    const [ent = '', d] = v.toFixed(dec - i, Decimal.ROUND_HALF_UP).split('.');
    return { f: ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d ? `,${d}` : ''), exacta: i === 0 };
  });
  return f.filter((x, i) => f.findIndex((y) => y.f === x.f) === i);
}

/** La cifra como se lee: «28.910,04 €», «79,0 %». */
export function valorDe(c: CifraCitada): string {
  if (c.unidad === 'EUR') return eur(c.valor);
  if (c.unidad === '%') return pct(c.valor);
  if (c.unidad === 'nivel') return nivel(c.valor);
  if (c.unidad === 'dias') return `${c.valor} ${c.valor === '1' ? 'día' : 'días'}`;
  return `${c.valor.replace('.', ',')} ${c.unidad}`;
}

/** Lo que oye el cliente al repetir la cuenta: sin motor ni huellas, con su extracto. */
export function enClaro(c: Comprobada): string {
  if (c.ok) {
    const fichero = c.fuentes.length ? (c.fuentes.length === 1 ? 'con el mismo documento de tu banco' : `con los mismos ${c.fuentes.length} documentos de tu banco`) : 'con los mismos datos';
    return `He repetido la cuenta ${fichero}: sale lo mismo, cifra a cifra${c.texto === 'igual' ? ', y la respuesta también' : ''}.`;
  }
  if (c.fuentes.some((f) => f.estado === 'cambiado' || f.estado === 'no_esta')) return 'Al repetir la cuenta no sale igual: tu banco ha mandado datos nuevos desde esta respuesta. Pregúntamelo otra vez y te lo digo con lo de hoy.';
  return 'Al repetir la cuenta no sale igual. Pregúntamelo otra vez y lo miro de nuevo.';
}

/** Lee un stream Server-Sent Events tolerando CRLF y bloques finales sin salto doble. */
export async function* leerSse(r: Response): AsyncGenerator<{ evento: string; datos: any }> {
  const lector = r.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const sacar = () => {
    const out: { evento: string; datos: any }[] = [];
    let m: RegExpExecArray | null;
    while ((m = /\r?\n\r?\n/.exec(buf))) {
      const bloque = buf.slice(0, m.index);
      buf = buf.slice(m.index + m[0].length);
      const evento = /^event: (.+)$/m.exec(bloque)?.[1]?.trim();
      const datos = /^data: (.+)$/m.exec(bloque)?.[1]?.trim();
      if (evento && datos) out.push({ evento, datos: JSON.parse(datos) });
    }
    return out;
  };
  while (true) {
    const { done, value } = await lector.read();
    if (done) {
      buf += dec.decode();
      if (buf.trim()) buf += '\n\n';
      for (const x of sacar()) yield x;
      break;
    }
    buf += dec.decode(value, { stream: true });
    for (const x of sacar()) yield x;
  }
}
