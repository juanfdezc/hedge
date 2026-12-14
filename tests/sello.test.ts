import { beforeEach, describe, expect, it } from 'vitest';
import { cifrasSelladas, comprobarRecibo, nuevaConversacion, rehacerFija, responderPlantilla, Sellos, sePuedeSellar } from '../src/agente';
import { DatosLocales } from '../src/herramientas';

/** Respuesta con sello (decisión 74): un enlace que enseña una respuesta, con sus fuentes, y deja repetir la cuenta sin cuenta. */

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const fija = (cliente: string, id: string) => responderPlantilla(nuevaConversacion(), id, { datos, cliente, hoy: '2026-12-13' });

describe('respuesta con sello', () => {
  it('la Renta de Lucía: cada cifra con su fuente en palabras, y la cuenta se repite igual desde el sello', async () => {
    const r = await fija('lucia-m', 'renta');
    expect(sePuedeSellar(r.recibo!, 'lucia-m')).toBeNull();
    const cifras = (await cifrasSelladas(r.recibo!, datos))!;
    expect(cifras.length).toBeGreaterThan(3);
    expect(cifras.every((c) => c.etiqueta && c.fuentes.length > 0)).toBe(true);
    expect(cifras.some((c) => c.valor === '161.61')).toBe(true);
    expect(cifras.flatMap((c) => c.fuentes).join(' ')).toMatch(/Tu extracto del banco|Lo que dice la ley/);
    const sellos = new Sellos();
    const s = await sellos.crear({ cliente: 'lucia-m', nombre: 'Lucía M.', pregunta: '¿Qué tengo que declarar en la Renta?', recibo: r.recibo!, cifras });
    expect(s.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const visto = await sellos.ver(s.id);
    expect(visto.estado).toBe('vigente');
    if (visto.estado !== 'vigente') return;
    // Quien lo abre repite la cuenta con el recibo del sello, sin sesión.
    const c = await comprobarRecibo(visto.sello.recibo, datos, rehacerFija(datos));
    expect(c).toMatchObject({ ok: true, integro: true, texto: 'igual' });
    // Un sello por respuesta: compartirla otra vez da el mismo enlace.
    expect((await sellos.crear({ cliente: 'lucia-m', nombre: 'Lucía M.', pregunta: null, recibo: r.recibo!, cifras })).id).toBe(s.id);
  });

  it('un sello tocado deja de cuadrar', async () => {
    const r = await fija('lucia-m', 'renta');
    const tocado = { ...r.recibo!, texto: r.recibo!.texto.replace('161,61', '61,61') };
    expect((await comprobarRecibo(tocado, datos, rehacerFija(datos))).ok).toBe(false);
  });

  it('solo las respuestas del cliente, con cifras y sin efectos', async () => {
    const r = await fija('lucia-m', 'renta');
    expect(sePuedeSellar(r.recibo!, 'pablo-r')).toMatch(/no es tuya/);
    expect(sePuedeSellar({ ...r.recibo!, cifras: [] }, 'lucia-m')).toMatch(/no lleva cifras/);
    expect(sePuedeSellar({ ...r.recibo!, llamadas: [...r.recibo!.llamadas, { nombre: 'crear_propuesta', entrada: {}, huella: 'x' }] }, 'lucia-m')).toMatch(/no se puede repetir/);
    expect(sePuedeSellar({ ...r.recibo!, quien: { gestor: 'marta-r', clientes: ['lucia-m'] } }, 'lucia-m')).toMatch(/no es tuya/);
  });

  it('caduca, se retira (solo su dueño) y un código inventado no enseña nada', async () => {
    const r = await fija('lucia-m', 'renta');
    const cifras = (await cifrasSelladas(r.recibo!, datos))!;
    let ahora = new Date('2026-12-13T10:00:00Z');
    const sellos = new Sellos(null, () => ahora);
    const s = await sellos.crear({ cliente: 'lucia-m', nombre: 'Lucía M.', pregunta: null, recibo: r.recibo!, cifras });
    expect(s.caduca).toBe('2027-01-12T10:00:00.000Z');
    expect(await sellos.ver('no-es-un-codigo')).toEqual({ estado: 'no_existe' });
    expect(await sellos.ver('A'.repeat(22))).toEqual({ estado: 'no_existe' });
    expect(await sellos.retirar('pablo-r', s.id)).toBe(false);
    expect((await sellos.ver(s.id)).estado).toBe('vigente');
    expect((await sellos.de('lucia-m')).map((x) => x.id)).toEqual([s.id]);
    ahora = new Date('2027-01-12T10:00:01Z');
    expect(await sellos.ver(s.id)).toEqual({ estado: 'caducado' });
    expect(await sellos.de('lucia-m')).toEqual([]);
    ahora = new Date('2026-12-14T10:00:00Z');
    expect(await sellos.retirar('lucia-m', s.id)).toBe(true);
    // Retirado no enseña nada de la respuesta.
    expect(await sellos.ver(s.id)).toEqual({ estado: 'retirado' });
  });

  it('si los datos han cambiado desde la respuesta, no se sella', async () => {
    const r = await fija('lucia-m', 'renta');
    const otro = { ...r.recibo!, cifras: r.recibo!.cifras.map((c, i) => (i === 0 ? { ...c, valor: '1.00' } : c)) };
    expect(await cifrasSelladas(otro, datos)).toBeNull();
  });
});
