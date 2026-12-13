import { describe, expect, it } from 'vitest';
import { aportaciones, cubre, D, mesesEntre, type Movimiento, pasoMeta, periodosAportacion } from '../src/motor';

let fila = 1;
const ingreso = (fecha: string, importe: string): Movimiento => ({
  fila: ++fila, fecha, tipo: 'Ingreso', isin: null, producto: 'efectivo', participaciones: null, precio: null, importe, comision: '0', retencion: '0',
});

describe('Metas', () => {
  it('cuenta los meses de calendario que quedan', () => {
    expect(mesesEntre('2026-10-30', '2028-12-31')).toBe(26);
    expect(mesesEntre('2026-10-30', '2026-10-31')).toBe(1);
  });

  it('va al día si no se queda más de 10 puntos por detrás de la línea recta', () => {
    // Mitad del plazo y mitad del camino: al día.
    const p = pasoMeta({ objetivo: D(20000), valor: D(15000), fechaDatos: '2026-07-02', fecha: '2027-01-01', hoy: '2026-07-10', base: { valor: D(10000), fecha: '2026-01-01' } });
    expect(p.estado).toBe('al_dia');
    expect(p.falta.toFixed(2)).toBe('5000.00');
    expect(p.progreso!.toFixed(2)).toBe('0.50');
    expect(p.meses).toBe(6);
    expect(p.alMes!.toFixed(2)).toBe('833.33');
  });

  it('va por detrás si el camino recorrido queda más de 10 puntos por debajo del plazo pasado', () => {
    const p = pasoMeta({ objetivo: D(20000), valor: D(13000), fechaDatos: '2026-07-02', fecha: '2027-01-01', hoy: '2026-07-10', base: { valor: D(10000), fecha: '2026-01-01' } });
    expect(p.estado).toBe('por_detras');
  });

  it('sin punto de partida dice cuánto falta pero no si va al día', () => {
    const p = pasoMeta({ objetivo: D(20000), valor: D(13000), fechaDatos: '2026-07-02', fecha: '2027-01-01', hoy: '2026-07-10' });
    expect(p.estado).toBe('en_curso');
    expect(p.progreso).toBeNull();
    expect(p.llevas.toFixed(2)).toBe('0.65');
  });

  it('conseguida o vencida, ya no pide nada al mes', () => {
    expect(pasoMeta({ objetivo: D(20000), valor: D(20000), fechaDatos: '2026-07-02', fecha: '2027-01-01', hoy: '2026-07-10' })).toMatchObject({ estado: 'conseguido', alMes: null });
    expect(pasoMeta({ objetivo: D(20000), valor: D(19000), fechaDatos: '2026-07-02', fecha: '2026-12-01', hoy: '2026-12-13' })).toMatchObject({ estado: 'vencido', alMes: null });
  });
});

describe('Aportaciones periódicas', () => {
  it('parte en meses y en trimestres de calendario', () => {
    expect(periodosAportacion('2026-01-15', 'mes', '2026-03-02').map((p) => `${p.desde}/${p.hasta}`)).toEqual(['2026-01-15/2026-01-31', '2026-02-01/2026-02-28', '2026-03-01/2026-03-31']);
    expect(periodosAportacion('2026-02-10', 'trimestre', '2026-07-01').map((p) => `${p.desde}/${p.hasta}`)).toEqual(['2026-02-10/2026-03-31', '2026-04-01/2026-06-30', '2026-07-01/2026-09-30']);
    expect(periodosAportacion('2026-12-01', 'mes', '2027-02-10', '2027-01-15').at(-1)).toEqual({ desde: '2027-01-01', hasta: '2027-01-15' });
  });

  it('no juzga lo que el extracto aún no puede traer', () => {
    const movs = [ingreso('2026-01-28', '600'), ingreso('2026-02-25', '400'), ingreso('2026-02-26', '200'), ingreso('2026-04-03', '500')];
    const ps = aportaciones(movs, { desde: '2026-01-01', cada: 'mes', importe: D(600), fechaDatos: '2026-04-03', hoy: '2026-05-20' });
    expect(ps.map((p) => p.estado)).toEqual(['cumple', 'cumple', 'no_cumple', 'en_curso', 'sin_datos']);
    expect(ps[1]!.aportado.toFixed(2)).toBe('600.00');
    expect(ps[1]!.filas).toHaveLength(2);
  });

  it('una aportación única cuenta todo lo ingresado hasta su fecha', () => {
    const movs = [ingreso('2026-11-10', '1000'), ingreso('2026-12-02', '2000')];
    const [p] = aportaciones(movs, { desde: '2026-11-01', cada: 'una_vez', fin: '2026-12-31', importe: D(3000), fechaDatos: '2026-12-02', hoy: '2026-12-13' });
    expect(p!.estado).toBe('cumple');
  });
});

describe('Liquidez', () => {
  it('dice lo que falta para cubrir una retirada', () => {
    expect(cubre(D('927.00'), D(3000))).toEqual({ cubre: false, falta: D('2073.00') });
    expect(cubre(D('1376.65'), D(1000)).cubre).toBe(true);
  });
});
