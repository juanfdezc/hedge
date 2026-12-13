'use client';

import { useFormStatus } from 'react-dom';

/**
 * La flecha de «entrar» de cada tarjeta de la sala de demo. Se enciende al pasar por encima y, mientras se abre la
 * sesión de esa persona, gira: preparar una cartera tarda un momento y sin esto parece que el clic no ha hecho nada.
 */
export function FlechaEntrar({ alias }: { alias: string }) {
  const { pending, data } = useFormStatus();
  const entrando = pending && data?.get('usuario') === alias;
  return (
    <span className={`flecha-entrar${entrando ? ' entrando' : ''}`} aria-hidden="true">
      {entrando ? (
        <i className="girando" />
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      )}
    </span>
  );
}
