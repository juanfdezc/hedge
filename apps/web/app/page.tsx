import { redirect } from 'next/navigation';
import { leerSesion } from '@/lib/sesion';

export default async function Inicio() {
  const s = await leerSesion();
  redirect(!s ? '/entrar' : s.rol === 'gestor' ? '/gestor' : '/cliente');
}
