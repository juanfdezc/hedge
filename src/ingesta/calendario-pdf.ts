import { getDocumentProxy } from 'unpdf';
import type { Calendario, EventoCalendario } from '../herramientas/tipos';

/**
 * Lee el calendario de eventos de un informe del banco (decisión 80): la tabla «fecha · evento · qué esperamos · impacto».
 * Sin modelo: usa la posición de cada trozo de texto en la página, así las cuatro columnas no se mezclan aunque una celda
 * ocupe varias líneas. Lo que no entiende (una fecha como «todo el periodo») no se inventa: se deja fuera y se dice.
 * El tipo de cita y las clases de activo que toca salen de palabras clave: son un supuesto, y se usan solo para ordenar.
 */

interface Trozo { x: number; y: number; ancho: number; texto: string }
interface Linea { y: number; trozos: Trozo[] }

export interface CalendarioLeido {
  /** null si el documento no trae una tabla de calendario que se entienda. */
  calendario: Calendario | null;
  /** Filas que no se han podido fechar y lo que conviene saber. */
  avisos: string[];
}

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const CABECERA = [
  /\b(fecha|cuando|dia|date)\b/,
  /\b(evento|cita|hito|acontecimiento|event)\b/,
  /\b(esperamos|prevision|expectativa|esperado|expected|escenario)\b/,
  /\b(impacto|efecto|impact)\b/,
];
const FIN_TABLA = /^(fuente|fuentes|nota|notas|source)\b/;
const MESES: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
const MES_LARGO = /\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/;
const dos = (n: number) => String(n).padStart(2, '0');
const ultimoDia = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

/** Los trozos de texto de cada página, con su posición (el origen está abajo a la izquierda, como en el PDF). */
async function trozosPorPagina(contenido: Uint8Array): Promise<Trozo[][]> {
  const pdf = await getDocumentProxy(new Uint8Array(contenido));
  const paginas: Trozo[][] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const tc = await (await pdf.getPage(n)).getTextContent();
    const trozos: Trozo[] = [];
    for (const it of tc.items as { str?: string; transform?: number[]; width?: number }[]) {
      if (!it.str?.trim() || !it.transform) continue;
      trozos.push({ x: it.transform[4]!, y: it.transform[5]!, ancho: it.width ?? 0, texto: it.str });
    }
    paginas.push(trozos);
  }
  return paginas;
}

/** Junta los trozos que están a la misma altura. De arriba abajo y, en cada línea, de izquierda a derecha. */
function lineasDe(trozos: Trozo[]): Linea[] {
  const lineas: Linea[] = [];
  for (const t of [...trozos].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const l = lineas.find((x) => Math.abs(x.y - t.y) <= 2);
    if (l) l.trozos.push(t);
    else lineas.push({ y: t.y, trozos: [t] });
  }
  for (const l of lineas) l.trozos.sort((a, b) => a.x - b.x);
  return lineas;
}

/** El texto de unos trozos seguidos: con espacio solo si hay hueco (una ligadura como «fi» llega partida y pegada). */
function unir(trozos: Trozo[]): string {
  let out = '';
  let fin = 0;
  for (const t of trozos) {
    out += out && t.x - fin > 1.2 && !/\s$/.test(out) && !/^\s/.test(t.texto) ? ` ${t.texto}` : t.texto;
    fin = t.x + t.ancho;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Las líneas de una celda: un guion al final de línea une la palabra partida. */
const celda = (lineas: string[]) =>
  lineas.reduce((s, l) => (!s ? l : /[‐-]$/.test(s) && /^[a-záéíóúñ]/.test(l) ? s.slice(0, -1) + l : /\d-$/.test(s) && /^\d/.test(l) ? s + l : `${s} ${l}`), '').trim();

/** La fecha de una celda. `anio` es el del apartado de la tabla; si no lo hay, sale de cuándo se publicó. */
export function fechaDeCelda(texto: string, anio: number | null, publicado: string): { fecha: string; aproximada: boolean } | null {
  const t = sinTildes(texto).replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
  const pubAnio = Number(publicado.slice(0, 4));
  const pubMes = Number(publicado.slice(5, 7));
  // Sin año escrito: el del apartado; si tampoco, el de publicación, o el siguiente si el mes ya pasó.
  const anioDe = (mes: number) => anio ?? (mes < pubMes ? pubAnio + 1 : pubAnio);
  const iso = (a: number, m: number, d: number) => `${a}-${dos(m)}-${dos(Math.min(d, ultimoDia(a, m)))}`;
  const mesDe = (s: string | undefined) => (s ? MESES[s.slice(0, 3)] : undefined);

  const numerica = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(t);
  if (numerica) {
    const m = Number(numerica[2]);
    if (m < 1 || m > 12) return null;
    const a = numerica[3] ? Number(numerica[3].length === 2 ? `20${numerica[3]}` : numerica[3]) : anioDe(m);
    return { fecha: iso(a, m, Number(numerica[1])), aproximada: false };
  }
  if (/\bfin(al|ales)? de(l)? ano\b/.test(t)) return { fecha: iso(anio ?? pubAnio, 12, 31), aproximada: true };
  const parte = /\b(inicio|inicios|principio|principios|comienzo|comienzos|mediados|final|finales|fin)\s+de\s+([a-z]{3,})/.exec(t);
  if (parte && mesDe(parte[2])) {
    const m = mesDe(parte[2])!;
    const d = /^(inic|princ|comien)/.test(parte[1]!) ? 1 : parte[1] === 'mediados' ? 15 : 31;
    return { fecha: iso(anioDe(m), m, d), aproximada: true };
  }
  const dia = /\b(\d{1,2})(?:\s*(?:-|–|y|al?)\s*\d{1,2})?\s*(?:de\s+)?([a-z]{3,})\b(?:\s+(?:de\s+)?(20\d\d))?/.exec(t);
  if (dia && mesDe(dia[2])) {
    const m = mesDe(dia[2])!;
    return { fecha: iso(dia[3] ? Number(dia[3]) : anioDe(m), m, Number(dia[1])), aproximada: false };
  }
  // Solo el mes («Marzo», «Abril y mayo»): a mediados del primero, aproximada.
  const mes = MES_LARGO.exec(t) ?? /\b(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\b/.exec(t);
  if (mes) {
    const m = mesDe(mes[1])!;
    return { fecha: iso(anioDe(m), m, 15), aproximada: true };
  }
  return null;
}

/** Qué tipo de cita es, por palabras de su nombre. Un supuesto: solo sirve para ordenar y para elegir qué se enseña. */
export function tipoDeEvento(evento: string): EventoCalendario['tipo'] {
  const t = sinTildes(evento);
  if (/\bcomite\b/.test(t)) return 'comite';
  if (/\b(elecci\w+|presupuesto\w*|congreso|parlamento|referendum|votacion|legislativ\w+|presidencial\w*)\b/.test(t)) return 'politica';
  if (/\b(ipc|inflacion|empleo|pib|paro|pmi)\b/.test(t)) return 'dato';
  // Unas actas o una salida a bolsa no son una reunión de política monetaria, aunque nombren a un banco central.
  if (/\b(actas|opv|salida a bolsa)\b/.test(t)) return 'mercado';
  if (/\b(fed|bce|boe|boj|reserva federal|banco de (inglaterra|japon|china|espana|canada)|banco central|banco nacional)\b/.test(t)) return 'banco_central';
  return 'mercado';
}

/** Las clases de activo que nombra la cita. Si no nombra ninguna, ninguna: no se supone a quién toca. */
export function clasesDeEvento(texto: string): EventoCalendario['clases'] {
  const t = sinTildes(texto);
  const clases: EventoCalendario['clases'] = [];
  if (/\b(duracion|renta fija|deuda|bonos?|prima de riesgo|credito|tipos?( de interes)?)\b/.test(t)) clases.push('renta_fija');
  if (/\b(bolsas?|renta variable|acciones|tecnolog\w+|consumo|beneficios|resultados|valoraciones|ia)\b/.test(t)) clases.push('renta_variable');
  if (/\b(brent|petroleo|crudo|materias primas)\b/.test(t)) clases.push('alternativos');
  if (/\boro\b/.test(t)) clases.push('oro');
  return clases;
}

/** La fecha en que se publicó: la primera que aparece escrita en la primera página («18 de noviembre de 2026»). */
function publicadoEn(lineas: string[]): string | null {
  for (const l of lineas) {
    const t = sinTildes(l);
    const m = /\b(\d{1,2})\s+de\s+([a-z]{3,})\s+de\s+(20\d\d)\b/.exec(t);
    if (m && MESES[m[2]!.slice(0, 3)]) return `${m[3]}-${dos(MESES[m[2]!.slice(0, 3)]!)}-${dos(Number(m[1]))}`;
    const n = /\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/.exec(t);
    if (n) return `${n[3]}-${dos(Number(n[2]))}-${dos(Number(n[1]))}`;
  }
  return null;
}

export async function leerCalendarioPdf(contenido: Uint8Array, op: { fichero: string; hoy?: string }): Promise<CalendarioLeido> {
  let paginas: Trozo[][];
  try {
    paginas = await trozosPorPagina(contenido);
  } catch {
    return { calendario: null, avisos: [] };
  }
  const avisos: string[] = [];
  const lineasPagina = paginas.map(lineasDe);
  const publicado = publicadoEn((lineasPagina[0] ?? []).map((l) => unir(l.trozos))) ?? op.hoy ?? new Date().toISOString().slice(0, 10);
  const eventos: EventoCalendario[] = [];
  const sinFecha: string[] = [];
  let pagina = 0;

  lineasPagina.forEach((lineas, n) => {
    // La cabecera: una línea con cuatro títulos (fecha, evento, previsión, impacto), de izquierda a derecha.
    // Sus trozos se juntan en títulos por los huecos: «Qué esperamos» puede llegar entero o palabra a palabra.
    let inicios: number[] = [];
    const cab = lineas.findIndex((l) => {
      const titulos: { x: number; fin: number; texto: string }[] = [];
      for (const t of l.trozos) {
        const u = titulos.at(-1);
        if (u && t.x - u.fin < 6) Object.assign(u, { fin: t.x + t.ancho, texto: `${u.texto} ${t.texto}` });
        else titulos.push({ x: t.x, fin: t.x + t.ancho, texto: t.texto });
      }
      if (titulos.length !== 4 || !titulos.every((t, i) => CABECERA[i]!.test(sinTildes(t.texto)))) return false;
      inicios = titulos.map((t) => t.x);
      return true;
    });
    if (cab < 0) return;
    const columna = (x: number) => inicios.reduce((k, ini, i) => (x >= ini - 3 ? i : k), 0);

    const cuerpo: Linea[] = [];
    for (const l of lineas.slice(cab + 1)) {
      if (l.trozos[0]!.x < inicios[0]! - 3 || FIN_TABLA.test(sinTildes(unir(l.trozos)))) break;
      cuerpo.push(l);
    }
    if (!cuerpo.length) return;
    // Dentro de una celda las líneas van seguidas; entre filas hay más aire.
    const saltos = cuerpo.slice(1).map((l, i) => cuerpo[i]!.y - l.y).filter((s) => s > 4);
    const interlinea = saltos.length ? Math.min(...saltos) : 12;
    const filas: Linea[][] = [];
    cuerpo.forEach((l, i) => {
      if (i === 0 || cuerpo[i - 1]!.y - l.y > interlinea * 1.45) filas.push([l]);
      else filas.at(-1)!.push(l);
    });

    let anio: number | null = null;
    for (const fila of filas) {
      const celdas = [0, 1, 2, 3].map((k) => celda(fila.map((l) => unir(l.trozos.filter((t) => columna(t.x) === k))).filter(Boolean)));
      const entera = fila.map((l) => unir(l.trozos)).join(' ');
      // Un apartado («PRIMER SEMESTRE DE 2027»): todo en mayúsculas y sin las dos últimas columnas. Da el año de lo que sigue.
      if (!celdas[2] && !celdas[3] && entera === entera.toUpperCase()) {
        const a = /\b(20\d\d)\b/.exec(entera);
        if (a) anio = Number(a[1]);
        continue;
      }
      const [cuando, evento, esperamos, impacto] = celdas as [string, string, string, string];
      if (!cuando || !evento) continue;
      const f = fechaDeCelda(cuando, anio, publicado);
      if (!f) {
        sinFecha.push(`«${evento}» (${cuando})`);
        continue;
      }
      if (!pagina) pagina = n + 1;
      eventos.push({
        fecha: f.fecha, ...(f.aproximada ? { aproximada: true } : {}), evento, esperamos, impacto,
        tipo: tipoDeEvento(evento), clases: clasesDeEvento(`${evento} ${esperamos} ${impacto}`),
      });
    }
  });

  if (eventos.length < 3) return { calendario: null, avisos };
  if (sinFecha.length) avisos.push(`Sin fecha que se pueda apuntar, y por eso fuera del calendario: ${sinFecha.join('; ')}.`);
  eventos.sort((a, b) => a.fecha.localeCompare(b.fecha));
  return { calendario: { fichero: op.fichero, pagina, publicado, eventos, leido: true }, avisos };
}

const pelado = (t: string) => sinTildes(t).replace(/[^a-z0-9%]/g, '');

/**
 * Lo que ya estaba repasado a mano se conserva solo si el banco no ha cambiado ni una palabra (decisión 80).
 * `revisado` es el calendario en uso, con sus textos en claro (`paraCliente`); `revisadoLeido`, el mismo documento leído por
 * este lector. Una cita del informe nuevo hereda el texto en claro si el banco la escribe igual que entonces: mismo evento,
 * misma previsión y mismo impacto. Si ha cambiado algo, van las palabras del banco, tal cual: lo viejo ya no vale.
 */
export function conservarRevisado(nuevo: Calendario, revisado: Calendario | null, revisadoLeido: Calendario | null): { calendario: Calendario; conservadas: number } {
  if (!revisado || !revisadoLeido) return { calendario: nuevo, conservadas: 0 };
  const clave = (e: EventoCalendario) => `${e.fecha}|${e.tipo}`;
  const unico = <T,>(xs: T[], k: (x: T) => string) => {
    const m = new Map<string, T | null>();
    for (const x of xs) m.set(k(x), m.has(k(x)) ? null : x);
    return m;
  };
  const aMano = unico(revisado.eventos, clave);
  // Cómo escribía el banco cada cita repasada: evento, previsión e impacto, sin espacios ni signos.
  const deAntes = new Map<string, EventoCalendario>();
  for (const e of revisadoLeido.eventos) {
    const r = aMano.get(clave(e));
    if (r?.paraCliente) deAntes.set(pelado(`${e.evento}|${e.esperamos}|${e.impacto}`), r);
  }
  let conservadas = 0;
  const eventos = nuevo.eventos.map((e) => {
    const r = deAntes.get(pelado(`${e.evento}|${e.esperamos}|${e.impacto}`));
    if (!r) return e;
    conservadas++;
    // El título, las clases y el tipo repasados; la fecha, la del informe nuevo.
    return { ...e, evento: r.evento, tipo: r.tipo, clases: r.clases, paraCliente: r.paraCliente! };
  });
  return { calendario: { ...nuevo, eventos }, conservadas };
}
