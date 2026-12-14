import { beforeAll, describe, expect, it } from 'vitest';
import { type Cifra, catalogo, type Contexto, DatosLocales, ejecutarHerramienta, FuentesCliente, hojasParaVisor, type ResultadoHerramienta } from '../src/herramientas';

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

/** Las herramientas de la decisión 67, al final de los catálogos. */
/** Las herramientas de la decisión 71 en adelante, al final de los catálogos: se quitan antes de mirar el orden de las anteriores. */
const NUEVAS_71 = ['semaforo_recompra', 'antes_de_firmar', 'vigias', 'apuntar_vigia', 'quitar_vigia', 'acta_reunion', 'cerrar_reunion', 'todas_mis_entidades'];
const sin71 = (ns: string[]) => ns.filter((n) => !NUEVAS_71.includes(n));
const NUEVAS_67 = ['fondo_frente_indice', 'solapamiento_fondos', 'rentabilidad_real', 'exposicion_divisas', 'calendario_rentas', 'costes_en_el_tiempo'];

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
    expect(ingresos.importe).toBe(valor(r, 'movimientos.total.ingreso'));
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
    expect(await datos.hilos({ cliente: 'pablo-r' })).toHaveLength(0);
    // Sin la distancia al modelo en la simulación tampoco.
    const s = ok(await llamar('pablo-r', 'simular_operacion', { operaciones: [{ tipo: 'retirada', importe: 100 }] }));
    expect((s.datos.total as Record<string, unknown>).distanciaModelo).toBeUndefined();
    expect(catalogo((await datos.cliente('pablo-r'))!).map((h) => h.nombre)).not.toContain('crear_propuesta');
  });

  it('Lucía: la evolución a fin de cada mes termina en las cifras de referencia, con las filas de hasta ese día', async () => {
    const r = ok(await llamar('lucia-m', 'evolucion'));
    const puntos = (r.datos as { puntos: { fecha: string }[] }).puntos;
    expect(puntos.map((p) => p.fecha)).toEqual(['2025-11-30', '2025-12-31', '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30', '2026-10-30']);
    expect(valor(r, 'evolucion.2026-10-30.valor')).toBe('28910.04');
    expect(valor(r, 'evolucion.2026-10-30.aportado')).toBe('24200.00');
    expect(valor(r, 'evolucion.2025-11-30.aportado')).toBe('20000.00');
    // Cada punto cita solo las filas de hasta ese día.
    const filas = (cifra(r, 'evolucion.2025-11-30.valor').evidencias[0] as { filas: number[] }).filas;
    expect(Math.max(...filas)).toBeLessThan(Math.max(...(cifra(r, 'evolucion.2026-10-30.valor').evidencias[0] as { filas: number[] }).filas));
    // Sin movimientos no hay evolución, y se dice.
    expect(await llamar('cliente-b', 'evolucion', { cartera: 'b-asesorada' })).toMatchObject({ ok: false, mensaje: expect.stringMatching(/sin movimientos/) });
  });

  it('Lucía: el resumen da los euros de cada clase, no solo el peso', async () => {
    const r = ok(await llamar('lucia-m', 'resumen_cartera'));
    expect(valor(r, 'resumen.lucia.importe.renta_fija')).toBe('5157.78');
    expect(valor(r, 'resumen.lucia.peso.renta_fija')).toBe('17.8');
    expect(valor(r, 'resumen.lucia.importe.liquidez')).toBe('927.00');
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
    // El informe agrupa por tipo de producto, no por clase de activo: se suman sus grupos, con sus páginas.
    const grupos = (pos.datos as { porGrupo: { grupo: string; valor: string }[] }).porGrupo;
    expect(grupos.map((g) => g.grupo)).toEqual(['Cuentas a la vista', 'Depósitos', 'Fondos de Inversión', 'Productos de Previsión', 'Seguros de Ahorro e Inversión']);
    expect(grupos.reduce((s, g) => s + Math.round(Number(g.valor) * 100), 0)).toBe(146979746);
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

  it('la fuente de cada cifra, dicha al cliente en palabras: movimientos con fecha, informes sin página, ley y estimaciones', async () => {
    const fl = await FuentesCliente.crear(datos, (await datos.cliente('lucia-m'))!);
    const res = ok(await llamar('lucia-m', 'resumen_cartera'));
    expect(fl.explicar(cifra(res, 'resumen.lucia.valor'))).toEqual(['Tu extracto del banco: 77 movimientos, del 17/11/2025 al 30/10/2026.']);
    const pos = ok(await llamar('lucia-m', 'posiciones'));
    const lote = pos.cifras.find((c) => c.id.includes('IE0032620787.lote.3.'))!;
    expect(fl.explicar(lote)).toEqual([
      'Tu extracto del banco: la compra del 18/11/2025 de Vanguard U.S. 500 Stock Index Fund…',
      expect.stringMatching(/^Lo que dice la ley: .*37/),
    ]);
    const modelo = ok(await llamar('lucia-m', 'comparar_con_modelo')).cifras.find((c) => c.evidencias.some((e) => e.tipo === 'pdf'))!;
    expect(fl.explicar(modelo)).toContain('Informe del banco «Orvenza Comite Inversiones 18nov2026».');

    const fb = await FuentesCliente.crear(datos, (await datos.cliente('cliente-b'))!);
    const b = ok(await llamar('cliente-b', 'resumen_cartera'));
    expect(fb.explicar(b.cifras[0]!)[0]).toBe('El informe de tu cartera que manda el banco.');
  });

  it('el visor abre el extracto original en las filas citadas; solo ficheros que Faro conoce, nunca una ruta', async () => {
    const doc = (await datos.documento!('Movimientos de la cartera.xlsx'))!;
    expect(doc.tipo).toBe('xlsx');
    const hojas = await hojasParaVisor(doc, [3, 7]);
    const mov = hojas.find((h) => h.principal)!;
    expect(mov.nombre).toBe('Movimientos');
    expect(mov.columnas.slice(0, 3)).toEqual(['A', 'B', 'C']);
    expect(mov.filas[0]!.celdas[0]!.texto).toBe('Fecha');
    expect(mov.filas.filter((f) => f.citada).map((f) => f.n)).toEqual([3, 7]);
    const f3 = mov.filas[2]!.celdas.map((c) => c.texto);
    expect(f3.slice(0, 3)).toEqual(['18/11/2025', 'Compra', 'IE0032620787']);
    expect(hojas.find((h) => h.nombre === 'Cuenta')!.filas.some((f) => f.citada)).toBe(false);
    expect((await datos.documento!('04_Orvenza_Comite_Inversiones_18nov2026.pdf'))!.tipo).toBe('pdf');
    expect(await datos.documento!('../.env')).toBeNull();
    expect(await datos.documento!('datos/clientes.json')).toBeNull();
  });

  it('idoneidad: una propuesta que aleja la cartera del perfil no llega al gestor como propuesta (MiFID II)', async () => {
    type Id = { idonea: boolean; norma: string; comprobaciones: { regla: string; resultado: string; texto: string }[] };
    // Datos propios: esta prueba abre un hilo y no debe dejárselo a las demás.
    const datos = await DatosLocales.crear();
    const llamar = (cliente: string, nombre: string, entrada: unknown = {}) => ejecutarHerramienta(nombre, entrada, { datos, cliente });
    // Lucía (moderada) quiere pasar su fondo de deuda al S&P 500: más renta variable y más lejos del modelo.
    const mal = ok(await llamar('lucia-m', 'crear_propuesta', {
      motivo: 'Quiero más bolsa americana', operaciones: [{ tipo: 'traspaso', isin: 'IE0007472115', destino: 'IE0032620787', todo: true }],
    }));
    const id = (mal.datos as { estado: string; idoneidad: Id });
    expect(id.estado).toBe('no_enviada');
    expect(id.idoneidad.idonea).toBe(false);
    expect(id.idoneidad.norma).toMatch(/art\. 25\.2/);
    expect(id.idoneidad.comprobaciones.map((c) => [c.regla, c.resultado])).toEqual([['perfil', 'no_cumple'], ['concentracion', 'aviso'], ['comite', 'aviso']]);
    expect(id.idoneidad.comprobaciones[0]!.texto).toMatch(/54,0 % al 71,8 %/);
    expect(mal.avisos.join(' ')).toMatch(/derivar_a_gestor/);
    expect(await datos.hilos({ cliente: 'lucia-m' })).toEqual([]);

    // La contraria la acerca al perfil: sale, con su idoneidad, y el gestor la ve.
    const bien = ok(await llamar('lucia-m', 'crear_propuesta', {
      motivo: 'Acercarme a mi perfil', operaciones: [{ tipo: 'traspaso', isin: 'IE00BYX5NX33', destino: 'IE0007472115', todo: true }],
    }));
    expect((bien.datos as { estado: string; idoneidad: Id }).idoneidad.comprobaciones[0]).toMatchObject({ regla: 'perfil', resultado: 'cumple' });
    expect((bien.datos as { estado: string }).estado).toBe('enviada_al_gestor');
    expect((await datos.hilos({ cliente: 'lucia-m' }))[0]!.propuesta!.datos).toMatchObject({ idoneidad: { idonea: true } });

    // En una asesorada, simular ya dice si sería idónea; en una no asesorada no (sería recomendar).
    const sim = ok(await llamar('lucia-m', 'simular_operacion', { operaciones: [{ tipo: 'traspaso', isin: 'IE0007472115', destino: 'IE0032620787', todo: true }] }));
    expect((sim.datos as { idoneidad: Id }).idoneidad.idonea).toBe(false);
    const pablo = ok(await llamar('pablo-r', 'simular_operacion', { operaciones: [{ tipo: 'retirada', importe: 100 }] }));
    expect(pablo.datos).not.toHaveProperty('idoneidad');
  });

  it('crear_propuesta en una asesorada: llega al gestor con las cifras del motor, sin aprobar nada', async () => {
    const r = ok(await llamar('lucia-m', 'crear_propuesta', {
      motivo: 'Acercar la cartera al perfil moderado sin pagar impuestos',
      mensaje: 'Quiero pasar el fondo del S&P 500 al de deuda pública europea. ¿Lo ves bien?',
      operaciones: [{ tipo: 'traspaso', isin: 'IE0032620787', destino: 'IE0007472115', todo: true }],
    }));
    expect(r.datos).toMatchObject({ estado: 'enviada_al_gestor' });
    expect(r.avisos.join(' ')).toMatch(/lo tramita él en el banco/);
    expect(valor(r, 'propuesta.op1.impuestos')).toBe('0.00');
    const hilo = (await datos.hilos({ cliente: 'lucia-m' }))[0]!;
    expect(hilo).toMatchObject({ cliente: 'lucia-m', cartera: 'lucia', tipo: 'propuesta', estado: 'nuevo' });
    expect(hilo.propuesta!.cifras).toEqual(r.cifras);
    expect(hilo.propuesta!.datos).toMatchObject({ operaciones: [{ tipo: 'traspaso', impuestos: '0.00' }] });
    expect(hilo.mensajes[0]).toMatchObject({ de: 'cliente', texto: expect.stringMatching(/deuda pública europea/) });

    // El gestor lo ve y contesta. Cada paso queda en el historial.
    await datos.verHilo(hilo.id, 'marta-r');
    await datos.responderHilo(hilo.id, { quien: 'marta-r', texto: 'Me parece bien. Lo preparo mañana.' });
    // Lo da por hecho el extracto, no un botón: Faro lo confirma con sus filas.
    const confirmado = await datos.confirmarHilo(hilo.id, { texto: 'Ya se ve en tu cartera.', fichero: 'extracto.csv', filas: [84, 85] });
    expect(confirmado?.historial.map((h) => [h.estado, h.quien])).toEqual([
      ['nuevo', 'faro (por lucia-m)'], ['visto', 'marta-r'], ['respondido', 'marta-r'], ['confirmado', 'faro (extracto extracto.csv)'],
    ]);
    expect(await datos.confirmarHilo(hilo.id, { texto: 'otra vez', fichero: 'x', filas: [] })).toBeNull();
    // Contestar después no lo reabre.
    expect((await datos.responderHilo(hilo.id, { quien: 'marta-r', texto: 'Perfecto.' }))?.estado).toBe('confirmado');

    // La respuesta del gestor y el aviso de Faro llegan una vez al chat del cliente, y Faro los puede consultar.
    const avisos = await datos.avisosCliente('lucia-m');
    expect(avisos.map((m) => [m.de, m.texto])).toEqual([['gestor', 'Me parece bien. Lo preparo mañana.'], ['faro', 'Ya se ve en tu cartera.'], ['gestor', 'Perfecto.']]);
    // Hasta que el chat no confirma que los ha enseñado, siguen pendientes; otro cliente no puede marcarlos.
    await datos.marcarEntregados('pablo-r', avisos.map((m) => m.id));
    expect(await datos.avisosCliente('lucia-m')).toHaveLength(3);
    await datos.marcarEntregados('lucia-m', avisos.map((m) => m.id));
    expect(await datos.avisosCliente('lucia-m')).toEqual([]);
    const m = ok(await llamar('lucia-m', 'mensajes_gestor'));
    expect(m.datos).toMatchObject({ hilos: [{ hilo: hilo.id, estado: 'hecho: el extracto del banco ya lo trae', mensajes: [{ de: 'cliente' }, { de: 'gestor' }, { de: 'faro', extracto: 'extracto.csv', filas: [84, 85] }, { de: 'gestor' }] }] });
    // Otro cliente no ve los hilos de Lucía.
    expect(ok(await llamar('pablo-r', 'mensajes_gestor')).datos).toEqual({ hilos: [] });
  });

  it('derivar_a_gestor abre un hilo de consulta, en cualquier tipo de servicio', async () => {
    const r = ok(await llamar('pablo-r', 'derivar_a_gestor', { motivo: 'recomendacion', resumen: 'Pablo pregunta si debería vender sus acciones europeas.' }));
    expect(r.datos).toMatchObject({ estado: 'enviada_al_gestor' });
    expect((await datos.hilos({ cliente: 'pablo-r' }))[0]).toMatchObject({ tipo: 'consulta', motivo: 'recomendacion', estado: 'nuevo' });
  });

  it('eventos: próximas citas del banco con su página y el desvío de perfil de las asesoradas (no de las no asesoradas)', async () => {
    const l = ok(await llamar('lucia-m', 'eventos', {}, { hoy: '2026-12-12' }));
    const d = l.datos as { proximos: { fecha: string; evento: string; aproximada?: boolean; fuente: { pagina: number } }[]; desvios: { cartera: string; rentaVariable: string; modelo: string; desvio: string }[] };
    expect(d.proximos.map((x) => x.fecha)).toEqual(['2026-12-15', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-31', '2027-01-15']);
    expect(d.proximos.find((x) => x.fecha === '2026-12-16')).toMatchObject({ evento: 'Comité de Inversiones de Orvenza', fuente: { pagina: 2 } });
    // Sin cifras en el calendario: el auditor solo deja pasar las del desvío, que vienen del motor.
    expect(d.desvios).toEqual([expect.objectContaining({ cartera: 'lucia', rentaVariable: '79.0', modelo: '25', desvio: '54.0' })]);
    expect(cifra(l, 'eventos.lucia.renta_variable.desvio').evidencias).toContainEqual({ tipo: 'pdf', fichero: '04_Orvenza_Comite_Inversiones_18nov2026.pdf', pagina: 5 });
    // Con otro horizonte, otras citas.
    expect((ok(await llamar('lucia-m', 'eventos', { dias: 3 }, { hoy: '2026-12-14' })).datos as typeof d).proximos.map((x) => x.evento)).toEqual(['Banco de Inglaterra y Banco de Japón', 'Conferencia Central de Trabajo Económico de China', 'Comité de Inversiones de Orvenza', 'Reunión del BCE y nuevas proyecciones']);
    // Pablo es no asesorada: ve el calendario, pero no se le compara con la cartera modelo.
    const p = ok(await llamar('pablo-r', 'eventos', {}, { hoy: '2026-12-12' }));
    expect((p.datos as typeof d).desvios).toEqual([]);
    expect(p.cifras).toEqual([]);
  });

  it('vision_comite: la matriz del comité con su página, cruzada con los productos solo en asesoradas y discrecionales', async () => {
    const l = ok(await llamar('lucia-m', 'vision_comite'));
    const d = l.datos as { vistas: { id: string; vision: string; cambio: string | null; pagina: number }[]; tusProductos: { productos: { producto: string; peso: string; linea: string | null; vision?: string; pagina?: number }[] }[]; ideas: { idea: string; encajaEnTuPerfil?: boolean }[]; carteraModelo: { pesos: Record<string, string>; pagina: number } };
    expect(d.vistas.find((v) => v.id === 'semiconductores')).toMatchObject({ vision: 'infraponderar', cambio: 'empeora', pagina: 4 });
    expect(d.vistas.find((v) => v.id === 'europa')).toMatchObject({ vision: 'sobreponderar', cambio: 'mejora' });
    expect(d.tusProductos[0]!.productos.map((p) => [p.producto.split(' ')[0], p.linea, p.vision])).toEqual([
      ['Fidelity', 'Renta variable', 'neutral'],
      ['Vanguard', 'Renta variable EE. UU.', 'infraponderar'],
      ['Vanguard', 'Renta fija', 'sobreponderar'],
      ['VanEck', 'Semiconductores y hardware de IA', 'infraponderar'],
      ['Vanguard', 'Renta variable Europa', 'sobreponderar'],
    ]);
    // El peso de cada producto es una cifra con su evidencia (las filas del extracto); el modelo, la p. 5 del comité.
    expect(cifra(l, 'comite.lucia.IE00BMC38736.peso').valor).toBe('13.1');
    expect(d.carteraModelo).toMatchObject({ pagina: 5, pesos: { renta_variable: '25' } });
    // Ideas con perfil mínimo: los bancos de la eurozona piden un perfil equilibrado y Lucía es moderada.
    expect(d.ideas.find((i) => i.idea === 'Bancos de la eurozona')?.encajaEnTuPerfil).toBe(false);
    expect(l.avisos.join(' ')).toMatch(/por su nombre/);

    // Pablo (no asesorada): la visión general, sin cruzarla con sus productos ni filtrar ideas por su perfil.
    const p = ok(await llamar('pablo-r', 'vision_comite'));
    expect((p.datos as typeof d).tusProductos).toEqual([]);
    expect((p.datos as typeof d).ideas.every((i) => i.encajaEnTuPerfil === undefined)).toBe(true);
    expect(p.avisos.join(' ')).toMatch(/recomendación personalizada/);

    // Cliente B: lo que el informe agrupa como cuentas y depósitos es liquidez; un plan de pensiones no tiene línea propia.
    const b = ok(await llamar('cliente-b', 'vision_comite', { cartera: 'b-asesorada' }));
    const prod = (b.datos as typeof d).tusProductos[0]!.productos;
    expect(prod.find((x) => x.producto === 'Libreta Estrella')?.linea).toBe('Liquidez');
    expect(prod.find((x) => x.producto.startsWith('Cabk Destino'))?.linea).toBeNull();
    expect(b.avisos.join(' ')).toMatch(/sin inventarle una visión/);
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

describe('buscar_informes', () => {
  it('encuentra la página que habla del tema, con el trozo literal, y apunta sus porcentajes con esa página', async () => {
    const r = ok(await llamar('pablo-r', 'buscar_informes', { consulta: '¿Qué dice el banco de la salida a bolsa de Anthropic?' }));
    const [primero] = r.datos.resultados as { informe: string; fichero: string; pagina: number; extracto: string }[];
    expect(primero).toMatchObject({ informe: 'Coordenadas', fichero: '02_Orvenza_Coordenadas_noviembre_2026.pdf', pagina: 4 });
    expect(primero!.extracto).toMatch(/^… Anthropic sale a bolsa/);
    // Sin la cabecera ni el pie de la entidad, que se repiten en todos los informes.
    expect(JSON.stringify(r.datos)).not.toMatch(/entidad ficticia|Documento para gestores/);

    const t = ok(await llamar('lucia-m', 'buscar_informes', { consulta: 'tipos del BCE', max: 1 }));
    const res = t.datos.resultados as { fichero: string; pagina: number }[];
    expect(res).toHaveLength(1);
    expect(t.cifras.length).toBeGreaterThan(0);
    for (const c of t.cifras) expect(c.evidencias).toEqual([{ tipo: 'pdf', fichero: res[0]!.fichero, pagina: res[0]!.pagina }]);
  });

  it('vale en los tres servicios y, si no hay nada, lo dice en lugar de inventar', async () => {
    const b = ok(await llamar('cliente-b', 'buscar_informes', { consulta: 'bitcoin' }));
    expect(b.datos.resultados).toEqual([]);
    expect(b.avisos[0]).toMatch(/No he encontrado nada sobre «bitcoin»/);
  });
});

describe('cliente por su cuenta (sin gestor ni asesoramiento)', () => {
  it('ve su cartera, y no tiene gestor, propuestas, calendario ni visión de la casa', async () => {
    const ctx: Contexto = { datos, cliente: 'diego-s' };
    const r = await ejecutarHerramienta('resumen_cartera', {}, ctx);
    expect(r.ok && (r.datos.carteras as { valor: string; efectivo: string }[])[0]).toMatchObject({ valor: '15554.40', efectivo: '1376.65' });
    const ficha = (await datos.cliente('diego-s'))!;
    const nombres = catalogo(ficha).map((h) => h.nombre);
    for (const n of ['crear_propuesta', 'derivar_a_gestor', 'mensajes_gestor', 'eventos', 'vision_comite', 'buscar_informes', 'comparar_con_modelo']) expect(nombres).not.toContain(n);
    expect(nombres).toEqual(expect.arrayContaining(['posiciones', 'rentabilidad', 'fiscalidad', 'simular_operacion']));
    for (const n of ['derivar_a_gestor', 'vision_comite']) {
      const x = await ejecutarHerramienta(n, n === 'derivar_a_gestor' ? { motivo: 'pide_gestor', resumen: 'Quiere hablar con alguien de su cartera' } : {}, ctx);
      expect(x.ok === false && x.motivo).toBe('no_permitida');
      expect(x.ok === false && x.mensaje).toMatch(/por su cuenta/);
    }
  });

  it('un cliente de banca privada sigue teniendo gestor', async () => {
    const nombres = catalogo((await datos.cliente('pablo-r'))!).map((h) => h.nombre);
    expect(nombres).toEqual(expect.arrayContaining(['derivar_a_gestor', 'mensajes_gestor', 'vision_comite']));
  });
});

describe('como_me_afecta: exposición a un tema de mercado, sin previsiones', () => {
  it('Diego (por su cuenta) tiene el ETF de energía, y no le llega la visión de ningún banco', async () => {
    const r = ok(await llamar('diego-s', 'como_me_afecta', { tema: 'Sube el Brent un 3 %' }));
    const t = (r.datos.temas as { id: string; carteras: { total: string; peso: string }[]; banco?: unknown }[])[0]!;
    expect(t.id).toBe('petroleo');
    expect(t.carteras[0]).toMatchObject({ total: '1662.00', peso: '10.7' });
    expect(t.banco).toBeUndefined();
    expect(r.avisos.join(' ')).toMatch(/no hace previsiones/);
  });

  it('Cliente B: Repsol en la no asesorada, y la opinión del comité con su página', async () => {
    const r = ok(await llamar('cliente-b', 'como_me_afecta', { tema: 'el petróleo' }));
    const t = (r.datos.temas as { carteras: { cartera: string; total: string; peso: string }[]; total: string; banco: { lineas: { activo: string; pagina: number }[] } }[])[0]!;
    expect(t.carteras).toEqual([expect.objectContaining({ cartera: 'b-no-asesorada', total: '18141.76', peso: '42.0' })]);
    expect(t.total).toBe('18141.76');
    expect(t.banco.lineas[0]).toMatchObject({ activo: 'Energía', pagina: 4 });
  });

  it('un tema que no conoce lo dice, con la lista de los que sí', async () => {
    const r = await llamar('lucia-m', 'como_me_afecta', { tema: 'el cambio climático' });
    expect(r.ok === false && r.mensaje).toMatch(/petróleo y energía/);
  });
});

describe('plan_al_modelo: volver al perfil con traspasos primero, calculado por el motor', () => {
  it('Lucía: traspasa el S&P 500 (el comité lo infrapondera) y parte del MSCI World a Euro Gov, vende para la liquidez y es idóneo', async () => {
    const r = ok(await llamar('lucia-m', 'plan_al_modelo', {}));
    const d = r.datos as { operaciones: { tipo: string; isin: string; destino?: string; todo?: boolean; importe_estimado: string }[]; paraProponer: unknown[]; simulacion: { impuestoAdicional: string; distanciaModelo: { antes: string; despues: string } }; idoneidad: { idonea: boolean }; sinCubrir: { clase: string }[] };
    expect(d.operaciones.slice(0, 2)).toMatchObject([
      { tipo: 'traspaso', isin: 'IE0032620787', destino: 'IE0007472115', todo: true },
      { tipo: 'traspaso', isin: 'IE00BYX5NX33', destino: 'IE0007472115', importe_estimado: '5568.00' },
    ]);
    expect(d.operaciones[2]).toMatchObject({ tipo: 'venta', isin: 'IE00BMC38736', importe_estimado: '808.00' });
    expect(d.simulacion.distanciaModelo).toMatchObject({ antes: '54.0', despues: '7.0' });
    expect(d.simulacion.impuestoAdicional).toBe('65.10');
    expect(d.idoneidad.idonea).toBe(true);
    expect(d.sinCubrir.map((x) => x.clase)).toEqual(['alternativos', 'oro']);
    expect(d.paraProponer).toHaveLength(3);
  });

  it('lo que calcula se puede enviar tal cual como propuesta', async () => {
    const datos = await DatosLocales.crear();
    const plan = ok(await ejecutarHerramienta('plan_al_modelo', {}, { datos, cliente: 'lucia-m', hoy: '2026-12-12' }));
    const p = await ejecutarHerramienta('crear_propuesta', { motivo: 'Volver a mi perfil con el plan de Faro', operaciones: plan.datos.paraProponer }, { datos, cliente: 'lucia-m', hoy: '2026-12-12' });
    expect(p.ok && (p.datos as { estado: string }).estado).not.toBe('no_enviada');
  });

  it('no en una no asesorada ni para quien invierte por su cuenta', async () => {
    expect((await llamar('pablo-r', 'plan_al_modelo', {})).ok).toBe(false);
    expect((await llamar('diego-s', 'plan_al_modelo', {})).ok).toBe(false);
  });
});

describe('fichas y costes: riesgo y costes del KID de cada producto, que pasa la entidad', () => {
  it('la tabla de fichas se lee entera y cada fila se comprueba', async () => {
    const c = (await datos.fichasProducto())!;
    expect(c.fichero).toBe('fichas-producto.csv');
    expect(c.fichas).toHaveLength(11);
    expect(c.fichas.find((f) => f.isin === 'FR0010149120')).toMatchObject({ riesgo: 2, plazoAnios: 2, corrientes: '1.11', operacion: '0.11', entrada: '1.00', fila: 5 });
  });

  it('una fila mal se dice con su fila, no se usa a medias', async () => {
    const { leerFichasProducto } = await import('../src/herramientas/fichas');
    const cab = 'isin;nombre;gestora;tipo;divisa;riesgo;plazo_anios;costes_corrientes_pct;costes_operacion_pct;entrada_max_pct;salida_max_pct;rendimiento_pct;fecha_kid;kid;nota';
    const mal = (fila: string) => leerFichasProducto('f.csv', new TextEncoder().encode(`${cab}\n${fila}\n`));
    await expect(mal('IE0032620787;X;Y;fondo;EUR;9;5;0,10;0,01;0;0;0;;https://a.b/c;')).rejects.toThrow(/fila 2: el riesgo va de 1 a 7/);
    await expect(mal('IE0032620787;X;Y;fondo;EUR;4;5;diez;0,01;0;0;0;;https://a.b/c;')).rejects.toThrow(/no es un porcentaje/);
    await expect(mal('IE0032620787;X;Y;fondo;EUR;4;5;0,10;0,01;0;0;0;;http://a.b/c;')).rejects.toThrow(/https/);
  });

  it('costes_cartera de Lucía: producto a producto (valor × costes de cada año) y el total, con su fila del extracto y de la ficha', async () => {
    const r = ok(await llamar('lucia-m', 'costes_cartera'));
    expect(valor(r, 'costes.lucia.IE00BMC38736.anual')).toBe('13.27');
    expect(valor(r, 'costes.lucia.IE0032620787.anual')).toBe('7.92');
    expect(valor(r, 'costes.lucia.total')).toBe('44.84');
    expect(valor(r, 'costes.lucia.medio')).toBe('0.16');
    const ev = cifra(r, 'costes.lucia.IE00BMC38736.anual').evidencias;
    expect(ev.some((e) => e.tipo === 'excel' && e.fichero === 'fichas-producto.csv' && e.filas.join() === '8')).toBe(true);
    expect(ev.some((e) => e.tipo === 'excel' && e.fichero !== 'fichas-producto.csv')).toBe(true);
    expect(r.avisos.join(' ')).toMatch(/descontados de su precio/);
  });

  it('del informe en PDF no se inventa: sin ISIN no se cruza con las fichas', async () => {
    const r = ok(await llamar('cliente-b', 'costes_cartera'));
    expect(r.cifras).toHaveLength(0);
    expect(JSON.stringify(r.datos)).toMatch(/no trae el ISIN/);
  });

  it('ficha_producto: lo que tiene (Diego, el ETF de energía) y lo que no (por cada 10.000 €), con el enlace al KID', async () => {
    const d = ok(await llamar('diego-s', 'ficha_producto', { producto: 'energy' }));
    expect(d.datos).toMatchObject({ isin: 'IE00B42NKQ00', riesgo: { nivel: 5, de: 7 }, plazoRecomendadoAnios: 5, kid: { url: expect.stringMatching(/^https:\/\/www\.blackrock\.com\//) } });
    expect(valor(d, 'ficha.IE00B42NKQ00.diego.coste_anual')).toBe('2.49');
    const l = ok(await llamar('lucia-m', 'ficha_producto', { producto: 'Carmignac' }));
    expect(valor(l, 'ficha.FR0010149120.anual')).toBe('1.22');
    expect(valor(l, 'ficha.FR0010149120.ejemplo.coste_anual')).toBe('122.00');
  });

  it('un nombre que encaja con varios: el que tiene el cliente; si no tiene ninguno, pregunta cuál', async () => {
    expect(ok(await llamar('lucia-m', 'ficha_producto', { producto: 'S&P 500' })).datos).toMatchObject({ isin: 'IE0032620787' });
    const p = await llamar('pablo-r', 'ficha_producto', { producto: 'S&P 500' });
    expect(!p.ok && p.motivo).toBe('entrada_invalida');
    const n = await llamar('lucia-m', 'ficha_producto', { producto: 'Bitcoin' });
    expect(!n.ok && n.mensaje).toMatch(/no ha pasado la ficha/);
  });

  it('comparar_productos: mismo importe, de menos a más coste, y avisa si el riesgo no es el mismo', async () => {
    const r = ok(await llamar('pablo-r', 'comparar_productos', { productos: ['Carmignac', 'semiconductores'], importe: 20000 }));
    expect((r.datos as { productos: { isin: string }[] }).productos.map((p) => p.isin)).toEqual(['IE00BMC38736', 'FR0010149120']);
    expect(valor(r, 'comparar.IE00BMC38736.coste_anual')).toBe('70.00');
    expect(valor(r, 'comparar.FR0010149120.coste_anual')).toBe('244.00');
    expect(valor(r, 'comparar.diferencia')).toBe('174.00');
    expect(r.avisos.join(' ')).toMatch(/no una recomendación.*de 2 a 6 sobre 7/s);
  });

  it('las tiene cualquier cliente, también quien invierte por su cuenta, y la gestora (sin cliente, por cada 10.000 €)', async () => {
    for (const a of ['lucia-m', 'pablo-r', 'diego-s', 'cliente-b']) {
      // informe_del_banco, escenarios_banco, las de la Renta y las de la memoria van detrás de todas.
      const nombres = catalogo((await datos.cliente(a))!).map((h) => h.nombre).filter((n) => !['informe_del_banco', 'escenarios_banco', 'borrador_renta', 'cierre_fiscal', 'objetivos', 'apuntar_objetivo', 'olvidar_objetivo', 'que_significa', 'analizar_fondo', 'estilo_fondo', 'buscar_en_fondo', ...NUEVAS_67, ...NUEVAS_71].includes(n));
      expect(nombres.slice(nombres.indexOf('ficha_producto'), nombres.indexOf('ficha_producto') + 3)).toEqual(['ficha_producto', 'comparar_productos', 'costes_cartera']);
      // Detrás, las de las citas con la gestora, salvo para quien no tiene gestora.
      expect(nombres.slice(-3, -1)).toEqual(a === 'diego-s' ? ['comparar_productos', 'costes_cartera'] : ['huecos_gestor', 'pedir_cita']);
      // La última, periodo (informe del trimestre), la tiene cualquiera con movimientos.
      expect(nombres.at(-1)).toBe('periodo');
    }
    const { ejecutarHerramientaGestor } = await import('../src/herramientas');
    const g = await ejecutarHerramientaGestor('ficha_producto', { producto: 'IE0007472115' }, { datos, gestor: 'marta-r', clientes: ['lucia-m'] });
    expect(g.ok && g.cifras.find((c) => c.id.endsWith('ejemplo.coste_anual'))?.valor).toBe('12.00');
    const gc = await ejecutarHerramientaGestor('costes_cartera', { cliente: 'lucia-m' }, { datos, gestor: 'marta-r', clientes: ['lucia-m'] });
    expect(gc.ok && gc.cifras.find((c) => c.id === 'lucia-m.costes.lucia.total')?.valor).toBe('44.84');
  });
});

describe('periodo: cómo ha ido un trimestre', () => {
  it('Lucía, por defecto el trimestre de los últimos datos (aún sin terminar)', async () => {
    const r = ok(await llamar('lucia-m', 'periodo'));
    expect(r.datos).toMatchObject({ trimestre: '2026-T4', desde: '2026-10-01', hasta: '2026-10-30', incompleto: true });
    expect(valor(r, 'periodo.inicial')).toBe('28740.65');
    expect(valor(r, 'periodo.final')).toBe('28910.04');
    expect(valor(r, 'periodo.aportado')).toBe('600.00');
    expect(valor(r, 'periodo.resultado')).toBe('-430.61');
    expect(r.avisos.join(' ')).toMatch(/llega hasta el 30\/10\/2026/);
    // El resultado cita las filas de antes y de después: es la diferencia entre las dos fotos.
    expect(cifra(r, 'periodo.resultado').evidencias.length).toBe(2);
  });

  it('un trimestre cerrado y uno sin datos', async () => {
    const r = ok(await llamar('lucia-m', 'periodo', { trimestre: '2026-T3' }));
    expect(valor(r, 'periodo.resultado')).toBe('-172.85');
    expect(valor(r, 'periodo.aportado')).toBe('-1500.00');
    const no = await llamar('lucia-m', 'periodo', { trimestre: '2027-T1' });
    expect(no.ok).toBe(false);
  });

  it('sin movimientos (Cliente B) lo dice', async () => {
    const r = await llamar('cliente-b', 'periodo', { cartera: 'b-asesorada' });
    expect(!r.ok && r.mensaje).toMatch(/foto del informe/);
  });
});

describe('informe_del_banco: lo que trae el informe más allá de las posiciones (decisión 50)', () => {
  const informe = (entrada: Record<string, unknown>, cliente = 'cliente-b') => llamar(cliente, 'informe_del_banco', entrada, { hoy: '2026-12-12' });

  it('idoneidad: dentro de su test, con el margen de volatilidad calculado y la página como fuente', async () => {
    const r = ok(await informe({ seccion: 'idoneidad' }));
    expect(r.datos).toMatchObject({ perfilRiesgo: '3/7', volatilidad: { maxima: '7.88', cartera: '4.28', margen: '3.6', dentro: true }, liquidez: { dentro: true }, todosIdoneos: true });
    expect(cifra(r, 'informe.idoneidad.vol_cartera').evidencias).toEqual([{ tipo: 'pdf', fichero: 'Informe de la cartera.pdf', pagina: 3 }]);
  });

  it('evolución: la global sin cartera, y la de cada subcartera con la suya', async () => {
    const g = ok(await informe({ seccion: 'evolucion' }));
    expect(valor(g, 'informe.evolucion.global.2026-10-27.valor')).toBe('2060258.93');
    expect(valor(g, 'informe.evolucion.global.anio')).toBe('3.9');
    const na = ok(await informe({ seccion: 'evolucion', cartera: 'b-no-asesorada' }));
    expect(valor(na, 'informe.evolucion.no_asesorada.2026-10-27.acum')).toBe('13.79');
  });

  it('divisas: lo que hay fuera del euro es el total menos el euro', async () => {
    const r = ok(await informe({ seccion: 'divisas' }));
    expect(valor(r, 'informe.divisa.fuera.valor')).toBe('465891.25');
    expect(valor(r, 'informe.divisa.fuera.peso')).toBe('22.61');
    expect(valor(r, 'informe.divisa.usd.valor')).toBe('313349.61');
  });

  it('depósitos: días hasta el vencimiento e intereses de un año', async () => {
    const r = ok(await informe({ seccion: 'depositos' }));
    expect(valor(r, 'informe.depositos.0.dias')).toBe('285');
    expect(valor(r, 'informe.depositos.0.anual')).toBe('5000.00');
  });

  it('glosario: la definición del banco, sin cifras', async () => {
    const r = ok(await informe({ seccion: 'glosario', termino: 'Sharpe' }));
    expect(r.cifras).toEqual([]);
    expect((r.datos as { definiciones: { termino: string }[] }).definiciones.map((d) => d.termino)).toEqual(['Ratio de Sharpe']);
  });

  it('un cliente sin informe recibe por qué no y qué usar en su lugar', async () => {
    const r = await informe({ seccion: 'idoneidad' }, 'lucia-m');
    expect(r).toMatchObject({ ok: false, motivo: 'no_encontrada', mensaje: expect.stringMatching(/extracto de movimientos/) });
  });

  it('el gráfico de evolución, sin extracto, sale del informe del banco', async () => {
    const { ejecutarGrafico } = await import('../src/agente/graficos');
    const estado = { bloque: null as string | null, vistos: [] as string[] };
    const r = await ejecutarGrafico({ tipo: 'evolucion' }, estado, (n, e) => llamar('cliente-b', n, e));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(estado.bloque).toMatch(/Cómo ha ido tu cartera este año/);
  });
});

describe('informe_del_banco solo se ofrece a quien tiene informe', () => {
  it('está al final del catálogo del cliente B y no en el de Lucía', async () => {
    expect(sin71(catalogo((await datos.cliente('cliente-b'))!).map((h) => h.nombre)).slice(-15, -13)).toEqual(['informe_del_banco', 'escenarios_banco']);
    expect(catalogo((await datos.cliente('lucia-m'))!).map((h) => h.nombre)).not.toContain('informe_del_banco');
  });
});

describe('escenarios_banco: los escenarios del banco aplicados a la cartera (decisión 51)', () => {
  it('Lucía: el rango del banco por clase, en euros, con la página', async () => {
    const r = ok(await llamar('lucia-m', 'escenarios_banco'));
    // Central: renta fija del 3 al 4 % (p. 8) y renta variable de lo que suben los objetivos del S&P 500, el Stoxx 600 y el Ibex (7,6 a 9,1 %).
    expect(valor(r, 'escenarios.central.renta_fija.desde')).toBe('3.0');
    expect(valor(r, 'escenarios.central.renta_variable.desde')).toBe('7.6');
    expect(valor(r, 'escenarios.central.renta_variable.hasta')).toBe('9.1');
    expect(valor(r, 'escenarios.lucia.central.total.desde')).toBe('1889.45');
    expect(valor(r, 'escenarios.lucia.central.total.hasta')).toBe('2283.41');
    // Adverso: caídas del 15 al 25 % en bolsa (p. 3), sobre 22.825,26 € de renta variable.
    expect(valor(r, 'escenarios.lucia.adverso.renta_variable.desde')).toBe('-5706.32');
    expect(valor(r, 'escenarios.lucia.adverso.total.hasta_pct')).toBe('-11.8');
    expect(cifra(r, 'escenarios.adverso.renta_variable.desde').evidencias).toEqual([{ tipo: 'pdf', fichero: '01_Orvenza_Perspectivas_2027.pdf', pagina: 3 }]);
    // Favorable: el banco no da cifras, y no se inventan.
    const fav = (r.datos as any).carteras[0].escenarios.find((e: any) => e.id === 'favorable');
    expect(fav.total).toBeNull();
    expect(fav.clases.every((c: any) => c.sinCifra)).toBe(true);
  });

  it('Cliente B: las clases salen del informe del banco y la discrecional avisa de sus derivados', async () => {
    const r = ok(await llamar('cliente-b', 'escenarios_banco'));
    expect(valor(r, 'escenarios.b-no-asesorada.renta_variable.valor')).toBe('43225.26');
    expect(valor(r, 'escenarios.todas.adverso.desde')).toBe('-162853.23');
    expect((r.datos as any).total.map((t: any) => t.escenario)).toEqual(['central', 'adverso']);
    expect(r.avisos.join(' ')).toMatch(/Discrecional: El banco cuenta en cada clase la exposición de sus derivados/);
  });

  it('no existe para quien invierte por su cuenta', async () => {
    const r = await llamar('diego-s', 'escenarios_banco');
    expect(r.ok).toBe(false);
  });
});

describe('la Renta, con todas las carteras juntas (LIRPF arts. 49 y 52)', () => {
  const hoy = '2026-12-13';

  it('borrador_renta de Lucía: las ventas del año, el traspaso que no se declara y la cuota de referencia', async () => {
    const r = ok(await llamar('lucia-m', 'borrador_renta', {}, { hoy }));
    expect(valor(r, 'renta.2026.saldo_ventas')).toBe('850.59');
    expect(valor(r, 'renta.2026.cuota')).toBe('161.61');
    expect(valor(r, 'renta.2026.diferencial')).toBe('161.61');
    expect(valor(r, 'renta.2026.lucia.venta.49.resultado')).toBe('894.01');
    // La venta del S&P 500 pierde 8,07 €, pero no cuenta este año por la recompra (art. 33.5.g).
    expect(valor(r, 'renta.2026.lucia.venta.28.computable')).toBe('0.00');
    expect(valor(r, 'renta.2026.lucia.diferidas')).toBe('8.07');
    expect((r.datos as any).traspasosNoSeDeclaran).toHaveLength(1);
    expect(r.avisos.join(' ')).toMatch(/ETF y ETC no llevan retención/);
    expect(r.avisos.join(' ')).toMatch(/no ha pasado si te quedan pérdidas/);
  });

  it('borrador_renta de Pablo: resta lo que quedaba de 2022 y le devuelven lo retenido', async () => {
    const r = ok(await llamar('pablo-r', 'borrador_renta', {}, { hoy }));
    expect(valor(r, 'renta.2026.saldo_ventas')).toBe('155.59');
    expect(valor(r, 'renta.2026.aplicado.2022.ganancias.ganancias')).toBe('-155.59');
    expect(valor(r, 'renta.2026.base')).toBe('0.00');
    expect((r.datos as any).aDevolver).toBe('20.84');
    // Los 24,41 € que sobran de 2022 valen hasta la Renta de 2026: cuatro años (art. 49.1.b).
    expect((r.datos as any).paraAniosSiguientes).toEqual([{ deAnio: 2022, de: 'ganancias y pérdidas', importe: '24.41', ultimoAnio: 2026 }]);
    expect(cifra(r, 'renta.2026.queda.2022.ganancias').evidencias[0]).toMatchObject({ tipo: 'entidad' });
  });

  it('cierre_fiscal: lo que bajaría el impuesto vendiendo lo que va en pérdidas, y el plan de pensiones por tramos', async () => {
    const l = ok(await llamar('lucia-m', 'cierre_fiscal', {}, { hoy }));
    expect(valor(l, 'cierre.2026.dias')).toBe('18');
    // Euro Gov pierde 122,22 €: al 19 % de su tramo, 23,22 € menos de impuesto.
    expect(valor(l, 'cierre.2026.lucia.IE0007472115.latente')).toBe('-122.22');
    expect(valor(l, 'cierre.2026.lucia.IE0007472115.ahorro')).toBe('23.22');
    expect(valor(l, 'cierre.2026.plan.limite')).toBe('1500.00');
    expect(['0', '1', '2', '3', '4', '5'].map((i) => valor(l, `cierre.2026.plan.tramo${i}.ahorro`))).toEqual(['142.50', '180.00', '225.00', '277.50', '337.50', '367.50']);
    expect(l.avisos.join(' ')).toMatch(/no recomienda vender ni aportar/);
    const p = ok(await llamar('pablo-r', 'cierre_fiscal', {}, { hoy }));
    expect((p.datos as any).caducanEl31).toEqual([{ deAnio: 2022, de: 'ganancias y pérdidas' }]);
    expect(valor(p, 'cierre.2026.margen')).toBe('24.41');
  });

  it('el ETF de Diego lleva la comisión de venta supuesta en su fuente', async () => {
    const d = ok(await llamar('diego-s', 'cierre_fiscal', {}, { hoy }));
    expect(cifra(d, 'cierre.2026.diego.IE00BKM4GZ66.latente').evidencias.some((e) => e.tipo === 'supuesto')).toBe(true);
  });

  it('sin movimientos no se ofrece, y el gestor puede apagarla', async () => {
    const nombres = catalogo((await datos.cliente('cliente-b'))!).map((h) => h.nombre);
    expect(nombres).not.toContain('borrador_renta');
    expect(nombres).not.toContain('cierre_fiscal');
    const b = await llamar('cliente-b', 'borrador_renta', {}, { hoy });
    expect(b.ok).toBe(false);
    const sin = await llamar('lucia-m', 'cierre_fiscal', {}, { hoy, controles: { fiscalidad: false } });
    expect(sin.ok).toBe(false);
    expect(sin71(catalogo((await datos.cliente('lucia-m'))!).map((h) => h.nombre)).slice(-15, -13)).toEqual(['borrador_renta', 'cierre_fiscal']);
  });
});


describe('memoria con propósito (decisión 60): objetivos, compromisos y notas', async () => {
  const { ejecutarHerramientaGestor, catalogoGestor } = await import('../src/herramientas');
  const HOY = '2026-12-13';
  // Un DatosLocales propio: estos tests apuntan y olvidan, y no deben verlo los demás.
  const propio = async () => DatosLocales.crear(undefined, { memoria: null });
  const de = (d: DatosLocales, cliente: string, nombre: string, entrada: unknown = {}) => ejecutarHerramienta(nombre, entrada, { datos: d, cliente, hoy: HOY });
  const gestora = (d: DatosLocales, nombre: string, entrada: unknown = {}) =>
    ejecutarHerramientaGestor(nombre, entrada, { datos: d, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b'], hoy: HOY });
  const datosDe = (r: ResultadoHerramienta) => ok(r).datos as Record<string, any>;

  it('Lucía: la meta va al día, la aportación falló en agosto y la matrícula no la cubre su liquidez', async () => {
    const d = await propio();
    const r = await de(d, 'lucia-m', 'objetivos');
    const [meta, aporta, retira] = datosDe(r).objetivos;
    expect(meta).toMatchObject({ tipo: 'meta', estado: 'al_dia', valor: '28910.04', falta: '11089.96', alMes: '426.54', meses: '26' });
    expect(aporta).toMatchObject({ tipo: 'aportacion', cumplidos: '9', incumplidos: '1', total: '5700.00' });
    expect(aporta.periodos.find((p: any) => p.estado === 'no_cumple')).toMatchObject({ aportado: '300.00' });
    expect(retira).toMatchObject({ tipo: 'retirada', estado: 'no_cubierta', liquidez: '927.00', falta: '2073.00', atencion: true });
    // Cada cifra con su fuente: lo apuntado, o las filas del extracto.
    expect(cifra(r, 'objetivo.obj-1.importe').evidencias[0]).toMatchObject({ tipo: 'apuntado', quien: 'cliente' });
    expect(cifra(r, 'objetivo.obj-2.periodo.2026-08').evidencias[0]).toMatchObject({ tipo: 'excel' });
    expect(datosDe(r).compromisos[0]).toMatchObject({ id: 'comp-1', estado: 'pendiente', dias: '38' });
  });

  it('apuntar y olvidar: el cliente apunta lo suyo, y solo lo suyo', async () => {
    const d = await propio();
    const r = await de(d, 'pablo-r', 'apuntar_objetivo', { tipo: 'meta', titulo: 'Vuelta al mundo', importe: 20000, fecha: '2029-06-30' });
    expect(datosDe(r).apuntado).toMatchObject({ titulo: 'Vuelta al mundo', origen: 'cliente', importe: '20000.00' });
    const id = datosDe(r).apuntado.id;
    // Otro cliente no puede olvidarlo: para él no existe.
    expect(await de(d, 'lucia-m', 'olvidar_objetivo', { id })).toMatchObject({ ok: false, motivo: 'no_encontrada' });
    ok(await de(d, 'pablo-r', 'olvidar_objetivo', { id }));
    expect(datosDe(await de(d, 'pablo-r', 'objetivos')).objetivos).toHaveLength(0);
  });

  it('apuntar comprueba lo que falta: fecha pasada, meta sin fecha, colchón con fecha y el máximo', async () => {
    const d = await propio();
    const mal = async (e: unknown) => {
      const r = await de(d, 'diego-s', 'apuntar_objetivo', e);
      expect(r.ok).toBe(false);
      return r.ok ? '' : r.mensaje;
    };
    expect(await mal({ tipo: 'meta', titulo: 'Coche', importe: 9000, fecha: '2026-01-01' })).toMatch(/ya ha pasado/);
    expect(await mal({ tipo: 'meta', titulo: 'Coche', importe: 9000 })).toMatch(/necesita su fecha/);
    expect(await mal({ tipo: 'colchon', titulo: 'Colchón', importe: 900, fecha: '2027-01-01' })).toMatch(/no tiene fecha/);
    expect(await mal({ tipo: 'aportacion', titulo: 'Ahorro', importe: 100 })).toMatch(/cada cuánto/);
    for (let i = 0; i < 7; i++) ok(await de(d, 'diego-s', 'apuntar_objetivo', { tipo: 'colchon', titulo: `Colchón ${i}`, importe: 100 + i }));
    expect(await mal({ tipo: 'colchon', titulo: 'Uno más', importe: 50 })).toMatch(/Ya tiene 8 objetivos/);
  });

  it('Diego, por su cuenta: su colchón se cumple con su liquidez y no tiene compromisos', async () => {
    const r = await de(await propio(), 'diego-s', 'objetivos');
    expect(datosDe(r).objetivos[0]).toMatchObject({ tipo: 'colchon', estado: 'cumple', liquidez: '1376.65' });
    expect(datosDe(r).compromisos).toHaveLength(0);
  });

  it('Cliente B, sin extracto: una meta se vigila con el valor del informe', async () => {
    const d = await propio();
    const r = await de(d, 'cliente-b', 'apuntar_objetivo', { tipo: 'meta', titulo: 'Patrimonio familiar', importe: 2500000, fecha: '2030-12-31' });
    expect(datosDe(r).apuntado).toMatchObject({ valor: '2060258.93', falta: '439741.07' });
    expect(cifra(r, `objetivo.${datosDe(r).apuntado.id}.valor`).evidencias[0]).toMatchObject({ tipo: 'pdf' });
  });

  it('un compromiso de una propuesta lo da por hecho el extracto que la trae', async () => {
    const d = await propio();
    const { id } = await d.abrirHilo({ cliente: 'lucia-m', cartera: 'lucia', tipo: 'consulta', motivo: 'pide_gestor', texto: 'Quiero traspasar el S&P 500.' });
    await d.memoria.apuntarCompromiso({ cliente: 'lucia-m', gestor: 'marta-r', texto: 'Hacer el traspaso', vence: '2026-12-20', hilo: id, comprobar: 'extracto' });
    const antes = datosDe(await de(d, 'lucia-m', 'objetivos')).compromisos.find((c: any) => c.hilo === id);
    expect(antes).toMatchObject({ estado: 'vence_pronto', atencion: true });
    await d.confirmarHilo(id, { texto: 'Ya se ve en tu cartera.', fichero: 'Movimientos de la cartera.xlsx', filas: [80] });
    const despues = datosDe(await de(d, 'lucia-m', 'objetivos')).compromisos.find((c: any) => c.hilo === id);
    expect(despues).toMatchObject({ estado: 'hecho', como: 'lo trae el extracto del banco' });
  });

  it('las notas son de la gestora: el cliente no las ve ni tiene sus herramientas', async () => {
    const d = await propio();
    const r = await de(d, 'lucia-m', 'objetivos');
    expect(JSON.stringify(ok(r))).not.toMatch(/por la tarde|nota-/);
    const nombres = catalogo((await d.cliente('lucia-m'))!).map((h) => h.nombre);
    expect(nombres).toEqual(expect.arrayContaining(['objetivos', 'apuntar_objetivo', 'olvidar_objetivo']));
    expect(nombres).not.toEqual(expect.arrayContaining(['memoria_cliente']));
    expect(sin71(nombres).slice(-13, -9)).toEqual(['objetivos', 'apuntar_objetivo', 'olvidar_objetivo', 'que_significa']);
    expect(await de(d, 'lucia-m', 'apuntar_nota', { cliente: 'lucia-m', texto: 'Hola' })).toMatchObject({ ok: false });
    const m = datosDe(await gestora(d, 'memoria_cliente', { cliente: 'lucia-m' }));
    expect(m.notas[0].texto).toMatch(/por la tarde/);
    expect(sin71(catalogoGestor().map((h) => h.nombre)).slice(-13, -10)).toEqual(['memoria_cliente', 'mis_compromisos', 'apuntar_nota']);
  });

  it('la gestora: lo vencido primero, notas sin contraseñas y solo sus clientes', async () => {
    const d = await propio();
    const r = datosDe(await gestora(d, 'mis_compromisos'));
    expect(r.compromisos.map((c: any) => `${c.cliente}:${c.estado}`)).toEqual(['pablo-r:vencido', 'lucia-m:pendiente', 'cliente-b:pendiente']);
    // Los objetivos son del cliente (decisión 70): la gestora no los ve por ninguna de sus herramientas, ni sus cifras.
    expect(r.objetivos).toBeUndefined();
    const memoria = await gestora(d, 'memoria_cliente', { cliente: 'lucia-m' });
    expect(datosDe(memoria).objetivos).toBeUndefined();
    expect(datosDe(memoria).compromisos.length).toBeGreaterThan(0);
    const reunion = await gestora(d, 'preparar_reunion', { cliente: 'lucia-m' });
    expect(datosDe(reunion).objetivos).toBeUndefined();
    expect(datosDe(reunion).temas.join(' ')).not.toMatch(/objetivo|Matrícula|Entrada de un piso/i);
    for (const x of [memoria, reunion]) expect((x as any).cifras.filter((c: any) => /objetivo/.test(c.id))).toEqual([]);
    expect(JSON.stringify(datosDe(await gestora(d, 'mi_semana')))).not.toMatch(/objetivo|Matrícula/i);
    expect(await gestora(d, 'apuntar_nota', { cliente: 'lucia-m', texto: 'Su contraseña es 1234' })).toMatchObject({ ok: false, motivo: 'entrada_invalida' });
    expect((await gestora(d, 'apuntar_nota', { cliente: 'diego-s', texto: 'No es suyo' })).ok).toBe(false);
    ok(await gestora(d, 'apuntar_nota', { cliente: 'pablo-r', texto: 'Prefiere el correo al teléfono.' }));
    expect(datosDe(await gestora(d, 'memoria_cliente', { cliente: 'pablo-r' })).notas.map((n: any) => n.texto)).toContain('Prefiere el correo al teléfono.');
  });
});

describe('semaforo_recompra: hasta cuándo una compra aplaza una pérdida (decisión 71, LIRPF art. 33.5 f y g)', () => {
  it('Lucía, el 13/12: el oro en rojo hasta el 15/12, el Euro Gov en ámbar y el S&P 500 ya aplazado', async () => {
    const r = await llamar('lucia-m', 'semaforo_recompra', {}, { hoy: '2026-12-13' });
    const d = ok(r).datos as { productos: { isin: string; color: string; ventas: Record<string, unknown>[]; siVendeUnaParte?: Record<string, unknown> }[]; enRojo: number };
    expect(d.productos.map((p) => [p.isin, p.color])).toEqual([['DE000A0S9GB0', 'rojo'], ['IE0007472115', 'ambar'], ['IE0032620787', 'verde']]);
    expect(d.productos[0]!.ventas[0]).toMatchObject({ fecha: '2026-10-15', hasta: '2026-12-15', libreDesde: '2026-12-16', abierta: true, perdida: '43.42', enJuego: '43.42', quedan: '2' });
    expect(d.productos[2]!.ventas[0]).toMatchObject({ abierta: false, yaAplazada: '8.07' });
    expect(d.productos[1]!.siVendeUnaParte).toMatchObject({ latente: '122.22', plazo: 'un año' });
    // Cada cifra cita las filas de la venta y el artículo.
    const c = cifra(r, 'recompra.lucia.DE000A0S9GB0.72.en_juego');
    expect(c.evidencias.some((e) => e.tipo === 'excel' && e.filas.includes(72))).toBe(true);
    expect(c.evidencias.some((e) => e.tipo === 'norma' && /33\.5\.f/.test(e.texto))).toBe(true);
  });

  it('pasado el plazo, el oro vuelve a verde; una compra concreta dice cuánto aplazaría', async () => {
    const despues = ok(await llamar('lucia-m', 'semaforo_recompra', {}, { hoy: '2026-12-16' })).datos as { enRojo: number };
    expect(despues.enRojo).toBe(0);
    const r = await llamar('lucia-m', 'semaforo_recompra', { producto: 'xetra-gold', importe: 100000 }, { hoy: '2026-12-13' });
    const d = ok(r).datos as { productos: { ventas: { siCompra: { aplazaria: string; todo: boolean } }[] }[] };
    expect(d.productos).toHaveLength(1);
    expect(d.productos[0]!.ventas[0]!.siCompra).toMatchObject({ aplazaria: '43.42', todo: true });
  });

  it('sin fiscalidad no existe; sin movimientos (Cliente B), tampoco', async () => {
    expect((await llamar('lucia-m', 'semaforo_recompra', {}, { controles: { pausado: false, proponer: true, fiscalidad: false, eventos: true } })).ok).toBe(false);
    const b = (await datos.cliente('cliente-b'))!;
    expect(catalogo(b).map((h) => h.nombre)).not.toContain('semaforo_recompra');
  });
});

describe('de qué se habló: conversaciones_anteriores (decisión 88)', () => {
  /** Lucía con dos conversaciones anteriores y una en marcha. */
  async function historial() {
    const { Conversaciones } = await import('../src/plataforma');
    let reloj = new Date('2026-12-10T10:00:00Z');
    const cs = new Conversaciones(undefined, { ahora: () => reloj });
    const hablar = async (persona: string, preguntas: string[], consultas: string[]) => {
      for (const p of preguntas) {
        const t = (await cs.tomar(persona))!;
        t.conv.mensajes.push({ role: 'user', content: p });
        await t.guardar({ visto: { cuando: reloj.toISOString(), pregunta: p, vista: {} }, consultas });
      }
      reloj = new Date(reloj.getTime() + 86_400_000);
      await cs.nueva(persona);
    };
    await hablar('lucia-m', ['¿Vendo 3.000 € del oro?', '¿Y cuánto pagaría?'], ['simular_operacion']);
    await hablar('lucia-m', ['¿Cuánto me cuestan mis fondos?'], ['costes_cartera']);
    await hablar('marta-r', ['¿Quién tiene Repsol?'], ['quien_tiene']);
    const t = (await cs.tomar('lucia-m'))!;
    await t.guardar({ visto: { cuando: reloj.toISOString(), pregunta: 'La de ahora', vista: {} } });
    return cs;
  }

  it('dice de qué se habló, sin una sola cifra ni números, y busca por tema', async () => {
    const h = await historial();
    const r = ok(await llamar('lucia-m', 'conversaciones_anteriores', {}, { historial: h }));
    expect(r.cifras).toEqual([]);
    const lista = r.datos.conversaciones as { titulo: string; preguntas: string[]; consultas: string[] }[];
    expect(lista.map((c) => c.titulo)).toEqual(['¿Cuánto me cuestan mis fondos?', '¿Vendo … del oro?']);
    expect(lista[1]!.preguntas).toEqual(['¿Vendo … del oro?', '¿Y cuánto pagaría?']);
    expect(JSON.stringify(r.datos)).not.toMatch(/3\.000/);
    // La que está en marcha no es «anterior», y las de la gestora no son suyas.
    expect(JSON.stringify(r.datos)).not.toMatch(/La de ahora|Repsol/);
    const oro = ok(await llamar('lucia-m', 'conversaciones_anteriores', { buscar: 'el oro' }, { historial: h }));
    expect((oro.datos.conversaciones as unknown[]).length).toBe(1);
    const nada = ok(await llamar('lucia-m', 'conversaciones_anteriores', { buscar: 'hipoteca' }, { historial: h }));
    expect(nada.avisos.join(' ')).toMatch(/No hay ninguna conversación anterior sobre «hipoteca»/);
  });

  it('solo donde se guardan las conversaciones: sin historial no está en el catálogo y el guardián la para', async () => {
    const lucia = (await datos.cliente('lucia-m'))!;
    expect(catalogo(lucia).map((h) => h.nombre)).not.toContain('conversaciones_anteriores');
    const con = catalogo(lucia, {}, { historial: true }).map((h) => h.nombre);
    // Al final, para no mover la caché del prompt.
    expect(con.at(-1)).toBe('conversaciones_anteriores');
    expect(con.slice(0, -1)).toEqual(catalogo(lucia).map((h) => h.nombre));
    expect(await llamar('lucia-m', 'conversaciones_anteriores')).toMatchObject({ ok: false, motivo: 'no_permitida' });
  });

  it('la gestora: las suyas con su Hedge, nunca las de sus clientes', async () => {
    const { catalogoGestor, ejecutarHerramientaGestor } = await import('../src/herramientas/gestor');
    const h = await historial();
    expect(catalogoGestor().map((x) => x.nombre)).not.toContain('conversaciones_anteriores');
    expect(catalogoGestor({ historial: true }).at(-1)!.nombre).toBe('conversaciones_anteriores');
    const ctx = { datos, gestor: 'marta-r', clientes: ['lucia-m'], historial: h };
    const r = await ejecutarHerramientaGestor('conversaciones_anteriores', {}, ctx);
    if (!r.ok) throw new Error(r.mensaje);
    expect(JSON.stringify(r.datos)).toMatch(/Repsol/);
    expect(JSON.stringify(r.datos)).not.toMatch(/oro|fondos/);
    expect(await ejecutarHerramientaGestor('conversaciones_anteriores', {}, { datos, gestor: 'marta-r', clientes: ['lucia-m'] })).toMatchObject({ ok: false, motivo: 'no_permitida' });
  });
});
