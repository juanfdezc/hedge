import { beforeAll, describe, expect, it } from 'vitest';
import { type Llamar, nuevaConversacion, responderCliente } from '../src/agente';
import { DatosLocales } from '../src/herramientas';
import { type Bloque, type Celda, type Informe, conFuentePropia, fuentesInforme, informePdf, prepararInforme, textoDelInforme, type Valor, winAnsi } from '../src/informe';

let datos: DatosLocales;
beforeAll(async () => {
  datos = await DatosLocales.crear();
});

const HOY = '2026-12-12';
const preparar = (cliente: string, o: Parameters<typeof prepararInforme>[1] = {}, controles = {}) =>
  prepararInforme({ datos, cliente, hoy: HOY, controles }, o);

/** Todas las cifras que se ven en el informe. */
function valores(inf: Informe): Valor[] {
  const out: Valor[] = [inf.valor, ...(inf.resultado ? [inf.resultado] : [])];
  const de = (c: Celda) => (typeof c === 'string' ? [] : [c]);
  for (const s of inf.secciones) {
    for (const b of s.bloques as Bloque[]) {
      if (b.tipo === 'cifras') out.push(...b.items.map((i) => i.valor));
      if (b.tipo === 'texto') out.push(...b.partes.flatMap(de));
      if (b.tipo === 'tabla') out.push(...[...b.filas, b.total ?? []].flat().flatMap(de));
      if (b.tipo === 'linea') out.push(b.etiquetaInicio, b.etiquetaFin);
      if (b.tipo === 'barras') out.push(...b.items.flatMap((i) => [i.texto, ...(i.textoModelo ? [i.textoModelo] : [])]));
    }
  }
  return out;
}
const titulos = (inf: Informe) => inf.secciones.map((s) => s.titulo);

describe('informe: Lucía (asesorada, Excel de movimientos)', () => {
  let inf: Informe;
  beforeAll(async () => {
    inf = await preparar('lucia-m', { nombre: 'Lucía M.' });
  });

  it('el trimestre de los últimos datos, con las cifras de referencia', () => {
    expect(inf.trimestre).toBe('2026-T4');
    expect(inf.periodo).toBe('4.º trimestre de 2026');
    expect(inf.detallePeriodo).toBe('Del 01/10/2026 al 30/10/2026 (último día con datos)');
    expect(inf.valor.texto).toBe('28.910,04 €');
    expect(inf.resultado?.texto).toBe('+4.710,04 €');
    const texto = textoDelInforme(inf);
    for (const t of ['−430,61 €', '24.200,00 €', '+20,8 %', '79,0 %', '25 %', '44,84 €', '161,61 €', '+894,01 €', '927,00 €']) expect(texto).toContain(t);
    expect(titulos(inf)).toEqual(['Tu trimestre', 'Desde que empezaste', 'Cómo está repartida', 'Tus productos', 'Tus impuestos de 2026', 'Lo que viene', 'Cómo leer este informe']);
    expect(inf.cliente.gestora).toBe('Marta R.');
  });

  it('cada cifra tiene su nota, y cada nota dice de dónde sale en palabras', () => {
    const vs = valores(inf);
    expect(vs.length).toBeGreaterThan(60);
    for (const v of vs) expect(inf.notas[v.nota - 1]?.n, v.texto).toBe(v.nota);
    for (const n of inf.notas) {
      expect(n.fuentes.length, n.que).toBeGreaterThan(0);
      expect(n.fuentes.join(' '), n.que).not.toMatch(/\.xlsx|fila \d|p\. \d/);
      expect(n.tecnica).toBeUndefined();
    }
    // La misma cifra en dos sitios es la misma nota: el valor de la portada y el de «Desde que empezaste».
    const desde = inf.secciones.find((s) => s.titulo === 'Desde que empezaste')!.bloques[0] as Extract<Bloque, { tipo: 'cifras' }>;
    expect(desde.items[0]!.valor.nota).toBe(inf.valor.nota);
    // Con el mismo número, cifras distintas (el valor final del trimestre, el último punto de la evolución) tienen su propia nota.
    expect(new Set(vs.filter((v) => v.texto === '28.910,04 €').map((v) => v.nota)).size).toBe(3);
  });

  it('otro trimestre, ya cerrado', async () => {
    const t3 = await preparar('lucia-m', { trimestre: '2026-T3' });
    expect(t3.detallePeriodo).toBe('Del 01/07/2026 al 30/09/2026');
    expect(textoDelInforme(t3)).toContain('−172,85 €');
  });

  it('la versión de la gestora añade fichero, filas y páginas', async () => {
    const g = await preparar('lucia-m', { para: 'gestora', nombre: 'Lucía M.' });
    expect(g.titulo).toBe('Informe de la cartera de Lucía M.');
    expect(g.notas.every((n) => n.tecnica?.length)).toBe(true);
    expect(g.notas.flatMap((n) => n.tecnica!).join(' ')).toMatch(/Movimientos de la cartera\.xlsx · filas/);
  });

  it('sin el interruptor de fiscalidad no hay impuestos; en pausa no hay informe', async () => {
    const sin = await preparar('lucia-m', {}, { fiscalidad: false });
    expect(titulos(sin)).not.toContain('Tus impuestos de 2026');
    await expect(preparar('lucia-m', {}, { pausado: true })).rejects.toThrow(/pausa/);
  });
});

describe('informe: el tipo de servicio manda', () => {
  it('Pablo (no asesorada): sin cartera modelo, y lo dice', async () => {
    const inf = await preparar('pablo-r');
    const reparto = inf.secciones.find((s) => s.titulo === 'Cómo está repartida')!;
    const tabla = reparto.bloques.find((b) => b.tipo === 'tabla') as Extract<Bloque, { tipo: 'tabla' }>;
    expect(tabla.columnas.map((c) => c.titulo)).not.toContain('Modelo');
    expect(textoDelInforme(inf)).toMatch(/no la compara con la cartera modelo/);
    expect(textoDelInforme(inf)).toContain('14.996,42 €');
  });

  it('Diego (por su cuenta): sin gestora ni calendario del banco', async () => {
    const inf = await preparar('diego-s');
    expect(inf.cliente.gestora).toBeNull();
    expect(titulos(inf)).not.toContain('Lo que viene');
    expect(textoDelInforme(inf)).not.toMatch(/tu gestora/i);
    expect(textoDelInforme(inf)).toMatch(/no te recomienda qué hacer/);
    expect(inf.valor.texto).toBe('15.554,40 €');
  });

  it('Cliente B (solo el informe del banco): la foto de sus tres carteras, sin trimestre', async () => {
    const inf = await preparar('cliente-b');
    expect(inf.trimestre).toBeNull();
    expect(inf.periodo).toBe('Situación a 27/10/2026');
    expect(inf.valor.texto).toBe('2.060.258,93 €');
    expect(titulos(inf).slice(0, 4)).toEqual(['Tus carteras', 'Cartera Asesorada', 'Cartera de Gestión Discrecional', 'Cartera No Asesorada']);
    expect(textoDelInforme(inf)).toContain('18.141,76 €'); // Repsol
    expect(textoDelInforme(inf)).toMatch(/sin sus movimientos/);
  });
});

describe('informe en PDF', () => {
  it('el del cliente no dice de dónde sale cada cifra: sin anexo ni enlaces (decisión 91)', async () => {
    const inf = await preparar('lucia-m', { nombre: 'Lucía M.' });
    const pdf = await informePdf(inf);
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
    const crudo = new TextDecoder('latin1').decode(pdf);
    // pdfkit siempre escribe un /Dests vacío: lo que no tiene que haber son destinos ni enlaces.
    expect(crudo).not.toContain('(nota-');
    expect(crudo).not.toMatch(/\/S \/GoTo/);
    expect(textoDelInforme(inf)).not.toMatch(/su nota|páginas del final/);
    // Lo mismo dos veces, los mismos bytes (salvo el identificador del fichero): se puede guardar y comparar.
    expect((await informePdf(inf)).length).toBe(pdf.length);
  });

  it('el de la gestora sí: una nota enlazada por cifra y el texto en WinAnsi', async () => {
    const inf = await preparar('lucia-m', { para: 'gestora', nombre: 'Lucía M.' });
    const pdf = await informePdf(inf);
    const crudo = new TextDecoder('latin1').decode(pdf);
    expect(crudo).toContain('/Dests');
    expect((crudo.match(/\/S \/GoTo/g) ?? []).length).toBeGreaterThan(60);
    expect(textoDelInforme(inf)).toMatch(/su nota en las páginas del final/);
    // Lo mismo dos veces, los mismos bytes (salvo el identificador del fichero): se puede guardar y comparar.
    expect((await informePdf(inf)).length).toBe(pdf.length);
  });

  it('con las tipografías de la web incrustadas: van dentro del PDF, con el signo menos de verdad y los mismos bytes', async () => {
    const fuentes = await fuentesInforme();
    expect(fuentes).toBeDefined();
    const inf = await preparar('lucia-m', { para: 'gestora', nombre: 'Lucía M.' });
    const pdf = await informePdf(inf, { fuentes });
    const crudo = new TextDecoder('latin1').decode(pdf);
    expect(crudo).toMatch(/\+HindMadurai-Regular/);
    expect(crudo).toMatch(/\+HindMadurai-SemiBold/);
    expect(crudo).not.toContain('/BaseFont /Helvetica');
    expect((crudo.match(/\/S \/GoTo/g) ?? []).length).toBeGreaterThan(60);
    expect((await informePdf(inf, { fuentes })).length).toBe(pdf.length);
    expect(conFuentePropia('−430,61 € → 1 ≥ 0')).toBe('−430,61 € a 1 ≥ 0');
    // Sin la carpeta, el informe sale igualmente, con las estándar.
    expect(await fuentesInforme('/no/existe')).toBeUndefined();
  });

  it('cambia lo que las fuentes estándar no tienen', () => {
    expect(winAnsi('−430,61 € → 1 ≥ 0')).toBe('–430,61 € a 1 >= 0');
    expect(winAnsi('Situación «año» · 4.º …')).toBe('Situación «año» · 4.º …');
  });
});

describe('el informe desde el chat, sin modelo', () => {
  const sinModelo: Llamar = async () => {
    throw new Error('ha llamado al modelo');
  };
  const op = (cliente: string) => ({ datos, cliente, hoy: HOY, llamar: sinModelo });

  it('«¿Me preparas el informe del trimestre?» da el resumen del trimestre y el enlace al PDF', async () => {
    for (const pregunta of ['¿Me preparas el informe del trimestre?', 'Quiero el informe trimestral en PDF', '¿Cómo me ha ido este trimestre?']) {
      const conv = nuevaConversacion();
      const r = await responderCliente(conv, pregunta, op('lucia-m'));
      expect(conv.carril, pregunta).toBe('fijo');
      expect(r.auditoria.ok, r.texto).toBe(true);
      expect(r.texto).toContain('4.º trimestre de 2026');
      expect(r.texto).toContain('de 28.740,65 € a 28.910,04 €');
      expect(r.texto).toContain('aportaste 600,00 € en neto');
      expect(r.texto).toContain('−430,61 €');
      expect(r.texto).toContain('[Descargar el informe (PDF)](/api/informe)');
    }
  });

  it('con solo la foto del banco, lo dice y no habla de trimestre', async () => {
    const r = await responderCliente(nuevaConversacion(), '¿Me preparas el informe del trimestre?', op('cliente-b'));
    expect(r.auditoria.ok, r.texto).toBe(true);
    expect(r.texto).toContain('2.060.258,93 €');
    expect(r.texto).toContain('no lleva trimestre ni impuestos');
  });
});
