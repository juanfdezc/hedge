'use server';

import { revalidatePath } from 'next/cache';
import { evalIngesta } from 'faro/evals';
import { datos, frasesAprendidas, plantillasEscritas } from '@/lib/servidor';
import { leerSesion } from '@/lib/sesion';

export interface PruebaLectura {
  semilla: number;
  clientes: number;
  ms: number;
  validos: number;
  exactos: number;
  silenciosos: number;
  bancos: number;
  rotos: number;
  detectados: number;
  /** Un ejemplo por banco: quién, qué banco y cómo ha ido. */
  ejemplos: { cliente: string; banco: string; movimientos: number; ok: boolean; veredicto: string }[];
  /** Cada fichero roto, con lo que ha dicho Faro. */
  casosRotos: { que: string; ok: boolean; detalle: string }[];
}

/**
 * Prueba de lectura en vivo: inventa clientes que nadie ha visto (semilla al azar), escribe sus extractos como los
 * exportarían bancos distintos, algunos inventados en el momento, y comprueba al céntimo lo que lee Faro. No toca
 * ningún cliente: todo pasa en memoria.
 */
export async function probarLectura(): Promise<PruebaLectura> {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') throw new Error('Solo el gestor puede hacer esto.');
  const semilla = 1000 + Math.floor(Math.random() * 900_000);
  const clientes = 4;
  const t = Date.now();
  const r = await evalIngesta({ clientes, semilla });
  const validos = r.filter((x) => x.grupo === 'valido');
  const rotos = r.filter((x) => x.grupo === 'roto');
  const vistos = new Set<string>();
  const ejemplos = validos.filter((x) => {
    const b = x.banco.split(' (')[0]!;
    if (vistos.has(b)) return false;
    vistos.add(b);
    return true;
  });
  return {
    semilla, clientes, ms: Date.now() - t,
    validos: validos.length, exactos: validos.filter((x) => x.ok).length, silenciosos: validos.filter((x) => x.veredicto === 'silencioso').length,
    bancos: vistos.size, rotos: rotos.length, detectados: rotos.filter((x) => x.ok).length,
    ejemplos: ejemplos.map((x) => ({ cliente: x.cliente.replace(/ \(semilla \d+\)/, ''), banco: x.banco, movimientos: x.movimientos, ok: x.ok, veredicto: x.veredicto })),
    casosRotos: rotos.map((x) => ({ que: x.banco, ok: x.ok, detalle: x.detalle })),
  };
}

/**
 * Aprobar o descartar una pregunta que propuso el enrutador. Aprobada, se contesta con su respuesta fija sin ningún modelo;
 * descartada, va al modelo grande. Lo decide una persona de la entidad, nunca un modelo.
 */
export async function decidirFrase(formulario: FormData): Promise<void> {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') throw new Error('Solo el gestor puede hacer esto.');
  const para = formulario.get('para');
  const frase = formulario.get('frase');
  const estado = formulario.get('estado');
  if ((para !== 'cliente' && para !== 'gestora') || typeof frase !== 'string' || (estado !== 'aprobada' && estado !== 'descartada')) throw new Error('Petición no válida.');
  await (await frasesAprendidas()).decidir(para, frase, estado);
  revalidatePath('/fuentes');
}

/**
 * Aprobar o descartar una respuesta que Hedge escribió solo (decisión 58). Aprobada, esa pregunta se contesta así sin modelo
 * a cada cliente al que le valga; descartada, la sigue contestando el modelo. Lo decide una persona, nunca un modelo.
 */
export async function decidirEscrita(formulario: FormData): Promise<void> {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') throw new Error('Solo el gestor puede hacer esto.');
  const id = formulario.get('id');
  const estado = formulario.get('estado');
  if (typeof id !== 'string' || !/^escrita:[0-9a-f]{12}$/.test(id) || (estado !== 'aprobada' && estado !== 'descartada')) throw new Error('Petición no válida.');
  await (await plantillasEscritas()).decidir(id, estado);
  revalidatePath('/fuentes');
}

/**
 * Aprobar o descartar una empresa que propuso un modelo (decisión 68). Aprobada, ese nombre se reconoce como esa empresa sin
 * red ni modelo; descartada, se empareja solo por el nombre. Lo decide una persona, nunca un modelo.
 */
export async function decidirEmpresa(formulario: FormData): Promise<void> {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') throw new Error('Solo el gestor puede hacer esto.');
  const clave = formulario.get('clave');
  const estado = formulario.get('estado');
  if (typeof clave !== 'string' || clave.length > 200 || (estado !== 'aprobada' && estado !== 'descartada')) throw new Error('Petición no válida.');
  await (await datos()).empresasAprendidas?.().decidir(clave, estado);
  revalidatePath('/fuentes');
}
