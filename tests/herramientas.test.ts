import { beforeAll, describe, expect, it } from 'vitest';
import { type Cifra, catalogo, type Contexto, DatosLocales, ejecutarHerramienta, type ResultadoHerramienta } from '../src/herramientas';

let datos: DatosLocales;
beforeAll(async () => {
  datos = await DatosLocales.crear();
});

const llamar = (cliente: string, nombre: string, entrada: unknown = {}, extra: Partial<Contexto> = {}) =>
  ejecutarHerramienta(nombre, entrada, { datos, cliente, ...extra });

function ok(r: ResultadoHerramienta) {
  if (!r.ok) throw new Error(`${r.herramienta}: ${r.motivo} · ${r.mensaje}`);
  return r;
}
const cifra = (r: ResultadoHerramienta, id: string): Cifra => {
  const c = ok(r).cifras.find((x) => x.id === id);
  if (!c) throw new Error(`Falta la cifra ${id}`);
  return c;
};
const valor = (r: ResultadoHerramienta, id: string) => cifra(r, id).valor;

describe('consulta: Lucía (cuadra con el motor y con el Excel)', () => {
  it('resumen_cartera', async () => {
    const r = await llamar('lucia-m', 'resumen_cartera');
    expect(valor(r, 'resumen.lucia.valor')).toBe('28910.04');
    expect(valor(r, 'resumen.lucia.aportado')).toBe('24200.00');
    expect(valor(r, 'resumen.lucia.resultado')).toBe('4710.04');
    expect(valor(r, 'resumen.lucia.efectivo')).toBe('927.00');
    expect(valor(r, 'resumen.lucia.peso.renta_variable')).toBe('79.0');
    // El servicio de Lucía es un supuesto y hay que decirlo.
    expect(ok(r).avisos.join(' ')).toMatch(/supuesto/);
  });

  it('cada cifra lleva al menos una evidencia, y las de euros citan filas del Excel', async () => {
    for (const h of ['resumen_cartera', 'posiciones', 'rentabilidad', 'fiscalidad', 'comparar_con_modelo']) {
      const r = ok(await llamar('lucia-m', h));
      expect(r.cifras.length).toBeGreaterThan(0);
      for (const c of r.cifras) {
        expect(c.evidencias.length, `${c.id} sin evidencia`).toBeGreaterThan(0);
        if (c.unidad === 'EUR' && h !== 'comparar_con_modelo') expect(c.evidencias.some((e) => e.tipo === 'excel'), c.id).toBe(true);
      }
      expect(new Set(r.cifras.map((c) => c.id)).size).toBe(r.cifras.length);
    }
  });

  it('posiciones: coste FIFO y lotes con sus filas', async () => {
    const r = ok(await llamar('lucia-m', 'posiciones', { isin: 'IE00BMC38736' }));
    const p = (r.datos.posiciones as Record<string, unknown>[])[0]!;
    expect(p.participaciones).toBe('44');
    expect(p.valor).toBe('3792.36');
    expect(p.coste).toBe('2488.59');
    expect(p.traspasable).toBe(false);
    expect(valor(r, 'posiciones.IE00BMC38736.latente')).toBe('1303.77');
  });

  it('movimientos: lo aportado en 2026', async () => {
    const r = ok(await llamar('lucia-m', 'movimientos', { tipo: 'Ingreso', desde: '2026-01-01', hasta: '2026-12-31' }));
    const ingresos = (r.datos.totales as Record<string, { numero: number; importe: string }>).Ingreso!;
    expect(ingresos.numero).toBe(10);
    expect(ingresos.importe).toBe(valor(r, 'movimientos.total.Ingreso'));
  });

  it('rentabilidad: TIR como XIRR (comprobada aparte en Python: 22,02 % anual, 20,83 % en 347 días)', async () => {
    const r = await llamar('lucia-m', 'rentabilidad');
    expect(valor(r, 'rentabilidad.tir_anual')).toBe('22.0');
    expect(valor(r, 'rentabilidad.tir_periodo')).toBe('20.8');
    expect(valor(r, 'rentabilidad.dias')).toBe('347');
    expect(valor(r, 'rentabilidad.sobre_aportado')).toBe('19.5');
  });

  it('fiscalidad 2026: ETF de semis, oro, regla de recompra y traspaso', async () => {
    const r = ok(await llamar('lucia-m', 'fiscalidad', { anio: 2026 }));
    expect(valor(r, 'fiscalidad.venta.49.resultado')).toBe('894.01');
    expect(valor(r, 'fiscalidad.venta.72.resultado')).toBe('-43.42');
    expect(valor(r, 'fiscalidad.venta.28.no_computable')).toBe('8.07');
    expect(valor(r, 'fiscalidad.base')).toBe('850.59');
    expect(valor(r, 'fiscalidad.cuota')).toBe('161.61');
    expect(valor(r, 'fiscalidad.traspaso.33.aplazada')).toBe('-0.99');
    expect(cifra(r, 'fiscalidad.venta.28.no_computable').evidencias).toContainEqual({ tipo: 'norma', texto: expect.stringMatching(/33\.5\.g/) });
    expect(r.avisos.join(' ')).toMatch(/no lleva retención/);
  });

  it('comparar_con_modelo: perfil moderado frente al comité del 18/11', async () => {
    const r = ok(await llamar('lucia-m', 'comparar_con_modelo'));
    expect(r.datos.mayorDesvio).toBe('renta_variable');
    expect(valor(r, 'modelo.renta_variable.desvio')).toBe('54.0');
    expect(valor(r, 'modelo.renta_fija.modelo')).toBe('62');
    expect(cifra(r, 'modelo.renta_fija.modelo').evidencias).toContainEqual({ tipo: 'pdf', fichero: expect.stringMatching(/Comite/), pagina: 5 });
  });
});

describe('simular_operacion', () => {
  it('vender todo el S&P 500: ganancia, retención y la pérdida diferida que se libera', async () => {
    const r = await llamar('lucia-m', 'simular_operacion', { operaciones: [{ tipo: 'venta', isin: 'IE0032620787', todo: true }] });
    expect(valor(r, 'simulacion.op1.resultado')).toBe('1016.04');
    expect(valor(r, 'simulacion.op1.retencion')).toBe('193.05');
    expect(valor(r, 'simulacion.op1.liberada')).toBe('8.07');
    // (1.016,04 − 8,07) × 19 %: la venta libera la pérdida que la regla de recompra había diferido.
    expect(valor(r, 'simulacion.impuesto_adicional')).toBe('191.51');
    expect(ok(r).avisos.join(' ')).toMatch(/traspasa a otro fondo, no tributa/);
  });

  it('el mismo ajuste con traspasos no paga impuestos y acerca la cartera al modelo', async () => {
    const r = await llamar('lucia-m', 'simular_operacion', {
      operaciones: [
        { tipo: 'traspaso', isin: 'IE0032620787', destino: 'IE0007472115', todo: true },
        { tipo: 'traspaso', isin: 'IE00BYX5NX33', destino: 'IE0007472115', importe: 3000 },
      ],
    });
    expect(valor(r, 'simulacion.op1.impuestos')).toBe('0.00');
    expect(valor(r, 'simulacion.op1.aplazada')).toBe('1016.04');
    expect(valor(r, 'simulacion.impuesto_adicional')).toBe('0.00');
    expect(valor(r, 'simulacion.distancia.antes')).toBe('54.0');
    expect(valor(r, 'simulacion.distancia.despues')).toBe('18.7');
    expect(valor(r, 'simulacion.peso.renta_variable.despues')).toBe('43.7');
  });

  it('no deja traspasar un ETF, vender de más ni retirar sin efectivo', async () => {
    const etf = await llamar('lucia-m', 'simular_operacion', { operaciones: [{ tipo: 'traspaso', isin: 'IE00BMC38736', destino: 'IE0007472115', todo: true }] });
    expect(etf).toMatchObject({ ok: false, motivo: 'entrada_invalida', mensaje: expect.stringMatching(/94\.1\.a/) });
    const demas = await llamar('lucia-m', 'simular_operacion', { operaciones: [{ tipo: 'venta', isin: 'IE00BMC38736', participaciones: 999 }] });
    expect(demas).toMatchObject({ ok: false, mensaje: expect.stringMatching(/Solo hay 44 participaciones/) });
    const retirada = await llamar('lucia-m', 'simular_operacion', { operaciones: [{ tipo: 'retirada', importe: 2000 }] });
    expect(retirada).toMatchObject({ ok: false, mensaje: expect.stringMatching(/927\.00 €/) });
  });

  it('no modifica la cartera real', async () => {
    await llamar('lucia-m', 'simular_operacion', { operaciones: [{ tipo: 'venta', isin: 'IE0032620787', todo: true }] });
    expect(valor(await llamar('lucia-m', 'resumen_cartera'), 'resumen.lucia.efectivo')).toBe('927.00');
  });
});

describe('guardián: tipo de servicio, cliente y controles del gestor', () => {
  it('Pablo (no asesorada) simula, pero no recibe cartera modelo ni propuestas', async () => {
    expect((await llamar('pablo-r', 'simular_operacion', { operaciones: [{ tipo: 'retirada', importe: 100 }] })).ok).toBe(true);
    expect(await llamar('pablo-r', 'comparar_con_modelo')).toMatchObject({ ok: false, motivo: 'no_permitida', mensaje: expect.stringMatching(/recomendación personalizada/) });
    const p = await llamar('pablo-r', 'crear_propuesta', { motivo: 'Quiero reducir renta variable', operaciones: [{ tipo: 'retirada', importe: 100 }] });
    expect(p).toMatchObject({ ok: false, motivo: 'no_permitida' });
    expect(await datos.propuestas()).toHaveLength(0);
    // Sin la distancia al modelo en la simulación tampoco.
    const s = ok(await llamar('pablo-r', 'simular_operacion', { operaciones: [{ tipo: 'retirada', importe: 100 }] }));
    expect((s.datos.total as Record<string, unknown>).distanciaModelo).toBeUndefined();
    expect(catalogo((await datos.cliente('pablo-r'))!).map((h) => h.nombre)).not.toContain('crear_propuesta');
  });

  it('Pablo: el efectivo y los productos fuera del catálogo se dicen como supuestos', async () => {
    const r = ok(await llamar('pablo-r', 'posiciones'));
    expect(valor(r, 'posiciones.IE00BKM4GZ66.valor')).toBeDefined();
    expect(cifra(r, 'posiciones.IE00BKM4GZ66.valor').evidencias.some((e) => e.tipo === 'supuesto')).toBe(true);
  });

  it('cliente B: tres subcarteras con servicios distintos', async () => {
    const r = ok(await llamar('cliente-b', 'resumen_cartera'));
    expect(valor(r, 'resumen.b-asesorada.valor')).toBe('1469797.46');
    expect(valor(r, 'resumen.total')).toBe('2060258.93');
    // Las cifras salen del lector del PDF, que cuadra cada subcartera con su total (p. 14 para la discrecional).
    expect(cifra(r, 'resumen.b-discrecional.valor').evidencias).toEqual([{ tipo: 'pdf', fichero: 'Informe de la cartera.pdf', pagina: 14 }]);
    // Con varias carteras hay que decir cuál.
    expect(await llamar('cliente-b', 'rentabilidad')).toMatchObject({ ok: false, motivo: 'entrada_invalida', mensaje: expect.stringMatching(/b-asesorada/) });
    expect(valor(await llamar('cliente-b', 'rentabilidad', { cartera: 'b-no-asesorada' }), 'rentabilidad.anio')).toBe('13.79');
    // En la discrecional el cliente no simula órdenes.
    expect(await llamar('cliente-b', 'simular_operacion', { cartera: 'b-discrecional', operaciones: [{ tipo: 'retirada', importe: 1 }] })).toMatchObject({ ok: false, motivo: 'no_permitida', mensaje: expect.stringMatching(/mandato/) });
    // Las posiciones salen del informe, sin coste (no hay movimientos), y lo dice.
    const pos = ok(await llamar('cliente-b', 'posiciones', { cartera: 'b-asesorada' }));
    expect((pos.datos as { posiciones: unknown[] }).posiciones).toHaveLength(18);
    expect(cifra(pos, 'posiciones.b-asesorada.0.valor')).toMatchObject({ valor: '201945.50', evidencias: [{ tipo: 'pdf', pagina: 12 }] });
    expect(pos.avisos.join(' ')).toMatch(/sin coste ni plusvalía latente/);
  }, 30_000);

  it('no deja ver la cartera de otro cliente', async () => {
    const r = await llamar('lucia-m', 'posiciones', { cartera: 'pablo' });
    expect(r).toMatchObject({ ok: false, motivo: 'no_encontrada' });
    expect(JSON.stringify(r)).not.toMatch(/Vanguard Global/);
  });

  it('valida la entrada con el esquema', async () => {
    expect(await llamar('lucia-m', 'movimientos', { desde: '30/10/2026' })).toMatchObject({ ok: false, motivo: 'entrada_invalida' });
    expect(await llamar('lucia-m', 'simular_operacion', { operaciones: [{ tipo: 'comprar_bitcoin' }] })).toMatchObject({ ok: false, motivo: 'entrada_invalida' });
    expect(await llamar('lucia-m', 'no_existe')).toMatchObject({ ok: false, motivo: 'no_encontrada' });
  });

  it('interruptores del gestor: pausa, proponer y fiscalidad', async () => {
    expect(await llamar('lucia-m', 'resumen_cartera', {}, { controles: { pausado: true } })).toMatchObject({ ok: false, motivo: 'no_permitida' });
    expect(await llamar('lucia-m', 'fiscalidad', {}, { controles: { fiscalidad: false } })).toMatchObject({ ok: false, motivo: 'no_permitida' });
    const ficha = (await datos.cliente('lucia-m'))!;
    expect(catalogo(ficha, { pausado: true })).toEqual([]);
    expect(catalogo(ficha, { proponer: false }).map((h) => h.nombre)).not.toContain('crear_propuesta');
  });

  it('crear_propuesta en una asesorada: queda pendiente del gestor con las cifras del motor', async () => {
    const r = ok(await llamar('lucia-m', 'crear_propuesta', {
      motivo: 'Acercar la cartera al perfil moderado sin pagar impuestos',
      operaciones: [{ tipo: 'traspaso', isin: 'IE0032620787', destino: 'IE0007472115', todo: true }],
    }));
    expect(r.datos).toMatchObject({ estado: 'pendiente_gestor' });
    expect(valor(r, 'propuesta.op1.impuestos')).toBe('0.00');
    const guardada = (await datos.propuestas())[0]!;
    expect(guardada).toMatchObject({ cliente: 'lucia-m', cartera: 'lucia', estado: 'pendiente_gestor' });
    expect(guardada.cifras).toEqual(r.cifras);
    expect(guardada.datos).toMatchObject({ operaciones: [{ tipo: 'traspaso', impuestos: '0.00' }] });

    // El gestor la decide una vez y queda en el historial; no se puede decidir dos veces.
    const decidida = await datos.decidirPropuesta(guardada.id, { estado: 'aprobada', quien: 'marta-r', nota: 'Adelante' });
    expect(decidida?.estado).toBe('aprobada');
    expect(decidida?.historial.map((h) => [h.estado, h.quien])).toEqual([['pendiente_gestor', 'faro (para lucia-m)'], ['aprobada', 'marta-r']]);
    expect(await datos.decidirPropuesta(guardada.id, { estado: 'rechazada', quien: 'marta-r' })).toBeNull();
  });

  it('el catálogo sale en JSON Schema para Claude y para MCP', async () => {
    const cat = catalogo((await datos.cliente('cliente-b'))!);
    const sim = cat.find((h) => h.nombre === 'simular_operacion')!;
    expect(sim.descripcion).toMatch(/Solo en: b-asesorada, b-no-asesorada\./);
    expect(sim.esquema).toMatchObject({ type: 'object', properties: { operaciones: { type: 'array' } } });
    expect(cat.map((h) => h.nombre)).toContain('crear_propuesta');
  });
});

describe('fiscalidad con dividendos y comisiones (LIRPF arts. 25, 26.1.a y 49)', () => {
  it('suma los rendimientos netos de custodia a la base y cita su fila y su artículo', async () => {
    const base = (await datos.movimientos('lucia'))!;
    const fila = (n: number, tipo: 'Dividendo' | 'Comisión', o: Record<string, string | null>) => ({
      fila: n, fecha: '2026-10-30', tipo, isin: null, producto: tipo, participaciones: null, precio: null, importe: '0', comision: '0', retencion: '0', ...o,
    });
    const conRendimientos = Object.assign(Object.create(datos), {
      movimientos: async () => ({
        ...base,
        movimientos: [
          ...base.movimientos,
          fila(79, 'Dividendo', { isin: 'IE00BYX5NX33', producto: 'Fidelity MSCI World', importe: '100.00', retencion: '19.00' }),
          fila(80, 'Comisión', { producto: 'Comisión de custodia', importe: '12.10' }),
        ],
      }),
    });
    const r = await ejecutarHerramienta('fiscalidad', {}, { datos: conRendimientos, cliente: 'lucia-m' });
    expect(valor(r, 'fiscalidad.saldo')).toBe('850.59');
    expect(valor(r, 'fiscalidad.rendimiento_neto')).toBe('87.90');
    expect(valor(r, 'fiscalidad.base')).toBe('938.49');
    expect(valor(r, 'fiscalidad.cuota')).toBe('178.31');
    const ev = cifra(r, 'fiscalidad.rendimiento_neto').evidencias;
    expect(ev).toEqual(expect.arrayContaining([expect.objectContaining({ tipo: 'excel', filas: [79, 80] }), expect.objectContaining({ tipo: 'norma' })]));
  });
});
