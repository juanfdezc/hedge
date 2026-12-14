import type { Metadata } from 'next';
import { Portada } from '@/components/landing/Portada';
import { leerSesion } from '@/lib/sesion';

export const metadata: Metadata = {
  title: 'Hedge · habla con tu cartera',
  description: 'Pregúntale a tu cartera como hablas. Cada cifra la calcula el código y lleva su fuente: tu extracto, la página del informe o el artículo de la ley.',
};

/** La portada: para todos. Con sesión, «Entrar» lleva a su sitio. */
export default async function Inicio() {
  const s = await leerSesion();
  const entrar = !s ? null : s.rol === 'gestor' ? { href: '/gestor', texto: 'Ir a mi consola' } : s.rol === 'cumplimiento' ? { href: '/cumplimiento', texto: 'Ir al registro' } : { href: '/cliente', texto: 'Ir a mi cartera' };
  return <Portada entrar={entrar} />;
}
