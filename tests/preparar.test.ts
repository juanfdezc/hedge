import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import productosJson from '../datos/productos.json';
import { type Catalogo, clasificarProducto, leerExcel, prepararExtracto, servicioDe } from '../src/ingesta';

const catalogo = productosJson.productos as Catalogo;
const leer = (ruta: string) => new Uint8Array(readFileSync(new URL(ruta, import.meta.url)));

describe('Clasificación de productos fuera del catálogo', () => {
  it('deduce tipo, si cotiza y clase por el nombre', () => {
    expect(clasificarProducto('Vanguard Global Bond Index Fund EUR Hedged Acc', false)).toMatchObject({ tipo: 'fondo', cotiza: false, clase: 'renta_fija' });
    expect(clasificarProducto('iShares Core MSCI EM IMI UCITS ETF (Xetra: EIMI)', true)).toMatchObject({ nombre: 'iShares Core MSCI EM IMI UCITS ETF', tipo: 'etf', cotiza: true, clase: 'renta_variable' });
    expect(clasificarProducto('Xetra-Gold ETC', true)).toMatchObject({ tipo: 'etc', cotiza: true, clase: 'oro' });
    expect(clasificarProducto('Carmignac Sécurité AW EUR Acc', false)).toMatchObject({ tipo: 'fondo', clase: 'renta_fija' });
    expect(clasificarProducto('Fondo X Retorno Absoluto', false)).toMatchObject({ clase: 'alternativos', clasificacion_supuesta: true });
  });

  it('entiende el tipo de servicio en texto libre', () => {
    expect(servicioDe('No asesorada (solo ejecución)')).toBe('no_asesorada');
    expect(servicioDe('Gestión discrecional de carteras')).toBe('discrecional');
    expect(servicioDe('Asesoramiento independiente')).toBe('asesorada');
    expect(servicioDe('otra cosa')).toBeUndefined();
  });
});

describe('Carga del Excel de Lucía', () => {
  it('da las mismas cifras que el motor y marca el servicio como supuesto', async () => {
    const contenido = leer('../datos/lucia/Movimientos de la cartera.xlsx');
    const prep = prepararExtracto(contenido, await leerExcel(contenido), catalogo, { nombreFichero: 'Movimientos de la cartera.xlsx' });
    expect(prep.errores).toEqual([]);
    expect(prep.resumen).toMatchObject({
      cliente: 'Lucía M. (cliente ficticia)', alias: 'lucia-m', perfil: 'moderado', cartera: 'Cartera de Lucía', servicio: 'asesorada (supuesto)',
      movimientos: 77, aportadoNeto: '24200.00', efectivo: '927.00', invertido: '27983.04', total: '28910.04', ganancia: '4710.04', productosNuevos: [],
    });
    // Misma huella que el fichero ya cargado en Supabase: al importarlo saldrá como duplicado.
    expect(prep.payload!.fichero.sha256).toBe('f6004c3d0ad845b914a327b5b0e1241e3cf60102878c81754c50d5881d24492b');
    expect(prep.payload!.cartera).toEqual({ nombre: 'Cartera de Lucía', servicio: 'asesorada', servicio_supuesto: true });
    expect(prep.payload!.instantaneas.map((i) => i.tipo)).toEqual(['valoracion', 'lotes', 'fiscal']);
  });
});

describe('Ejemplo nuevo (Pablo R.)', () => {
  it('importa un cliente con productos fuera del catálogo, venta con retención y traspaso', async () => {
    const contenido = leer('../datos/ejemplos/Movimientos Pablo R.xlsx');
    const prep = prepararExtracto(contenido, await leerExcel(contenido), catalogo, { nombreFichero: 'Movimientos Pablo R.xlsx' });
    expect(prep.errores).toEqual([]);
    expect(prep.resumen).toMatchObject({ alias: 'pablo-r', perfil: 'dinamico', servicio: 'no_asesorada', efectivo: '2575.25', total: '14996.42' });
    expect(prep.payload!.productos.map((p) => [p.isin, p.tipo, p.clase])).toEqual([
      ['IE00B03HD191', 'fondo', 'renta_variable'], ['IE00B18GC888', 'fondo', 'renta_fija'], ['IE00BKM4GZ66', 'etf', 'renta_variable'],
    ]);
    // La retención del fichero es el 19 % de la ganancia FIFO: no hay aviso de retención.
    expect(prep.avisos.filter((a) => a.mensaje.includes('retención'))).toEqual([]);
  });
});

describe('Errores que bloquean la carga', () => {
  async function excel(filas: unknown[][], cuenta?: [string, string][]) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Movimientos');
    ws.addRow(['Fecha', 'Tipo', 'ISIN', 'Producto', 'Participaciones', 'Precio', 'Divisa', 'Importe', 'Comisión', 'Retención IRPF']);
    filas.forEach((f) => ws.addRow(f));
    if (cuenta) cuenta.forEach((c) => wb.getWorksheet('Cuenta')?.addRow(c) ?? wb.addWorksheet('Cuenta').addRow(c));
    return new Uint8Array(await wb.xlsx.writeBuffer());
  }
  const d = (s: string) => new Date(`${s}T00:00:00Z`);

  it('pide el titular y el perfil si el fichero no los trae', async () => {
    const c = await excel([[d('2026-01-02'), 'Ingreso', null, 'Aportación', null, null, 'EUR', 100, 0, 0]]);
    const prep = prepararExtracto(c, await leerExcel(c), catalogo, { nombreFichero: 'x.xlsx' });
    expect(prep.payload).toBeNull();
    expect(prep.errores.map((e) => e.mensaje).join(' ')).toMatch(/falta el titular.*perfil de riesgo/s);
    const conDatos = prepararExtracto(c, await leerExcel(c), catalogo, { nombreFichero: 'x.xlsx', nombre: 'Ana P.', perfil: 'agresivo', servicio: 'discrecional' });
    expect(conDatos.errores).toEqual([]);
    expect(conDatos.payload!.cartera).toEqual({ nombre: 'Cartera de Ana', servicio: 'discrecional', servicio_supuesto: false });
  });

  it('no deja traspasar un ETF', async () => {
    const SEMIS = 'IE00BMC38736';
    const c = await excel([
      [d('2026-01-02'), 'Ingreso', null, 'Aportación', null, null, 'EUR', 1000, 0, 0],
      [d('2026-01-05'), 'Compra', SEMIS, 'VanEck Semiconductor UCITS ETF', 10, 50, 'EUR', 500, 2, 0],
      [d('2026-02-05'), 'Traspaso salida', SEMIS, 'VanEck Semiconductor UCITS ETF', 10, 55, 'EUR', 550, 0, 0],
      [d('2026-02-07'), 'Traspaso entrada', 'IE0007472115', 'Vanguard Euro Government Bond Index Fund', 2.75, 200, 'EUR', 550, 0, 0],
    ], [['Titular', 'Ana P.'], ['Perfil', 'Moderado']]);
    const prep = prepararExtracto(c, await leerExcel(c), catalogo, { nombreFichero: 'x.xlsx' });
    expect(prep.errores).toEqual([{ fila: 4, mensaje: `${SEMIS} cotiza (ETF): solo los fondos se traspasan sin tributar (LIRPF art. 94.1.a).` }]);
  });

  it('avisa si la retención no es el 19 % de la ganancia de un fondo', async () => {
    const MSCI = 'IE00BYX5NX33';
    const c = await excel([
      [d('2026-01-02'), 'Ingreso', null, 'Aportación', null, null, 'EUR', 1000, 0, 0],
      [d('2026-01-05'), 'Compra', MSCI, 'Fidelity MSCI World', 10, 50, 'EUR', 500, 0, 0],
      [d('2026-02-05'), 'Venta', MSCI, 'Fidelity MSCI World', 10, 60, 'EUR', 600, 0, 0],
    ], [['Titular', 'Ana P.'], ['Perfil', 'Moderado']]);
    const prep = prepararExtracto(c, await leerExcel(c), catalogo, { nombreFichero: 'x.xlsx' });
    expect(prep.errores).toEqual([]);
    expect(prep.avisos).toContainEqual({ fila: 4, mensaje: 'retención de 0.00 €; con la ganancia FIFO de 100.00 € serían 19.00 €' });
  });
});
