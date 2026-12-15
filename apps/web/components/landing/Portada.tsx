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
      // Con sesión, «Entrar» lleva a su sitio; «Pruébalo con tus datos» y «Ver un ejemplo» siguen donde estaban.
      const nav = el.querySelector<HTMLAnchorElement>('a[data-entrar]');
      if (nav) {
        nav.href = entrar.href;
        nav.textContent = entrar.texto;
      }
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
    const parar = alBajar(el);
    return () => {
      el.removeEventListener('click', alPulsar);
      parar();
    };
  }, [entrar]);

  return <div ref={raiz} className="landing" data-seg="1" data-fu="0" dangerouslySetInnerHTML={{ __html: HTML_PORTADA }} />;
}

/**
 * Lo que pasa al bajar (decisión 65): cada bloque aparece cuando llega a la pantalla, las cifras cuentan desde cero y «Hedge
 * trabaja de noche» avanza paso a paso con el panel quieto. Sin movimiento si el sistema lo pide; el lienzo lo enseña todo.
 */
function alBajar(el: HTMLElement): () => void {
  const noche = el.querySelector<HTMLElement>('.noche');
  const pasos = noche ? Array.from(noche.querySelectorAll<HTMLElement>('.noche-paso')) : [];
  const vistos: IntersectionObserver[] = [];
  if (noche && pasos.length && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) noche.dataset.paso = String(pasos.indexOf(e.target as HTMLElement)); }), { rootMargin: '-45% 0px -45% 0px' });
    pasos.forEach((p) => io.observe(p));
    vistos.push(io);
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return () => vistos.forEach((io) => io.disconnect());

  // Qué aparece: lo marcado en el lienzo, cada tarjeta de función y lo de primer nivel de cada sección (menos el inicio).
  const aparecen = new Set<HTMLElement>(el.querySelectorAll<HTMLElement>('[data-r], .func'));
  el.querySelectorAll<HTMLElement>('section:not(#inicio) > *').forEach((x) => {
    if (!x.querySelector('[data-r], .func') && !x.closest('[data-r]') && !x.classList.contains('noche-rejilla')) aparecen.add(x);
  });
  for (const x of aparecen) {
    x.setAttribute('data-r', '');
    const hermanos = Array.from(x.parentElement?.children ?? []).filter((h) => aparecen.has(h as HTMLElement));
    const i = hermanos.indexOf(x);
    if (i > 0) x.style.setProperty('--rd', `${Math.min(i, 6) * 0.08}s`);
  }
  (el.querySelector<HTMLElement>('.landing-raiz') ?? el).classList.add('revela');
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add('visto');
    io.unobserve(e.target);
  }), { rootMargin: '0px 0px -8% 0px' });
  aparecen.forEach((x) => io.observe(x));
  vistos.push(io);

  // Las cifras cuentan desde cero, una vez.
  const cuentas = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    cuentas.unobserve(e.target);
    const b = e.target as HTMLElement;
    const n = Number(b.dataset.cuenta);
    const t0 = performance.now();
    const paso = (t: number) => {
      const k = Math.min(1, (t - t0) / 1200);
      b.textContent = Math.round(n * (1 - (1 - k) ** 3)).toLocaleString('es-ES');
      if (k < 1) requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  }), { threshold: 0.6 });
  el.querySelectorAll<HTMLElement>('[data-cuenta]').forEach((b) => cuentas.observe(b));
  vistos.push(cuentas);
  return () => vistos.forEach((x) => x.disconnect());
}
