import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { DatosLocales } from '../src/herramientas';
import { carteraExcel, textoSeguroExcel } from '../src/informe';

let datos: DatosLocales;
beforeAll(async () => {
  datos = await DatosLocales.crear();
});

const HOY = '2026-12-17';

async function leerLibro(buf: Uint8Array): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
  return wb;
}

/** La fila de una hoja cuya primera celda con contenido (la columna B: la A es un margen) dice ese texto. */
function filaDe(ws: ExcelJS.Worksheet, texto: string): ExcelJS.Row {
  let hallada: ExcelJS.Row | undefined;
  ws.eachRow((row) => {
    if (!hallada && row.getCell(2).value === texto) hallada = row;
  });
  if (!hallada) throw new Error(`No hay ninguna fila «${texto}» en ${ws.name}.`);
  return hallada;
}

function todoTexto(wb: ExcelJS.Workbook): string {
  const partes: string[] = [];
  for (const ws of wb.worksheets) {
    ws.eachRow((row) => {
      row.eachCell((c) => {
        if (c.value instanceof Date) partes.push(c.value.toISOString().slice(0, 10));
        else if (c.value !== null && c.value !== undefined) partes.push(String(c.value));
      });
    });
  }
  return partes.join('\n');
}

describe('carteraExcel', () => {
  it('genera las 4 pestañas de Lucía para el cliente con sus cifras de referencia y sin ficheros ni filas', async () => {
    const res = await carteraExcel({ datos, cliente: 'lucia-m', hoy: HOY }, { para: 'cliente', nombre: 'Lucía M.' });
    expect(res.nombreFichero).toBe('Hedge - Lucía M. - 2026-10-30.xlsx');
    expect(res.hojas).toEqual(['Resumen', 'Posiciones', 'Movimientos', 'Fiscalidad']);
    // Cabecera ZIP de un .xlsx válido (PK\x03\x04)
    expect(res.buffer[0]).toBe(0x50);
    expect(res.buffer[1]).toBe(0x4b);

    const wb = await leerLibro(res.buffer);
    const wsRes = wb.getWorksheet('Resumen')!;
    // Las tarjetas de arriba: lo que vale, lo aportado, el resultado y la rentabilidad de su dinero en sus 347 días.
    const rotulos = filaDe(wsRes, 'TU CARTERA VALE');
    const valores = wsRes.getRow(rotulos.number + 1);
    expect([2, 5, 8, 11].map((col) => rotulos.getCell(col).value)).toEqual(['TU CARTERA VALE', 'HAS APORTADO', 'RESULTADO', 'TU DINERO (TIR)']);
    expect([2, 5, 8, 11].map((col) => valores.getCell(col).value)).toEqual([28910.04, 24200, 4710.04, 0.208]);
    // La tabla de la cartera: Cartera (B-C), Servicio (D-E), Datos a (F, una fecha de verdad), Valor, Aportado y Resultado.
    const cartera = filaDe(wsRes, 'Cartera de Lucía');
    expect(cartera.getCell(6).value).toEqual(new Date(Date.UTC(2026, 9, 30)));
    expect([7, 8, 9].map((col) => cartera.getCell(col).value)).toEqual([28910.04, 24200, 4710.04]);
    // El reparto, con su barra: renta variable, 79,0 %.
    const rv = filaDe(wsRes, 'Renta variable');
    expect(rv.getCell(4).value).toBe(22825.26);
    expect(rv.getCell(5).value).toBe(0.79);
    expect(String(rv.getCell(6).value)).toMatch(/^█+$/);

    // Los 77 movimientos de Lucía, debajo de la banda (6 filas) y de la cabecera de la tabla, con su fecha como fecha.
    const wsMov = wb.getWorksheet('Movimientos')!;
    expect(wsMov.rowCount).toBe(7 + 77);
    expect(wsMov.getRow(8).getCell(2).value).toEqual(new Date(Date.UTC(2025, 10, 17)));
    expect(wsMov.getRow(8).getCell(2).numFmt).toBe('dd/mm/yyyy');
    // Las posiciones suman lo invertido, y cada hoja va sin cuadrícula y con la marca de Hedge.
    const wsPos = wb.getWorksheet('Posiciones')!;
    expect(filaDe(wsPos, 'Total: 5 productos').getCell(9).value).toBe(27983.04);
    for (const ws of wb.worksheets) {
      expect(ws.views[0]?.showGridLines).toBe(false);
      expect(ws.getImages()).toHaveLength(1);
    }

    // El Excel del cliente nunca expone nombres de fichero ni números de fila (decisión 91).
    const texto = todoTexto(wb);
    expect(texto).not.toMatch(/\.xlsx|fila \d|p\. \d/i);
    expect(texto).toContain('161.61');
  });

  it('la versión de la gestora incluye la pestaña técnica Fuentes y fila del extracto', async () => {
    const res = await carteraExcel({ datos, cliente: 'lucia-m', hoy: HOY }, { para: 'gestora', nombre: 'Lucía M.' });
    expect(res.hojas).toEqual(['Resumen', 'Posiciones', 'Movimientos', 'Fiscalidad', 'Fuentes']);
    const wb = await leerLibro(res.buffer);
    const wsFue = wb.getWorksheet('Fuentes')!;
    expect(wsFue.rowCount).toBeGreaterThan(10);
    // En la hoja de fuentes, el valor es un número con su formato, no un texto.
    expect(filaDe(wsFue, 'Valor de la Cartera de Lucía').getCell(3).value).toBe(28910.04);
    expect(wb.getWorksheet('Movimientos')!.getRow(7).getCell(11).value).toBe('Fila del extracto');
    const texto = todoTexto(wb);
    expect(texto).toMatch(/Movimientos de la cartera\.xlsx/);
  });

  it('respeta los interruptores de la gestora (sin fiscalidad y en pausa)', async () => {
    const sinFis = await carteraExcel({ datos, cliente: 'lucia-m', hoy: HOY, controles: { fiscalidad: false } }, { para: 'cliente' });
    expect(sinFis.hojas).not.toContain('Fiscalidad');
    await expect(carteraExcel({ datos, cliente: 'lucia-m', hoy: HOY, controles: { pausado: true } })).rejects.toThrow(/pausa/);
  });

  it('aísla las entidades externas de Carmen V. cuando descarga la gestora', async () => {
    const cliente = await carteraExcel({ datos, cliente: 'carmen-v', hoy: HOY }, { para: 'cliente', nombre: 'Carmen V.' });
    const gestora = await carteraExcel({ datos, cliente: 'carmen-v', hoy: HOY }, { para: 'gestora', nombre: 'Carmen V.' });
    const wbCli = await leerLibro(cliente.buffer);
    const wbGes = await leerLibro(gestora.buffer);
    expect(todoTexto(wbCli)).toMatch(/Neobanco Brisa/);
    // La gestora solo ve las carteras de su entidad (nunca la cuenta externa en Neobanco Brisa).
    const textoGes = todoTexto(wbGes);
    expect(textoGes).toMatch(/Orvenza/);
    expect(textoGes).not.toMatch(/Neobanco Brisa/);
  });

  it('funciona con Cliente B (solo informe PDF, 3 carteras sin movimientos ni fiscalidad)', async () => {
    const res = await carteraExcel({ datos, cliente: 'cliente-b', hoy: HOY }, { para: 'cliente', nombre: 'Cliente B' });
    expect(res.hojas).toEqual(['Resumen', 'Posiciones']);
    const wb = await leerLibro(res.buffer);
    const texto = todoTexto(wb);
    expect(texto).toContain('2060258.93');
    expect(texto).toContain('18141.76');
    // Al cliente no le llega ningún aviso que nombre una página del PDF ni un fichero (decisión 91).
    expect(texto).not.toMatch(/\bp\. ?\d|\.pdf|\.xlsx/i);
    const gestora = await carteraExcel({ datos, cliente: 'cliente-b', hoy: HOY }, { para: 'gestora', nombre: 'Cliente B' });
    expect(todoTexto(await leerLibro(gestora.buffer))).toMatch(/\.pdf/);
  });

  it('sanea textos peligrosos frente a inyección de fórmulas en Excel', () => {
    expect(textoSeguroExcel('=CMD|" /C calc"!A0')).toBe("'=CMD|\" /C calc\"!A0");
    expect(textoSeguroExcel('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(textoSeguroExcel('-1+1')).toBe("'-1+1");
    expect(textoSeguroExcel('@HYPERLINK("x")')).toBe("'@HYPERLINK(\"x\")");
    expect(textoSeguroExcel('Vanguard S&P 500')).toBe('Vanguard S&P 500');
  });
});
