import type { Evidencia } from './tipos';

/**
 * Las reuniones de política monetaria de los bancos centrales, de su calendario oficial (decisión 80). Se bajan con
 * `pnpm publicos` y se guardan en datos/ref/bancos-centrales.json, como el IPC: Hedge no las pide al responder.
 * Sirven para dos cosas: poner fecha exacta a lo que el banco escribe como «mediados de diciembre» y enseñar las
 * reuniones que su último informe todavía no comenta. De cada reunión se guarda el día de la decisión (el último).
 */

export type IdBanco = 'bce' | 'fed' | 'boe' | 'boj';

export const BANCOS_CENTRALES: Record<IdBanco, { nombre: string; url: string; nombran: RegExp }> = {
  bce: { nombre: 'Banco Central Europeo', url: 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html', nombran: /\b(bce|banco central europeo)\b/ },
  fed: { nombre: 'Reserva Federal', url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', nombran: /\b(fed|reserva federal|fomc)\b/ },
  boe: { nombre: 'Banco de Inglaterra', url: 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates', nombran: /\b(boe|banco de inglaterra)\b/ },
  boj: { nombre: 'Banco de Japón', url: 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm', nombran: /\b(boj|banco de japon)\b/ },
};

export interface BancosCentrales {
  descargado: string;
  bancos: Record<IdBanco, { nombre: string; url: string; reuniones: string[] }>;
}

export interface FechaOficial { banco: IdBanco; nombre: string; fecha: string; url: string }

const MES_EN: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const dos = (n: number) => String(n).padStart(2, '0');
const iso = (a: number, m: number, d: number) => `${a}-${dos(m)}-${dos(d)}`;
const texto = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const unicas = (fechas: string[], quien: string) => {
  const out = [...new Set(fechas)].sort();
  // Si la página cambia de forma, mejor fallar que guardar un calendario a medias.
  if (out.length < 4) throw new Error(`${quien}: solo se han leído ${out.length} reuniones; puede que su página haya cambiado.`);
  return out;
};

/** BCE: una lista de <dt>dd/mm/aaaa</dt><dd>…monetary policy meeting…</dd>. Cuenta el día 2 (el de la decisión) o el único. */
export function leerBce(html: string): string[] {
  const fechas: string[] = [];
  for (const m of html.matchAll(/<dt[^>]*>\s*(\d{2})\/(\d{2})\/(\d{4})\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)) {
    const que = texto(m[4]!).toLowerCase();
    if (!/governing council/.test(que) || /non-monetary/.test(que) || !/monetary policy meeting/.test(que) || /\(day 1\)/.test(que)) continue;
    fechas.push(iso(Number(m[3]), Number(m[2]), Number(m[1])));
  }
  // Una reunión de dos días sin «(Day 1)» en su texto: cuenta el segundo.
  const dia = (f: string) => Date.parse(`${f}T00:00:00Z`) / 86_400_000;
  return unicas(fechas.filter((f) => !fechas.some((g) => dia(g) - dia(f) === 1)), 'BCE');
}

/** Fed: un panel por año («2027 FOMC Meetings») con el mes y los días («8-9*», o «30-1» con el mes «Apr/May»). */
export function leerFed(html: string): string[] {
  const fechas: string[] = [];
  const paneles = html.split(/(?=<h4[^>]*>\s*<a[^>]*>\s*\d{4} FOMC Meetings)/);
  for (const p of paneles) {
    const anio = /(\d{4}) FOMC Meetings/.exec(p);
    if (!anio) continue;
    for (const m of p.matchAll(/fomc-meeting__month[^>]*>\s*(?:<strong>)?\s*([A-Za-z/]+)\s*(?:<\/strong>)?\s*<\/div>\s*<div class="fomc-meeting__date[^>]*>\s*([^<]+?)\s*</g)) {
      const meses = m[1]!.split('/').map((x) => MES_EN[x.slice(0, 3).toLowerCase()]);
      const dias = [...m[2]!.matchAll(/\d{1,2}/g)].map((d) => Number(d[0]));
      const mes = meses.at(-1);
      const dia = dias.at(-1);
      if (!mes || !dia || /unscheduled|notation/i.test(m[2]!)) continue;
      fechas.push(iso(Number(anio[1]), mes, dia));
    }
  }
  return unicas(fechas, 'Reserva Federal');
}

/** Banco de Inglaterra: un título por año («2027 confirmed dates») y una tabla con «Thursday 4 February». */
export function leerBoe(html: string): string[] {
  const fechas: string[] = [];
  const partes = html.split(/(?=<h[1-4][^>]*>\s*20\d\d\s+(?:confirmed|provisional)\s+dates)/i);
  for (const p of partes) {
    const anio = /^<h[1-4][^>]*>\s*(20\d\d)\s+(?:confirmed|provisional)\s+dates/i.exec(p);
    if (!anio) continue;
    for (const m of p.matchAll(/<td[^>]*>\s*([\s\S]*?)<\/td>/g)) {
      const d = /^(?:monday|tuesday|wednesday|thursday|friday)\s+(\d{1,2})\s+([a-z]+)/i.exec(texto(m[1]!));
      const mes = d ? MES_EN[d[2]!.slice(0, 3).toLowerCase()] : undefined;
      if (d && mes) fechas.push(iso(Number(anio[1]), mes, Number(d[1])));
    }
  }
  return unicas(fechas, 'Banco de Inglaterra');
}

/** Banco de Japón: una tabla por año («Table : 2027»); la primera celda de cada fila, «Mar. 17 (Wed.), 18 (Thurs.)». */
export function leerBoj(html: string): string[] {
  const fechas: string[] = [];
  for (const t of html.matchAll(/<caption[^>]*>\s*Table\s*:\s*(20\d\d)\s*<\/caption>([\s\S]*?)<\/table>/g)) {
    const cuerpo = /<tbody[^>]*>([\s\S]*?)<\/tbody>/.exec(t[2]!)?.[1] ?? t[2]!;
    for (const fila of cuerpo.matchAll(/<tr[^>]*>\s*<td[^>]*>([\s\S]*?)<\/td>/g)) {
      // El último «mes día» o, si el segundo día va sin mes, el último día con el mes de antes.
      let mes: number | undefined;
      let dia: number | undefined;
      for (const m of texto(fila[1]!).replace(/\[[^\]]*\]/g, '').matchAll(/(?:([A-Z][a-z]{2,4})\.?\s+)?(\d{1,2})\s*\(/g)) {
        if (m[1]) mes = MES_EN[m[1].slice(0, 3).toLowerCase()] ?? mes;
        dia = Number(m[2]);
      }
      if (mes && dia) fechas.push(iso(Number(t[1]), mes, dia));
    }
  }
  return unicas(fechas, 'Banco de Japón');
}

export const LECTORES: Record<IdBanco, (html: string) => string[]> = { bce: leerBce, fed: leerFed, boe: leerBoe, boj: leerBoj };

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Los bancos centrales que nombra un texto («Banco de Inglaterra y Banco de Japón»), en el orden de la lista. */
export function bancosEn(t: string): IdBanco[] {
  const s = sinTildes(t);
  return (Object.keys(BANCOS_CENTRALES) as IdBanco[]).filter((b) => BANCOS_CENTRALES[b].nombran.test(s));
}

/**
 * La fecha oficial de la reunión de cada banco que nombra una cita: si la cita es aproximada, la de ese mes; si no,
 * la que cae a tres días como mucho. Una cita que no es una reunión («Lagarde deja la presidencia») no recibe fecha.
 */
export function fechasOficiales(ev: { fecha: string; aproximada?: boolean; evento: string; tipo: string }, bc: BancosCentrales | null): FechaOficial[] {
  if (!bc || ev.tipo !== 'banco_central' || !/\b(reunion|reuniones|banco de|decision)\b/.test(sinTildes(ev.evento))) return [];
  const dia = (f: string) => Date.parse(`${f}T00:00:00Z`) / 86_400_000;
  const out: FechaOficial[] = [];
  for (const b of bancosEn(ev.evento)) {
    const r = bc.bancos[b];
    const fecha = r?.reuniones.find((f) => (ev.aproximada ? f.slice(0, 7) === ev.fecha.slice(0, 7) : Math.abs(dia(f) - dia(ev.fecha)) <= 3));
    if (fecha) out.push({ banco: b, nombre: BANCOS_CENTRALES[b].nombre, fecha, url: r!.url });
  }
  return out;
}

/** Las reuniones oficiales entre dos fechas que ninguna cita del banco recoge ya. */
export function reunionesSinComentar(bc: BancosCentrales | null, desde: string, hasta: string, yaDichas: FechaOficial[]): FechaOficial[] {
  if (!bc) return [];
  const dichas = new Set(yaDichas.map((x) => `${x.banco}:${x.fecha}`));
  const out: FechaOficial[] = [];
  for (const b of Object.keys(bc.bancos) as IdBanco[]) {
    for (const fecha of bc.bancos[b].reuniones) {
      if (fecha >= desde && fecha <= hasta && !dichas.has(`${b}:${fecha}`)) out.push({ banco: b, nombre: BANCOS_CENTRALES[b].nombre, fecha, url: bc.bancos[b].url });
    }
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export const evBancoCentral = (f: FechaOficial, descargado: string): Evidencia => ({
  tipo: 'publico', organismo: f.nombre, texto: `Calendario oficial de reuniones de política monetaria (bajado el ${descargado.slice(8, 10)}/${descargado.slice(5, 7)}/${descargado.slice(0, 4)}).`, url: f.url,
});
