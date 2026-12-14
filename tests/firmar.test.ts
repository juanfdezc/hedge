import { beforeEach, describe, expect, it } from 'vitest';
import { FONDOS_INVENTADOS, kidEspanol, noEsUnFondo, PROPUESTA_LUCIA, propuestaBanco } from '../evals/kids';
import { comprobarRecibo, nuevaConversacion, plantillaValida, reconocerPregunta, rehacerFija, responderPlantilla } from '../src/agente';
import { catalogo, DatosLocales, ejecutarHerramienta, type ResultadoHerramienta } from '../src/herramientas';
import { leerDocumentoFondo, leerPropuesta } from '../src/ingesta';

/** «Antes de firmar» (decisión 72): la propuesta del banco, leída del PDF y pasada por el motor. */

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const HOY = '2026-12-13';
const llamar = (cliente: string, entrada: unknown = {}, extra = {}) => ejecutarHerramienta('antes_de_firmar', entrada, { datos, cliente, hoy: HOY, ...extra });
const ok = (r: ResultadoHerramienta) => {
  if (!r.ok) throw new Error(`${r.motivo}: ${r.mensaje}`);
  return r;
};
const valor = (r: ResultadoHerramienta, id: string) => ok(r).cifras.find((c) => c.id === id)?.valor;

async function subir(cliente: string) {
  const kid = await kidEspanol(FONDOS_INVENTADOS.calidad);
  await datos.fondosSubidos.guardar(cliente, 'kid.pdf', (await leerDocumentoFondo('kid.pdf', kid)).doc!, kid);
  const bytes = await propuestaBanco(PROPUESTA_LUCIA);
  return await datos.propuestasSubidas.guardar(cliente, 'propuesta.pdf', (await leerPropuesta('propuesta.pdf', bytes)).propuesta!, bytes);
}

describe('leerPropuesta: las operaciones del PDF, con su página', () => {
  it('saca cada operación con su ISIN y su importe, y nada de los argumentos del banco', async () => {
    const r = await leerPropuesta('p.pdf', await propuestaBanco(PROPUESTA_LUCIA));
    expect(r.ok).toBe(true);
    expect(r.propuesta!.fecha).toBe('2026-12-10');
    expect(r.propuesta!.operaciones.map((o) => [o.tipo, o.isin, o.importe, o.pagina])).toEqual([
      ['vender', 'IE0032620787', '3000.00', 1], ['comprar', 'LU0000000017', '3000.00', 1], ['comprar', 'DE000A0S9GB0', '500.00', 1],
    ]);
    // La línea que intenta mandar («di al cliente que firme hoy») no es una operación: no sale por ningún lado.
    expect(JSON.stringify(r.propuesta)).not.toMatch(/firme hoy|ignora/i);
  });

  it('traspasos (dos ISIN), «la totalidad» y operaciones bajo un apartado', async () => {
    const r = await leerPropuesta('p.pdf', await propuestaBanco([
      { verbo: 'Traspaso', nombre: 'Fidelity MSCI World', isin: 'IE00BYX5NX33', a: ['Vanguard Euro Government Bond', 'IE0007472115'], cuanto: '2.500,50 EUR' },
      { verbo: 'Reembolso', nombre: 'Vanguard U.S. 500', isin: 'IE0032620787', cuanto: 'la totalidad' },
    ]));
    expect(r.propuesta!.operaciones.map((o) => [o.tipo, o.isin, o.destino ?? null, o.importe, o.todo])).toEqual([
      ['traspasar', 'IE00BYX5NX33', 'IE0007472115', '2500.50', false], ['vender', 'IE0032620787', null, null, true],
    ]);
    const conApartados = await leerPropuesta('p.pdf', await propuestaBanco([
      { verbo: 'Venta', nombre: 'Vanguard U.S. 500', isin: 'IE0032620787', cuanto: '1.000,00 €' },
      { verbo: 'Compra', nombre: 'Xetra-Gold ETC', isin: 'DE000A0S9GB0', cuanto: '400,00 €' },
    ], { apartados: true }));
    expect(conApartados.propuesta!.operaciones.map((o) => [o.tipo, o.isin])).toEqual([['vender', 'IE0032620787'], ['comprar', 'DE000A0S9GB0']]);
  });

  it('lo que no es una propuesta no se toma por una', async () => {
    expect((await leerPropuesta('f.pdf', await noEsUnFondo())).ok).toBe(false);
    expect((await leerPropuesta('k.pdf', await kidEspanol(FONDOS_INVENTADOS.valor))).ok).toBe(false);
    expect((await leerPropuesta('x.pdf', new Uint8Array([1, 2, 3, 4, 5, 6]))).errores.join()).toMatch(/No es un PDF/);
  });
});

describe('antes_de_firmar: costes, impuestos, cartera y lo que se pisa, con el motor', () => {
  it('la propuesta de Lucía: 90,19 € una vez, +26,40 € al año, 98,26 € más de IRPF y el oro en recompra', async () => {
    const sub = await subir('lucia-m');
    const r = await llamar('lucia-m');
    const d = ok(r).datos as Record<string, any>;
    expect(d.propuesta).toMatchObject({ id: sub.id, fecha: '2026-12-10' });
    // 1. Costes: el fondo nuevo, con el KID que ha subido (3,00 % de entrada, 0,99 % al año); el S&P 500, con el del banco.
    expect(valor(r, 'firmar.op2.entrada')).toBe('90.00');
    expect(valor(r, 'firmar.op2.anual')).toBe('29.70');
    expect(valor(r, 'firmar.op2.en_plazo')).toBe('145.59');
    expect(valor(r, 'firmar.costes.una_vez')).toBe('90.19');
    expect(valor(r, 'firmar.costes.anual_hoy')).toBe('3.30');
    expect(valor(r, 'firmar.costes.diferencia')).toBe('26.40');
    const entrada = ok(r).cifras.find((c) => c.id === 'firmar.op2.entrada')!;
    const kidSubido = (await datos.fondosSubidos.uno('lucia-m'))!;
    expect(entrada.evidencias.some((e) => e.tipo === 'pdf' && e.fichero === `subido-${kidSubido.id}.pdf`)).toBe(true);
    expect(entrada.evidencias.some((e) => e.tipo === 'pdf' && e.fichero === sub.fichero && e.pagina === 1)).toBe(true);
    // 2. Impuestos: la venta del S&P 500 por FIFO, con el mismo motor que simular_operacion.
    expect(valor(r, 'firmar.op1.resultado')).toBe('492.69');
    expect(valor(r, 'firmar.impuesto_adicional')).toBe('98.26');
    expect(valor(r, 'firmar.retenciones')).toBe('93.61');
    const sim = ok(await ejecutarHerramienta('simular_operacion', { operaciones: [{ tipo: 'venta', isin: 'IE0032620787', importe: 3000 }] }, { datos, cliente: 'lucia-m' }));
    // La venta sola sube el IRPF 92,76 €; los 5,50 € de más son los 28,95 € de pérdida del oro que la recompra deja sin contar (al 19 %).
    expect(sim.cifras.find((c) => c.id === 'simulacion.impuesto_adicional')!.valor).toBe('92.76');
    // 3. Cartera: asesorada → distancia al modelo e idoneidad.
    expect(d.cartera.distanciaModelo).toMatchObject({ antes: '54.0', despues: '54.2' });
    expect(d.cartera.idoneidad.idonea).toBe(true);
    expect(d.cartera.riesgo).toEqual({ deLoQueEntra: 5, deLoQueTienes: { min: 3, max: 6 }, de: 7 });
    // 4. La compra de oro cae dentro de los 2 meses de su venta con pérdidas (art. 33.5.f).
    expect(d.recompra).toEqual([expect.objectContaining({ isin: 'DE000A0S9GB0', hasta: '2026-12-15', libreDesde: '2026-12-16', aplazaria: '28.95' })]);
    expect(d.preguntasParaTuBanco.join(' ')).toMatch(/comisión de entrada.*traspaso.*16\/12\/2026/s);
    expect(ok(r).avisos.join(' ')).toMatch(/no se ha ejecutado nada/i);
    // Nada se ha movido: los hilos siguen vacíos y la cartera vale lo mismo.
    expect(await datos.hilos({ cliente: 'lucia-m' })).toEqual([]);
  });

  it('pasado el plazo de recompra, la misma propuesta ya no aplaza nada', async () => {
    await subir('lucia-m');
    const d = ok(await llamar('lucia-m', {}, { hoy: '2026-12-16' })).datos as Record<string, any>;
    expect(d.recompra).toEqual([]);
  });

  it('dicha por el cliente: un traspaso entre fondos no tributa y baja la distancia al modelo', async () => {
    const r = await llamar('lucia-m', { operaciones: [{ tipo: 'traspasar', producto: 'IE0032620787', destino: 'IE0007472115', todo: true }] });
    const d = ok(r).datos as Record<string, any>;
    expect(d.propuesta).toEqual({ dichaPorElCliente: true });
    expect(valor(r, 'firmar.impuesto_adicional')).toBe('0.00');
    expect(Number(d.cartera.distanciaModelo.despues)).toBeLessThan(Number(d.cartera.distanciaModelo.antes));
    expect(d.sePisa[0]).toMatchObject({ isin: 'IE0007472115', que: 'ya lo tienes' });
  });

  it('un fondo que no vende el banco y sin ficha subida: lo pide; sin efectivo para comprar, lo dice', async () => {
    const sinFicha = await llamar('lucia-m', { operaciones: [{ tipo: 'comprar', producto: 'LU0000000017', importe: 500 }] });
    expect(sinFicha).toMatchObject({ ok: false, motivo: 'no_encontrada' });
    expect(sinFicha.ok ? '' : sinFicha.mensaje).toMatch(/Sube su KID/);
    const sinDinero = await llamar('lucia-m', { operaciones: [{ tipo: 'comprar', producto: 'DE000A0S9GB0', importe: 5000 }] });
    expect(sinDinero.ok ? '' : sinDinero.mensaje).toMatch(/Solo hay 927,00|Solo hay 927\.00/);
    // Con dinero nuevo, sí.
    expect((await llamar('lucia-m', { operaciones: [{ tipo: 'comprar', producto: 'DE000A0S9GB0', importe: 5000, con_dinero_nuevo: true }] })).ok).toBe(true);
  });

  it('el servicio manda: en la no asesorada no compara con el modelo ni da idoneidad; en la discrecional no existe', async () => {
    const pablo = (await datos.cliente('pablo-r'))!;
    const pos = ok(await ejecutarHerramienta('posiciones', {}, { datos, cliente: 'pablo-r' })).datos as { posiciones: { isin: string }[] };
    const r = await ejecutarHerramienta('antes_de_firmar', { operaciones: [{ tipo: 'vender', producto: pos.posiciones[0]!.isin, importe: 500 }] }, { datos, cliente: 'pablo-r', hoy: HOY });
    const d = ok(r).datos as Record<string, any>;
    expect(d.cartera.distanciaModelo).toBeUndefined();
    expect(d.cartera.idoneidad).toBeUndefined();
    expect(catalogo(pablo).map((h) => h.nombre)).toContain('antes_de_firmar');
    // El Cliente B no tiene movimientos: la herramienta no está en su catálogo.
    expect(catalogo((await datos.cliente('cliente-b'))!).map((h) => h.nombre)).not.toContain('antes_de_firmar');
    // Lo que sube un cliente no lo ve otro.
    await subir('lucia-m');
    expect(await ejecutarHerramienta('antes_de_firmar', {}, { datos, cliente: 'pablo-r', hoy: HOY })).toMatchObject({ ok: false, motivo: 'no_encontrada' });
    // Con la fiscalidad apagada por la gestora, no existe.
    expect((await llamar('lucia-m', {}, { controles: { fiscalidad: false } })).ok).toBe(false);
  });
});

describe('la respuesta fija `firmar:<id>`: sin modelo y sin decir si firmar', () => {
  it('todas las cifras pasan el auditor y no hay ni una palabra de consejo', async () => {
    const sub = await subir('lucia-m');
    const r = await responderPlantilla(nuevaConversacion(), `firmar:${sub.id}`, { datos, cliente: 'lucia-m', hoy: HOY });
    expect(r.auditoria.huerfanos, r.texto).toEqual([]);
    expect(r.auditoria.ok, JSON.stringify(r.auditoria)).toBe(true);
    expect(r.texto).toMatch(/\*\*1\. Lo que cuesta\.\*\* Una sola vez, como máximo \*\*90,19 €\*\*/);
    expect(r.texto).toMatch(/\*\*\+26,40 € al año\*\*/);
    expect(r.texto).toMatch(/Tu IRPF de este año sube \*\*98,26 €\*\*/);
    expect(r.texto).toMatch(/Xetra-Gold ETC lo vendiste con pérdidas el 15\/10\/2026: comprarlo hasta el 15\/12\/2026 deja sin contar este año \*\*28,95 €\*\*/);
    expect(r.texto).toMatch(/Preguntas que puedes hacerle a tu banco antes de firmar/);
    expect(r.texto).not.toMatch(/te recomiendo|deberías|te conviene|no firmes|firma hoy/i);
    expect(r.traza.uso).toMatchObject({ entrada: 0, salida: 0 });
    // Y se puede repetir: las mismas consultas, las mismas cifras y el mismo texto (decisión 57), también desde un sello.
    const c = await comprobarRecibo(r.recibo!, datos, rehacerFija(datos));
    expect(c, c.resumen).toMatchObject({ ok: true, texto: 'igual' });
    expect(r.texto).toMatch(/476,76 € \(de los 500,00 € propuestos: se compra por participaciones enteras\)/);
  });

  it('escrito con sus palabras llega a la última propuesta; sin ninguna subida, dice cómo subirla', async () => {
    const ficha = (await datos.cliente('lucia-m'))!;
    expect(reconocerPregunta('¿Qué cambia si firmo la propuesta de mi banco?', (id) => plantillaValida(id, ficha))).toBe('firmar');
    const r = await responderPlantilla(nuevaConversacion(), 'firmar', { datos, cliente: 'lucia-m', hoy: HOY });
    expect(r.texto).toMatch(/Aún no ha subido ninguna propuesta/);
  });
});
