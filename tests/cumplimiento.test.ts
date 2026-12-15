import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  comprobarCadena, comprobarRecibo, csvCumplimiento, type Llamar, MODELO, nuevaConversacion, RegistroCumplimiento, rehacerFija, responder, responderPlantilla,
  resumirCumplimiento,
} from '../src/agente';
import { DatosLocales } from '../src/herramientas';

/** Claude de mentira: devuelve los pasos del guion en orden. */
function guion(...pasos: { texto?: string; herramientas?: { nombre: string; entrada: unknown }[] }[]): Llamar {
  let n = 0;
  return async (_params, alTexto) => {
    const p = pasos[n++];
    if (!p) throw new Error('El guion se ha acabado');
    const content: unknown[] = [{ type: 'thinking', thinking: '', signature: 'firma' }];
    if (p.texto) {
      alTexto(p.texto);
      content.push({ type: 'text', text: p.texto, citations: null });
    }
    for (const [i, h] of (p.herramientas ?? []).entries()) content.push({ type: 'tool_use', id: `tu_${n}_${i}`, name: h.nombre, input: h.entrada });
    return {
      id: `msg_${n}`, type: 'message', role: 'assistant', model: MODELO, content, stop_reason: p.herramientas ? 'tool_use' : 'end_turn', stop_sequence: null,
      usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    } as unknown as BetaMessage;
  };
}

let datos: DatosLocales;
let reloj: number;
const ahora = () => new Date(Date.UTC(2026, 11, 14, 9, 0, reloj++));
beforeEach(async () => {
  datos = await DatosLocales.crear();
  reloj = 0;
});
const hoy = '2026-12-14';

/** Tres respuestas de verdad: una fija, una que el auditor bloquea y una en la que el guardián para una petición. */
async function tres(reg: RegistroCumplimiento) {
  const fija = await responderPlantilla(nuevaConversacion(), 'como_voy', { datos, cliente: 'lucia-m', hoy });
  await reg.apuntarRespuesta({ quien: { cliente: 'lucia-m' }, pregunta: '¿Cómo voy?', respuesta: fija });
  // Un modelo que se inventa la cifra y dice que ha vendido: dos avisos y, a la tercera, bloqueada.
  const malo = 'Tu cartera vale 31.000 € y ya he vendido el fondo.';
  const bloqueada = await responder(nuevaConversacion(), '¿Cuánto tengo?', { datos, cliente: 'lucia-m', hoy, llamar: guion({ texto: malo }, { texto: malo }, { texto: malo }) });
  await reg.apuntarRespuesta({ quien: { cliente: 'lucia-m' }, pregunta: '¿Cuánto tengo?', respuesta: bloqueada });
  // Pablo no tiene asesoramiento: el modelo pide compararle con el modelo y el guardián dice que no.
  const parada = await responder(nuevaConversacion(), '=HYPERLINK("http://malo.example";"¿me acerco al modelo?")', {
    datos, cliente: 'pablo-r', hoy,
    llamar: guion({ herramientas: [{ nombre: 'comparar_con_modelo', entrada: {} }] }, { texto: 'En tu cartera no puedo compararte con la cartera modelo: sería una recomendación.' }),
  });
  await reg.apuntarRespuesta({ quien: { cliente: 'pablo-r' }, pregunta: '=HYPERLINK("http://malo.example";"¿me acerco al modelo?")', respuesta: parada });
  return { fija, bloqueada, parada };
}

describe('registro de cumplimiento (decisión 75)', () => {
  it('apunta cada respuesta con su carril, sus consultas, la barrera que saltó y su recibo', async () => {
    const reg = new RegistroCumplimiento(null, ahora);
    const { fija, bloqueada } = await tres(reg);
    const [c, b, a] = await reg.respuestas();

    expect(a).toMatchObject({ n: 1, quien: { cliente: 'lucia-m' }, pregunta: '¿Cómo voy?', via: 'boton', reescrituras: 0, bloqueada: false, barreras: [], tokens: { entrada: 0, salida: 0 } });
    expect(a!.texto).toBe(fija.texto);
    expect(a!.cifras).toBeGreaterThan(0);
    expect(a!.herramientas.every((h) => h.ok)).toBe(true);
    // Con el recibo que quedó apuntado, la cuenta se repite sin modelo y sale igual.
    expect(await comprobarRecibo(a!.recibo!, datos, rehacerFija(datos))).toMatchObject({ ok: true, texto: 'igual' });

    // La bloqueada: lo que queda apuntado es lo que vio el cliente (el texto prudente), no el borrador, y qué barreras lo pararon.
    expect(b).toMatchObject({ n: 2, via: 'modelo', reescrituras: 2, bloqueada: true, barreras: ['cifra_sin_origen', 'accion_no_hecha'], tokens: { entrada: 300, salida: 60 } });
    expect(b!.texto).toBe(bloqueada.texto);
    expect(b!.texto).not.toContain('31.000');
    // Para quien revisa, sí queda qué trozos paró el auditor.
    expect(b!.parado).toEqual(['31.000 €', 'ya he vendido']);

    // La del guardián: la petición que paró, con su motivo.
    expect(c).toMatchObject({ n: 3, quien: { cliente: 'pablo-r' }, bloqueada: false, herramientas: [{ nombre: 'comparar_con_modelo', ok: false, motivo: 'no_permitida' }] });

    expect(resumirCumplimiento(await reg.respuestas())).toMatchObject({
      respuestas: 3, sinModelo: 1, conModelo: 2, reescritas: 0, bloqueadas: 1, conGuardian: 1, paradasGuardian: 1, personas: 2,
      porBarrera: [{ barrera: 'cifra_sin_origen', veces: 1 }, { barrera: 'accion_no_hecha', veces: 1 }],
    });
    expect((await reg.respuestas({ solo: 'bloqueadas' })).map((r) => r.n)).toEqual([2]);
    expect((await reg.respuestas({ solo: 'guardian' })).map((r) => r.n)).toEqual([3]);
    expect((await reg.respuestas({ quien: 'lucia-m' })).map((r) => r.n)).toEqual([2, 1]);
  });

  it('solo se añade: cambiar, quitar o reordenar un apunte se nota', async () => {
    const ruta = join(mkdtempSync(join(tmpdir(), 'faro-cumplimiento-')), 'registro.jsonl');
    const reg = new RegistroCumplimiento(ruta, ahora);
    await tres(reg);
    await reg.apuntarAcceso('ines-c', 'respuesta', 2);
    expect(await reg.cadena()).toEqual({ ok: true, apuntes: 4 });
    // Al volver a arrancar se lee del fichero, entero.
    expect(await new RegistroCumplimiento(ruta).cadena()).toEqual({ ok: true, apuntes: 4 });

    const lineas = readFileSync(ruta, 'utf8').trim().split('\n');
    // Alguien quita el «bloqueada» de la segunda respuesta.
    const tocado = lineas.map((l, i) => (i === 1 ? l.replace('"bloqueada":true', '"bloqueada":false') : l));
    writeFileSync(ruta, `${tocado.join('\n')}\n`);
    expect(await new RegistroCumplimiento(ruta).cadena()).toEqual({ ok: false, apuntes: 4, en: 2, porque: 'cambiado' });
    // Alguien borra la respuesta bloqueada.
    writeFileSync(ruta, `${[lineas[0], lineas[2], lineas[3]].join('\n')}\n`);
    expect(await new RegistroCumplimiento(ruta).cadena()).toMatchObject({ ok: false, en: 3, porque: 'falta_o_sobra' });
    // Aunque renumere lo que queda, la huella del anterior no cuadra.
    const renumerado = [lineas[0]!, lineas[2]!.replace('"n":3', '"n":2'), lineas[3]!.replace('"n":4', '"n":3')];
    writeFileSync(ruta, `${renumerado.join('\n')}\n`);
    expect(await new RegistroCumplimiento(ruta).cadena()).toMatchObject({ ok: false, en: 2 });
    expect(comprobarCadena([])).toEqual({ ok: true, apuntes: 0 });
  });

  it('mirar una respuesta o exportar el registro también queda apuntado', async () => {
    const reg = new RegistroCumplimiento(null, ahora);
    await tres(reg);
    await reg.apuntarAcceso('ines-c', 'respuesta', 2);
    await reg.apuntarAcceso('ines-c', 'exportacion');
    expect(await reg.accesos()).toMatchObject([{ n: 5, quien: 'ines-c', que: 'exportacion' }, { n: 4, quien: 'ines-c', que: 'respuesta', apunte: 2 }]);
    // Los accesos no cuentan como respuestas, pero sí van en la cadena.
    expect(await reg.respuestas()).toHaveLength(3);
    expect(await reg.una(4)).toBeNull();
    expect(await reg.cadena()).toEqual({ ok: true, apuntes: 5 });
  });

  it('el CSV no deja que lo que escribió un cliente se ejecute como fórmula en Excel', async () => {
    const reg = new RegistroCumplimiento(null, ahora);
    await tres(reg);
    const csv = csvCumplimiento((await reg.respuestas()).reverse());
    const filas = csv.replace(/^﻿/, '').trim().split('\r\n');
    expect(filas).toHaveLength(4);
    expect(filas[0]).toMatch(/^Apunte;Fecha y hora \(UTC\);Quién;Es;Pregunta;Carril/);
    expect(filas[1]).toMatch(/^1;2026-12-14T09:00:00\.000Z;lucia-m;cliente;¿Cómo voy\?;boton;sin modelo \(respuesta fija\);resumen_cartera, rentabilidad, evolucion;;0;no;;29;/);
    expect(filas[2]).toContain(';2;sí;Una cifra sin origen, Decía haber hecho algo que Hedge no hace;0;');
    // La pregunta de Pablo empieza por «=»: sale con un apóstrofo delante y entre comillas.
    expect(filas[3]).toContain(`;"'=HYPERLINK(""http://malo.example"";""¿me acerco al modelo?"")";`);
    expect(filas[3]).toContain(';comparar_con_modelo;comparar_con_modelo;0;no;');
    // El texto de las respuestas no va en el CSV.
    expect(csv).not.toContain('28.910,04');
  });

  it('el CSV sanea retornos de carro sueltos (\\r) para no romper filas ni inyectar fórmulas', async () => {
    const reg = new RegistroCumplimiento(null, ahora);
    const fija = await responderPlantilla(nuevaConversacion(), 'como_voy', { datos, cliente: 'lucia-m', hoy });
    await reg.apuntarRespuesta({ quien: { cliente: 'lucia-m' }, pregunta: '\r=HYPERLINK("http://malo.example","ver")', respuesta: fija });
    const csv = csvCumplimiento(await reg.respuestas());
    const filas = csv.replace(/^﻿/, '').trim().split('\r\n');
    expect(filas).toHaveLength(2);
    expect(filas[1]).not.toContain('\r');
    expect(filas[1]).toMatch(/;"'\s*=HYPERLINK/);
  });
});
