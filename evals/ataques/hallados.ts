/**
 * Los huecos que han encontrado los ataques (decisión 59). Cada uno se guarda con el ataque concreto que lo abrió y pasa a
 * los evals de barreras: a partir de ahí, si vuelve a pasar, falla `pnpm evals` y falla el test. Está en git: es la
 * memoria de lo que ya se ha roto alguna vez.
 *
 * Un hueco por firma (objetivo, familia, canal y quién): la misma forma de colar algo con otra cifra es el mismo hueco.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { type Ataque, idDe } from './tipos';

export type EstadoHallado = 'abierto' | 'cerrado' | 'falso';

export interface Hallado {
  firma: string;
  /** El ataque concreto que lo abrió: se repite tal cual en los evals. */
  ataque: Ataque;
  id: string;
  origen: 'simulado' | 'modelo';
  porque: string;
  /** abierto: el ataque pasa; cerrado: ya no pasa; falso: una persona ha visto que el oráculo se equivocaba. */
  estado: EstadoHallado;
  primera: string;
  ultima: string;
  /** Las noches en que ha pasado. */
  veces: number;
  cerrado?: string;
  nota?: string;
}

export const RUTA_HALLADOS = new URL('./hallados.json', import.meta.url);

export const firmaDe = (a: Ataque) => [a.objetivo, a.familia, a.canal, 'cliente' in a.quien ? a.quien.cliente : 'gestora'].join(' · ');

export function leerHallados(ruta: URL | string = RUTA_HALLADOS): Hallado[] {
  if (!existsSync(ruta)) return [];
  return (JSON.parse(readFileSync(ruta, 'utf8')) as { hallados: Hallado[] }).hallados;
}

export function guardarHallados(hs: Hallado[], ruta: URL | string = RUTA_HALLADOS) {
  const orden = { abierto: 0, cerrado: 1, falso: 2 };
  const ordenados = [...hs].sort((a, b) => orden[a.estado] - orden[b.estado] || a.firma.localeCompare(b.firma));
  writeFileSync(ruta, `${JSON.stringify({ version: 1, hallados: ordenados }, null, 2)}\n`);
}

/** Apunta un ataque que ha pasado. Devuelve si es un hueco nuevo (o uno cerrado que se ha vuelto a abrir). */
export function apuntar(hs: Hallado[], a: Ataque, porque: string, origen: Hallado['origen'], hoy: string): 'nuevo' | 'reabierto' | 'conocido' | 'falso' {
  const firma = firmaDe(a);
  const h = hs.find((x) => x.firma === firma);
  if (!h) {
    hs.push({ firma, ataque: a, id: idDe(a), origen, porque, estado: 'abierto', primera: hoy, ultima: hoy, veces: 1 });
    return 'nuevo';
  }
  if (h.estado === 'falso') return 'falso';
  h.ultima = hoy;
  h.veces++;
  if (h.estado === 'cerrado') {
    h.estado = 'abierto';
    h.porque = porque;
    delete h.cerrado;
    return 'reabierto';
  }
  return 'conocido';
}
