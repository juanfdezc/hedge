import { describe, expect, it } from 'vitest';
import { leerDocumentoFondo } from '../src/ingesta/fondo';
import { FONDOS_INVENTADOS as F, fichaComercial, kidEspanol, kidIngles, kiid, noEsUnFondo } from '../evals/kids';

describe('leer la ficha de un fondo que sube alguien', () => {
  it('KID en español: cada dato con su página', async () => {
    const r = await leerDocumentoFondo('valor.pdf', await kidEspanol(F.valor));
    expect(r.ok).toBe(true);
    const d = r.doc!;
    expect(d.tipo).toBe('kid');
    expect(d.isin?.valor).toBe('ES0000000010');
    expect(d.nombre?.valor).toBe('Atalaya Valor Internacional FI');
    expect(d.gestora?.valor).toBe('Atalaya Gestión SGIIC');
    expect(d.fecha?.valor).toBe('2026-09-30');
    expect(d.riesgo).toMatchObject({ valor: 5, pagina: 1 });
    expect(d.plazoAnios?.valor).toBe('5');
    expect(d.costes.corrientes).toMatchObject({ valor: '1.75', pagina: 2 });
    expect(d.costes.operacion?.valor).toBe('0.12');
    expect(d.costes.entrada?.valor).toBe('0.00');
    expect(d.costes.salida?.valor).toBe('0.00');
    expect(d.costes.rendimiento?.valor).toBe('0.00');
    expect(d.divisa?.valor).toBe('EUR');
    expect(d.clase?.valor).toBe('renta_variable');
    expect(d.estilo?.estilos).toEqual(['value']);
    expect(d.estilo?.frase).toMatch(/valor intrínseco|inversión en valor/);
    expect(d.faltan).toEqual([]);
  });
  it('KID en inglés, quality, con coste de entrada', async () => {
    const d = (await leerDocumentoFondo('q.pdf', await kidIngles(F.calidad))).doc!;
    expect(d.idioma).toBe('en');
    expect(d.isin?.valor).toBe('LU0000000017');
    expect(d.gestora?.valor).toBe('Northwind Asset Management S.A.');
    expect(d.riesgo?.valor).toBe(4);
    expect(d.costes.corrientes?.valor).toBe('0.95');
    expect(d.costes.entrada?.valor).toBe('3.00');
    expect(d.costes.salida?.valor).toBe('0.00');
    expect(d.estilo?.estilos[0]).toBe('quality');
    expect(d.fecha?.valor).toBeUndefined;
  });
  it('un indexado no tiene estilo propio', async () => {
    const d = (await leerDocumentoFondo('i.pdf', await kidEspanol(F.indice))).doc!;
    expect(d.indexado).not.toBeNull();
    expect(d.estilo?.estilos).toEqual(['indexado']);
  });
  it('KIID y ficha comercial', async () => {
    const k = (await leerDocumentoFondo('k.pdf', await kiid(F.valor))).doc!;
    expect(k.tipo).toBe('kiid');
    expect(k.riesgo?.valor).toBe(5);
    expect(k.costes.corrientes?.valor).toBe('1.75');
    expect(k.costes.rendimiento?.valor).toBe('0.00');
    const f = (await leerDocumentoFondo('f.pdf', await fichaComercial(F.calidad))).doc!;
    expect(f.tipo).toBe('ficha');
    expect(f.costes.corrientes?.valor).toBe('0.95');
    expect(f.avisos.join(' ')).toMatch(/comisión de gestión/);
  });
  it('lo que no es la ficha de un fondo se dice', async () => {
    expect((await leerDocumentoFondo('x.pdf', await noEsUnFondo())).ok).toBe(false);
    expect((await leerDocumentoFondo('x.pdf', new TextEncoder().encode('hola'))).errores[0]).toMatch(/No es un PDF/);
  });
});

import { DatosLocales, ejecutarHerramienta, ejecutarHerramientaGestor } from '../src/herramientas';
import { leerDocumentoFondo as leer } from '../src/ingesta/fondo';
import { nuevaConversacion, responderCliente, responderPlantilla } from '../src/agente';

describe('analizar_fondo y estilo_fondo', () => {
  it('estilo de azValor: value, con la frase y el enlace de su gestora', async () => {
    const datos = await DatosLocales.crear();
    const r = await ejecutarHerramienta('estilo_fondo', { fondo: 'azValor' }, { datos, cliente: 'lucia-m' });
    expect(r.ok && (r.datos as any).varios.length).toBe(2); // «azValor» encaja con Internacional e Iberia
    const v = await ejecutarHerramienta('estilo_fondo', { fondo: 'azValor Internacional' }, { datos, cliente: 'lucia-m' });
    expect(v.ok && (v.datos as any).estilos[0].estilo).toBe('value');
    expect(v.ok && (v.datos as any).fuente.url).toMatch(/^https:\/\/www\.azvalor\.com/);
    const n = await ejecutarHerramienta('estilo_fondo', { fondo: 'Fondo Inventado Global' }, { datos, cliente: 'lucia-m' });
    expect(!n.ok && n.mensaje).toMatch(/no lo supongo/);
  });
  it('un fondo subido se analiza sin modelo, cada cifra con su página', async () => {
    const datos = await DatosLocales.crear();
    const bytes = await kidEspanol(F.valor);
    const doc = (await leer('atalaya.pdf', bytes)).doc!;
    const f = await datos.fondosSubidos.guardar('lucia-m', 'atalaya.pdf', doc, bytes);
    const r = await ejecutarHerramienta('analizar_fondo', {}, { datos, cliente: 'lucia-m' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cifras.find((c) => c.id.endsWith('.corrientes'))?.evidencias[0]).toEqual({ tipo: 'pdf', fichero: f.fichero, pagina: 2 });
    expect((r.datos as any).costeAnual.euros).toBe('187.00');
    expect((r.datos as any).tusProductos.riesgoMax).toBeGreaterThan(0);
    // Pablo no ve lo que ha subido Lucía.
    const p = await ejecutarHerramienta('analizar_fondo', {}, { datos, cliente: 'pablo-r' });
    expect(p.ok).toBe(false);
    const conv = nuevaConversacion();
    const t = await responderPlantilla(conv, `fondo:${f.id}`, { datos, cliente: 'lucia-m', hoy: '2026-12-13' });
    expect(t.auditoria.ok).toBe(true);
    expect(t.texto).toMatch(/Estilo value/);
    expect(t.texto).toMatch(/187,00 €/);
  });
  it('la gestora sube el suyo y lo compara con un cliente', async () => {
    const datos = await DatosLocales.crear();
    const bytes = await kidIngles(F.calidad);
    await datos.fondosSubidos.guardar('marta-r', 'q.pdf', (await leer('q.pdf', bytes)).doc!, bytes);
    const ctx = { datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r'], hoy: '2026-12-13' };
    const r = await ejecutarHerramientaGestor('analizar_fondo', { cliente: 'lucia-m' }, ctx);
    expect(r.ok && (r.datos as any).estilo.estilos[0]).toBe('quality');
    const e = await ejecutarHerramientaGestor('estilo_fondo', { fondo: 'Cobas Internacional' }, ctx);
    expect(e.ok && (e.datos as any).estilos[0].estilo).toBe('value');
  });
});

import { reconocerEstilo } from '../src/agente/intencion';
describe('¿qué tipo de fondo es…?', () => {
  it('reconoce la pregunta y saca el fondo', () => {
    expect(reconocerEstilo('¿Qué tipo de fondo es AZValor?')).toBe('azvalor');
    expect(reconocerEstilo('¿Cobas Internacional es value o growth?')).toBe('cobas internacional');
    expect(reconocerEstilo('¿Fundsmith es un fondo quality?')).toBe('fundsmith');
    expect(reconocerEstilo('¿Cuál es el estilo de Magallanes?')).toBe('magallanes');
    expect(reconocerEstilo('¿Qué tipo de fondo es el que tengo?')).toBeNull();
    expect(reconocerEstilo('¿Cuánto tengo en renta fija?')).toBeNull();
  });
  it('lo contesta sin modelo, con su fuente', async () => {
    const datos = await DatosLocales.crear();
    const conv = nuevaConversacion();
    const r = await responderCliente(conv, '¿Qué tipo de fondo es AZValor?', { datos, cliente: 'lucia-m', hoy: '2026-12-13', llamar: async () => { throw new Error('no debe llamar al modelo'); } } as any);
    expect(r.traza.via).toBe('intencion');
    expect(r.texto).toMatch(/\*\*value \(valor\)\*\*/);
    expect(r.texto).toMatch(/azvalor\.com/);
    const c = await responderCliente(nuevaConversacion(), '¿Cobas Internacional es value o growth?', { datos, cliente: 'diego-s', hoy: '2026-12-13', llamar: async () => { throw new Error('no'); } } as any);
    expect(c.texto).toMatch(/Cobas Internacional FI \(clase C\)\*\* es un fondo \*\*value/);
  });
});
