import { beforeEach, describe, expect, it } from 'vitest';
import { nuevaConversacion, plantillaValida, reconocerPregunta, responderPlantilla } from '../src/agente';
import { DatosLocales, ejecutarHerramienta, ejecutarHerramientaGestor, MemoriaLocal, type ResultadoHerramienta } from '../src/herramientas';

/** Vigías del cliente (decisión 73): los pone él, los ve solo él y los comprueba el código con los datos del día. */

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
  // Sin la memoria de la demo: cada test pone los suyos.
  datos.memoria = new MemoriaLocal();
});
const de = (cliente: string) => ({ datos, cliente, hoy: '2026-12-13' });
const ok = (r: ResultadoHerramienta) => {
  if (!r.ok) throw new Error(`${r.motivo}: ${r.mensaje}`);
  return r;
};
const poner = (cliente: string, e: Record<string, unknown>) => ejecutarHerramienta('apuntar_vigia', e, de(cliente));
const valor = (r: ResultadoHerramienta, id: string) => ok(r).cifras.find((c) => c.id === id)?.valor;

describe('vigías: el dato de hoy contra el umbral del cliente', () => {
  it('renta variable por encima del 80 %: Lucía está en el 79,0 %, tranquilo y a 1,0 puntos', async () => {
    const r = await poner('lucia-m', { metrica: 'peso_clase', clase: 'renta_variable', cuando: 'mayor', umbral: 80 });
    const v = (ok(r).datos as any).vigia;
    expect(v).toMatchObject({ id: 'vig-1', titulo: 'Si mi renta variable pasa del 80,0 % de la cartera', estado: 'tranquilo', atencion: false, ahora: '79.0', umbral: '80.0', margen: '1.0' });
    // El umbral es del cliente; el dato, de su extracto.
    const cifras = ok(r).cifras;
    expect(cifras.find((c) => c.id === 'vigia.vig-1.umbral')!.evidencias).toEqual([expect.objectContaining({ tipo: 'apuntado', quien: 'cliente' })]);
    expect(cifras.find((c) => c.id === 'vigia.vig-1.ahora')!.evidencias[0]).toMatchObject({ tipo: 'excel' });
  });

  it('liquidez por debajo de 1.000 €: con 927,00 € ha saltado, por 73,00 €', async () => {
    const r = await poner('lucia-m', { metrica: 'liquidez', cuando: 'menor', umbral: 1000 });
    expect((ok(r).datos as any).vigia).toMatchObject({ estado: 'saltado', atencion: true, ahora: '927.00', umbral: '1000.00', margen: '73.00', unidad: 'eur' });
    // Y sale en lo que el saludo mira (la herramienta objetivos), solo para el cliente.
    const o = ok(await ejecutarHerramienta('objetivos', {}, de('lucia-m'))).datos as any;
    expect(o.vigias.map((x: any) => [x.id, x.estado])).toEqual([['vig-1', 'saltado']]);
  });

  it('un producto que pierde más de un 5 %: por el nombre, y solo de los que tiene', async () => {
    const r = await poner('lucia-m', { metrica: 'resultado_producto', producto: 'Euro Government', cuando: 'menor', umbral: -5 });
    const v = (ok(r).datos as any).vigia;
    expect(v).toMatchObject({ isin: 'IE0007472115', estado: 'tranquilo' });
    expect(v.titulo).toMatch(/pierde más de un 5,0 %/);
    expect(Number(valor(r, 'vigia.vig-1.ahora'))).toBeLessThan(0);
    expect(await poner('lucia-m', { metrica: 'peso_producto', producto: 'Tesla', cuando: 'mayor', umbral: 10 })).toMatchObject({ ok: false, motivo: 'no_encontrada' });
  });

  it('lo que falta se pide: clase, producto, un peso entre 0 y 100, y como mucho ocho', async () => {
    expect((await poner('lucia-m', { metrica: 'peso_clase', cuando: 'mayor', umbral: 80 })).ok).toBe(false);
    expect((await poner('lucia-m', { metrica: 'peso_producto', cuando: 'mayor', umbral: 30 })).ok).toBe(false);
    expect((await poner('lucia-m', { metrica: 'peso_clase', clase: 'oro', cuando: 'mayor', umbral: 120 })).ok).toBe(false);
    for (let i = 1; i <= 8; i++) ok(await poner('lucia-m', { metrica: 'valor', cuando: 'menor', umbral: 1000 * i }));
    const r = await poner('lucia-m', { metrica: 'valor', cuando: 'menor', umbral: 500 });
    expect(r.ok ? '' : r.mensaje).toMatch(/Ya tiene 8 vigías/);
    // Sin movimientos (solo el informe del banco) no hay con qué comprobarlo: la herramienta no existe para él.
    expect((await poner('cliente-b', { metrica: 'valor', cuando: 'menor', umbral: 1000 })).ok).toBe(false);
  });
});

describe('vigías: son del cliente', () => {
  it('otro cliente no los ve ni los quita; el suyo, sí', async () => {
    ok(await poner('lucia-m', { metrica: 'liquidez', cuando: 'menor', umbral: 1000 }));
    expect((ok(await ejecutarHerramienta('vigias', {}, de('pablo-r'))).datos as any).vigias).toEqual([]);
    expect(await ejecutarHerramienta('quitar_vigia', { id: 'vig-1' }, de('pablo-r'))).toMatchObject({ ok: false, motivo: 'no_encontrada' });
    expect((ok(await ejecutarHerramienta('quitar_vigia', { id: 'vig-1' }, de('lucia-m'))).datos as any).quitado.id).toBe('vig-1');
    expect((ok(await ejecutarHerramienta('vigias', {}, de('lucia-m'))).datos as any).vigias).toEqual([]);
  });

  it('la gestora no los ve por ninguna de sus herramientas', async () => {
    ok(await poner('lucia-m', { metrica: 'liquidez', cuando: 'menor', umbral: 1000 }));
    const g = { datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b'], hoy: '2026-12-13' };
    for (const nombre of ['vigias', 'apuntar_vigia', 'quitar_vigia', 'objetivos']) {
      expect((await ejecutarHerramientaGestor(nombre, { cliente: 'lucia-m' }, g)).ok, nombre).toBe(false);
    }
    for (const [nombre, e] of [['memoria_cliente', { cliente: 'lucia-m' }], ['preparar_reunion', { cliente: 'lucia-m' }], ['mi_semana', {}], ['mis_compromisos', {}]] as const) {
      const r = await ejecutarHerramientaGestor(nombre, e, g);
      expect(r.ok, nombre).toBe(true);
      expect(JSON.stringify(r), nombre).not.toMatch(/vig-1|vigia\.|Si mi liquidez/);
    }
  });
});

describe('vigías: la respuesta fija y el saludo, sin modelo', () => {
  it('«¿Ha saltado alguno de mis avisos?»: primero el que ha saltado, con sus cifras auditadas', async () => {
    ok(await poner('lucia-m', { metrica: 'peso_clase', clase: 'renta_variable', cuando: 'mayor', umbral: 80 }));
    ok(await poner('lucia-m', { metrica: 'liquidez', cuando: 'menor', umbral: 1000 }));
    const ficha = (await datos.cliente('lucia-m'))!;
    expect(reconocerPregunta('¿Ha saltado alguno de mis avisos?', (id) => plantillaValida(id, ficha))).toBe('vigias');
    const r = await responderPlantilla(nuevaConversacion(), 'vigias', de('lucia-m'));
    expect(r.auditoria.ok, JSON.stringify(r.auditoria)).toBe(true);
    expect(r.texto).toMatch(/Ha saltado uno de tus 2 avisos/);
    expect(r.texto).toMatch(/Si mi liquidez baja de 1\.000,00 €: ha saltado\.\*\* Hoy está en 927,00 € y tu umbral es 1\.000,00 €: lo pasa por 73,00 €/);
    expect(r.texto).toMatch(/Si mi renta variable pasa del 80,0 % de la cartera:\*\* tranquilo\. Hoy está en 79,0 % y tu umbral es 80,0 %: quedan 1,0 puntos/);
    expect(r.texto).toMatch(/no te digo qué hacer/);
  });
});
