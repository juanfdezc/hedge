'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { TextoSello } from './TextoSello';

/** Una cifra de la respuesta, ya escrita como sale en el texto («28.910,04 €»), con su fuente en palabras. */
export interface CifraCompartida {
  id: string;
  etiqueta: string;
  forma: string;
  fuentes: string[];
  calculo?: string;
}

const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * La respuesta compartida, como en el chat: cada cifra se toca y enseña de dónde sale, justo debajo del párrafo.
 * Quien la recibe no tiene cuenta: aquí no hay nada más que tocar.
 */
export function RespuestaCompartida({ texto, cifras }: { texto: string; cifras: CifraCompartida[] }) {
  const [abierta, setAbierta] = useState<{ bloque: number; cifra: CifraCompartida } | null>(null);
  const { re, porForma } = useMemo(() => {
    const porForma = new Map<string, CifraCompartida>();
    for (const c of cifras) if (c.forma && !porForma.has(c.forma)) porForma.set(c.forma, c);
    const formas = [...porForma.keys()].sort((a, b) => b.length - a.length).map(escapar);
    // Una cifra entera: ni el final de otro número ni su principio.
    // El «+» de delante es parte de la cifra, como en el chat.
    return { re: formas.length ? new RegExp(`(?<![\\d.,])(\\+?(?:${formas.join('|')}))(?![\\d])`, 'g') : null, porForma };
  }, [cifras]);

  const trozo = (t: string, clave: string, bloque: number): ReactNode => {
    if (!re) return t;
    const partes: ReactNode[] = [];
    let desde = 0;
    for (const m of t.matchAll(re)) {
      const c = porForma.get(m[1]!.replace(/^\+/, ''));
      if (!c) continue;
      if (m.index > desde) partes.push(t.slice(desde, m.index));
      const esta = abierta?.cifra.id === c.id && abierta.bloque === bloque;
      partes.push(
        <button key={`${clave}-${m.index}`} type="button" className="comp-cifra" aria-expanded={esta} title="¿De dónde sale?" onClick={() => setAbierta(esta ? null : { bloque, cifra: c })}>{m[1]}</button>,
      );
      desde = m.index + m[1]!.length;
    }
    if (!partes.length) return t;
    if (desde < t.length) partes.push(t.slice(desde));
    return partes;
  };

  const tras = (bloque: number): ReactNode => {
    if (abierta?.bloque !== bloque) return null;
    const c = abierta.cifra;
    return (
      <aside className="comp-fuente entra" role="status">
        <span className="mono">DE DÓNDE SALE · {c.forma}</span>
        <b>{c.etiqueta}</b>
        {c.fuentes.map((f) => <span key={f}>{f}</span>)}
        {c.calculo && <span className="comp-como">Cómo se calcula: {c.calculo}</span>}
        <button type="button" className="comp-cerrar" aria-label="Cerrar" onClick={() => setAbierta(null)}>×</button>
      </aside>
    );
  };

  return <TextoSello texto={texto} pintar={{ trozo, tras }} />;
}

/** «Guardar en PDF»: llama a imprimir y el navegador lo guarda como PDF. Lo plegado se abre para que salga en el papel, también con Cmd+P. */
export function GuardarEnPdf() {
  useEffect(() => {
    let plegados: HTMLDetailsElement[] = [];
    const abrir = () => {
      plegados = [...document.querySelectorAll<HTMLDetailsElement>('.comp-pagina details')].filter((d) => !d.open);
      for (const d of plegados) d.open = true;
    };
    const cerrar = () => {
      for (const d of plegados) d.open = false;
      plegados = [];
    };
    window.addEventListener('beforeprint', abrir);
    window.addEventListener('afterprint', cerrar);
    return () => {
      window.removeEventListener('beforeprint', abrir);
      window.removeEventListener('afterprint', cerrar);
    };
  }, []);
  return (
    <button type="button" className="comp-pdf" onClick={() => window.print()}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></svg>
      Guardar en PDF
    </button>
  );
}
