'use client';

import { useEffect, useRef } from 'react';
import { HTML_PORTADA } from './contenido';
import './landing.css';

/**
 * La portada de Hedge (decisión 49). El HTML sale del lienzo del diseño, con cada variante marcada:
 * data-pon="seg:1" elige, y data-on / data-off enseñan o esconden según lo elegido. El tema (verde, naranja o GPTadvisor)
 * va en <html data-tema> y se recuerda en el navegador, igual que en el resto de la web.
 */
export function Portada({ entrar }: { entrar: { href: string; texto: string } | null }) {
  const raiz = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = raiz.current;
    if (!el) return;
    if (entrar) {
      el.querySelectorAll<HTMLAnchorElement>('a[href="/entrar"]').forEach((a) => { a.href = entrar.href; });
      const nav = el.querySelector<HTMLAnchorElement>('a[data-entrar]');
      if (nav) nav.textContent = entrar.texto;
    }
    const alPulsar = (e: MouseEvent) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pon]');
      if (!b || !el.contains(b)) return;
      const [grupo, i] = b.dataset.pon!.split(':');
      if (grupo === 'tema') {
        const t = (['verde', 'naranja', 'gptadvisor'] as const)[Number(i)] ?? 'verde';
        if (t === 'verde') delete document.documentElement.dataset.tema;
        else document.documentElement.dataset.tema = t;
        try { localStorage.setItem('hedge-tema', t); } catch { /* solo esta visita */ }
      } else if (grupo && i) {
        el.dataset[grupo] = i;
      }
    };
    el.addEventListener('click', alPulsar);
    return () => el.removeEventListener('click', alPulsar);
  }, [entrar]);

  return <div ref={raiz} className="landing" data-seg="1" data-fu="0" dangerouslySetInnerHTML={{ __html: HTML_PORTADA }} />;
}
