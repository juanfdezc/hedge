import type { Metadata } from 'next';
import { Portada } from '@/components/landing/Portada';
import { leerSesion } from '@/lib/sesion';
import { plataforma } from '@/lib/servidor';

export const metadata: Metadata = {
  title: 'Hedge · habla con tu cartera',
  description: 'Pregúntale a tu cartera como hablas. Cada cifra la calcula el código y lleva su fuente: tu extracto, la página del informe o el artículo de la ley.',
};

/**
 * La portada: para todos. Con sesión, «Entrar» dice con quién se sigue («Seguir como Lucía M.»), para que nadie entre en
 * la cartera de un ejemplo creyendo que es la suya; «Pruébalo con tus datos» y «Ver un ejemplo» siguen a la vista.
 */
export default async function Inicio() {
  const s = await leerSesion();
  const persona = s ? await (await plataforma()).para({ espacio: s.espacio, persona: null }).personas.persona(s.usuario).catch(() => null) : null;
  const href = !s ? '' : s.rol === 'gestor' ? '/gestor' : s.rol === 'cumplimiento' ? '/cumplimiento' : '/cliente';
  const entrar = s ? { href, texto: persona ? `Seguir como ${persona.nombre}` : 'Seguir donde estabas' } : null;
  return <Portada entrar={entrar} />;
}
