'use client';

import { enlaceGmail } from '@/lib/gmail';

function IconoCorreo({ tam = 14 }: { tam?: number }) {
  return (
    <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="M4 7l8 6 8-6" />
    </svg>
  );
}

/** Enlace directo para abrir Gmail con asunto y cuerpo ya rellenos (sin enviar nada automáticamente). */
export function EnlaceGmail({
  asunto, cuerpo, para, etiqueta = 'Abrir en Gmail', className = 'boton',
}: {
  asunto: string; cuerpo: string; para?: string; etiqueta?: string; className?: string;
}) {
  return (
    <a
      className={className}
      href={enlaceGmail({ para, asunto, cuerpo })}
      target="_blank"
      rel="noopener noreferrer"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}
    >
      <IconoCorreo tam={className.includes('repetir-boton') ? 13 : 15} />
      {etiqueta}
    </a>
  );
}

/**
 * Lee el texto actual de un textarea (por ejemplo un borrador de respuesta editado por la gestora)
 * y abre Gmail en otra pestaña con ese texto. Nunca envía nada por su cuenta.
 */
export function BotonGmailCampo({
  campoId, asunto, saludo = '', etiqueta = 'Abrir en Gmail',
}: {
  campoId: string; asunto: string; saludo?: string; etiqueta?: string;
}) {
  const abrir = () => {
    const el = document.getElementById(campoId) as HTMLTextAreaElement | HTMLInputElement | null;
    const texto = el?.value?.trim() || saludo;
    window.open(enlaceGmail({ asunto, cuerpo: texto }), '_blank', 'noopener,noreferrer');
  };
  return (
    <button type="button" className="boton" onClick={abrir} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <IconoCorreo tam={15} />
      {etiqueta}
    </button>
  );
}
