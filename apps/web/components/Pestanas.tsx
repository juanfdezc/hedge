'use client';

import { useEffect, useState } from 'react';

/**
 * La distribución de las dos pantallas (cliente y gestora): en el ordenador, el panel y Faro lado a lado, cada uno con su
 * scroll, y Faro siempre a la derecha; en el móvil, dos pestañas y una vista a pantalla completa.
 * Las dos vistas están siempre montadas (solo se ocultan), para que el chat no pierda la conversación al cambiar.
 * Cuando el panel le pasa algo a Faro (`faro:escribir`, `faro:preguntar`), la pestaña cambia sola a Faro.
 */
export function Pestanas({ panel, chat, nombrePanel, nombreChat = 'Hedge', inicio, tipo }: {
  panel: React.ReactNode; chat: React.ReactNode;
  /** Lo que dicen las pestañas en el móvil. */
  nombrePanel: React.ReactNode; nombreChat?: React.ReactNode;
  inicio: 'panel' | 'chat';
  tipo: 'cliente' | 'gestora';
}) {
  const [vista, setVista] = useState(inicio);
  useEffect(() => {
    const aFaro = () => setVista('chat');
    window.addEventListener('faro:escribir', aFaro);
    window.addEventListener('faro:preguntar', aFaro);
    return () => {
      window.removeEventListener('faro:escribir', aFaro);
      window.removeEventListener('faro:preguntar', aFaro);
    };
  }, []);
  const orden = tipo === 'cliente' ? (['chat', 'panel'] as const) : (['panel', 'chat'] as const);
  return (
    <div className={`app-rejilla de-${tipo}`} data-vista={vista}>
      <div className="pestanas" role="tablist" aria-label="Qué ver">
        {orden.map((v) => (
          <button key={v} role="tab" aria-selected={vista === v} aria-controls={`vista-${v}`} onClick={() => setVista(v)}>
            {v === 'panel' ? nombrePanel : nombreChat}
          </button>
        ))}
      </div>
      <div id="vista-panel" className="vista vista-panel">{panel}</div>
      <div id="vista-chat" className="vista vista-chat">{chat}</div>
    </div>
  );
}
