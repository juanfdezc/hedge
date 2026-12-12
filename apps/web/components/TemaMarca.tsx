'use client';

import { useEffect, useState } from 'react';

type Tema = 'verde' | 'naranja';

/** Verde o naranja: se guarda en el navegador y vale para toda la web (decisión 49). */
export function TemaMarca({ oscuro = false, compacto = false }: { oscuro?: boolean; compacto?: boolean }) {
  const [tema, setTema] = useState<Tema>('verde');
  useEffect(() => {
    setTema(document.documentElement.dataset.tema === 'naranja' ? 'naranja' : 'verde');
  }, []);
  const elegir = (t: Tema) => {
    setTema(t);
    if (t === 'naranja') document.documentElement.dataset.tema = 'naranja';
    else delete document.documentElement.dataset.tema;
    try { localStorage.setItem('hedge-tema', t); } catch { /* sin almacenamiento, solo esta visita */ }
  };
  return (
    <div role="radiogroup" aria-label="Color de la marca" className={`tema-marca${oscuro ? ' oscuro' : ''}${compacto ? ' compacto' : ''}`}>
      {(['verde', 'naranja'] as const).map((t) => (
        <button key={t} type="button" role="radio" aria-checked={tema === t} aria-label={t === 'verde' ? 'Verde' : 'Naranja'} title={t === 'verde' ? 'Hedge en verde' : 'Hedge en naranja'} onClick={() => elegir(t)}>
          <i style={{ background: t === 'verde' ? '#19a974' : '#e88145' }} />
          {!compacto && (t === 'verde' ? 'Verde' : 'Naranja')}
        </button>
      ))}
    </div>
  );
}
