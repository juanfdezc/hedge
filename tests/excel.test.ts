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

function todoTexto(wb: ExcelJS.Workbook): string {
  const partes: string[] = [];
  for (const ws of wb.worksheets) {
    ws.eachRow((row) => {
      row.eachCell((c) => {
        if (c.value !== null && c.value !== undefined) partes.push(String(c.value));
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
    // Fila 6 es la primera cartera de datos (banner 1-2, vacío 3, sección 4, cabecera 5, datos 6)
    expect(wsRes.getRow(6).getCell(4).value).toBe(28910.04);
    expect(wsRes.getRow(6).getCell(5).value).toBe(24200);
    expect(wsRes.getRow(6).getCell(6).value).toBe(4710.04);

    // Todos los 77 movimientos de Lucía están en la pestaña Movimientos (cabecera en fila 4).
    const wsMov = wb.getWorksheet('Movimientos')!;
    expect(wsMov.rowCount).toBe(4 + 77);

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
  });

  it('sanea textos peligrosos frente a inyección de fórmulas en Excel', () => {
    expect(textoSeguroExcel('=CMD|" /C calc"!A0')).toBe("'=CMD|\" /C calc\"!A0");
    expect(textoSeguroExcel('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(textoSeguroExcel('-1+1')).toBe("'-1+1");
    expect(textoSeguroExcel('@HYPERLINK("x")')).toBe("'@HYPERLINK(\"x\")");
    expect(textoSeguroExcel('Vanguard S&P 500')).toBe('Vanguard S&P 500');
  });
});
