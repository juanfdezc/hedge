'use client';

import { useEffect, useState } from 'react';

type Tema = 'verde' | 'naranja' | 'gptadvisor';

const TEMAS: { id: Tema; nombre: string; color: string }[] = [
  { id: 'verde', nombre: 'Verde', color: '#19a974' },
  { id: 'naranja', nombre: 'Naranja', color: '#e88145' },
  { id: 'gptadvisor', nombre: 'GPTadvisor', color: '#6a4ff0' },
];

/** Verde, naranja o los colores de GPTadvisor: se guarda en el navegador y vale para toda la web (decisiones 49 y 54). */
export function TemaMarca({ oscuro = false, compacto = false }: { oscuro?: boolean; compacto?: boolean }) {
  const [tema, setTema] = useState<Tema>('verde');
  useEffect(() => {
    const t = document.documentElement.dataset.tema;
    setTema(t === 'naranja' || t === 'gptadvisor' ? t : 'verde');
  }, []);
  const elegir = (t: Tema) => {
    setTema(t);
    if (t === 'verde') delete document.documentElement.dataset.tema;
    else document.documentElement.dataset.tema = t;
    try { localStorage.setItem('hedge-tema', t); } catch { /* sin almacenamiento, solo esta visita */ }
  };
  return (
    <div role="radiogroup" aria-label="Color de la marca" className={`tema-marca${oscuro ? ' oscuro' : ''}${compacto ? ' compacto' : ''}`}>
      {TEMAS.map((t) => (
        <button key={t.id} type="button" role="radio" aria-checked={tema === t.id} aria-label={t.nombre} title={`Hedge en ${t.id === 'gptadvisor' ? 'los colores de GPTadvisor' : t.nombre.toLowerCase()}`} onClick={() => elegir(t.id)}>
          <i style={{ background: t.color }} />
          {!compacto && t.nombre}
        </button>
      ))}
    </div>
  );
}
