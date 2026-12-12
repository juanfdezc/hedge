import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import movimientosJson from '../datos/lucia/movimientos.json';
import productosJson from '../datos/productos.json';
import { FormatosEnMemoria, leerConAyuda, type ProponerMapeo, type PropuestaMapeo } from '../src/ingesta';
import { type Producto, procesarMovimientos, valorar } from '../src/motor';

/** Un banco francés: el diccionario no lo entiende y un modelo (aquí, de guion) propone el mapeo. */
const productos = productosJson.productos as Record<string, Producto>;
const fichero = new Uint8Array(readFileSync(new URL('../datos/corpus/banque-lumiere-fr.csv', import.meta.url)));
const nulos = Object.fromEntries(
  ['fecha', 'tipo', 'isin', 'ticker', 'producto', 'participaciones', 'precio', 'divisa', 'importe', 'cargo', 'abono', 'importe_eur', 'tipo_cambio', 'comision', 'retencion', 'saldo', 'valor', 'coste', 'coste_unitario']
    .map((c) => [c, null]),
) as PropuestaMapeo['columnas'];
const BUENA: PropuestaMapeo = {
  hoja: 'CSV', filaCabecera: 3, fechas: 'dmy', explicacion: 'Extracto de un banco francés.',
  columnas: {
    ...nulos, fecha: "Date d'opération", tipo: 'Libellé opération', isin: 'Code ISIN', producto: 'Désignation', participaciones: 'Quantité',
    precio: 'Cours', importe: 'Montant', comision: 'Frais', retencion: 'Impôt retenu',
  },
  tipos: [
    { texto: 'Versement', tipo: 'Ingreso' }, { texto: 'Retrait', tipo: 'Retirada' }, { texto: 'Achat', tipo: 'Compra' }, { texto: 'Vente', tipo: 'Venta' },
    { texto: 'Transfert sortant OPC', tipo: 'Traspaso salida' }, { texto: 'Transfert entrant OPC', tipo: 'Traspaso entrada' },
  ],
};
/** Toma los gastos por el importe: deja de cuadrar con participaciones × precio. */
const MALA: PropuestaMapeo = { ...BUENA, columnas: { ...BUENA.columnas, importe: 'Frais', comision: null } };

function guion(...respuestas: PropuestaMapeo[]) {
  const llamadas: { muestra: string; correccion?: string }[] = [];
  const proponer: ProponerMapeo = async (muestra, correccion) => {
    llamadas.push({ muestra, ...(correccion ? { correccion } : {}) });
    return { propuesta: respuestas[Math.min(llamadas.length - 1, respuestas.length - 1)]!, modelo: 'modelo-de-guion' };
  };
  return { proponer, llamadas };
}

describe('Mapeo asistido por modelo', () => {
  it('sin modelo, un formato desconocido da un error claro', async () => {
    const r = await leerConAyuda(fichero, { catalogo: productos });
    expect(r.via).toBe('diccionario');
    expect(r.extracto.errores[0]!.mensaje).toMatch(/No encuentro una tabla/);
    expect(r.extracto.avisos.at(-1)!.mensaje).toMatch(/Con un modelo configurado/);
  });

  it('con modelo: propone, el código lo comprueba y se guarda; la segunda vez no hace falta el modelo', async () => {
    const formatos = new FormatosEnMemoria();
    const { proponer, llamadas } = guion(BUENA);
    const r = await leerConAyuda(fichero, { catalogo: productos, formatos, proponer });
    expect(r.via).toBe('modelo');
    expect(r.extracto.errores).toEqual([]);
    expect(r.extracto.movimientos).toHaveLength(movimientosJson.movimientos.length);
    expect(valorar(procesarMovimientos(r.extracto.movimientos, productos), productos).total.toFixed(2)).toBe('28910.04');
    expect(llamadas[0]!.muestra).toMatch(/Transfert sortant OPC/);
    expect(formatos.formatos.size).toBe(1);

    const otra = guion(BUENA);
    const r2 = await leerConAyuda(fichero, { catalogo: productos, formatos, proponer: otra.proponer });
    expect(r2.via).toBe('formato guardado');
    expect(otra.llamadas).toHaveLength(0);
  });

  it('si la propuesta no cuadra, se lo dice al modelo y acepta la corrección', async () => {
    const { proponer, llamadas } = guion(MALA, BUENA);
    const r = await leerConAyuda(fichero, { catalogo: productos, proponer });
    expect(r.via).toBe('modelo');
    expect(llamadas).toHaveLength(2);
    expect(llamadas[1]!.correccion).toMatch(/no cuadra con participaciones × precio/);
  });

  it('detecta precio y participaciones cambiados, aunque el importe cuadre', async () => {
    const cambiada: PropuestaMapeo = { ...BUENA, columnas: { ...BUENA.columnas, participaciones: 'Cours', precio: 'Quantité' } };
    const { proponer, llamadas } = guion(cambiada, BUENA);
    const r = await leerConAyuda(fichero, { catalogo: productos, proponer });
    expect(r.via).toBe('modelo');
    expect(llamadas[1]!.correccion).toMatch(/columnas de precio y participaciones están cambiadas/);
  });

  it('si nunca cuadra, no importa nada y no guarda el formato', async () => {
    const formatos = new FormatosEnMemoria();
    const r = await leerConAyuda(fichero, { catalogo: productos, formatos, proponer: guion(MALA).proponer });
    expect(r.extracto.errores.length).toBeGreaterThan(0);
    expect(formatos.formatos.size).toBe(0);
    expect(r.extracto.avisos.at(-1)!.mensaje).toMatch(/no cuadró con el fichero/);
  });
});
