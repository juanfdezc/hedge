import Decimal from 'decimal.js';
import type { Evidencia } from './tipos';

/**
 * Datos públicos oficiales (decisión 67): el IPC del INE y los tipos de cambio de referencia del BCE. Los baja
 * `pnpm publicos` a `datos/ref/ipc.json` y `datos/ref/tipos-cambio.json`, con la dirección de donde salen; Hedge no los
 * pide al responder. Cada cifra que sale de ellos lleva su serie y su mes.
 */

export interface SerieIpc {
  organismo: 'INE';
  serie: string;
  nombre: string;
  /** La página de la tabla en ine.es, para enseñarla. */
  url: string;
  descargado: string;
  /** 'AAAA-MM' → índice, como lo publica el INE. */
  meses: Record<string, string>;
}

export interface TiposCambio {
  organismo: 'BCE';
  nombre: string;
  url: string;
  descargado: string;
  /** Divisa → 'AAAA-MM' → unidades de la divisa por 1 euro, el último día hábil del mes. */
  divisas: Record<string, Record<string, string>>;
}

export const URL_IPC = 'https://www.ine.es/jaxiT3/Tabla.htm?t=24077';
export const API_IPC = 'https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/24077?nult=150';
export const URL_BCE = 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.es.html';
export const DIVISAS_BCE = ['USD', 'GBP', 'CHF', 'JPY', 'SEK', 'DKK', 'NOK', 'CAD', 'AUD', 'HKD', 'CNY'];
export const API_BCE = (desde: string) => `https://data-api.ecb.europa.eu/service/data/EXR/M.${DIVISAS_BCE.join('+')}.EUR.SP00.E?startPeriod=${desde}&format=csvdata&detail=dataonly`;

const mes = (anio: number, m: number) => `${anio}-${String(m).padStart(2, '0')}`;

/** La respuesta de la API del INE (DATOS_TABLA de la tabla 24077): la serie del índice general nacional. */
export function leerIpcIne(json: unknown, descargado: string): SerieIpc {
  const series = json as { COD: string; Nombre: string; Data: { Anyo: number; FK_Periodo: number; Valor: number | null; FK_TipoDato?: number }[] }[];
  const s = series.find((x) => /índice general/i.test(x.Nombre) && /índice\.?\s*$/i.test(x.Nombre.trim())) ?? series[0];
  if (!s?.Data?.length) throw new Error('El INE no ha devuelto la serie del IPC.');
  const meses: Record<string, string> = {};
  for (const d of [...s.Data].sort((a, b) => a.Anyo - b.Anyo || a.FK_Periodo - b.FK_Periodo)) {
    if (d.Valor == null || d.FK_Periodo < 1 || d.FK_Periodo > 12) continue;
    meses[mes(d.Anyo, d.FK_Periodo)] = new Decimal(d.Valor).toString();
  }
  return { organismo: 'INE', serie: s.COD, nombre: 'IPC, índice general nacional', url: URL_IPC, descargado, meses };
}

/** El CSV de la API del BCE (EXR, mensual, fin de periodo). */
export function leerTiposBce(csv: string, descargado: string): TiposCambio {
  const lineas = csv.trim().split(/\r?\n/);
  const cab = lineas[0]!.split(',');
  const iDiv = cab.indexOf('CURRENCY');
  const iPer = cab.indexOf('TIME_PERIOD');
  const iVal = cab.indexOf('OBS_VALUE');
  if (iDiv < 0 || iPer < 0 || iVal < 0) throw new Error('El BCE no ha devuelto los tipos de cambio.');
  const divisas: Record<string, Record<string, string>> = {};
  for (const l of lineas.slice(1)) {
    const c = l.split(',');
    const v = c[iVal];
    if (!v || !/^\d{4}-\d{2}$/.test(c[iPer] ?? '')) continue;
    (divisas[c[iDiv]!] ??= {})[c[iPer]!] = new Decimal(v).toString();
  }
  return { organismo: 'BCE', nombre: 'Tipos de cambio de referencia del euro (último día hábil de cada mes)', url: URL_BCE, descargado, divisas };
}

/** AAAA-MM-DD → AAAA-MM. */
export const mesDe = (fecha: string) => fecha.slice(0, 7);

/** El índice de un mes, o el último publicado antes si aún no está (con el mes usado). */
export function indiceIpc(s: SerieIpc, fecha: string): { mes: string; valor: Decimal } | null {
  const m = mesDe(fecha);
  const usado = Object.keys(s.meses).filter((k) => k <= m).sort().at(-1);
  return usado ? { mes: usado, valor: new Decimal(s.meses[usado]!) } : null;
}

/** El tipo de una divisa a fin de un mes, o del último mes publicado antes. */
export function tipoCambio(t: TiposCambio, divisa: string, fecha: string): { mes: string; valor: Decimal } | null {
  const serie = t.divisas[divisa];
  if (!serie) return null;
  const m = mesDe(fecha);
  const usado = Object.keys(serie).filter((k) => k <= m).sort().at(-1);
  return usado ? { mes: usado, valor: new Decimal(serie[usado]!) } : null;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** 'AAAA-MM' → «octubre de 2026». */
export const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;

export const evIpc = (s: SerieIpc, meses: string[]): Evidencia => ({
  tipo: 'publico', organismo: 'INE', url: s.url,
  texto: `IPC general nacional (serie ${s.serie}) de ${[...new Set(meses)].sort().map(nombreMes).join(' y ')}`,
});

export const evCambio = (t: TiposCambio, divisa: string, meses: string[]): Evidencia => ({
  tipo: 'publico', organismo: 'BCE', url: t.url,
  texto: `tipo de cambio de referencia euro/${divisa} a fin de ${[...new Set(meses)].sort().map(nombreMes).join(' y de ')}`,
});
