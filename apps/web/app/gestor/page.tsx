import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { leerSesion, USUARIOS } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

export default async function Gestor() {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') redirect('/entrar');
  const u = USUARIOS[s.usuario];
  return (
    <div className="pagina">
      <Cabecera titulo="Consola del gestor" nombre={u.nombre} iniciales={u.iniciales} gestor />
      <main className="tarjeta" style={{ maxWidth: 1360, margin: '0 auto' }}>Aquí irá la consola del gestor.</main>
    </div>
  );
}
