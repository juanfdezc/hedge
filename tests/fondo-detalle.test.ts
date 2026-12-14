import { describe, expect, it } from 'vitest';
import { BONOS_INVENTADO, DETALLE_ATALAYA, FONDOS_INVENTADOS as F, factsheetIngles, fichaBonos, fichaMensual, kidCompleto } from '../evals/kids';
import { leerDocumentoFondo, numeroDe } from '../src/ingesta';

const dato = (d: { detalle: { datos: { id: string; valor: string }[] } }, id: string) => d.detalle.datos.find((x) => x.id === id)?.valor;

describe('Todo lo que trae la ficha de un fondo (decisión 66)', () => {
  it('lee los números como los escribe cada documento', () => {
    expect(numeroDe('7,270', true)).toBe('7270');
    expect(numeroDe('-27.30')).toBe('-27.30');
    expect(numeroDe('18,09')).toBe('18.09');
    expect(numeroDe('10.540', true)).toBe('10540');
    expect(numeroDe('1.234,56', true)).toBe('1234.56');
    expect(numeroDe('1,234.56', true)).toBe('1234.56');
    expect(numeroDe('−0,6')).toBe('-0.6');
    expect(numeroDe('10 000', true)).toBe('10000');
    expect(numeroDe('(2,5)')).toBe('-2.5');
  });

  it('el KID: los cuatro escenarios a 1 año y al plazo, el depositario, el artículo 8 y la acumulación', async () => {
    const d = (await leerDocumentoFondo('kid.pdf', await kidCompleto(F.valor, DETALLE_ATALAYA))).doc!;
    const e = d.detalle.escenarios!;
    expect(e.inversion).toBe('10000');
    expect(e.divisa).toBe('EUR');
    expect(e.plazos).toEqual(['1', '5']);
    expect(e.filas.map((f) => f.id)).toEqual(['tension', 'desfavorable', 'moderado', 'favorable']);
    expect(e.filas[0]).toEqual({ id: 'tension', importes: ['3120', '2480'], pcts: ['-68.80', '-24.33'] });
    expect(e.filas[3]).toEqual({ id: 'favorable', importes: ['14950', '19870'], pcts: ['49.50', '14.72'] });
    expect(e.pagina).toBe(1);
    expect(dato(d, 'depositario')).toBe('Banco Depositario Inventado, S.A');
    expect(dato(d, 'sfdr')).toBe('8');
    expect(dato(d, 'rendimientos')).toMatch(/acumulación/);
    expect(dato(d, 'domicilio')).toBe('España');
    // Lo de antes sigue igual.
    expect(d.riesgo?.valor).toBe(5);
    expect(d.costes.corrientes?.valor).toBe('1.75');
  });

  it('un KID con los números a la inglesa («7,270 EUR», «-27.30%») da los mismos escenarios', async () => {
    const ingles = {
      ...DETALLE_ATALAYA,
      inversion: '10,000 EUR',
      escenarios: {
        tension: [['3,120 EUR', '2,480 EUR'], ['-68.80%', '-24.33%']],
        desfavorable: [['7,640 EUR', '8,910 EUR'], ['-23.60%', '-2.28%']],
        moderado: [['10,610 EUR', '14,230 EUR'], ['6.10%', '7.31%']],
        favorable: [['14,950 EUR', '19,870 EUR'], ['49.50%', '14.72%']],
      },
    } satisfies typeof DETALLE_ATALAYA;
    const d = (await leerDocumentoFondo('kid.pdf', await kidCompleto(F.valor, ingles))).doc!;
    expect(d.detalle.escenarios!.inversion).toBe('10000');
    expect(d.detalle.escenarios!.filas[2]).toEqual({ id: 'moderado', importes: ['10610', '14230'], pcts: ['6.10', '7.31'] });
  });

  it('la ficha mensual: rentabilidades por año y acumuladas, posiciones, repartos y datos del fondo', async () => {
    const d = (await leerDocumentoFondo('ficha.pdf', await fichaMensual(F.valor, DETALLE_ATALAYA))).doc!;
    expect(d.nombre).toMatchObject({ valor: 'Atalaya Valor Internacional FI', pagina: 1 });
    const det = d.detalle;
    expect(det.porAnio?.filas.slice(0, 2)).toEqual([{ anio: 2026, fondo: '14.85', indice: '9.40' }, { anio: 2025, fondo: '21.30', indice: '18.02' }]);
    expect(det.porAnio?.filas).toHaveLength(5);
    expect(det.acumuladas?.filas.map((f) => [f.id, f.fondo, f.indice])).toEqual([
      ['en_el_anio', '14.85', null], ['1_anio', '17.42', '12.05'], ['3_anios', '48.90', '40.12'], ['5_anios', '71.35', '52.80'], ['desde_inicio', '132.60', '98.40'],
    ]);
    const lista = (id: string) => det.listas.find((l) => l.id === id);
    expect(lista('posiciones')?.filas.map((f) => f.nombre)).toEqual(['Golar LNG', 'Samsung Electronics', 'Repsol', 'Bayer', 'Alibaba Group']);
    expect(lista('posiciones')?.pagina).toBe(2);
    expect(lista('sectores')?.filas).toHaveLength(8);
    expect(lista('sectores')?.suma).toBe('100');
    expect(lista('paises')?.filas[0]).toEqual({ nombre: 'Reino Unido', peso: '18.2', indice: null });
    expect(lista('activos')?.filas.map((f) => f.peso)).toEqual(['95.8', '3.7', '0.5']);
    expect(dato(d, 'valor_liquidativo')).toBe('187.43');
    expect(dato(d, 'volatilidad')).toBe('14.20');
    expect(dato(d, 'sharpe')).toBe('0.85');
    expect(dato(d, 'tracking_error')).toBe('6.40');
    expect(dato(d, 'patrimonio')).toBe('412.5');
    expect(dato(d, 'lanzamiento')).toBe('2012-03-15');
    expect(dato(d, 'num_posiciones')).toBe('42');
    expect(dato(d, 'inversion_minima')).toBe('10');
    expect(dato(d, 'comision_deposito')).toBe('0.08');
    expect(dato(d, 'gestor')).toBe('Laura Inventada Ruiz');
    expect(dato(d, 'domicilio')).toBe('España');
    expect(dato(d, 'categoria')).toBe('Renta Variable Internacional');
    expect(d.detalle.sinLeer).toEqual([]);
  });

  it('una ficha en inglés con las rentabilidades en un gráfico de barras', async () => {
    const d = (await leerDocumentoFondo('fs.pdf', await factsheetIngles(F.calidad))).doc!;
    expect(d.nombre?.valor).toBe('Northwind Global Quality Fund I EUR Acc');
    expect(d.detalle.porAnio?.delGrafico).toBe(true);
    expect(d.detalle.porAnio?.filas[0]).toEqual({ anio: 2025, fondo: '9.3', indice: '11.0' });
    expect(d.detalle.porAnio?.filas.at(-1)).toEqual({ anio: 2021, fondo: '18.4', indice: '22.3' });
    expect(d.detalle.listas.find((l) => l.id === 'posiciones')?.filas[0]).toEqual({ nombre: 'Microsoft Corp', peso: '6.8', indice: null });
    expect(d.detalle.listas.find((l) => l.id === 'sectores')?.suma).toBe('100');
    expect(d.detalle.datos.find((x) => x.id === 'patrimonio')).toMatchObject({ valor: '1234.5', etiqueta: 'Patrimonio del fondo, en millones de EUR' });
    expect(dato(d, 'lanzamiento')).toBe('2014-03-15');
    expect(dato(d, 'volatilidad')).toBe('12.10');
    expect(dato(d, 'num_posiciones')).toBe('31');
    expect(dato(d, 'domicilio')).toBe('Luxembourg');
    expect(dato(d, 'sfdr')).toBe('8');
    expect(dato(d, 'rendimientos')).toMatch(/acumulación/);
  });

  it('un fondo de bonos: duración, TIR de la cartera, rating medio, reparto por rating y que reparte', async () => {
    const d = (await leerDocumentoFondo('bonos.pdf', await fichaBonos(BONOS_INVENTADO))).doc!;
    expect(d.nombre?.valor).toBe('Atalaya Renta Fija Flexible FI');
    expect(dato(d, 'duracion')).toBe('3.40');
    expect(dato(d, 'tir_cartera')).toBe('4.15');
    expect(dato(d, 'rating_medio')).toBe('BBB+');
    expect(dato(d, 'num_posiciones')).toBe('87');
    expect(dato(d, 'rendimientos')).toMatch(/distribución/);
    expect(d.detalle.listas.find((l) => l.id === 'rating')?.filas.map((f) => f.nombre)).toEqual(['AAA', 'AA', 'A', 'BBB', 'BB', 'Liquidez']);
    expect(d.clase?.valor).toBe('renta_fija');
  });

  it('un reparto que suma más de 100 no se usa: se dice', async () => {
    const roto = { ...DETALLE_ATALAYA, sectores: [['Energía', '62,4'], ['Materiales', '55,1']] as [string, string][] };
    const d = (await leerDocumentoFondo('ficha.pdf', await fichaMensual(F.valor, roto))).doc!;
    expect(d.detalle.listas.find((l) => l.id === 'sectores')).toBeUndefined();
    expect(d.avisos.join(' ')).toMatch(/reparto por sectores.*suman más de 100/);
  });
});

import { nuevaConversacion } from '../src/agente/bucle';
import { responderPlantilla } from '../src/agente/plantillas';
import { DatosLocales, ejecutarHerramienta } from '../src/herramientas';
import { ejecutarHerramientaGestor } from '../src/herramientas/gestor';

describe('analizar_fondo y buscar_en_fondo con todo el documento', () => {
  async function subir(cliente: string, bytes: Uint8Array, nombre = 'ficha.pdf') {
    const datos = await DatosLocales.crear();
    const f = await datos.fondosSubidos.guardar(cliente, nombre, (await leerDocumentoFondo(nombre, bytes)).doc!, bytes);
    return { datos, f };
  }

  it('cada escenario, rentabilidad, peso y dato es una cifra con su página', async () => {
    const { datos, f } = await subir('lucia-m', await kidCompleto(F.valor, DETALLE_ATALAYA), 'kid.pdf');
    const r = await ejecutarHerramienta('analizar_fondo', {}, { datos, cliente: 'lucia-m' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const c = (fin: string) => r.cifras.find((x) => x.id.endsWith(fin));
    expect(c('escenarios.tension.2.importe')).toMatchObject({ valor: '2480.00', unidad: 'EUR', evidencias: [{ tipo: 'pdf', fichero: f.fichero, pagina: 1 }] });
    expect(c('escenarios.favorable.1.anual')).toMatchObject({ valor: '49.50', unidad: '%' });
    expect((r.datos as any).escenarios.filas[2].columnas[1]).toEqual({ tras: '5 años', recibiria: '14230.00', alAnio: '7.31' });
    expect(r.avisos.join(' ')).toMatch(/ilustraciones del documento, nunca como lo que va a pasar/);
    const t = await responderPlantilla(nuevaConversacion(), `fondo:${f.id}`, { datos, cliente: 'lucia-m', hoy: '2026-12-13' });
    expect(t.auditoria.ok).toBe(true);
    expect(t.texto).toMatch(/\*\*Escenarios del KID\*\* para 10\.000,00 € invertidos/);
    expect(t.texto).toMatch(/Tensión \(mercados en crisis\) \| 3\.120,00 € \(−68,80 % al año\) \| 2\.480,00 € \(−24,33 % al año\)/);
    expect(t.texto).toMatch(/Depositario \| Banco Depositario Inventado/);
    expect(t.texto).toMatch(/artículo 8/);
  });

  it('la ficha mensual en la respuesta fija: rentabilidades, composición y datos, sin bloquear', async () => {
    const { datos, f } = await subir('diego-s', await fichaMensual(F.valor, DETALLE_ATALAYA));
    const t = await responderPlantilla(nuevaConversacion(), `fondo:${f.id}`, { datos, cliente: 'diego-s', hoy: '2026-12-13' });
    expect(t.auditoria.ok).toBe(true);
    expect(t.texto).toMatch(/\| 2025 \| 21,30 % \| 18,02 % \|/);
    expect(t.texto).toMatch(/\| Desde el inicio \| 132,60 % \| 98,40 % \|/);
    expect(t.texto).toMatch(/\| Golar LNG \| 4,6 % \|/);
    expect(t.texto).toMatch(/Reparto por sectores\*\* \(las 8 filas, en la p\. 2\)/);
    expect(t.texto).toMatch(/Volatilidad \| 14,20 %/);
    expect(t.texto).toMatch(/Patrimonio del fondo, en millones de EUR \| 412,5/);
    expect(t.texto).toMatch(/Fecha de lanzamiento \| 15\/03\/2012/);
    expect(t.texto).toMatch(/rentabilidades pasadas: no garantizan/);
    // Las cifras del texto están todas citadas: el chat las subraya y abren su página.
    expect(t.cifrasCitadas.some((x) => x.id.endsWith('sectores.1') && x.evidencias[0]?.tipo === 'pdf')).toBe(true);
  });

  it('buscar_en_fondo encuentra lo que el análisis no trae, con su página y sus cifras', async () => {
    const { datos, f } = await subir('lucia-m', await kidCompleto(F.valor, DETALLE_ATALAYA), 'kid.pdf');
    const r = await ejecutarHerramienta('buscar_en_fondo', { consulta: '¿qué pasa si la gestora no puede pagar?' }, { datos, cliente: 'lucia-m' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((r.datos as any).resultados[0].pagina).toBe(2);
    expect((r.datos as any).resultados[0].extracto).toMatch(/depositario/);
    const costes = await ejecutarHerramienta('buscar_en_fondo', { consulta: 'costes de operación' }, { datos, cliente: 'lucia-m' });
    expect(costes.ok && costes.cifras.some((c) => c.valor === '0.12' && c.evidencias[0]?.tipo === 'pdf' && (c.evidencias[0] as any).fichero === f.fichero)).toBe(true);
    const nada = await ejecutarHerramienta('buscar_en_fondo', { consulta: 'criptomonedas' }, { datos, cliente: 'lucia-m' });
    expect(nada.ok && nada.avisos.join(' ')).toMatch(/No he encontrado nada/);
    // Otro cliente no busca en lo que subió Lucía; la gestora busca en lo suyo.
    expect((await ejecutarHerramienta('buscar_en_fondo', { consulta: 'depositario' }, { datos, cliente: 'pablo-r' })).ok).toBe(false);
    const bytes = await fichaBonos(BONOS_INVENTADO);
    await datos.fondosSubidos.guardar('marta-r', 'bonos.pdf', (await leerDocumentoFondo('bonos.pdf', bytes)).doc!, bytes);
    const g = await ejecutarHerramientaGestor('buscar_en_fondo', { consulta: 'rating medio' }, { datos, gestor: 'marta-r', clientes: ['lucia-m'], hoy: '2026-12-13' });
    expect(g.ok && (g.datos as any).resultados[0].extracto).toMatch(/BBB\+/);
  });
});
