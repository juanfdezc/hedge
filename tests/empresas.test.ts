import { describe, expect, it } from 'vitest';
import { DETALLE_ATALAYA, FONDOS_INVENTADOS as F, fichaMensual, MIRADOR_INVENTADO, DETALLE_MIRADOR } from '../evals/kids';
import { leerDocumentoFondo } from '../src/ingesta/fondo';
import { reconocerConAyuda, seParecen, type ProponerEmpresas } from '../src/ingesta/empresas-asistido';
import { type CatalogoEmpresas, DatosLocales, type EmpresaConocida, EmpresasAprendidas, ejecutarHerramienta, ReconocedorEmpresas, type Candidato, type FuenteEmpresas } from '../src/herramientas';

const fuente = { texto: 'prueba', url: 'https://ejemplo.org' };
const E = (id: string, nombre: string, x: Partial<EmpresaConocida> = {}): EmpresaConocida => ({ id, nombre, alias: [], isins: [], tickers: [], figis: [], fuente, ...x });
const TABLA: CatalogoEmpresas = {
  descripcion: 'prueba', generado: '2026-12-13',
  empresas: [
    E('bbva', 'BBVA', { alias: ['Banco Bilbao Vizcaya Argentaria'], isins: ['ES0113211835'], figis: ['BBG000K9WD01'], oficial: 'BANCO BILBAO VIZCAYA ARGENTA' }),
    E('santander', 'Santander', { alias: ['Banco Santander'], isins: ['ES0113900J37'], figis: ['BBG000K8N9P0'] }),
    E('inditex', 'Inditex', { alias: ['Industria de Diseño Textil'], isins: ['ES0148396007'], figis: ['BBG000C8D3H5'] }),
    E('alphabet', 'Alphabet', { alias: ['Google'], isins: ['US02079K3059', 'US02079K1079'], figis: ['BBG009S39JX6', 'BBG009S3NB30'] }),
    E('repsol', 'Repsol', { isins: ['ES0173516115'], figis: ['BBG000BGB5Y7'] }),
  ],
};

const ok = <T,>(r: { ok: boolean; datos?: T }) => {
  expect(r.ok).toBe(true);
  return r.datos as T & Record<string, any>;
};

describe('qué empresa es cada nombre (decisión 68)', () => {
  const rec = new ReconocedorEmpresas(TABLA);
  const misma = (a: string, b: string) => rec.misma(rec.reconocer(a), rec.reconocer(b));

  it('reconoce la misma empresa escrita de formas distintas, con la tabla', () => {
    expect(misma('Acc BBVA', 'Banco Bilbao Vizcaya Argentaria SA')).toBe(true);
    expect(misma('Acc Santander', 'Banco Santander, S.A.')).toBe(true);
    expect(misma('Acc Inditex', 'Industria de Diseno Textil SA')).toBe(true);
    expect(misma('Alphabet Inc Class A', 'Alphabet Inc Class C')).toBe(true);
    expect(rec.reconocer('Banco Bilbao Vizcaya Argentaria, S.A.').via).toBe('tabla');
  });

  it('no confunde empresas que se parecen', () => {
    expect(misma('Santander Consumer Finance', 'Banco Santander SA')).toBe(false);
    expect(misma('Acc BBVA', 'Acc Santander')).toBe(false);
    expect(rec.reconocer('Entidad Financiera').via).toBe('nombre');
  });

  it('por el ISIN gana a cualquier nombre, y el nombre oficial cortado de OpenFIGI también vale', () => {
    const r = rec.reconocer('Una acción con un nombre raro', 'ES0113211835');
    expect([r.via, r.empresa?.id]).toEqual(['isin', 'bbva']);
    const sinOficial = new ReconocedorEmpresas({ ...TABLA, empresas: [E('bbva', 'BBVA', { oficial: 'BANCO BILBAO VIZCAYA ARGENTA' })] });
    expect(sinOficial.reconocer('Banco Bilbao Vizcaya Argentaria').empresa?.id).toBe('bbva');
  });

  it('una clave que la tabla da a dos empresas no se usa', () => {
    const r = new ReconocedorEmpresas({ ...TABLA, empresas: [E('a', 'Nordic Bank'), E('b', 'Otra', { alias: ['Nordic Bank'] })] });
    expect(r.ambiguas).toEqual(['nordic bank']);
    expect(r.reconocer('Nordic Bank').via).toBe('nombre');
  });

  it('seParecen acepta el nombre cortado y no un parecido de una palabra', () => {
    expect(seParecen('BANCO BILBAO VIZCAYA ARGENTA', 'Banco Bilbao Vizcaya Argentaria SA')).toBe(true);
    expect(seParecen('GOLAR LNG LTD', 'Golar LNG')).toBe(true);
    expect(seParecen('BANCO SANTANDER SA', 'Santander Consumer Finance')).toBe(false);
  });
});

describe('lo que el código no reconoce: fuente externa y modelo, comprobados', () => {
  const c = (nombre: string, ticker: string, mercado: string, figi: string): Candidato => ({ nombre, ticker, mercado, figi, tipo: 'Common Stock' });
  const figi: FuenteEmpresas = {
    nombre: 'OpenFIGI', url: 'https://www.openfigi.com',
    porIsin: async () => [],
    porTicker: async (t, m) => (t === '9988' && m === 'HK' ? [c('ALIBABA GROUP HOLDING-SW', '9988', 'HK', 'BBG00MY5ZW08')] : []),
    buscar: async (q) => ({
      'Golar LNG': [{ ...c('GOLAR LNG LTD', 'GLO', 'NO', 'BBG000BHRB41'), clase: 'BBG001S5Q8X1' }, { ...c('GOLAR LNG LTD', 'GLNG', 'US', 'BBG000K3TVH8'), clase: 'BBG001S5Q8X1' }],
      'Alibaba Group': [c('ALIBABA GROUP HOLDING-SP ADR', 'BABA', 'US', 'BBG006G2JVL2'), c('ALIBABA GROUP HOLDING-SW', '9988', 'HK', 'BBG00MY5ZW08')],
      'Banco Bilbao Vizcaya Argentaria Compañía': [],
    } as Record<string, Candidato[]>)[q] ?? [],
  };
  const llamadas: string[][] = [];
  const modelo: ProponerEmpresas = async (nombres) => {
    llamadas.push(nombres);
    return {
      modelo: 'modelo-de-prueba',
      propuestas: nombres.map((nombre) => ({
        nombre,
        empresa: nombre.startsWith('BBVA') ? 'bbva' : null,
        nueva: nombre === 'Alibaba Group' ? { nombre: 'Alibaba Group Holding', ticker: '9988', mercado: 'HK' } : nombre === 'Inventada Corp' ? { nombre: 'Inventada', ticker: 'XXXX', mercado: 'US' } : null,
        seguro: !nombre.startsWith('BBVA'),
      })),
    };
  };

  it('OpenFIGI primero; el modelo para el resto; lo que nada confirma queda como propuesta', async () => {
    const aprendidas = new EmpresasAprendidas();
    const reconocedor = await ReconocedorEmpresas.con(TABLA, aprendidas);
    const r = await reconocerConAyuda(['Repsol, S.A.', 'Golar LNG', 'Alibaba Group', 'BBVA Bancomer', 'Entidad Financiera', 'Inventada Corp'], {
      reconocedor, aprendidas, tabla: TABLA.empresas, fuente: figi, proponer: modelo,
    });
    expect(r.conocidas).toBe(1);
    // Golar: un solo valor en OpenFIGI. Alibaba: dos (ADR y Hong Kong), así que lo decide el modelo y OpenFIGI lo confirma.
    expect(r.verificadas.sort()).toEqual(['Alibaba Group', 'Golar LNG']);
    // BBVA Bancomer: el modelo no está seguro. Inventada: su ticker no existe.
    expect(r.propuestas.sort()).toEqual(['BBVA Bancomer', 'Inventada Corp']);
    expect(r.sinReconocer).toEqual(['Entidad Financiera']);
    // Al modelo solo le llegan los nombres que ni el código ni OpenFIGI reconocen.
    expect(llamadas.at(-1)).toEqual(['Alibaba Group', 'BBVA Bancomer', 'Entidad Financiera', 'Inventada Corp']);
    // Desde ahora, sin red ni modelo: lo verificado vale; lo propuesto, no, hasta que la gestora lo apruebe.
    // El reconocedor es una foto de lo aprendido cuando se armó: el de antes no sabe nada de esto; uno nuevo, sí.
    expect(reconocedor.reconocer('Golar LNG Ltd').via).toBe('nombre');
    const despues = await ReconocedorEmpresas.con(TABLA, aprendidas);
    expect(despues.reconocer('Golar LNG Ltd').via).toBe('aprendida');
    expect(despues.reconocer('BBVA Bancomer').via).toBe('nombre');
    await aprendidas.decidir((await aprendidas.buscar('BBVA Bancomer'))!.clave, 'aprobada');
    const aprobado = await ReconocedorEmpresas.con(TABLA, aprendidas);
    expect(aprobado.reconocer('BBVA Bancomer').empresa?.id).toBe('bbva');
    expect(aprobado.reconocer('BBVA Bancomer').como).toMatch(/aprobado por la gestora/);
  });

  it('sin fuente externa nada se da por comprobado: todo lo del modelo espera a la gestora', async () => {
    const aprendidas = new EmpresasAprendidas();
    const r = await reconocerConAyuda(['Alibaba Group'], { reconocedor: await ReconocedorEmpresas.con(TABLA, aprendidas), aprendidas, tabla: TABLA.empresas, fuente: null, proponer: modelo });
    expect([r.verificadas, r.propuestas]).toEqual([[], ['Alibaba Group']]);
  });

  it('sin modelo ni fuente, solo dice qué no reconoce', async () => {
    const aprendidas = new EmpresasAprendidas();
    const r = await reconocerConAyuda(['Golar LNG', 'Repsol'], { reconocedor: await ReconocedorEmpresas.con(TABLA, aprendidas), aprendidas, tabla: TABLA.empresas });
    expect(r).toEqual({ conocidas: 1, verificadas: [], propuestas: [], sinReconocer: ['Golar LNG'] });
  });
});

describe('en el solapamiento, con la tabla de empresas de verdad', () => {
  it('dos fichas que escriben BBVA e Inditex de forma distinta se pisan en ellas', async () => {
    const datos = await DatosLocales.crear();
    const tabla = await datos.empresas();
    expect(tabla?.empresas.length).toBeGreaterThan(100);
    const uno = { ...DETALLE_ATALAYA, posiciones: [['Banco Bilbao Vizcaya Argentaria SA', '4,0'], ['Industria de Diseno Textil SA', '3,0'], ['Golar LNG', '2,0']] as [string, string][] };
    const otro = { ...DETALLE_MIRADOR, posiciones: [['BBVA', '5,0'], ['Inditex', '2,5'], ['Shell plc', '2,0']] as [string, string][] };
    for (const [n, b] of [['uno.pdf', await fichaMensual(F.valor, uno)], ['otro.pdf', await fichaMensual(MIRADOR_INVENTADO, otro)]] as const) {
      await datos.fondosSubidos!.guardar('lucia-m', n, (await leerDocumentoFondo(n, b)).doc!, b);
    }
    const d = ok(await ejecutarHerramienta('solapamiento_fondos', {}, { datos, cliente: 'lucia-m' }));
    const p = d.pares[0].posiciones;
    expect(p.comunes.map((x: any) => x.empresa).sort()).toEqual(['BBVA', 'Inditex']);
    expect(p.comunes[0].comoLaLlama).toBeDefined();
    expect(p.comunes.every((x: any) => /tabla de empresas/.test(x.reconocida))).toBe(true);
  });

  it('una acción comprada en el extracto cuenta como «ya la tienes», por su ISIN', async () => {
    const datos = await DatosLocales.crear();
    await datos.agregarCliente({
      alias: 'prueba-acciones', perfil: 'moderado',
      carteras: [{
        id: 'prueba-acciones', nombre: 'Cartera de prueba', servicio: 'no_asesorada', servicioSupuesto: false,
        movimientos: {
          fichero: 'prueba.xlsx',
          movimientos: [
            { fila: 2, fecha: '2026-01-10', tipo: 'Ingreso', isin: null, producto: 'Efectivo', participaciones: null, precio: null, importe: '5000.00', comision: '0', retencion: '0' },
            { fila: 3, fecha: '2026-01-12', tipo: 'Compra', isin: 'ES0113211835', producto: 'BBVA', participaciones: '300', precio: '12.50', importe: '-3750.00', comision: '0', retencion: '0' },
          ],
        },
      }],
    }, { ES0113211835: { nombre: 'BBVA', tipo: 'etf', cotiza: true, clase: 'renta_variable' } });
    const b = await fichaMensual(F.valor, { ...DETALLE_ATALAYA, posiciones: [['Banco Bilbao Vizcaya Argentaria SA', '4,0'], ['Repsol', '3,0']] });
    await datos.fondosSubidos!.guardar('prueba-acciones', 'f.pdf', (await leerDocumentoFondo('f.pdf', b)).doc!, b);
    const d = ok(await ejecutarHerramienta('solapamiento_fondos', { con_mi_cartera: true }, { datos, cliente: 'prueba-acciones' }));
    const t = d.conTuCartera[0];
    expect(t.coinciden).toHaveLength(1);
    expect(t.coinciden[0].reconocida).toMatch(/ISIN/);
  });
});

describe('una empresa que cambió de ISIN (Ferrovial se fue a los Países Bajos en 2023)', () => {
  it('la reconoce por su ISIN de hoy y, con el de antes, por su nombre', async () => {
    const d = await DatosLocales.crear();
    const rec = new ReconocedorEmpresas(await d.empresas());
    const hoy = rec.reconocer('FERROVIAL SE', 'NL0015001FS8');
    expect([hoy.via, hoy.empresa?.id]).toEqual(['isin', 'ferrovial']);
    // Un extracto antiguo trae el ISIN español, que ya no cotiza: no está en la tabla, pero el nombre sí.
    for (const n of ['Ferrovial, S.A.', 'Acc Ferrovial', 'FERROVIAL NV', 'Ferrovial SE']) {
      const r = rec.reconocer(n, 'ES0118900010');
      expect([n, r.via, r.empresa?.id]).toEqual([n, 'tabla', 'ferrovial']);
    }
    expect(rec.misma(rec.reconocer('Ferrovial, S.A.', 'ES0118900010'), hoy)).toBe(true);
  });
});
