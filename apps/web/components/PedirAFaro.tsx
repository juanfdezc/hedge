'use client';

/** Un botón de la consola que le pide algo a Faro con una respuesta fija («Prepárame la reunión con…»): Faro lo hace sin modelo. */
export function PedirAFaro({ texto, plantilla, children, className = 'boton' }: { texto: string; plantilla: string; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new CustomEvent('faro:preguntar', { detail: { texto, plantilla } }))}>
      {children}
    </button>
  );
}
