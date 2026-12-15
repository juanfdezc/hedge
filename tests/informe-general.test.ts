import { readdirSync, readFileSync } from 'node:fs';
import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { BANCO_DESCONOCIDO, BANCOS, informeBancoPdf, informeInventado, ROTURAS } from '../evals/informes-bancos';
import { DatosLocales, ejecutarHerramienta, importarCliente } from '../src/herramientas';
import { claseDeGrupo } from '../src/herramientas/comite';
import { clasePdf, leerInformeDeCartera, leerPdf, numeroDelInforme } from '../src/ingesta';

const fichero = (ruta: string) => new Uint8Array(readFileSync(new URL(`../${ruta}`, import.meta.url)));
const leer = async (bytes: Uint8Array) => leerInformeDeCartera(await leerPdf(bytes));

/** Decisión 94: el informe de cartera en PDF de cualquier banco, leído por sus columnas y cuadrado con sus totales. */
describe('informes de cartera de otros bancos', () => {
  it('lee cada banco inventado al céntimo: carteras, posiciones, ISIN, grupos y fecha', async () => {
    for (const banco of BANCOS) {
      for (let s = 1; s <= 4; s++) {
        const v = informeInventado(s, banco);
        const inf = await leer(await informeBancoPdf(v, banco));
        expect(inf.errores, `${banco} ${s}`).toEqual([]);
        expect(inf).toMatchObject({ lector: 'general', cuadra: true, fecha: '2026-11-30' });
        expect(inf.subcarteras.map((k) => [k.nombre, k.valor])).toEqual(v.carteras.map((k) => [k.nombre, k.valor]));
        v.carteras.forEach((k, i) => {
          const leida = inf.subcarteras[i]!;
          expect(leida.servicio).toBe(k.servicio);
          expect(leida.posiciones.map((p) => p.valor)).toEqual(k.posiciones.map((p) => p.valor));
          k.posiciones.forEach((p, j) => {
            const l = leida.posiciones[j]!;
            expect(l.producto.endsWith(p.nombre.replace(/^Acciones /, '')), `${l.producto} / ${p.nombre}`).toBe(true);
            if (banco !== 'sierra') expect(l.isin ?? null).toBe(p.isin);
            // Lo que el banco agrupa, Hedge sabe de qué clase es (por el título del grupo o por su columna).
            if (banco !== 'sierra') expect(claseDeGrupo(l.grupo), `${banco}: ${l.grupo}`).toBe(p.clase);
          });
        });
      }
    }
  }, 120_000);

  it('una tabla que sigue en la página siguiente se lee entera, con la cabecera repetida', async () => {
    const v = informeInventado(1, 'northgate');
    const inf = await leer(await informeBancoPdf(v, 'northgate'));
    expect(inf.subcarteras[0]!.paginas).toEqual([1, 2]);
    expect(inf.subcarteras[0]!.posiciones.some((p) => p.pagina === 2)).toBe(true);
    expect(inf.total).toEqual({ valor: v.total, pagina: 2 });
  });

  it('unas columnas que no conoce (en alemán) las reconoce por sus cifras, y lo dice', async () => {
    for (let s = 1; s <= 4; s++) {
      const v = informeInventado(s, BANCO_DESCONOCIDO);
      const inf = await leer(await informeBancoPdf(v, BANCO_DESCONOCIDO));
      expect(inf.cuadra, inf.errores.map((e) => e.mensaje).join('; ')).toBe(true);
      expect(inf.subcarteras[0]!.posiciones.map((p) => [p.producto, p.isin ?? null, p.valor])).toEqual(v.carteras[0]!.posiciones.map((p) => [p.nombre, p.isin, p.valor]));
      expect(inf.avisos.map((a) => a.mensaje).join(' ')).toMatch(/«Kurswert» es el valor \(suma su total\)/);
      expect(inf.avisos.map((a) => a.mensaje).join(' ')).toMatch(/«Stück» es los títulos.*«Kurs» es el precio/);
    }
  });

  it('lo roto no se usa, y dice qué tabla, en qué página y por qué', async () => {
    for (const banco of [...BANCOS, BANCO_DESCONOCIDO]) {
      const v = informeInventado(2, banco);
      for (const r of ROTURAS) {
        const inf = await leer(await informeBancoPdf(v, banco, r));
        expect(inf.cuadra, `${banco} ${r}`).toBe(false);
        const dice = inf.errores.map((e) => e.mensaje).join(' ');
        if (r === 'suma') expect(dice, `${banco}`).toMatch(/p\. \d.*(dice|suman).*no cuadra/);
        if (r === 'titulos') expect(dice, `${banco}`).toMatch(/títulos a .* son .* pero el informe dice/);
        if (r === 'sin_total') expect(dice, `${banco}`).toMatch(/no tiene línea de total|no entiendo sus columnas/);
      }
    }
  }, 120_000);

  it('sin totales ni nombres de columna que conozca, no supone nada: enseña lo que ha visto', async () => {
    const inf = await leer(await informeBancoPdf(informeInventado(1, BANCO_DESCONOCIDO), BANCO_DESCONOCIDO, 'sin_total'));
    expect(inf.subcarteras).toEqual([]);
    expect(inf.errores[0]!.mensaje).toMatch(/no entiendo sus columnas \(p\. 1: Bezeichnung · Kennnummer · Stück · Kurs · Kurswert · Anteil\)/);
    expect(inf.candidatas?.[0]).toMatchObject({ pagina: 1, celdas: ['Bezeichnung', 'Kennnummer', 'Stück', 'Kurs', 'Kurswert', 'Anteil'] });
  });

  it('los números como los escribe cada banco; un ISIN o una fecha no son números', () => {
    expect(numeroDelInforme('1.234,56', ',')!.toString()).toBe('1234.56');
    expect(numeroDelInforme('1,234.56', '.')!.toString()).toBe('1234.56');
    expect(numeroDelInforme('1 234,56', ',')!.toString()).toBe('1234.56');
    expect(numeroDelInforme('(1.234,56)', ',')!.toString()).toBe('-1234.56');
    expect(numeroDelInforme('1.234,56-', ',')!.toString()).toBe('-1234.56');
    expect(numeroDelInforme('−12,50 €', ',')!.toString()).toBe('-12.5');
    expect(numeroDelInforme('8,38 USD', ',')!.toString()).toBe('8.38');
    expect(numeroDelInforme('26', ',')!.toString()).toBe('26');
    expect(numeroDelInforme('ES6830243522', ',')).toBeNull();
    expect(numeroDelInforme('30/11/2026', ',')).toBeNull();
    expect(numeroDelInforme('S&P 500', ',')).toBeNull();
    expect(numeroDelInforme('1.234.56', ',')).toBeNull();
  });

  it('los informes de estrategia no se toman por una cartera, y el de Orvenza lo sigue leyendo su lector', async () => {
    for (const f of readdirSync(new URL('../datos/estrategia/', import.meta.url))) {
      const doc = await leerPdf(fichero(`datos/estrategia/${f}`));
      expect(leerInformeDeCartera(doc).subcarteras, f).toEqual([]);
      expect(clasePdf(doc).clase, f).toBe('estrategia');
    }
    const reto = await leerPdf(fichero('datos/reto/Informe de la cartera.pdf'));
    expect(leerInformeDeCartera(reto)).toMatchObject({ lector: 'orvenza', cuadra: true, total: { valor: '2060258.93' } });
    for (const b of [...BANCOS, BANCO_DESCONOCIDO]) expect(clasePdf(await leerPdf(await informeBancoPdf(informeInventado(1, b), b))).clase, b).toBe('informe_cliente');
  }, 120_000);

  it('da de alta al cliente: dos carteras con su servicio, y cada cifra con la página del informe', async () => {
    const datos = await DatosLocales.crear();
    const v = informeInventado(3, 'sierra');
    const r = await importarCliente(datos, await informeBancoPdf(v, 'sierra'), 'Caja Sierra posicion global.pdf', { alias: 'sierra-prueba', nombre: 'Prueba Sierra', perfil: 'moderado' });
    expect(r.errores).toEqual([]);
    expect(r).toMatchObject({ ok: true, alias: 'sierra-prueba', contenido: 'informe PDF' });
    expect(r.carteras.map((k) => [k.nombre, k.servicio, k.servicioSupuesto])).toEqual([
      ['Cartera asesorada', 'asesorada', false],
      ['Cartera de gestión discrecional', 'discrecional', false],
    ]);
    const res = await ejecutarHerramienta('resumen_cartera', {}, { datos, cliente: 'sierra-prueba' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const total = res.cifras.find((c) => c.id === 'resumen.total.valor' || c.id.endsWith('valorTotal') || c.id === 'resumen.valor_total');
    const valores = res.cifras.filter((c) => /^resumen\.[^.]+\.valor$/.test(c.id)).map((c) => c.valor);
    expect(valores).toEqual(v.carteras.map((k) => k.valor));
    if (total) expect(new Decimal(total.valor).eq(v.total)).toBe(true);
    const pos = await ejecutarHerramienta('posiciones', { cartera: r.carteras[0]!.id }, { datos, cliente: 'sierra-prueba' });
    expect(pos.ok).toBe(true);
    if (!pos.ok) return;
    expect(pos.cifras.length).toBeGreaterThan(0);
    for (const c of pos.cifras) expect(c.evidencias.some((e) => e.tipo === 'pdf' && e.pagina === 1), c.id).toBe(true);
  });
});
