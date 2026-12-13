import { describe, expect, it } from 'vitest';
import movimientosJson from '../datos/lucia/movimientos.json';
import productosJson from '../datos/productos.json';
import { comprobarRecibo, nuevaConversacion, rehacerFija, responderCliente } from '../src/agente';
import { DatosLocales, ejecutarHerramienta, ejecutarHerramientaGestor } from '../src/herramientas';
import { type Movimiento, n2, periodo, type Producto, rentabilidadTiempo } from '../src/motor';

const movs = movimientosJson.movimientos as Movimiento[];
const productos = productosJson.productos as Record<string, Producto>;

const FONDO = 'ES0000000001';
const prod: Record<string, Producto> = {
  [FONDO]: { isin: FONDO, nombre: 'Fondo de prueba', clase: 'renta_variable', tipo: 'fondo', cotiza: false } as Producto,
};
const mov = (fila: number, fecha: string, tipo: Movimiento['tipo'], importe: string, extra: Partial<Movimiento> = {}): Movimiento =>
  ({ fila, fecha, tipo, isin: null, producto: '', participaciones: null, precio: null, importe, comision: '0', retencion: '0', ...extra }) as Movimiento;
const compra = (fila: number, fecha: string, n: string, precio: string) =>
  mov(fila, fecha, 'Compra', String(Number(n) * Number(precio)), { isin: FONDO, producto: 'Fondo de prueba', participaciones: n, precio });
const venta = (fila: number, fecha: string, n: string, precio: string) =>
  mov(fila, fecha, 'Venta', String(Number(n) * Number(precio)), { isin: FONDO, producto: 'Fondo de prueba', participaciones: n, precio });

describe('TWR frente a TIR: lo que hicieron los productos y lo que hizo el dinero', () => {
  // El fondo dobla (100 → 200) y vuelve a 100. Quien aporta lo mismo antes de subir y justo arriba acaba perdiendo,
  // aunque el fondo se ha quedado igual: el producto, 0 %; el dinero, −500 €.
  const malMomento = [
    mov(1, '2025-01-02', 'Ingreso', '1000'), compra(2, '2025-01-02', '10', '100'),
    mov(3, '2025-07-01', 'Ingreso', '1000'), compra(4, '2025-07-01', '5', '200'),
    venta(5, '2025-12-30', '1', '100'),
  ];

  it('el producto se queda igual y el momento le cuesta 500 €', () => {
    const r = rentabilidadTiempo(malMomento, prod)!;
    // La subida que destapa la compra del 01/07 cuenta en el primer tramo: 1.000 → 2.000, y después 3.000 → 1.500.
    expect(r.tramos.map((t) => n2(t.rendimiento.mul(100)))).toEqual([100, -50]);
    expect(r.tramos[1]!.filas).toEqual([3]);
    expect(n2(r.twr)).toBe(0);
    expect(n2(r.valorFinal)).toBe(1500);
    expect(n2(r.conLaDeSusProductos)).toBe(2000);
    expect(n2(r.momento)).toBe(-500);
    expect(r.tirAnual!.toNumber()).toBeLessThan(0);
    expect(r.filasFlujos).toEqual([1, 3]);
  });

  it('al revés, aportar antes de subir le da lo que al otro le quita', () => {
    const buen = [
      mov(1, '2025-01-02', 'Ingreso', '1000'), compra(2, '2025-01-02', '10', '100'),
      mov(3, '2025-07-01', 'Ingreso', '1000'), compra(4, '2025-07-01', '20', '50'),
      venta(5, '2025-12-30', '1', '100'),
    ];
    const r = rentabilidadTiempo(buen, prod)!;
    expect(n2(r.twr)).toBe(0); // 100 → 50 → 100
    expect(n2(r.valorFinal)).toBe(3000); // 29 × 100 + 100
    expect(n2(r.momento)).toBe(1000);
    expect(r.tirAnual!.toNumber()).toBeGreaterThan(0);
  });

  it('sin aportaciones en el periodo, la TWR y la TIR son lo mismo y el momento no cuenta', () => {
    const r = rentabilidadTiempo(malMomento, prod, { desde: '2025-07-02' })!;
    expect(r.desde).toBe('2025-07-02');
    expect(n2(r.twr.mul(100))).toBe(-50);
    expect(n2(r.tirPeriodo!.mul(100))).toBe(-50);
    expect(n2(r.momento)).toBe(0);
  });

  it('un extracto de solo posiciones no tiene periodo que medir', () => {
    const foto = [mov(1, '2026-10-30', 'Posición inicial', '1000', { isin: FONDO, producto: 'Fondo de prueba', participaciones: '10', precio: '100' })];
    expect(rentabilidadTiempo(foto, prod)).toBeNull();
  });

  it('Lucía: sus productos +19,7 % en 347 días, su dinero +20,8 %, y el momento le ha dado 252,88 €', () => {
    const r = rentabilidadTiempo(movs, productos)!;
    expect([r.desde, r.hasta, r.dias]).toEqual(['2025-11-17', '2026-10-30', 347]);
    expect(n2(r.twr.mul(100))).toBe(19.71);
    expect(n2(r.twrAnual.mul(100))).toBe(20.83);
    expect(n2(r.tirAnual!.mul(100))).toBe(22.02);
    expect(n2(r.tirPeriodo!.mul(100))).toBe(20.83);
    expect(n2(r.valorFinal)).toBe(28910.04);
    expect(n2(r.conLaDeSusProductos)).toBe(28657.16);
    expect(n2(r.momento)).toBe(252.88);
    expect(r.porAnio.map((a) => [a.anio, n2(a.twr.mul(100))])).toEqual([[2025, 2.86], [2026, 16.38]]);
    // Cada año encadenado da el total.
    expect(r.porAnio.reduce((p, a) => p * (1 + a.twr.toNumber()), 1) - 1).toBeCloseTo(r.twr.toNumber(), 12);
  });

  it('Lucía en el tercer trimestre: la misma TIR que el periodo del informe', () => {
    const r = rentabilidadTiempo(movs, productos, { desde: '2026-07-01', hasta: '2026-09-30' })!;
    const p = periodo(movs, productos, '2026-07-01', '2026-09-30');
    expect(n2(r.tirPeriodo!.mul(100))).toBe(n2(p.tasa!.mul(100)));
    expect(n2(r.valorFinal)).toBe(n2(p.final));
    expect(n2(r.twr.mul(100))).toBe(-0.69);
  });
});

describe('el momento de aportar, en Hedge (decisión 62)', () => {
  const sinModelo = async () => { throw new Error('no debería llamar al modelo'); };

  it('rentabilidad da la de sus productos, la de su dinero y el momento, con su fuente', async () => {
    const datos = await DatosLocales.crear();
    const r = await ejecutarHerramienta('rentabilidad', {}, { datos, cliente: 'lucia-m' });
    if (!r.ok) throw new Error(r.mensaje);
    expect(r.datos).toMatchObject({ tirPeriodo: '20.8', productos: { periodo: '19.7', anual: '20.8' }, momento: { euros: '252.88', conLaDeSusProductos: '28657.16' } });
    const m = r.cifras.find((c) => c.id === 'rentabilidad.momento')!;
    expect(m.evidencias.some((e) => e.tipo === 'excel')).toBe(true);
    expect(r.avisos.join(' ')).toMatch(/no qué hacer/);
    // Un cliente sin movimientos (el informe del banco) no tiene TWR que calcular.
    const b = await ejecutarHerramienta('rentabilidad', { cartera: 'b-asesorada' }, { datos, cliente: 'cliente-b' });
    expect(b.ok && (b.datos as Record<string, unknown>).productos).toBeFalsy();
  });

  it('el trimestre también separa sus productos de su dinero', async () => {
    const datos = await DatosLocales.crear();
    const r = await ejecutarHerramienta('periodo', { trimestre: '2026-T3' }, { datos, cliente: 'lucia-m' });
    if (!r.ok) throw new Error(r.mensaje);
    expect(r.datos).toMatchObject({ rentabilidad: '-0.6', productos: '-0.7', momento: '20.20' });
  });

  it('«¿Me ha salido bien el momento de aportar?» sale sin modelo, con la diferencia en euros, y se repite igual', async () => {
    const datos = await DatosLocales.crear();
    const r = await responderCliente(nuevaConversacion(), '¿Acerté en el momento de aportar?', { datos, cliente: 'lucia-m', llamar: sinModelo, hoy: '2026-12-13' });
    expect(r.traza.via).toBe('intencion');
    expect(r.texto).toContain('19,7 %');
    expect(r.texto).toContain('20,8 %');
    expect(r.texto).toContain('+252,88 €');
    expect(r.texto).toMatch(/nadie sabe de antemano/);
    expect(r.auditoria.ok).toBe(true);
    expect((await comprobarRecibo(r.recibo!, datos, rehacerFija(datos))).ok).toBe(true);
    // Pablo: casi a la par.
    const p = await responderCliente(nuevaConversacion(), '¿Cuánto han rendido mis productos?', { datos, cliente: 'pablo-r', llamar: sinModelo, hoy: '2026-12-13' });
    expect(p.texto).toMatch(/casi a la par/);
    // Pedir si ahora es buen momento no es esta respuesta: es una previsión, y la contesta el modelo con sus reglas.
    await expect(responderCliente(nuevaConversacion(), '¿Es buen momento para comprar?', { datos, cliente: 'lucia-m', llamar: sinModelo, hoy: '2026-12-13' })).rejects.toThrow();
  });

  it('«¿Qué es la TWR?»: la definición y las dos suyas', async () => {
    const datos = await DatosLocales.crear();
    const r = await responderCliente(nuevaConversacion(), '¿Qué es la TWR?', { datos, cliente: 'lucia-m', llamar: sinModelo, hoy: '2026-12-13' });
    expect(r.traza.via).toBe('aclaracion');
    expect(r.texto).toContain('La tuya: tus productos llevan un 19,7 % en tus 347 días; tu dinero (la TIR), un 20,8 %.');
  });

  it('la gestora ve el momento al preparar la reunión', async () => {
    const datos = await DatosLocales.crear();
    const r = await ejecutarHerramientaGestor('preparar_reunion', { cliente: 'lucia-m' }, { datos, gestor: 'marta-r', clientes: ['lucia-m'], hoy: '2026-12-13' });
    if (!r.ok) throw new Error(r.mensaje);
    const k = (r.datos as { carteras: { rentabilidad: Record<string, string> }[]; temas: string[] }).carteras[0]!;
    expect(k.rentabilidad).toMatchObject({ productosPeriodo: '19.7', momento: '252.88' });
    // A Lucía el momento le ha sumado: no hay nada que explicarle.
    expect((r.datos as { temas: string[] }).temas.join(' ')).not.toMatch(/TWR/);
  });
});
