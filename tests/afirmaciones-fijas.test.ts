import { expect, it } from 'vitest';
import Decimal from 'decimal.js';
import { auditar, comprobarAfirmaciones, menuCliente, menuGestora, nuevaConversacion, responderPlantilla, responderPlantillaGestor, revisarGraficos, type Puesta } from '../src/agente';
import { DatosLocales } from '../src/herramientas';

/**
 * Las respuestas fijas las escribe el código con las cifras del motor: lo que afirman es verdad. Si el comprobador de
 * afirmaciones (decisión 56) encuentra una falsa aquí, o se equivoca él o se equivoca la plantilla.
 */
it('ninguna respuesta fija afirma algo falso de sus cifras', async () => {
  const datos = await DatosLocales.crear();
  const salida: string[] = [];
  let total = 0;
  const cuenta: Record<string, number> = {};
  const revisar = (quien: string, id: string, texto: string, ev: any) => {
    const t = revisarGraficos(texto, ev.cifras).texto;
    const a = auditar(t, ev);
    const puestas: Puesta[] = a.numeros.filter((n) => n.origen?.tipo === 'cifra').map((n) => {
      // Las cifras que el auditor reconoce, como si el modelo las hubiera citado por referencia.
      const cifra = [...ev.cifras].reverse().find((c: any) => c.id === (n.origen as any).id);
      const conSigno = /^[+−-]/.test(n.texto) || (n.posicion! > 0 && /[−-]/.test(t[n.posicion! - 1]!));
      const neg = new Decimal(cifra.valor).isNegative();
      return { nombre: cifra.id, cifra, inicio: n.posicion!, fin: n.posicion! + n.texto.length, ...(neg && !conSigno ? { modo: 'abs' as const } : {}) };
    });
    total++;
    for (const f of comprobarAfirmaciones(t, puestas, ev, cuenta)) salida.push(`${quien} · ${id} · ${f.tipo}: «${f.frase}» → ${f.porque}`);
  };
  for (const alias of ['lucia-m', 'pablo-r', 'cliente-b', 'diego-s']) {
    const ficha = (await datos.cliente(alias))!;
    for (const o of menuCliente(ficha)) {
      const conv = nuevaConversacion();
      try {
        const r = await responderPlantilla(conv, o.id, { datos, cliente: alias, hoy: '2026-12-13' } as any);
        revisar(alias, o.id, r.texto, conv.evidencias);
      } catch (e) { salida.push(`${alias} · ${o.id} · ERROR ${(e as Error).message}`); }
    }
  }
  for (const o of menuGestora()) {
    const conv = nuevaConversacion();
    try {
      const r = await responderPlantillaGestor(conv, o.id, { datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b'], hoy: '2026-12-13' } as any);
      revisar('gestora', o.id, r.texto, conv.evidencias);
    } catch (e) { salida.push(`gestora · ${o.id} · ERROR ${(e as Error).message}`); }
  }
  expect(salida).toEqual([]);
  expect(total).toBeGreaterThan(60);
  expect(Object.values(cuenta).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
}, 300000);
