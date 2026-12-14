import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Llamar, MODELO, responderCliente, responderPlantilla, TRABAJO_ESCRIBIR, type TrabajoEscribir } from '../src/agente';
import { almacenesEn } from '../src/plataforma/almacenes-postgres';
import { colaDeServicio } from '../src/plataforma/cola-postgres';
import { DatosPostgres } from '../src/plataforma/datos-postgres';
import { entradaA } from '../src/plataforma/entrada';
import { originalesEnMemoria } from '../src/plataforma/originales';
import { cerrarTurnoEnPostgres } from '../src/plataforma/turno-postgres';
import { trabajosDeHedge } from '../src/plataforma/trabajos-de-hedge';
import type { CierreTurno, Trabajo } from '../src/plataforma';
import { type BaseDePruebas, hayBase, prepararBase } from './ayuda/base';

/**
 * La fase 4 de la plataforma (decisión 88): el turno entero, de una vez, y la cola de trabajos. Lo que se prueba es lo
 * que tiene que aguantar una web sin estado: o queda todo lo de un turno o no queda nada, y lo que se deja para después
 * lo hace otro proceso, una sola vez, como la persona que lo dejó.
 */
const hay = await hayBase();
const HOY = '2026-12-14';

function guion(...pasos: { texto?: string; herramientas?: { nombre: string; entrada: unknown }[] }[]): Llamar {
  let n = 0;
  return async (_p, alTexto) => {
    const p = pasos[n++];
    if (!p) throw new Error('No debería llamar al modelo');
    const content: unknown[] = [];
    if (p.texto) {
      alTexto(p.texto);
      content.push({ type: 'text', text: p.texto, citations: null });
    }
    for (const [i, h] of (p.herramientas ?? []).entries()) content.push({ type: 'tool_use', id: `tu_${n}_${i}`, name: h.nombre, input: h.entrada });
    return {
      id: `m${n}`, type: 'message', role: 'assistant', model: MODELO, content, stop_reason: p.herramientas ? 'tool_use' : 'end_turn', stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    } as unknown as BetaMessage;
  };
}

describe.skipIf(!hay)('el turno entero y la cola de trabajos, sobre Postgres', () => {
  let b: BaseDePruebas;
  let espacio: string;
  const originales = originalesEnMemoria();
  const quien = (persona: string | null) => ({ espacio, persona });
  const de = (persona: string) => almacenesEn(entradaA(b.app, quien(persona)));
  const datosDe = (persona: string) => new DatosPostgres({ entrada: entradaA(b.app, quien(persona)), sistema: entradaA(b.app, quien(null)), originales });
  const trabajos = async () => b.admin<{ tipo: string; estado: string; intentos: number; error: string | null; carga: Record<string, unknown> }[]>`
    select tipo, estado, intentos, error, carga from plataforma.trabajos where espacio_id = ${espacio} order by creado_en`;

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_turno', { sembrar: true, originales });
    espacio = b.plantilla;
  }, 300_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  /** Lucía pregunta por sus costes (respuesta fija) y el turno queda listo para cerrarse. */
  async function unTurno(trabajosDelTurno: Trabajo[] = []) {
    const turno = (await de('lucia-m').conversaciones().tomar('lucia-m'))!;
    const r = await responderPlantilla(turno.conv, 'costes', { datos: datosDe('lucia-m'), cliente: 'lucia-m', hoy: HOY });
    const cierre: CierreTurno = {
      cierre: { visto: { cuando: `${HOY}T10:00:00.000Z`, pregunta: '¿Cuánto me cuestan mis fondos?', vista: { texto: r.texto } }, consultas: r.traza.llamadas.map((l) => l.nombre) },
      recibo: { recibo: r.recibo!, pregunta: '¿Cuánto me cuestan mis fondos?' },
      cumplimiento: { quien: { cliente: 'lucia-m' }, pregunta: '¿Cuánto me cuestan mis fondos?', respuesta: r },
      trabajos: trabajosDelTurno,
    };
    return { turno, r, cierre };
  }
  const respuestasApuntadas = async () => (await de('ines-c').cumplimiento().respuestas()).length;
  // El recibo de una misma respuesta tiene siempre el mismo id (es su huella): se mira cuándo se guardó por última vez.
  const cuandoRecibo = async (id: string) => (await b.admin<{ c: string }[]>`select doc->>'cuando' as c from agent.turnos where espacio_id = ${espacio} and clave = ${id}`)[0]?.c ?? null;

  it('todo lo del turno queda junto: la conversación, el recibo, el apunte de cumplimiento y los trabajos', async () => {
    const antes = await respuestasApuntadas();
    const { turno, r, cierre } = await unTurno([{ tipo: 'prueba', carga: { de: 'lucia-m' } }]);
    expect(await cerrarTurnoEnPostgres(b.app, quien('lucia-m'), turno, cierre)).toBe(true);
    const lucia = de('lucia-m');
    expect((await lucia.conversaciones().lista('lucia-m'))[0]).toMatchObject({ id: turno.id, titulo: '¿Cuánto me cuestan mis fondos?', turnos: 1 });
    expect(await lucia.turnos().recibo(r.recibo!.id)).toMatchObject({ id: r.recibo!.id });
    expect(await respuestasApuntadas()).toBe(antes + 1);
    expect((await trabajos()).filter((t) => t.tipo === 'prueba')).toHaveLength(1);
    // Ya no está tomada: la siguiente pregunta la toma.
    const otra = await lucia.conversaciones().tomar('lucia-m');
    expect(otra?.id).toBe(turno.id);
    await otra!.soltar();
  });

  it('si algo falla a mitad, no queda nada: ni la conversación, ni el recibo, ni el apunte', async () => {
    const antes = await respuestasApuntadas();
    const nTrabajos = (await trabajos()).length;
    // Un trabajo que la base no acepta (el tipo es demasiado largo): falla lo último del turno.
    const { turno, r, cierre } = await unTurno([{ tipo: 'x'.repeat(80), carga: {} }]);
    const mensajes = (await de('lucia-m').conversaciones().leer('lucia-m', turno.id))!.mensajes.length;
    const guardadoAntes = await cuandoRecibo(r.recibo!.id);
    await expect(cerrarTurnoEnPostgres(b.app, quien('lucia-m'), turno, cierre)).rejects.toThrow();
    const lucia = de('lucia-m');
    expect((await lucia.conversaciones().leer('lucia-m', turno.id))!.mensajes).toHaveLength(mensajes);
    expect(await cuandoRecibo(r.recibo!.id)).toBe(guardadoAntes);
    expect(await respuestasApuntadas()).toBe(antes);
    expect(await trabajos()).toHaveLength(nTrabajos);
    // Sigue tomada por ese turno, que la suelta como estaba.
    expect(await lucia.conversaciones().tomar('lucia-m')).toBeNull();
    await turno.soltar();
    const libre = await lucia.conversaciones().tomar('lucia-m');
    expect(libre?.id).toBe(turno.id);
    await libre!.soltar();
  });

  it('si la cesión se perdió (tardó demasiado y otro la tomó), no guarda nada y lo dice', async () => {
    const antes = await respuestasApuntadas();
    const { turno, r, cierre } = await unTurno();
    const guardadoAntes = await cuandoRecibo(r.recibo!.id);
    await b.admin`update agent.conversaciones set doc = jsonb_set(doc, '{tomada,por}', '"otro"'), escrito = jsonb_set(escrito::jsonb, '{tomada,por}', '"otro"')::json where espacio_id = ${espacio} and clave = ${turno.id}`;
    expect(await cerrarTurnoEnPostgres(b.app, quien('lucia-m'), turno, cierre)).toBe(false);
    expect(await cuandoRecibo(r.recibo!.id)).toBe(guardadoAntes);
    expect(await respuestasApuntadas()).toBe(antes);
    await b.admin`update agent.conversaciones set doc = doc - 'tomada', escrito = (escrito::jsonb - 'tomada')::json where espacio_id = ${espacio}`;
  });

  it('la web solo encola: ni toma ni cierra trabajos', async () => {
    await expect(b.app.begin(async (t) => {
      await t`select plataforma.entrar(${espacio}, 'lucia-m')`;
      await t`select * from public.faro_tomar_trabajo('yo', 10)`;
    })).rejects.toThrow(/permission denied/);
    await expect(b.app.begin(async (t) => {
      await t`select plataforma.entrar(${espacio}, 'lucia-m')`;
      await t`update plataforma.trabajos set estado = 'hecho'`;
    })).rejects.toThrow(/permission denied/);
  });

  it('dos trabajadores no toman el mismo; solo quien lo tomó lo cierra; lo que falla se reintenta y, a la última, queda fallido', async () => {
    await b.admin`delete from plataforma.trabajos`;
    await b.app.begin(async (t) => {
      await t`select plataforma.entrar(${espacio}, 'lucia-m')`;
      for (let i = 0; i < 6; i++) await t`insert into plataforma.trabajos (espacio_id, tipo, carga) values (plataforma.espacio_actual(), 'prueba', ${JSON.stringify({ i })}::jsonb)`;
    });
    const uno = colaDeServicio(b.admin, { quien: 'uno' });
    const dos = colaDeServicio(b.admin, { quien: 'dos', maxIntentos: 2 });
    const tomados = await Promise.all([...Array.from({ length: 4 }, () => uno.tomar()), ...Array.from({ length: 4 }, () => dos.tomar())]);
    const ids = tomados.filter((x) => x !== null).map((x) => x.id);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
    const deUno = tomados.slice(0, 4).find((x) => x)!;
    expect(await dos.cerrar(deUno.id)).toBe('no_era_tuyo');
    expect(await uno.cerrar(deUno.id)).toBe('hecho');
    // Uno de «dos» falla: vuelve a la cola más tarde (no ahora mismo) con su error.
    const deDos = tomados.slice(4).find((x) => x)!;
    expect(await dos.cerrar(deDos.id, 'se cayó la red')).toBe('otra_vez');
    const [f] = await b.admin<{ estado: string; error: string; espera: boolean }[]>`select estado, error, disponible_en > now() as espera from plataforma.trabajos where id = ${deDos.id}`;
    expect(f).toEqual({ estado: 'pendiente', error: 'se cayó la red', espera: true });
    // Disponible ya (como si hubiera pasado la espera), lo toma otra vez y vuelve a fallar: con dos intentos, fallido.
    await b.admin`update plataforma.trabajos set disponible_en = now() - interval '1 second' where id = ${deDos.id}`;
    const otraVez = await dos.tomar();
    expect(otraVez).toMatchObject({ id: deDos.id, intentos: 2 });
    expect(await dos.cerrar(deDos.id, 'otra vez')).toBe('fallido');
    // Si quien lo tomó muere, pasado su tiempo lo toma otro.
    const muerto = tomados.slice(0, 4).filter((x) => x && x.id !== deUno.id)[0]!;
    await b.admin`update plataforma.trabajos set tomado_hasta = now() - interval '1 second' where id = ${muerto.id}`;
    expect((await dos.tomar())?.id).toBe(muerto.id);
    expect(await uno.cerrar(muerto.id)).toBe('no_era_tuyo');
    await b.admin`delete from plataforma.trabajos`;
  });

  it('lo que el modelo contesta dos veces se encola dentro del turno y el trabajador lo escribe como Lucía', async () => {
    await b.admin`delete from plataforma.trabajos`;
    const PREGUNTA = '¿Qué tal voy desde que empecé?';
    const RESPUESTA = 'Tu cartera vale {resumen.lucia.valor} y desde que empezaste has ganado {resumen.lucia.resultado}.';
    for (let i = 0; i < 2; i++) {
      // Cada vez en una conversación nueva: lo que depende de lo hablado antes no se aprende.
      await de('lucia-m').conversaciones().nueva('lucia-m');
      const turno = (await de('lucia-m').conversaciones().tomar('lucia-m'))!;
      const encolados: Trabajo[] = [];
      const escritas = de('lucia-m').escritas().conCola((w) => void encolados.push(w));
      const llamar = guion({ herramientas: [{ nombre: 'resumen_cartera', entrada: {} }] }, { texto: RESPUESTA });
      await responderCliente(turno.conv, PREGUNTA, { datos: datosDe('lucia-m'), cliente: 'lucia-m', llamar, hoy: HOY, escritas });
      // La primera vez solo se cuenta; la segunda, se deja para la cola.
      expect(encolados).toHaveLength(i);
      expect(await cerrarTurnoEnPostgres(b.app, quien('lucia-m'), turno, { cierre: { visto: { cuando: `${HOY}T11:00:00.000Z`, pregunta: PREGUNTA, vista: {} } }, trabajos: encolados })).toBe(true);
    }
    const [w] = await trabajos();
    expect(w).toMatchObject({ tipo: TRABAJO_ESCRIBIR, estado: 'pendiente', carga: { para: 'cliente', quien: 'lucia-m' } });
    expect((w!.carga as TrabajoEscribir['carga']).clave).toContain('cliente|');
    // Nadie la ha escrito todavía.
    expect(await de('marta-r').escritas().buscar('cliente', PREGUNTA)).toMatchObject({ estado: 'observada', veces: 2 });
    const cola = colaDeServicio(b.admin, { quien: 'trabajador' });
    const hecho = await cola.unaVez(trabajosDeHedge({ app: b.app, originales, hoy: () => HOY }));
    expect(hecho).toMatchObject({ tipo: TRABAJO_ESCRIBIR, fin: 'hecho' });
    expect(await de('marta-r').escritas().buscar('cliente', PREGUNTA)).toMatchObject({
      estado: 'propuesta', escritaPor: 'código', origen: { quien: 'lucia-m' },
      formato: { texto: 'Tu cartera vale {resumen.$cartera.valor} y desde que empezaste has ganado {resumen.$cartera.resultado}.' },
    });
    expect(await cola.unaVez(trabajosDeHedge({ app: b.app, originales }))).toBeNull();
  });
});
