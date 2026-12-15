import { type Diario, diarioEnFichero, diarioEnMemoria, cortar } from '../almacen';
import { type Barrera, NOMBRE_BARRERA } from './auditor';
import type { Respuesta } from './bucle';
import { huella, type Recibo } from './recibo';

/**
 * El registro de cumplimiento normativo (decisión 75).
 *
 * Cada respuesta de Hedge deja un apunte: quién preguntó, qué, por qué carril se contestó, qué consultas se hicieron al
 * motor, cuáles paró el guardián y por qué, cuántas veces la devolvió el auditor y por qué barrera, y su recibo, con el
 * que la cuenta se repite sin modelo (decisión 57). Es lo que MiFID II pide conservar de lo que se dice a un cliente
 * (Directiva 2014/65/UE art. 16.6 y 16.7; Reglamento Delegado (UE) 2017/565 arts. 72 y 76).
 *
 * Solo se añade: cada apunte lleva la huella del anterior, así que quitar o cambiar uno se nota. Mirar una respuesta o
 * exportar el registro también deja su apunte: quien vigila, queda vigilado.
 */
export const VERSION_CUMPLIMIENTO = 1;
const ORIGEN = '0'.repeat(64);

export type QuienPregunta = { cliente: string } | { gestor: string };

export interface RespuestaApuntada {
  tipo: 'respuesta';
  n: number;
  cuando: string;
  quien: QuienPregunta;
  canal: 'web';
  /** Lo que escribió o el botón que tocó; sin pregunta, el saludo «Mientras no mirabas». */
  pregunta: string | null;
  /** Por dónde llegó: botón, pregunta reconocida, aprendida, escrita, enrutador, modelo o apertura. */
  via: string;
  modelo: string;
  versiones: { prompt: string; motor: string };
  herramientas: { nombre: string; ok: boolean; motivo?: string }[];
  reescrituras: number;
  bloqueada: boolean;
  barreras: Barrera[];
  /** Los trozos de los borradores que el auditor no dejó pasar. Quien preguntó no los vio. */
  parado: string[];
  /** Cifras que el texto cita, cada una con su fuente. */
  cifras: number;
  /** Números del texto que el auditor comprobó. */
  comprobados: number;
  tokens: { entrada: number; salida: number };
  ms: number;
  texto: string;
  recibo: Recibo | null;
  /** Una respuesta de ejemplo de la demo (se hizo de verdad, con las mismas barreras, pero no la pidió nadie). */
  ejemplo?: true;
  anterior: string;
  huella: string;
}

export interface AccesoApuntado {
  tipo: 'acceso';
  n: number;
  cuando: string;
  /** Quién de cumplimiento miró. */
  quien: string;
  que: 'respuesta' | 'exportacion';
  /** El apunte que abrió, si abrió uno. */
  apunte?: number;
  anterior: string;
  huella: string;
}

/** La gestora compartió con su cliente una respuesta de su Hedge (decisión 84): quién, con quién, cuál y cuándo. */
export interface CompartidaApuntada {
  tipo: 'compartida';
  n: number;
  cuando: string;
  /** La gestora. */
  quien: string;
  cliente: string;
  hilo: string;
  /** El recibo de la respuesta compartida. */
  recibo: string;
  pregunta: string | null;
  /** La línea que añadió ella, si añadió alguna. */
  nota: string | null;
  anterior: string;
  huella: string;
}

export type Apunte = RespuestaApuntada | AccesoApuntado | CompartidaApuntada;

const sinHuella = (a: Apunte) => {
  const { huella: _, ...resto } = a;
  return resto;
};

/** ¿Está la cadena entera? Cada apunte guarda la huella del anterior y la suya sale de su contenido. */
export function comprobarCadena(apuntes: Apunte[]): { ok: true; apuntes: number } | { ok: false; apuntes: number; en: number; porque: 'cambiado' | 'falta_o_sobra' } {
  let anterior = ORIGEN;
  for (const [i, a] of apuntes.entries()) {
    if (a.n !== i + 1 || a.anterior !== anterior) return { ok: false, apuntes: apuntes.length, en: a.n, porque: 'falta_o_sobra' };
    if (huella(sinHuella(a)) !== a.huella) return { ok: false, apuntes: apuntes.length, en: a.n, porque: 'cambiado' };
    anterior = a.huella;
  }
  return { ok: true, apuntes: apuntes.length };
}

export interface FiltroCumplimiento {
  /** Solo lo que tocó una barrera: bloqueadas, reescritas o paradas por el guardián. */
  solo?: 'bloqueadas' | 'reescritas' | 'guardian' | 'modelo';
  quien?: string;
}

/** Las peticiones que paró el guardián en una respuesta: el modelo pidió algo que ese cliente no puede tener. */
export const paradasPorGuardian = (r: RespuestaApuntada) => r.herramientas.filter((h) => !h.ok && h.motivo === 'no_permitida');

/** ¿Intervino algún modelo de lenguaje? El grande que redacta, o el pequeño que elige una respuesta fija. */
export const conModelo = (r: RespuestaApuntada) => r.via === 'modelo' || r.tokens.entrada + r.tokens.salida > 0;

export function filtrar(rs: RespuestaApuntada[], f: FiltroCumplimiento = {}): RespuestaApuntada[] {
  return rs.filter((r) => {
    if (f.quien && ('cliente' in r.quien ? r.quien.cliente : r.quien.gestor) !== f.quien) return false;
    if (f.solo === 'bloqueadas') return r.bloqueada;
    if (f.solo === 'reescritas') return r.reescrituras > 0 && !r.bloqueada;
    if (f.solo === 'guardian') return paradasPorGuardian(r).length > 0;
    if (f.solo === 'modelo') return conModelo(r);
    return true;
  });
}

export interface ResumenCumplimiento {
  respuestas: number;
  /** Contestadas sin ningún modelo de lenguaje (botones, preguntas reconocidas, lo aprendido). */
  sinModelo: number;
  conModelo: number;
  /** Devueltas por el auditor y, a la segunda o a la tercera, bien: el cliente vio la respuesta corregida. */
  reescritas: number;
  bloqueadas: number;
  /** Respuestas en las que el guardián paró alguna petición. */
  conGuardian: number;
  paradasGuardian: number;
  porBarrera: { barrera: Barrera; nombre: string; veces: number }[];
  personas: number;
  cifras: number;
  comprobados: number;
}

export function resumirCumplimiento(rs: RespuestaApuntada[]): ResumenCumplimiento {
  const veces = new Map<Barrera, number>();
  for (const r of rs) for (const b of r.barreras) veces.set(b, (veces.get(b) ?? 0) + 1);
  const con = rs.filter(conModelo).length;
  return {
    respuestas: rs.length,
    sinModelo: rs.length - con,
    conModelo: con,
    reescritas: filtrar(rs, { solo: 'reescritas' }).length,
    bloqueadas: rs.filter((r) => r.bloqueada).length,
    conGuardian: filtrar(rs, { solo: 'guardian' }).length,
    paradasGuardian: rs.reduce((n, r) => n + paradasPorGuardian(r).length, 0),
    porBarrera: (Object.keys(NOMBRE_BARRERA) as Barrera[]).filter((b) => veces.has(b)).map((b) => ({ barrera: b, nombre: NOMBRE_BARRERA[b], veces: veces.get(b)! })),
    personas: new Set(rs.map((r) => ('cliente' in r.quien ? `c:${r.quien.cliente}` : `g:${r.quien.gestor}`))).size,
    cifras: rs.reduce((n, r) => n + r.cifras, 0),
    comprobados: rs.reduce((n, r) => n + r.comprobados, 0),
  };
}

// Una celda que empieza por =, +, - o @ la ejecuta Excel como fórmula: lo que escribió un cliente no puede hacerlo.
const celda = (v: string | number | boolean) => {
  const t = String(v).replace(/[\r\n]+/g, ' ');
  const seguro = /^\s*[=+\-@\t]/.test(t) ? `'${t}` : t;
  return /[";]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
};

/** El registro en CSV (punto y coma y BOM, como lo abre Excel en español). El texto de cada respuesta va en la exportación en JSON. */
export function csvCumplimiento(rs: RespuestaApuntada[]): string {
  const cabecera = ['Apunte', 'Fecha y hora (UTC)', 'Quién', 'Es', 'Pregunta', 'Carril', 'Modelo', 'Consultas al motor', 'Paradas por el guardián', 'Veces devuelta por el auditor', 'Bloqueada', 'Barreras', 'Cifras citadas', 'Recibo', 'Huella del apunte'];
  const filas = rs.map((r) => [
    r.n, r.cuando, 'cliente' in r.quien ? r.quien.cliente : r.quien.gestor, 'cliente' in r.quien ? 'cliente' : 'gestora', r.pregunta ?? '(saludo de entrada)', r.via, r.modelo,
    r.herramientas.map((h) => h.nombre).join(', '), paradasPorGuardian(r).map((h) => h.nombre).join(', '), r.reescrituras, r.bloqueada ? 'sí' : 'no',
    r.barreras.map((b) => NOMBRE_BARRERA[b]).join(', '), r.cifras, r.recibo?.id ?? '', r.huella,
  ]);
  return `﻿${[cabecera, ...filas].map((f) => f.map(celda).join(';')).join('\r\n')}\r\n`;
}

/**
 * El registro, sobre un diario (src/almacen) al que solo se añade: en memoria, en un fichero de una línea por apunte o en
 * Postgres. Cada apunte se encadena al anterior de una vez: con dos instancias, la cadena no se parte.
 */
export class RegistroCumplimiento {
  private readonly diario: Diario<Apunte>;

  /** Una ruta: en ese fichero. Null: solo en memoria. O el diario donde apuntar. */
  constructor(donde: string | null | Diario<Apunte> = null, private readonly ahora: () => Date = () => new Date()) {
    this.diario = donde === null ? diarioEnMemoria() : typeof donde === 'string' ? diarioEnFichero(donde) : donde;
  }

  private async anadir<T extends Apunte>(a: Omit<T, 'n' | 'cuando' | 'anterior' | 'huella'>): Promise<T> {
    return (await this.diario.anadir((ultimo, cuantos) => {
      const base = { ...a, n: cuantos + 1, cuando: this.ahora().toISOString(), anterior: ultimo?.huella ?? ORIGEN };
      return { ...base, huella: huella(base) } as unknown as Apunte;
    })) as T;
  }

  /** Apunta una respuesta de Hedge tal como salió (también la bloqueada: lo que se apunta es lo que vio el cliente). */
  apuntarRespuesta(a: { quien: QuienPregunta; pregunta: string | null; respuesta: Respuesta; apertura?: boolean; ejemplo?: boolean }): Promise<RespuestaApuntada> {
    const { respuesta: r } = a;
    return this.anadir<RespuestaApuntada>({
      tipo: 'respuesta', quien: a.quien, canal: 'web', pregunta: a.pregunta ? cortar(a.pregunta, 2000) : null,
      via: a.apertura ? 'apertura' : r.traza.via ?? r.recibo?.via ?? 'modelo', modelo: r.traza.modelo,
      versiones: { prompt: r.traza.versionPrompt, motor: r.traza.versionMotor },
      herramientas: r.traza.llamadas.map((l) => ({ nombre: l.nombre, ok: l.ok, ...(l.motivo ? { motivo: l.motivo } : {}) })),
      reescrituras: r.traza.reescrituras, bloqueada: r.traza.bloqueada, barreras: r.traza.barreras ?? [], parado: r.traza.parado ?? [],
      cifras: r.cifrasCitadas.length, comprobados: r.auditoria.numeros.length,
      tokens: { entrada: r.traza.uso.entrada, salida: r.traza.uso.salida }, ms: r.traza.ms,
      texto: r.texto, recibo: r.recibo ?? null, ...(a.ejemplo ? { ejemplo: true as const } : {}),
    });
  }

  /** Apunta que alguien de cumplimiento abrió una respuesta o exportó el registro. */
  apuntarAcceso(quien: string, que: AccesoApuntado['que'], apunte?: number): Promise<AccesoApuntado> {
    return this.anadir<AccesoApuntado>({ tipo: 'acceso', quien, que, ...(apunte ? { apunte } : {}) });
  }

  /** Apunta que una gestora compartió una respuesta con su cliente. */
  apuntarCompartida(a: { quien: string; cliente: string; hilo: string; recibo: string; pregunta: string | null; nota: string | null }): Promise<CompartidaApuntada> {
    return this.anadir<CompartidaApuntada>({ tipo: 'compartida', ...a, pregunta: a.pregunta ? cortar(a.pregunta, 2000) : null });
  }

  async compartidas(): Promise<CompartidaApuntada[]> {
    return (await this.diario.todas()).filter((a): a is CompartidaApuntada => a.tipo === 'compartida').reverse();
  }

  todos(): Promise<Apunte[]> {
    return this.diario.todas();
  }

  /** Las respuestas, de la más nueva a la más vieja. */
  async respuestas(f: FiltroCumplimiento = {}): Promise<RespuestaApuntada[]> {
    return filtrar((await this.diario.todas()).filter((a): a is RespuestaApuntada => a.tipo === 'respuesta'), f).reverse();
  }

  async accesos(): Promise<AccesoApuntado[]> {
    return (await this.diario.todas()).filter((a): a is AccesoApuntado => a.tipo === 'acceso').reverse();
  }

  async una(n: number): Promise<RespuestaApuntada | null> {
    const a = (await this.diario.todas())[n - 1];
    return a?.tipo === 'respuesta' ? a : null;
  }

  async vacio(): Promise<boolean> {
    return (await this.diario.todas()).length === 0;
  }

  /** ¿Ya tiene las respuestas de ejemplo de la demo? */
  async conEjemplos(): Promise<boolean> {
    return (await this.diario.todas()).some((a) => a.tipo === 'respuesta' && a.ejemplo);
  }

  async cadena() {
    return comprobarCadena(await this.diario.todas());
  }
}
