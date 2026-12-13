import type { Metadata } from 'next';
import { Geist_Mono, Hind_Madurai } from 'next/font/google';
import './globals.css';
import { DefinicionesMarca } from '@/components/Mascota';

const texto = Hind_Madurai({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--fuente-texto' });
const mono = Geist_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--fuente-mono' });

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
