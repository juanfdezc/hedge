import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { DefinicionesMarca } from '@/components/Mascota';

// Tipografías locales (SIL OFL, en datos/fuentes/): las mismas del informe PDF, y el build no depende de Google Fonts.
const texto = localFont({
  src: [
    { path: '../../../datos/fuentes/HindMadurai-Regular.ttf', weight: '400', style: 'normal' },
    { path: '../../../datos/fuentes/HindMadurai-SemiBold.ttf', weight: '600', style: 'normal' },
    { path: '../../../datos/fuentes/HindMadurai-SemiBold.ttf', weight: '700', style: 'normal' },
  ],
  variable: '--fuente-texto',
  display: 'swap',
});
const mono = localFont({
  src: [{ path: '../../../datos/fuentes/GeistMono-Regular.ttf', weight: '400', style: 'normal' }],
  variable: '--fuente-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Hedge · habla con tu cartera',
  description: 'Agente para que un cliente de banca privada y su gestor hablen con su cartera de inversión.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${texto.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        {/* El tema (verde, naranja o GPTadvisor) se pone antes de pintar para que no parpadee. */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('hedge-tema');if(t==='naranja'||t==='gptadvisor')document.documentElement.dataset.tema=t}catch(e){}" }} />
      </head>
      <body>
        <DefinicionesMarca />
        {children}
      </body>
    </html>
  );
}
