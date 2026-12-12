import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { Mascota } from '@/components/Mascota';
import { Panel } from '@/components/Panel';
import { datos } from '@/lib/servidor';
import { leerSesion, USUARIOS } from '@/lib/sesion';
import { SERVICIO } from '@/lib/formato';

export const dynamic = 'force-dynamic';

export default async function Cliente() {
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') redirect('/entrar');
  const u = USUARIOS[s.usuario];
  const ficha = await (await datos()).cliente(s.usuario);
  if (!ficha) redirect('/entrar');

  return (
    <div className="pagina">
      <Cabecera titulo="Orvenza Banca Privada" nombre={u.nombre} iniciales={u.iniciales}>
        {ficha.carteras.map((k) => (
          <span key={k.id} className="pildora mono">
            <span className="punto" style={{ background: k.servicio === 'asesorada' ? 'var(--violeta)' : k.servicio === 'discrecional' ? 'var(--tinta)' : 'var(--cian)' }} />
            {SERVICIO[k.servicio].toUpperCase()}{k.servicioSupuesto ? ' (SUPUESTO)' : ''}
          </span>
        ))}
      </Cabecera>
      <div style={{ maxWidth: 1360, margin: '0 auto', display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
        <Panel cliente={s.usuario} />
        <main className="tarjeta" style={{ flex: '999 1 560px', minWidth: 0, minHeight: 640, borderRadius: 32, display: 'flex', alignItems: 'center', gap: 14 }}>
          <Mascota />
          <p style={{ color: 'var(--gris)' }}>Aquí irá el chat con Faro.</p>
        </main>
      </div>
    </div>
  );
}
