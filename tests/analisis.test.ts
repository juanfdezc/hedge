import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { DETALLE_ATALAYA, DETALLE_MIRADOR, FONDOS_INVENTADOS as F, kidCompleto, MIRADOR_INVENTADO, fichaMensual } from '../evals/kids';
import { costeInflacion, D, deflactar, inflacionEntre } from '../src/motor';
import { leerDocumentoFondo } from '../src/ingesta/fondo';
import { DatosLocales, ejecutarHerramienta } from '../src/herramientas';
import { claveEmpresa, mismaEmpresa } from '../src/herramientas/empresas';
import { ejecutarHerramientaGestor } from '../src/herramientas/gestor';
import { indiceIpc, leerIpcIne, leerTiposBce, tipoCambio } from '../src/herramientas/publicos';
import type { Cifra, ResultadoHerramienta } from '../src/herramientas/tipos';

type Ok = Extract<ResultadoHerramienta, { ok: true }>;
const ok = (r: ResultadoHerramienta): Ok => {
  if (!r.ok) throw new Error(`${r.motivo}: ${r.mensaje}`);
  return r;
};
const cifra = (r: Ok, id: string): Cifra => {
  const c = r.cifras.find((x) => x.id === id);
  if (!c) throw new Error(`No está la cifra ${id}: ${r.cifras.map((x) => x.id).join(', ')}`);
  return c;
};
const v = (r: Ok, id: string) => cifra(r, id).valor;

describe('Datos públicos (decisión 67)', () => {
  it('lee el IPC del INE y los tipos del BCE, y usa el último mes publicado', () => {
    const s = leerIpcIne([{ COD: 'IPC290751', Nombre: 'Total Nacional. Índice general. Índice.', Data: [
      { Anyo: 2026, FK_Periodo: 9, Valor: 105.1 }, { Anyo: 2026, FK_Periodo: 10, Valor: 105.651 },
    ] }], '2026-12-13');
    expect(s.meses['2026-10']).toBe('105.651');
    expect(indiceIpc(s, '2026-12-01')).toEqual({ mes: '2026-10', valor: new Decimal('105.651') });
    expect(indiceIpc(s, '2026-01-01')).toBeNull();
    const t = leerTiposBce('KEY,FREQ,CURRENCY,TIME_PERIOD,OBS_VALUE\nEXR.M.USD.EUR.SP00.E,M,USD,2026-11,1.0894\nEXR.M.USD.EUR.SP00.E,M,USD,2026-10,1.1172\n', '2026-12-13');
    expect(tipoCambio(t, 'USD', '2026-12-13')?.valor.toString()).toBe('1.0894');
    expect(tipoCambio(t, 'EUR', '2026-12-13')).toBeNull();
  });

  it('las cuentas de la inflación: rentabilidad real y lo que se come de cada aportación', () => {
    // Gana un 10 % con un 4 % de inflación: un 5,77 % de verdad.
    expect(deflactar(D('0.10'), D('0.04')).toFixed(4)).toBe('0.0577');
    const serie: Record<string, Decimal> = { '2025-01': D(100), '2025-07': D(102), '2026-01': D(104) };
    const ipc = (f: string) => (serie[f.slice(0, 7)] ? { mes: f.slice(0, 7), valor: serie[f.slice(0, 7)]! } : null);
    expect(inflacionEntre('2025-01-15', '2026-01-10', ipc)?.inflacion.toFixed(2)).toBe('0.04');
    // 1.000 € en enero (×1,04) y 1.020 € en julio (×104/102): 40 € + 20 €.
    const c = costeInflacion([{ fecha: '2025-01-15', importe: D(1000) }, { fecha: '2025-07-01', importe: D(1020) }], '2026-01-31', ipc)!;
    expect(c.euros.toFixed(2)).toBe('60.00');
    expect(c.aportadoEnEurosDeHoy.toFixed(2)).toBe('2080.00');
  });
});

describe('rentabilidad_real', () => {
  it('Lucía: su 20,8 % se queda en un 15,4 % después de la inflación, y la inflación se comió 1.080,92 €', async () => {
    const datos = await DatosLocales.crear();
    const r = ok(await ejecutarHerramienta('rentabilidad_real', {}, { datos, cliente: 'lucia-m' }));
    expect(v(r, 'real.lucia.inflacion')).toBe('4.7');
    expect(v(r, 'real.lucia.dinero.nominal')).toBe('20.8');
    expect(v(r, 'real.lucia.dinero.real')).toBe('15.4');
    expect(v(r, 'real.lucia.productos.real')).toBe('14.4');
    expect(v(r, 'real.lucia.inflacion_euros')).toBe('1080.92');
    expect(v(r, 'real.lucia.ganancia_real')).toBe('3629.12');
    expect(v(r, 'real.lucia.liquidez_perdida')).toBe('-43.02');
    // La inflación cita al INE con su enlace.
    expect(cifra(r, 'real.lucia.inflacion').evidencias).toContainEqual(expect.objectContaining({ tipo: 'publico', organismo: 'INE', url: expect.stringContaining('ine.es') }));
  });

  it('Cliente B, solo con el informe: la rentabilidad del año del banco frente al IPC del año', async () => {
    const datos = await DatosLocales.crear();
    const r = ok(await ejecutarHerramienta('rentabilidad_real', {}, { datos, cliente: 'cliente-b' }));
    expect(v(r, 'real.b-asesorada.inflacion')).toBe('4.3');
    expect(v(r, 'real.b-asesorada.real')).toBe('-1.1');
    expect(v(r, 'real.b-no-asesorada.real')).toBe('9.1');
    expect(cifra(r, 'real.b-asesorada.nominal').evidencias[0]).toMatchObject({ tipo: 'pdf' });
  });
});

describe('exposicion_divisas', () => {
  it('Lucía: lo de fuera del euro mirando dentro de cada fondo, y lo que no se sabe se dice', async () => {
    const datos = await DatosLocales.crear();
    const r = ok(await ejecutarHerramienta('exposicion_divisas', {}, { datos, cliente: 'lucia-m' }));
    expect(v(r, 'divisas.usd.euros')).toBe('17438.25');
    expect(v(r, 'divisas.fuera.euros')).toBe('18764.12');
    // La mezcla de países del MSCI World (parte en euros) no cuenta fuera del euro ni se mueve con una divisa.
    expect(r.cifras.find((c) => c.id === 'divisas.varias.sensibilidad')).toBeUndefined();
    const d = r.datos as { sinDato: { isin: string }[] };
    expect(d.sinDato.map((x) => x.isin)).toEqual(['IE0007987708']);
    expect(cifra(r, 'divisas.usd.tipo').evidencias).toContainEqual(expect.objectContaining({ organismo: 'BCE' }));
    expect(cifra(r, 'divisas.usd.euros').evidencias).toContainEqual(expect.objectContaining({ organismo: 'MSCI' }));
  });

  it('Cliente B: el reparto del informe del banco, que cuadra con su total fuera del euro', async () => {
    const datos = await DatosLocales.crear();
    const r = ok(await ejecutarHerramienta('exposicion_divisas', { variacion: 10 }, { datos, cliente: 'cliente-b' }));
    expect(v(r, 'divisas.fuera.euros')).toBe('465891.25');
    expect(v(r, 'divisas.jpy.euros')).toBe('39245.73');
    expect(D(v(r, 'divisas.usd.sensibilidad')).toFixed(2)).toBe('31334.96');
  });
});

describe('calendario_rentas', () => {
  it('Cliente B: los intereses del depósito fecha a fecha y lo que devuelve al vencer', async () => {
    const datos = await DatosLocales.crear();
    const r = ok(await ejecutarHerramienta('calendario_rentas', {}, { datos, cliente: 'cliente-b', hoy: '2026-12-13' }));
    expect(v(r, 'rentas.b-asesorada.deposito.2026-12-23.bruto')).toBe('410.96');
    expect(v(r, 'rentas.b-asesorada.deposito.2026-12-23.retencion')).toBe('78.08');
    expect(v(r, 'rentas.b-asesorada.deposito.2026-12-23.neto')).toBe('332.88');
    expect(v(r, 'rentas.b-asesorada.deposito.vence')).toBe('250000.00');
    expect(v(r, 'rentas.informe.rendimientos')).toBe('8123.52');
    const d = r.datos as { productos: { nombre: string; reparte: string }[] };
    expect(d.productos.find((p) => /Repsol/.test(p.nombre))?.reparte).toBe('puede_repartir');
  });

  it('Lucía: no tiene cobros con fecha y cuatro de sus productos acumulan; nunca inventa dividendos', async () => {
    const datos = await DatosLocales.crear();
    const r = ok(await ejecutarHerramienta('calendario_rentas', {}, { datos, cliente: 'lucia-m' }));
    const d = r.datos as { proximos: unknown[]; sinFechas?: string };
    expect(d.proximos).toEqual([]);
    expect(d.sinFechas).toBeTruthy();
    expect(v(r, 'rentas.acumulan')).toBe('4');
  });
});

describe('costes_en_el_tiempo', () => {
  it('Lucía: 44,84 € al año, como en costes_cartera, y lo que se llevan a 20 años', async () => {
    const datos = await DatosLocales.crear();
    const r = ok(await ejecutarHerramienta('costes_en_el_tiempo', { anios: 20 }, { datos, cliente: 'lucia-m' }));
    expect(v(r, 'costes_tiempo.total.un_anio')).toBe('44.84');
    expect(v(r, 'costes_tiempo.total.en_n')).toBe('880.31');
    // Cada año se cobra sobre lo que queda: menos que 20 veces lo de un año.
    expect(D(v(r, 'costes_tiempo.total.en_n')).lt(D('44.84').mul(20))).toBe(true);
  });

  it('el Cliente B: sin ISIN en el informe, lo dice', async () => {
    const datos = await DatosLocales.crear();
    const r = await ejecutarHerramienta('costes_en_el_tiempo', {}, { datos, cliente: 'cliente-b' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.mensaje).toMatch(/ISIN/);
  });
});

describe('fondo_frente_indice y solapamiento_fondos', () => {
  async function conFichas(cliente: string) {
    const datos = await DatosLocales.crear();
    for (const [nombre, bytes] of [['atalaya.pdf', await fichaMensual(F.valor, DETALLE_ATALAYA)], ['mirador.pdf', await fichaMensual(MIRADOR_INVENTADO, DETALLE_MIRADOR)]] as const) {
      await datos.fondosSubidos.guardar(cliente, nombre, (await leerDocumentoFondo(nombre, bytes)).doc!, bytes);
    }
    return datos;
  }

  it('Atalaya frente a su índice: lo batió 4 de 5 años, 3,1 puntos de media, con su coste al lado', async () => {
    const datos = await conFichas('lucia-m');
    const r = ok(await ejecutarHerramienta('fondo_frente_indice', { documento: 'atalaya' }, { datos, cliente: 'lucia-m' }));
    const p = r.cifras.find((c) => c.id.endsWith('.frente.anios_batido'))!;
    expect(p.valor).toBe('4');
    expect(r.cifras.find((c) => c.id.endsWith('.frente.diferencia_media'))?.valor).toBe('3.1');
    expect(r.cifras.find((c) => c.id.endsWith('.frente.2024.diferencia'))?.valor).toBe('-2.4');
    expect(r.cifras.find((c) => c.id.endsWith('.frente.tracking_error'))?.valor).toBe('6.40');
    expect(r.cifras.find((c) => c.id.endsWith('.frente.coste'))?.valor).toBe('1.75');
    expect(p.evidencias[0]).toMatchObject({ tipo: 'pdf' });
  });

  it('un KID no trae el índice: lo dice y pide la ficha mensual', async () => {
    const datos = await DatosLocales.crear();
    const bytes = await kidCompleto(F.valor, DETALLE_ATALAYA);
    await datos.fondosSubidos.guardar('lucia-m', 'kid.pdf', (await leerDocumentoFondo('kid.pdf', bytes)).doc!, bytes);
    const r = await ejecutarHerramienta('fondo_frente_indice', {}, { datos, cliente: 'lucia-m' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.mensaje).toMatch(/ficha comercial mensual/);
  });

  it('reconoce la misma empresa escrita de otra forma', () => {
    expect(mismaEmpresa(claveEmpresa('Repsol, S.A.'), claveEmpresa('Acc Repsol, S.a.'))).toBe(true);
    expect(mismaEmpresa(claveEmpresa('Samsung Electronics'), claveEmpresa('Samsung Electronics Co Ltd'))).toBe(true);
    expect(mismaEmpresa(claveEmpresa('Bayer'), claveEmpresa('Bayer AG'))).toBe(true);
    expect(mismaEmpresa(claveEmpresa('Shell plc'), claveEmpresa('Golar LNG'))).toBe(false);
  });

  it('Atalaya y Mirador se pisan en Repsol, Samsung y Bayer: un 10,1 % como mínimo', async () => {
    const datos = await conFichas('lucia-m');
    const r = ok(await ejecutarHerramienta('solapamiento_fondos', {}, { datos, cliente: 'lucia-m' }));
    expect(r.cifras.find((c) => c.id.endsWith('.comunes'))?.valor).toBe('3');
    expect(D(r.cifras.find((c) => c.id.endsWith('.solapamiento'))!.valor).toFixed(1)).toBe('10.1');
    expect(r.cifras.some((c) => c.id.endsWith('.sectores'))).toBe(true);
    const d = r.datos as { comparacion: Record<string, unknown>[] };
    expect(d.comparacion).toHaveLength(2);
  });

  it('con una sola ficha pide otra; con con_mi_cartera, el Cliente B ya tiene Repsol', async () => {
    const datos = await DatosLocales.crear();
    const bytes = await fichaMensual(F.valor, DETALLE_ATALAYA);
    await datos.fondosSubidos.guardar('cliente-b', 'atalaya.pdf', (await leerDocumentoFondo('atalaya.pdf', bytes)).doc!, bytes);
    expect((await ejecutarHerramienta('solapamiento_fondos', {}, { datos, cliente: 'cliente-b' })).ok).toBe(false);
    const r = ok(await ejecutarHerramienta('solapamiento_fondos', { con_mi_cartera: true }, { datos, cliente: 'cliente-b' }));
    const d = r.datos as { conTuCartera: { coinciden: { empresa: string }[] }[] };
    expect(d.conTuCartera[0]!.coinciden.map((x) => x.empresa)).toEqual(['Repsol']);
    expect(r.cifras.find((c) => c.id.endsWith('.tuyo'))?.valor).toBe('18141.76');
  });

  it('la gestora: las seis, con el cliente', async () => {
    const datos = await DatosLocales.crear();
    const ctx = { datos, gestor: 'marta-r', clientes: ['lucia-m', 'cliente-b'], hoy: '2026-12-13' };
    const real = ok(await ejecutarHerramientaGestor('rentabilidad_real', { cliente: 'lucia-m' }, ctx));
    expect(real.cifras.find((c) => c.id === 'lucia-m.real.lucia.inflacion_euros')?.valor).toBe('1080.92');
    expect(ok(await ejecutarHerramientaGestor('calendario_rentas', { cliente: 'cliente-b' }, ctx)).cifras.length).toBeGreaterThan(0);
    expect((await ejecutarHerramientaGestor('exposicion_divisas', { cliente: 'pablo-r' }, ctx)).ok).toBe(false);
  });

  it('aislamiento: exposicion_divisas de la gestora nunca lee fichas privadas subidas por el cliente', async () => {
    const datos = await DatosLocales.crear();
    const bytes = await fichaMensual({ ...F.valor, isin: 'IE00B03HCZ61' }, DETALLE_ATALAYA);
    const doc = (await leerDocumentoFondo('privada-lucia.pdf', bytes)).doc!;
    await datos.fondosSubidos.guardar('lucia-m', 'privada-lucia.pdf', doc, bytes);
    const r = ok(await ejecutarHerramientaGestor('exposicion_divisas', { cliente: 'lucia-m' }, { datos, gestor: 'marta-r', clientes: ['lucia-m'], hoy: '2026-12-13' }));
    expect(JSON.stringify(r)).not.toContain('privada-lucia.pdf');
    expect(JSON.stringify(r)).not.toContain('que subiste');
  });
});
