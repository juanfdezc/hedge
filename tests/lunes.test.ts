import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { nuevaConversacion, responderPlantillaGestor } from '../src/agente';
import { DatosLocales, ejecutarHerramientaGestor, semanaDe } from '../src/herramientas';
import {
  AlmacenLunes, cerrarLunes, type NotaLunes, enviarLunes, lotesClaude, lotesSimulados, lunesAlDia, lunesDeUnaVez, MODELO_LUNES, notaDelCodigo,
  type PeticionLote, peticionesLote, prepararLunes, recogerLunes, referenciasEn, SISTEMA_LUNES,
} from '../src/lunes';

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const HOY = '2026-12-13'; // domingo
const ctx = () => ({ datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b'], hoy: HOY });

/** Un lote que escribe lo que se le diga por cliente (y el simulado para los demás). */
const lotesDeGuion = (guion: Record<string, string | null>) => lotesSimulados((p: PeticionLote) => (p.custom_id in guion ? guion[p.custom_id]! : `Lo primero, repasa su cartera.`));

describe('la semana de la gestora, sin modelo', () => {
  it('va de lunes a domingo; en fin de semana, la que empieza el lunes', () => {
    expect(semanaDe('2026-12-13')).toEqual({ desde: '2026-12-14', hasta: '2026-12-20' });
    expect(semanaDe('2026-12-12')).toEqual({ desde: '2026-12-14', hasta: '2026-12-20' });
    expect(semanaDe('2026-12-16')).toEqual({ desde: '2026-12-14', hasta: '2026-12-20' });
    expect(semanaDe('2026-12-14')).toEqual({ desde: '2026-12-14', hasta: '2026-12-20' });
  });

  it('mi_semana ordena por motivos con peso fijo, sin cifras', async () => {
    const r = await ejecutarHerramientaGestor('mi_semana', {}, ctx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const d = r.datos as any;
    expect(d.clientes.map((c: any) => c.cliente)).toEqual(['pablo-r', 'lucia-m', 'cliente-b']);
    const pablo = d.clientes[0];
    expect(pablo.motivos[0].tipo).toBe('compromiso_vencido');
    expect(pablo.motivos.map((m: any) => m.tipo)).toContain('fuera_de_perfil');
    expect(pablo.motivos.find((m: any) => m.tipo === 'fuera_de_perfil').texto).toMatch(/no asesorada: solo se le informa/);
    // Los objetivos de un cliente no son un motivo: la gestora no los ve (decisión 70).
    expect(d.clientes.flatMap((c: any) => c.motivos.map((m: any) => m.tipo))).not.toContain('objetivo');
    expect(r.cifras).toEqual([]);
    // Las razones van en palabras: ni euros ni porcentajes.
    for (const c of d.clientes) for (const m of c.motivos) expect(m.texto).not.toMatch(/€|%/);
  });

  it('un mensaje sin contestar pasa delante de todo', async () => {
    await datos.abrirHilo({ cliente: 'cliente-b', cartera: 'b-asesorada', tipo: 'consulta', motivo: 'pide_gestor', texto: '¿Podemos hablar del depósito?' });
    const r = await ejecutarHerramientaGestor('mi_semana', {}, ctx());
    const d = (r as any).datos;
    expect(d.clientes[0].cliente).toBe('cliente-b');
    expect(d.clientes[0].motivos[0].tipo).toBe('mensaje');
  });

  it('«¿Qué tengo esta semana?» se contesta sin modelo y pasa el auditor', async () => {
    const r = await responderPlantillaGestor(nuevaConversacion(), 'semana', { ...ctx() } as any);
    expect(r?.auditoria.ok).toBe(true);
    expect(r!.texto).toMatch(/^Tu semana, del 14\/12 al 20\/12\/2026, por orden:/);
    expect(r!.texto).toMatch(/1\. \*\*pablo-r\*\*: Le prometiste.*\n2\. \*\*lucia-m\*\*/);
  });
});

describe('el lote de la noche', () => {
  it('una petición por cliente, con el sistema cacheado y sin lo que el lote no admite', async () => {
    const p = await prepararLunes(ctx());
    const ps = peticionesLote(p);
    expect(ps.map((x) => x.custom_id)).toEqual(['pablo-r', 'lucia-m', 'cliente-b']);
    for (const x of ps) {
      expect(x.custom_id).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
      expect(x.params.model).toBe(MODELO_LUNES);
      expect(x.params.system).toEqual([{ type: 'text', text: SISTEMA_LUNES, cache_control: { type: 'ephemeral' } }]);
      expect(x.params).not.toHaveProperty('stream');
      expect(x.params).not.toHaveProperty('fallbacks');
      const c = JSON.parse(x.params.messages[0]!.content as string);
      expect(Object.keys(c)).toEqual(['cliente', 'semana', 'motivos', 'hoja', 'cifras']);
      expect(Object.keys(c.cifras).every((k) => k.startsWith(`${x.custom_id}.`))).toBe(true);
    }
  });

  it('con el lote simulado, cada nota sale con sus cifras puestas y su fuente', async () => {
    const l = await lunesDeUnaVez(ctx());
    expect(l.estado).toBe('listo');
    expect(l.lote?.via).toBe('simulado');
    expect(l.clientes.map((c) => c.nota?.de)).toEqual(['modelo', 'modelo', 'modelo']);
    const lucia = l.clientes.find((c) => c.cliente === 'lucia-m')!.nota!;
    expect(lucia.texto).toContain('28.910,04 €');
    expect(referenciasEn(lucia.texto)).toEqual([]);
    expect(lucia.marcado).toContain('⟦lucia-m.resumen.lucia.valor⟧28.910,04 €⟦/⟧');
    expect(lucia.cifras[0]).toMatchObject({ nombre: 'lucia-m.resumen.lucia.valor', valor: '28910.04', unidad: 'EUR' });
    expect(lucia.cifras[0]!.fuente).toMatch(/Movimientos de la cartera\.xlsx/);
    expect(l.clientes[2]!.nota!.texto).toContain('2.060.258,93 €');
  });

  it('el auditor para cada nota que no vale y la escribe el código, diciendo por qué', async () => {
    const p = await prepararLunes(ctx());
    const lotes = lotesDeGuion({
      'lucia-m': 'Su cartera vale 30.000 € y está fuera de perfil.',
      'pablo-r': 'Le he enviado la comparativa que le prometiste. Su cartera vale {pablo-r.resumen.pablo.valor}.',
      'cliente-b': null,
    });
    const enviado = await enviarLunes(p, lotes);
    const l = (await recogerLunes(enviado, ctx(), lotes))!;
    const [pablo, lucia, b] = l.clientes.map((c) => c.nota!) as [NotaLunes, NotaLunes, NotaLunes];
    expect(lucia.de).toBe('codigo');
    expect(lucia.porque).toMatch(/El auditor la paró: cifras sin origen \(30\.000 €\)/);
    expect(lucia.texto).toMatch(/^Empieza por aquí: su renta variable/);
    expect(lucia.texto).not.toMatch(/Matrícula|objetivo/i);
    expect(pablo.de).toBe('codigo');
    expect(pablo.porque).toMatch(/ha hecho algo que no hace/);
    expect(b.de).toBe('codigo');
    expect(b.porque).toBe('No se pudo escribir: el modelo no quiso escribirla.');
  });

  it('también para las cifras copiadas a mano, las afirmaciones falsas, las referencias inventadas y las listas', async () => {
    const p = await prepararLunes(ctx());
    const casos: [string, RegExp][] = [
      ['Su cartera vale 28.910,04 €.', /copiadas a mano/],
      ['Ha perdido {lucia-m.resumen.lucia.resultado|abs} desde que empezó.', /afirmaciones falsas/],
      ['Su cartera vale {lucia-m.resumen.lucia.inventada}.', /referencias que no existen/],
      ['- Llámala.\n- Revisa su cartera.', /títulos o listas/],
    ];
    for (const [texto, porque] of casos) {
      const n = cerrarLunes(p, [{ id: 'lucia-m', texto }]).clientes.find((c) => c.cliente === 'lucia-m')!.nota!;
      expect(n.de, texto).toBe('codigo');
      expect(n.porque, texto).toMatch(porque);
    }
    // Y una buena pasa, con su signo pedido.
    const bien = cerrarLunes(p, [{ id: 'lucia-m', texto: 'Lleva ganado {lucia-m.resumen.lucia.resultado|+} desde que empezó.' }]);
    expect(bien.clientes.find((c) => c.cliente === 'lucia-m')!.nota).toMatchObject({ de: 'modelo', texto: 'Lleva ganado +4.710,04 € desde que empezó.' });
  });

  it('si los datos de un cliente cambian mientras se escribe, su nota la escribe el código con lo de ahora', async () => {
    const lotes = lotesSimulados();
    const enviado = await enviarLunes(await prepararLunes(ctx()), lotes);
    expect(enviado.estado).toBe('enviado');
    await datos.abrirHilo({ cliente: 'pablo-r', cartera: 'pablo', tipo: 'consulta', motivo: 'pide_gestor', texto: '¿Me llamas?' });
    const l = (await recogerLunes(enviado, ctx(), lotes))!;
    const pablo = l.clientes.find((c) => c.cliente === 'pablo-r')!;
    expect(pablo.nota).toMatchObject({ de: 'codigo', porque: 'Sus datos han cambiado desde que se pidió la nota: la escribe el código con lo de ahora.' });
    expect(pablo.motivos[0]!.tipo).toBe('mensaje');
    expect(l.clientes.find((c) => c.cliente === 'lucia-m')!.nota!.de).toBe('modelo');
  });

  it('lo que ve la gestora va al día: lo cambiado desde la noche lo cuenta el código', async () => {
    const guardado = await lunesDeUnaVez(ctx());
    const igual = await lunesAlDia(guardado, ctx());
    expect(igual.cambiados).toEqual([]);
    expect(igual.clientes.map((c) => c.nota!.de)).toEqual(['modelo', 'modelo', 'modelo']);
    await datos.abrirHilo({ cliente: 'lucia-m', cartera: 'lucia', tipo: 'consulta', motivo: 'pide_gestor', texto: 'Hola' });
    const despues = await lunesAlDia(guardado, ctx());
    expect(despues.cambiados).toEqual(['lucia-m']);
    expect(despues.clientes.find((c) => c.cliente === 'lucia-m')!.nota).toMatchObject({ de: 'codigo', porque: 'Ha cambiado algo desde esta noche: lo de ahora lo cuenta el código.' });
    const sinNoche = await lunesAlDia(null, ctx());
    expect(sinNoche.clientes.every((c) => c.nota!.de === 'codigo' && c.nota!.porque === 'Esta noche no se ha preparado el lunes con el modelo.')).toBe(true);
  });

  it('la nota del código no lleva cifras y siempre dice algo', () => {
    expect(notaDelCodigo({ motivos: [] }).texto).toBe('Nada pendiente esta semana.');
    const n = notaDelCodigo({ motivos: [{ tipo: 'mensaje', texto: 'Te espera un mensaje.', peso: 50 }, { tipo: 'cita', texto: 'Tenéis cita el lunes.', peso: 40 }] });
    expect(n).toEqual({ texto: 'Empieza por aquí: te espera un mensaje. También: tenéis cita el lunes.', marcado: 'Empieza por aquí: te espera un mensaje. También: tenéis cita el lunes.', de: 'codigo', cifras: [] });
  });

  it('se guarda por gestora y semana, y no acepta rutas raras', async () => {
    const a = new AlmacenLunes(mkdtempSync(join(tmpdir(), 'lunes-')));
    const l = await lunesDeUnaVez(ctx());
    a.guardar(l);
    expect(a.leer('marta-r', '2026-12-14')).toEqual(l);
    expect(a.leer('marta-r', '2026-12-21')).toBeNull();
    expect(() => a.ruta('../otra', '2026-12-14')).toThrow();
  });
});

describe('la API de lotes', () => {
  it('casa los resultados por custom_id, suma los tokens y no da por buena una negativa ni una nota cortada', async () => {
    const mensaje = (texto: string, stop: string) => ({
      content: [{ type: 'text', text: texto }], stop_reason: stop,
      usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 900, cache_creation_input_tokens: 0 },
    });
    const enviados: unknown[] = [];
    const falso = {
      messages: {
        batches: {
          create: async (b: { requests: unknown[] }) => { enviados.push(...b.requests); return { id: 'msgbatch_1' }; },
          retrieve: async () => ({ processing_status: 'ended', request_counts: { succeeded: 2, processing: 0, errored: 1, expired: 0, canceled: 0 } }),
          results: async function* () {
            yield { custom_id: 'pablo-r', result: { type: 'succeeded', message: mensaje('', 'refusal') } };
            yield { custom_id: 'lucia-m', result: { type: 'succeeded', message: mensaje('Llámala.', 'end_turn') } };
            yield { custom_id: 'cliente-b', result: { type: 'errored', error: { error: { type: 'overloaded_error' } } } };
          },
        },
      },
    };
    // results() devuelve una promesa de un iterable asíncrono, como el SDK.
    const cliente = { messages: { batches: { ...falso.messages.batches, results: async () => falso.messages.batches.results() } } };
    const lotes = lotesClaude(cliente as any);
    expect(await lotes.enviar([{ custom_id: 'lucia-m', params: {} as any }])).toBe('msgbatch_1');
    expect(enviados).toHaveLength(1);
    expect((await lotes.estado('msgbatch_1')).terminado).toBe(true);
    const { resultados, tokens } = await lotes.resultados('msgbatch_1');
    expect(resultados).toEqual([
      { id: 'pablo-r', fallo: 'el modelo no quiso escribirla' },
      { id: 'lucia-m', texto: 'Llámala.' },
      { id: 'cliente-b', fallo: 'error de la API (overloaded_error)' },
    ]);
    expect(tokens).toEqual({ entrada: 200, salida: 100, cacheLeida: 1800 });
  });
});
