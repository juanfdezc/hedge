import { sugerenciasCliente } from 'faro/agente';
import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { Chat } from '@/components/Chat';
import { Hero, Panel } from '@/components/Panel';
import { datos, inicioVisita } from '@/lib/servidor';
import { leerSesion, usuario } from '@/lib/sesion';
import { SERVICIO } from '@/lib/formato';

export const dynamic = 'force-dynamic';

export default async function Cliente() {
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') redirect('/entrar');
  const u = usuario(s.usuario)!;
  const ficha = await (await datos()).cliente(s.usuario);
  if (!ficha) redirect('/entrar');
  const servicios = new Set(ficha.carteras.map((k) => k.servicio));
  // Fija la visita anterior de esta sesión: Faro abre el chat con lo que ha pasado desde entonces.
  inicioVisita(s.id, s.usuario);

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
      {/* El chat es la pantalla: arriba el saldo, debajo la conversación; la cartera, al lado (debajo, en el móvil). */}
      <div className="rejilla-cliente">
        <div className="principal-cliente">
          <Hero cliente={s.usuario} nombre={u.nombre} />
          <Chat nombre={u.nombre} nota={ficha.canal === 'por_su_cuenta' ? 'Inviertes por tu cuenta: Faro te informa, calcula y simula lo que plantees, pero no te aconseja. Las decisiones y las órdenes son tuyas.' : nota(servicios)} sugerencias={sugerenciasCliente(ficha)} simulado={process.env.FARO_CLAUDE === 'simulado'} modo="cliente" />
        </div>
        <Panel cliente={s.usuario} gestora={u.gestor ? (usuario(u.gestor)?.nombre ?? null) : null} porSuCuenta={ficha.canal === 'por_su_cuenta'} />
      </div>
    </div>
  );
}

type Servicio = 'asesorada' | 'no_asesorada' | 'discrecional';

/** Lo que Faro puede hacer, dicho al cliente (lo aplica el guardián, esto solo lo explica). */
function nota(s: Set<Servicio>): string {
  if (s.size > 1) return 'Cada cartera tiene su servicio: en la asesorada Faro puede llevar tus propuestas a tu gestor; en las demás, informa.';
  if (s.has('asesorada')) return 'Cartera asesorada: Faro informa, simula y lleva tus propuestas a tu gestor, que te contesta aquí.';
  if (s.has('no_asesorada')) return 'Cartera no asesorada: Faro te informa y calcula lo que tú elijas, pero no te dice qué hacer.';
  return 'Gestión discrecional: decide tu gestor dentro del mandato; Faro te explica qué hace y por qué.';
}
