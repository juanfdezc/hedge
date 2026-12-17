import { describe, expect, it } from 'vitest';
import { enlaceGmail, limpiarTextoCorreo } from '../apps/web/lib/gmail';

describe('gmail: redacción segura sin envío automático', () => {
  it('limpia marcas internas de cifras y markdown ligero conservando los números exactos', () => {
    const bruto = 'Tu cartera vale **⟦resumen.lucia.valor⟧28.910,04 €⟦/⟧**.\n\n[Abrir el KID](https://ejemplo.com/kid.pdf) · [Descargar](/api/informe)';
    expect(limpiarTextoCorreo(bruto)).toBe('Tu cartera vale 28.910,04 €.\n\nAbrir el KID (https://ejemplo.com/kid.pdf) · Descargar');
  });

  it('construye un enlace válido de Gmail con asunto, cuerpo limpio y destinatario opcional', () => {
    const url = new URL(enlaceGmail({
      para: 'cliente@ejemplo.com',
      asunto: 'Resumen de cartera · Hedge',
      cuerpo: 'Hola Lucía,\n\nTu cartera vale **⟦id⟧28.910,04 €⟦/⟧**.',
    }));
    expect(url.origin + url.pathname).toBe('https://mail.google.com/mail/');
    expect(url.searchParams.get('view')).toBe('cm');
    expect(url.searchParams.get('fs')).toBe('1');
    expect(url.searchParams.get('to')).toBe('cliente@ejemplo.com');
    expect(url.searchParams.get('su')).toBe('Resumen de cartera · Hedge');
    expect(url.searchParams.get('body')).toBe('Hola Lucía,\n\nTu cartera vale 28.910,04 €.');
  });

  it('recorta cuerpos muy largos para no superar el límite de URL del navegador', () => {
    const largo = 'a'.repeat(4000);
    const url = new URL(enlaceGmail({ asunto: 'Largo', cuerpo: largo }));
    const body = url.searchParams.get('body')!;
    expect(body.length).toBeLessThanOrEqual(1800);
    expect(body.endsWith('…')).toBe(true);
  });
});
