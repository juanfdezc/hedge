import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { type DocumentoPdf, leerInformeCartera, leerPdf, leerSeccionesInforme, type SeccionesInforme } from '../src/ingesta';

/** El resto del informe del cliente B (decisión 50): cada tabla se lee y se comprueba contra su total. */
let s: SeccionesInforme;
beforeAll(async () => {
  const doc = await leerPdf(new Uint8Array(readFileSync('datos/reto/Informe de la cartera.pdf')));
  const inf = leerInformeCartera(doc);
  s = leerSeccionesInforme(doc, {
    global: inf.total!.valor,
    subcarteras: inf.subcarteras.map((x) => ({ nombre: x.nombre, valor: x.valor })),
    productos: inf.subcarteras.flatMap((x) => x.posiciones.map((p) => ({ nombre: p.producto, grupo: p.grupo, valor: p.valor }))),
  });
});

describe('Secciones del informe del cliente B', () => {
  it('lee todo sin errores; solo avisa de lo que en el propio informe no suma: el desglose de «Otros» y las divisas de la cartera gestionada', () => {
    expect(s.errores).toEqual([]);
    expect(s.avisos.map((a) => a.mensaje)).toEqual([
      expect.stringMatching(/Cartera global.*Otros/),
      expect.stringMatching(/Cartera Asesorada.*Otros/),
      expect.stringMatching(/Cartera gestionada, «Divisas».*no se usa/),
    ]);
  });

  it('idoneidad MiFID (pp. 3-4)', () => {
    expect(s.idoneidad).toMatchObject({
      pagina: 3, fechaTest: '2025-10-01', perfilRiesgo: '3/7',
      volatilidad: { maximaPct: '7.88', carteraPct: '4.28' }, liquidez: { minimaPct: '0', carteraPct: '24.74' },
      sostenibilidad: { carteraPct: '58.74' }, concentracion: { cumple: true, maximoPct: '18', incumplen: [], pagina: 4 }, noIdoneos: [],
    });
  });

  it('evolución mes a mes: la global y las tres subcarteras acaban en los totales de sus posiciones', () => {
    expect(s.evolucion.map((e) => [e.cartera, e.puntos.length, e.puntos.at(-1)!.valor])).toEqual([
      ['Cartera global', 11, '2060258.93'],
      ['Cartera Asesorada', 11, '1469797.46'],
      ['Cartera de Gestión Discrecional', 11, '547236.21'],
      ['Cartera No Asesorada', 11, '43225.26'],
    ]);
    expect(s.evolucion[0]).toMatchObject({ pagina: 5, anioPct: '3.9', anualizadaPct: '4.76', anuales: [{ anio: '2025', pct: '3.71' }, { anio: '2026', pct: '3.9' }] });
    expect(s.evolucion[0]!.puntos[0]).toEqual({ fecha: '2025-12-31', valor: '2024524.26', acumPct: '0', mensualPct: '0' });
  });

  it('entradas y salidas del año cuadran con la definición del banco', () => {
    expect(s.flujos).toMatchObject({ pagina: 6, inicial: '2024524.26', entradas: '1220344.76', salidas: '-1255840.67', rendimientos: '8123.52', variacionNeta: '79354.10', final: '2060258.93' });
  });

  it('índices, repartos que suman su total, depósito y glosario', () => {
    expect(s.indices!.filas).toHaveLength(20);
    expect(s.indices!.filas.find((i) => i.nombre === 'IBEX 35')).toMatchObject({ clase: 'Renta variable', anioPct: '10.71', cincoAniosPct: '113.55' });
    expect(s.distribuciones.map((d) => d.tipo).sort()).toEqual(['alternativos', 'divisa', 'rf_rating', 'rf_region', 'rf_sector', 'rf_vencimiento', 'rv_region', 'rv_sector']);
    expect(s.distribuciones.find((d) => d.tipo === 'divisa')!.filas.find((f) => f.etiqueta === 'USD')).toEqual({ etiqueta: 'USD', valor: '313349.61', pct: '15.21' });
    expect(s.activos.map((a) => [a.cartera, a.clases.find((c) => c.clase === 'Renta Variable')!.pct])).toEqual([
      ['Cartera global', '31.62'], ['Cartera Gestionada Discrecional', '39.56'], ['Cartera No Asesorada', '100'], ['Cartera Asesorada', '26.65'],
    ]);
    expect(s.depositos).toEqual([expect.objectContaining({ importe: '250000.00', vencimiento: '2027-09-23', interesPct: '2', taePct: '2.02', abonados: '410.96', devengados: '54.79', pagina: 40 })]);
    expect(s.glosario.map((g) => g.termino)).toContain('VAR (Value at Risk)');
    expect(s.glosario.find((g) => g.termino === 'Ratio de Sharpe')!.definicion).toMatch(/exceso de rentabilidad por unidad de riesgo/);
  });
});

const pag = (n: number, texto: string) => ({ pagina: n, texto });
const doc = (...paginas: { pagina: number; texto: string }[]): DocumentoPdf => ({ errores: [], avisos: [], paginas });

describe('Un informe de otro banco que no cuadra', () => {
  it('un reparto cuyas filas no suman su total no se usa, y se dice', () => {
    const s = leerSeccionesInforme(doc(pag(1, 'Divisas. Cartera global\n>> Divisas\nEUR 900,00 90,00%\nUSD 50,00 5,00%\nTotal 1.000,00 100,00%')), { global: null, subcarteras: [] });
    expect(s.distribuciones).toEqual([]);
    expect(s.errores[0]!.mensaje).toMatch(/Divisas.*950,00|950\.00/);
  });

  it('una evolución que no acaba en el total del informe no se usa', () => {
    const texto = 'Evolución. Cartera global\nFecha Posición de la Cartera Rent. Acum. Rent. Mensual\n31/12/2025 1.000,00 0,00% 0,00%\n31/01/2026 1.010,00 1,00% 1,00%';
    const s = leerSeccionesInforme(doc(pag(5, texto)), { global: '1020.00', subcarteras: [] });
    expect(s.evolucion).toEqual([]);
    expect(s.errores[0]!.mensaje).toMatch(/acaba en 1010\.00 €.*1020\.00 €/);
  });

  it('unas entradas y salidas cuyas partes no dan la variación neta no se usan', () => {
    const texto = 'Evolución\n>> Evolución de la cartera en el año\nPosición inicial al 31/12/2025 1.000,00\nEntradas 100,00\nSalidas -50,00\nRendimientos 10,00\nRetenciones 1,90\nVariación Patrimonial Neta 99,00\nPosición final al 27/10/2026 1.100,00';
    const s = leerSeccionesInforme(doc(pag(6, texto)), { global: null, subcarteras: [] });
    expect(s.flujos).toBeNull();
    expect(s.errores[0]!.mensaje).toMatch(/el informe dice 99\.00 € y sus partes dan 60\.00 €/);
  });

  it('la tabla de una idoneidad incumplida dice qué emisor pasa el límite', () => {
    const s = leerSeccionesInforme(doc(
      pag(3, 'Idoneidad de cartera. Cartera asesorada\nTest de idoneidad Fecha Test 01/10/2025 Test Vigente\nVolatilidad test de idoneidad 5,00% Volatilidad cartera 6,10%\nLiquidez test de idoneidad 10,00% Liquidez cartera 4,00%\nRatio de concentración No cumple\nperfil de riesgo 2/7\n>> Lista de Productos no idoneos\nProducto Isin\nFondo Agresivo ES0000000001\n(*) nota'),
      pag(4, 'Idoneidad de cartera\n>> Lista de Emisores que incumplen ratio de concentración\nEmisor Porcentaje sobre Patrimonio Global\nEmisor Uno 25,00%\nEmisor que excede el rango máximo de Ratio de Concentración establecido por (18,00%) calculado'),
    ), { global: null, subcarteras: [] });
    expect(s.idoneidad).toMatchObject({
      perfilRiesgo: '2/7', volatilidad: { maximaPct: '5', carteraPct: '6.1' }, liquidez: { minimaPct: '10', carteraPct: '4' },
      concentracion: { cumple: false, maximoPct: '18', incumplen: [{ emisor: 'Emisor Uno', pct: '25' }] }, noIdoneos: ['Fondo Agresivo ES0000000001'],
    });
  });
});
