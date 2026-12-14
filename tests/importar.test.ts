import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DatosLocales, ejecutarHerramienta, importarCliente } from '../src/herramientas';
import { FormatosEnMemoria, type ProponerMapeo } from '../src/ingesta';

const fichero = (ruta: string) => new Uint8Array(readFileSync(new URL(`../${ruta}`, import.meta.url)));
const valor = (r: Awaited<ReturnType<typeof ejecutarHerramienta>>, id: string) => (r.ok ? r.cifras.find((c) => c.id === id)?.valor : undefined);

describe('Alta de un cliente desde un fichero (la web del gestor)', () => {
  it('un extracto nuevo de un cliente conocido no borra lo que el alta no dice', async () => {
    // Si se perdiera que Diego invierte por su cuenta, el guardián le ofrecería las herramientas de banca privada.
    const datos = await DatosLocales.crear();
    const antes = { diego: await datos.cliente('diego-s'), pablo: await datos.cliente('pablo-r') };
    const r = await importarCliente(datos, fichero('datos/ejemplos/Movimientos Diego S.csv'), 'Movimientos Diego S.csv', { alias: 'diego-s', nombre: 'Diego S.', perfil: 'dinamico', servicio: 'no_asesorada' });
    expect(r).toMatchObject({ ok: true, reemplaza: true });
    expect(await datos.cliente('diego-s')).toEqual(antes.diego);
    expect((await datos.cliente('diego-s'))!.canal).toBe('por_su_cuenta');
    const sinGestor = await ejecutarHerramienta('derivar_a_gestor', { pregunta: '¿Me llamas?' }, { datos, cliente: 'diego-s' });
    expect(sinGestor.ok).toBe(false);
    await importarCliente(datos, fichero('datos/ejemplos/Movimientos Pablo R.xlsx'), 'Movimientos Pablo R.xlsx', { alias: 'pablo-r', nombre: 'Pablo R.', perfil: 'dinamico', servicio: 'no_asesorada' });
    expect(await datos.cliente('pablo-r')).toEqual(antes.pablo);
    expect((await datos.cliente('pablo-r'))!.perdidasAnteriores).toHaveLength(1);
  });

  it('un CSV de otro banco: pide el perfil si no lo trae y luego lo da de alta', async () => {
    const datos = await DatosLocales.crear();
    const csv = fichero('datos/corpus/banco-atlantico.csv');
    const sinPerfil = await importarCliente(datos, csv, 'banco-atlantico.csv', { nombre: 'Ana P.' });
    expect(sinPerfil).toMatchObject({ ok: false, falta: ['perfil'], via: 'diccionario', contenido: 'movimientos', filas: 77 });
    expect(sinPerfil.formato).toMatchObject({ tabla: 'csv', decimales: ',' });

    const r = await importarCliente(datos, csv, 'banco-atlantico.csv', { nombre: 'Ana P.', perfil: 'moderado', servicio: 'no_asesorada' });
    expect(r).toMatchObject({ ok: true, alias: 'ana-p', errores: [] });
    expect(r.carteras[0]).toMatchObject({ servicio: 'no_asesorada', servicioSupuesto: false });
    const resumen = await ejecutarHerramienta('resumen_cartera', {}, { datos, cliente: 'ana-p' });
    expect(valor(resumen, `resumen.${r.carteras[0]!.id}.valor`)).toBe('28910.04');
  });

  it('un banco en francés: lo lee un modelo (de guion), el código lo comprueba y queda el cliente', async () => {
    const datos = await DatosLocales.crear();
    const proponer: ProponerMapeo = async () => ({
      modelo: 'guion',
      propuesta: {
        hoja: 'CSV', filaCabecera: 3, fechas: 'dmy', explicacion: 'Banco francés.',
        columnas: {
          fecha: "Date d'opération", tipo: 'Libellé opération', isin: 'Code ISIN', ticker: null, producto: 'Désignation', participaciones: 'Quantité', precio: 'Cours',
          divisa: null, importe: 'Montant', cargo: null, abono: null, importe_eur: null, tipo_cambio: null, comision: 'Frais', retencion: 'Impôt retenu',
          saldo: null, valor: null, coste: null, coste_unitario: null,
        },
        tipos: [['Versement', 'Ingreso'], ['Retrait', 'Retirada'], ['Achat', 'Compra'], ['Vente', 'Venta'], ['Transfert sortant OPC', 'Traspaso salida'], ['Transfert entrant OPC', 'Traspaso entrada']]
          .map(([texto, tipo]) => ({ texto: texto!, tipo: tipo! })),
      },
    });
    const r = await importarCliente(datos, fichero('datos/corpus/banque-lumiere-fr.csv'), 'banque-lumiere-fr.csv', {
      nombre: 'Claire D.', perfil: 'equilibrado', proponer, formatos: new FormatosEnMemoria(),
    });
    expect(r).toMatchObject({ ok: true, via: 'modelo', alias: 'claire-d', filas: 77 });
    expect(r.avisos[0]).toMatch(/Formato nuevo: un modelo \(guion\)/);
  });

  it('un informe en PDF: una cartera por subcartera, con su servicio', async () => {
    const datos = await DatosLocales.crear();
    const r = await importarCliente(datos, fichero('datos/reto/Informe de la cartera.pdf'), 'Informe de la cartera.pdf', { nombre: 'Rosa T.', perfil: 'moderado' });
    expect(r).toMatchObject({ ok: true, contenido: 'informe PDF', alias: 'rosa-t', filas: 21 });
    expect(r.carteras.map((k) => k.servicio)).toEqual(['asesorada', 'discrecional', 'no_asesorada']);
    const resumen = await ejecutarHerramienta('resumen_cartera', {}, { datos, cliente: 'rosa-t' });
    expect(valor(resumen, 'resumen.total')).toBe('2060258.93');
  });

  it('un fichero que no se entiende no da de alta a nadie', async () => {
    const datos = await DatosLocales.crear();
    const r = await importarCliente(datos, new TextEncoder().encode('hola;que;tal\n1;2;3\n'), 'raro.csv', { nombre: 'X', perfil: 'moderado' });
    expect(r.ok).toBe(false);
    expect(r.errores[0]).toMatch(/No encuentro una tabla/);
    expect(await datos.cliente('x')).toBeNull();
  });
});
