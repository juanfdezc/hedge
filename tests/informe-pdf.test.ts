import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clasePdf, type DocumentoPdf, leerInformeCartera, leerPdf } from '../src/ingesta';
import { readdirSync } from 'node:fs';

const pagina = (n: number, texto: string) => ({ pagina: n, texto });
const pie = 'Cliente\nBanco Ejemplo\nAsesoramiento';
/** Un informe pequeño de otro banco: dos subcarteras en dos páginas. */
function informe(valorFondo = '1.000,00'): DocumentoPdf {
  return {
    errores: [], avisos: [],
    paginas: [
      pagina(1, `Informe de posición\n30/11/2026\n${pie}`),
      pagina(2, `Posición\n30/11/2026\n>> Cartera asesorada\nProducto Fecha Divisa Efectivo Divisa Efectivo EUR Porcentaje\nRentab. año\nen curso\nFondos de Inversión\nFondo Uno 28/11/2026 EUR ${valorFondo} ${valorFondo} 50,00% 3,10%\nFondo Dos 28/11/2026 USD 1.100,00 1.000,00 50,00% -1,20%\nTotal Fondos de Inversión 2.000,00 100,00% 1,00%\nTotal Cartera asesorada 2.000,00 80,00% 1,00%\n${pie}`),
      pagina(3, `Posición\n30/11/2026\n>> Cartera no asesorada\nProducto Fecha Divisa Efectivo Divisa Efectivo EUR Porcentaje\nRentab. año\nen curso\nAcciones\nAcc Ejemplo 30/11/2026 EUR 500,00 500,00 100,00% 7,00%\nTotal Acciones 500,00 100,00% 7,00%\nTotal Cartera no asesorada 500,00 20,00% 7,00%\nTotal 2.500,00 100,00%\n${pie}`),
    ],
  };
}

describe('Informe de cartera en PDF', () => {
  it('lee el informe del cliente B: tres subcarteras que cuadran con el total', async () => {
    const doc = await leerPdf(new Uint8Array(readFileSync(new URL('../datos/reto/Informe de la cartera.pdf', import.meta.url))));
    const inf = leerInformeCartera(doc);
    expect(inf.errores).toEqual([]);
    expect(inf.cuadra).toBe(true);
    expect(inf.fecha).toBe('2026-10-27');
    expect(inf.total).toEqual({ valor: '2060258.93', pagina: 15 });
    expect(inf.subcarteras.map((s) => [s.servicio, s.valor, s.rentabilidades.anio, s.posiciones.length])).toEqual([
      ['asesorada', '1469797.46', '3.11', 18],
      ['discrecional', '547236.21', '4.12', 1],
      ['no_asesorada', '43225.26', '13.79', 2],
    ]);
    // Un grupo que empieza en la p. 12 y sigue en la 13 cuadra con su total.
    const seguros = inf.subcarteras[0]!.posiciones.filter((p) => p.grupo === 'Seguros de Ahorro e Inversión');
    expect(seguros).toHaveLength(7);
    expect(new Set(seguros.map((p) => p.pagina))).toEqual(new Set([12, 13]));
    // El nombre que el PDF saca de su línea se recupera, y se dice que es supuesto.
    expect(inf.subcarteras[2]!.posiciones[0]).toMatchObject({ producto: 'Acc Entidad Financiera', nombreSupuesto: true, valor: '25083.50' });
  });

  it('un informe de otro banco, con divisas, cuadra', () => {
    const inf = leerInformeCartera(informe());
    expect(inf.cuadra).toBe(true);
    expect(inf.fecha).toBe('2026-11-30');
    expect(inf.subcarteras[0]!.posiciones[1]).toMatchObject({ producto: 'Fondo Dos', divisa: 'USD', valorDivisa: '1100.00', valor: '1000.00', rentabilidades: { anio: '-1.20' } });
  });

  it('si una línea no suma su total, no lo da por bueno', () => {
    const inf = leerInformeCartera(informe('1.010,00'));
    expect(inf.cuadra).toBe(false);
    expect(inf.errores.map((e) => e.mensaje).join(' ')).toMatch(/Fondos de Inversión.*suman 2010\.00/);
  });

  it('un PDF sin tablas de posición lo dice', () => {
    const inf = leerInformeCartera({ errores: [], avisos: [], paginas: [pagina(1, 'Visión del comité de inversiones')] });
    expect(inf.errores[0]!.mensaje).toMatch(/No encuentro tablas de posición/);
  });
});

describe('Qué es un PDF, por lo que dice (no por su nombre)', () => {
  it('el informe del Cliente B y uno pequeño de otro banco son de cartera; los seis del banco, de estrategia', async () => {
    expect(clasePdf(await leerPdf(readFileSync('datos/reto/Informe de la cartera.pdf'))).clase).toBe('informe_cliente');
    expect(clasePdf(informe())).toEqual({ clase: 'informe_cliente', motivo: 'tiene tablas de posición' });
    for (const f of readdirSync('datos/estrategia').filter((x) => x.endsWith('.pdf'))) {
      expect(clasePdf(await leerPdf(readFileSync(`datos/estrategia/${f}`))).clase, f).toBe('estrategia');
    }
  }, 60_000);

  it('una cartera con un formato que el lector no entiende se trata como cartera, para decir qué no se ha podido leer', () => {
    const otro: DocumentoPdf = {
      errores: [], avisos: [],
      paginas: [pagina(1, 'Banco Mirlo · Resumen de posiciones\nTitular: Cliente de prueba · Contrato 0042-7781\nValor ISIN Títulos Precio Valoración (EUR)\nIberdrola SA ES0144580Y14 300 12,915 3.874,50\nPatrimonio total 3.874,50')],
    };
    const r = clasePdf(otro);
    expect(r.clase).toBe('informe_cliente');
    expect(r.motivo).toMatch(/no ha encontrado sus tablas/);
  });
});
