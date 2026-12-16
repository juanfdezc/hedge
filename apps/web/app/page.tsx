import type { Metadata } from 'next';
import { Portada } from '@/components/landing/Portada';

export const metadata: Metadata = {
  title: 'Hedge · habla con tu cartera',
  description: 'Pregúntale a tu cartera como hablas. Cada cifra la calcula el código y lleva su fuente: tu extracto, la página del informe o el artículo de la ley.',
};

/**
 * La portada: para todos y siempre igual, con «Entrar», aunque quede una sesión abierta (decisión 102). Decir «Seguir
 * como Ana P.» a quien abre la web confundía: parecía que alguien ya había entrado por él. Quien quiere seguir, elige
 * en /entrar o /empezar.
 */
export default function Inicio() {
  return <Portada entrar={null} />;
}
