import Link from 'next/link';
import { redirect } from 'next/navigation';
import { verAutorizacion } from 'faro/mcp/supabase-oauth';
import { Mascota } from '@/components/Mascota';
import { configOauth, idAutorizacion, leerPermiso, rutaConsentir } from '@/lib/oauth';
import { plataforma } from '@/lib/servidor';
import { directorio, inicioDe, leerSesion } from '@/lib/sesion';
import { decidirPermiso } from './acciones';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hedge · Dar permiso a un asistente' };

const fecha = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
const anfitrion = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u.slice(0, 80);
  }
};

/**
 * Un asistente pide entrar en Hedge como esta persona (OAuth con Supabase Auth, decisión D4). Se le dice quién lo pide,
 * adónde vuelve y qué podrá hacer, y decide ella. Lo que permite queda en «Tu asistente», donde lo puede retirar.
 */
export default async function Permiso({ searchParams }: { searchParams: Promise<{ authorization_id?: string }> }) {
  const id = idAutorizacion((await searchParams).authorization_id);
  const c = configOauth();
  const s = await leerSesion();
  if (!id || !c) redirect('/empezar');
  if (!s) redirect(rutaConsentir(id));
  const u = (await directorio()).usuario(s.usuario);
  if (s.rol !== 'cliente' && s.rol !== 'gestor') {
    return (
      <Marco>
        <h1>Un asistente no puede entrar como cumplimiento</h1>
        <p className="gris">Quien revisa a Hedge lo hace desde su página. Para conectar un asistente, entra como un cliente o como la gestora.</p>
        <p><Link href={inicioDe(s.rol)} className="boton-cabeza">Volver</Link></p>
      </Marco>
    );
  }
  const p = await leerPermiso(id, { espacio: s.espacio, persona: s.usuario });
  if (!p) redirect(rutaConsentir(id));
  const a = await verAutorizacion(c, p.jwt, id).catch((e: unknown) => {
    console.error('OAuth:', e instanceof Error ? e.message : e);
    return null;
  });
  if (!a) {
    return (
      <Marco>
        <h1>Esta petición ya no vale</h1>
        <p className="gris">Ha caducado o ya se usó. Vuelve a conectar Hedge desde el asistente.</p>
      </Marco>
    );
  }
  if ('volver' in a) redirect(a.volver);
  const hasta = await (await plataforma()).espacioVivo(s.espacio);
  const nombre = u?.nombre ?? s.usuario;

  return (
    <Marco>
      <h1><em className="gr">{a.pedir.asistente.nombre}</em> quiere entrar en Hedge como {nombre}</h1>
      <p className="gris">
        Podrá preguntar por {s.rol === 'gestor' ? 'tus clientes, tu semana y sus carteras' : 'tu cartera'} con las mismas herramientas y las mismas
        barreras que aquí: cada cifra sale del motor, con su fuente, y Hedge nunca ejecuta una operación{s.rol === 'gestor' ? ' ni envía nada a un cliente' : ''}.
      </p>
      <ul className="permiso-detalles">
        <li><span className="gris">Volverás a</span> <b>{anfitrion(a.pedir.vuelta)}</b></li>
        {a.pedir.asistente.web ? <li><span className="gris">Su web</span> <b>{anfitrion(a.pedir.asistente.web)}</b></li> : null}
        <li><span className="gris">Vale</span> <b>{hasta && hasta !== 'siempre' ? `hasta el ${fecha(hasta)}, cuando caduca tu espacio` : 'treinta días'}</b>; lo puedes retirar antes en «Tu asistente».</li>
      </ul>
      <form action={decidirPermiso} className="permiso-botones">
        <input type="hidden" name="id" value={id} />
        <button name="decision" value="no" className="boton-cabeza">No permitir</button>
        <button name="decision" value="permitir" className="boton primario">Permitir</button>
      </form>
      <p className="gris permiso-pie">¿No eres {nombre}? <Link href="/empezar">Entra como otra persona</Link> y vuelve a conectar el asistente.</p>
    </Marco>
  );
}

function Marco({ children }: { children: React.ReactNode }) {
  return (
    <main className="pagina-conectar pagina-permiso">
      <div className="cabeza-permiso"><Mascota /> <span className="mono sobre">HEDGE · PERMISO</span></div>
      <section className="tarjeta tarjeta-conectar">{children}</section>
    </main>
  );
}
