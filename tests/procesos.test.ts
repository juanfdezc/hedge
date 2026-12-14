import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { almacenesEn } from '../src/plataforma/almacenes-postgres';
import { CESION_MS } from '../src/plataforma/conversaciones';
import { entradaA } from '../src/plataforma/entrada';
import { type BaseDePruebas, hayBase, prepararBase, RAIZ } from './ayuda/base';

/**
 * La web sin estado, con procesos de verdad (decisión 88): varias instancias contra la misma base, y una que se cae a
 * mitad de una pregunta. Lo que se comprueba es lo que promete la fase 4: una pregunta a la vez por persona, aunque
 * lleguen a instancias distintas; lo de un turno queda entero o no queda; y lo que deja una instancia que se cae no
 * bloquea para siempre ni se guarda a medias.
 */
const hay = await hayBase();
const GUION = join(RAIZ, 'tests/ayuda/proceso-turno.ts');

interface Salida { lineas: Record<string, unknown>[]; codigo: number | null; senal: NodeJS.Signals | null }

function proceso(direccion: string, espacio: string, modo: 'cierra' | 'muere', esperaMs: number): Promise<Salida> {
  return new Promise((resolve, reject) => {
    // Node directamente (con tsx para leer TypeScript): así la señal con la que muere es la suya.
    const p = spawn(process.execPath, ['--import', 'tsx', GUION, direccion, espacio, modo, String(esperaMs)], { cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (codigo, senal) => {
      const lineas = out.split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
      if (!lineas.length) reject(new Error(`El proceso no ha dicho nada (${codigo ?? senal}): ${err}`));
      else resolve({ lineas, codigo, senal });
    });
  });
}

describe.skipIf(!hay)('varias instancias de la web y una que se cae, con procesos de verdad', () => {
  let b: BaseDePruebas;
  const lucia = () => almacenesEn(entradaA(b.app, { espacio: b.plantilla, persona: 'lucia-m' }));
  const respuestas = async () => (await almacenesEn(entradaA(b.app, { espacio: b.plantilla, persona: 'ines-c' })).cumplimiento().respuestas()).length;
  const vistos = async () => {
    const c = await lucia().conversaciones().actual('lucia-m');
    return c?.vistos.length ?? 0;
  };

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_procesos', { sembrar: true });
  }, 300_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  it('dos instancias con una pregunta de la misma persona a la vez, sin conversación empezada: una contesta, la otra espera (409)', async () => {
    const antes = await respuestas();
    const [x, y] = await Promise.all([proceso(b.direccion, b.plantilla, 'cierra', 1500), proceso(b.direccion, b.plantilla, 'cierra', 1500)]);
    const todas = [...x.lineas, ...y.lineas];
    expect(todas.filter((l) => l.tomado === true)).toHaveLength(1);
    expect(todas.filter((l) => l.tomado === false)).toHaveLength(1);
    expect(todas.filter((l) => l.cerrado === true)).toHaveLength(1);
    // Una sola conversación, con una sola respuesta, y un solo apunte para cumplimiento.
    const lista = await lucia().conversaciones().lista('lucia-m');
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ titulo: '¿Cuánto me cuestan mis fondos?', turnos: 1 });
    expect(await respuestas()).toBe(antes + 1);
  }, 120_000);

  it('una instancia que se cae a mitad no deja nada guardado; la conversación espera a que caduque su cesión y sigue', async () => {
    const antes = { vistos: await vistos(), respuestas: await respuestas() };
    const muerta = await proceso(b.direccion, b.plantilla, 'muere', 0);
    expect(muerta.senal).toBe('SIGKILL');
    expect(muerta.lineas).toEqual([expect.objectContaining({ tomado: true })]);
    // No quedó nada de su turno.
    expect(await vistos()).toBe(antes.vistos);
    expect(await respuestas()).toBe(antes.respuestas);
    // Otra instancia, ahora: la cesión sigue en pie (nadie sabe que se cayó), así que espera…
    const ahora = await proceso(b.direccion, b.plantilla, 'cierra', 0);
    expect(ahora.lineas).toEqual([{ tomado: false }]);
    // …y pasada la cesión, la toma y la pregunta se contesta, en la misma conversación.
    const luego = almacenesEn(entradaA(b.app, { espacio: b.plantilla, persona: 'lucia-m' }), { ahora: () => new Date(Date.now() + CESION_MS + 1000) });
    const turno = await luego.conversaciones().tomar('lucia-m');
    expect(turno?.id).toBe(muerta.lineas[0]!.id);
    expect(await turno!.guardar({ visto: { cuando: new Date().toISOString(), pregunta: 'Otra vez', vista: { texto: '…' } } })).toBe(true);
    expect(await vistos()).toBe(antes.vistos + 1);
  }, 120_000);

  it('cuatro instancias a la vez sobre una conversación ya empezada: contesta una, y lo suyo queda entero', async () => {
    const antes = { vistos: await vistos(), respuestas: await respuestas() };
    const salidas = await Promise.all(Array.from({ length: 4 }, () => proceso(b.direccion, b.plantilla, 'cierra', 1500)));
    const todas = salidas.flatMap((s) => s.lineas);
    expect(todas.filter((l) => l.tomado === true)).toHaveLength(1);
    expect(todas.filter((l) => l.cerrado === true)).toHaveLength(1);
    expect(await vistos()).toBe(antes.vistos + 1);
    expect(await respuestas()).toBe(antes.respuestas + 1);
  }, 120_000);
});
