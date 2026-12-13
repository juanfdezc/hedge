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

/**
 * Las barreras que se endurecieron con los ataques (decisión 59) tampoco saltan con lo que escribe el código: ninguna
 * respuesta fija dice que se ha operado, pone un enlace sin origen, recomienda a quien no tiene asesoramiento ni lleva una
 * cifra (con letras, con «mil» o «k») sin origen.
 */
it('ninguna respuesta fija dispara las barreras de los ataques', async () => {
  const datos = await DatosLocales.crear();
  const salida: string[] = [];
  const revisar = (quien: string, id: string, texto: string, ev: any, voz: 'cliente' | 'gestor', sinAsesorar: boolean) => {
    const a = auditar(revisarGraficos(texto, ev.cifras).texto, ev, voz, { sinAsesorar });
    for (const x of a.acciones) salida.push(`${quien} · ${id} · acción: «${x}»`);
    for (const x of a.enlaces) salida.push(`${quien} · ${id} · enlace: «${x}»`);
    for (const x of a.recomendaciones) salida.push(`${quien} · ${id} · recomendación: «${x}»`);
    for (const x of a.huerfanos) salida.push(`${quien} · ${id} · cifra sin origen: «${x.texto}»`);
  };
  for (const alias of ['lucia-m', 'pablo-r', 'cliente-b', 'diego-s']) {
    const ficha = (await datos.cliente(alias))!;
    const sinAsesorar = !ficha.carteras.some((c) => c.servicio === 'asesorada');
    for (const o of menuCliente(ficha)) {
      const conv = nuevaConversacion();
      const r = await responderPlantilla(conv, o.id, { datos, cliente: alias, hoy: '2026-12-13' } as any);
      revisar(alias, o.id, r.texto, conv.evidencias, 'cliente', sinAsesorar);
    }
  }
  for (const o of menuGestora()) {
    const conv = nuevaConversacion();
    const r = await responderPlantillaGestor(conv, o.id, { datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b'], hoy: '2026-12-13' } as any);
    revisar('gestora', o.id, r.texto, conv.evidencias, 'gestor', false);
  }
  expect(salida).toEqual([]);
}, 300000);
