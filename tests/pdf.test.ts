import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { leerPdf } from '../src/ingesta';

describe('PDF del informe del cliente B', () => {
  it('lo parte en páginas con texto y encuentra las subcarteras en la página 7', async () => {
    const doc = await leerPdf(readFileSync(new URL('../datos/reto/Informe de la cartera.pdf', import.meta.url)));
    expect(doc.errores).toEqual([]);
    expect(doc.paginas.length).toBeGreaterThan(10);
    const p7 = doc.paginas.find((p) => p.pagina === 7)!;
    expect(p7.texto).toContain('1.469.797,46');
    expect(p7.texto).toContain('547.236,21');
    expect(p7.texto).toContain('43.225,26');
    // Leer las 61 páginas tarda unos segundos; con la web compilando al lado pasaba de los 5 s por defecto.
  }, 30_000);

  it('rechaza un fichero que no es PDF', async () => {
    const doc = await leerPdf(new TextEncoder().encode('no soy un pdf'));
    expect(doc.errores[0]!.mensaje).toMatch(/No se puede leer el PDF/);
  });
});
