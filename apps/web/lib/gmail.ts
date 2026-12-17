const MAX_CUERPO = 1800;

/** Limpia marcas internas de cifras (⟦id⟧valor⟦/⟧) y markdown ligero para dejar texto plano listo para un correo. */
export function limpiarTextoCorreo(texto: string): string {
  return texto
    .replace(/⟦[^⟧/][^⟧]*⟧(.*?)⟦\/⟧/g, '$1')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/\[([^\]]+)\]\(\/[^\s)]+\)/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Abre la redacción de Gmail en una pestaña nueva con asunto y cuerpo pre-rellenados.
 * Hedge nunca envía correos por su cuenta (MiFID II): quien revisa y pulsa «Enviar» es siempre la persona.
 */
export function enlaceGmail(o: { para?: string; asunto: string; cuerpo: string }): string {
  const limpio = limpiarTextoCorreo(o.cuerpo);
  const cuerpo = limpio.length > MAX_CUERPO ? `${limpio.slice(0, MAX_CUERPO - 1).trimEnd()}…` : limpio;
  const p = new URLSearchParams({ view: 'cm', fs: '1', su: o.asunto.trim(), body: cuerpo });
  if (o.para?.trim()) p.set('to', o.para.trim());
  return `https://mail.google.com/mail/?${p.toString()}`;
}
