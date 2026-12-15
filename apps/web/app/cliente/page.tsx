import { sugerenciasCliente } from 'faro/agente';
import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { Chat } from '@/components/Chat';
import { Hero, Panel } from '@/components/Panel';
import { Pestanas } from '@/components/Pestanas';
import { datosPanel } from '@/lib/faro';
import type { Resumen } from '@/lib/tipos';
import { datos, inicioVisita } from '@/lib/servidor';
import { directorio, leerSesion, titularDe } from '@/lib/sesion';
import { eur, SERVICIO } from '@/lib/formato';

export const dynamic = 'force-dynamic';

export default async function Cliente() {
  const dir = await directorio();
  const s = await leerSesion();
  if (!s || s.rol !== 'cliente') redirect('/empezar');
  const u = dir.usuario(s.usuario)!;
  const ficha = await (await datos()).cliente(s.usuario);
  if (!ficha) redirect('/empezar');
  const servicios = new Set(ficha.carteras.map((k) => k.servicio));
  // Fija la visita anterior de esta sesión: Faro abre el chat con lo que ha pasado desde entonces.
  await inicioVisita(s.id, s.usuario);
  // El saldo va también en la pestaña del móvil: se ve sin salir del chat.
  const resumen = await datosPanel<Resumen>(s.usuario, 'resumen_cartera');
  const saldo = resumen ? (resumen.valorTotal ?? resumen.carteras[0]!.valor) : null;

  return (
    <div className="app">
      <Cabecera titulo={await titularDe(s.espacio)} nombre={u.nombre} iniciales={u.iniciales} conectar>
        {ficha.carteras.map((k) => (
          <span key={k.id} className="pildora mono" title={`${k.nombre}${k.servicioSupuesto ? ' (servicio supuesto: el extracto no lo dice)' : ''}`}>
            <span className="punto" style={{ background: k.servicio === 'asesorada' ? 'var(--acento)' : k.servicio === 'discrecional' ? 'var(--tinta)' : 'var(--cian)' }} />
            {SERVICIO[k.servicio].toUpperCase()}{k.servicioSupuesto && <span className="pildora-supuesto"> (SUPUESTO)</span>}
          </span>
        ))}
      </Cabecera>
      {/* Hedge a la derecha, a toda la altura; la cartera a la izquierda. En el móvil, dos pestañas: Hedge primero. */}
      <Pestanas
        tipo="cliente" inicio="chat"
        nombrePanel={<>{resumen && resumen.carteras.length > 1 ? 'Tus carteras' : 'Tu cartera'}{saldo && <small>{eur(saldo).replace(/,\d\d €$/, ' €')}</small>}</>}
        panel={<>
          <Hero cliente={s.usuario} nombre={u.nombre} />
          <Panel cliente={s.usuario} gestora={u.gestor ? (dir.usuario(u.gestor)?.nombre ?? null) : null} porSuCuenta={ficha.canal === 'por_su_cuenta'} />
        </>}
        chat={<Chat nombre={u.nombre} nota={ficha.canal === 'por_su_cuenta' ? 'Inviertes por tu cuenta: Hedge te informa, calcula y simula lo que plantees, pero no te aconseja. Las decisiones y las órdenes son tuyas.' : nota(servicios)} sugerencias={sugerenciasCliente(ficha, new Date().toISOString().slice(0, 10))} simulado={process.env.FARO_CLAUDE === 'simulado'} modo="cliente" />}
      />
    </div>
  );
}

type Servicio = 'asesorada' | 'no_asesorada' | 'discrecional';

/** Lo que Faro puede hacer, dicho al cliente (lo aplica el guardián, esto solo lo explica). */
function nota(s: Set<Servicio>): string {
  if (s.size > 1) return 'Cada cartera tiene su servicio: en la asesorada Hedge puede llevar tus propuestas a tu gestor; en las demás, informa.';
  if (s.has('asesorada')) return 'Cartera asesorada: Hedge informa, simula y lleva tus propuestas a tu gestor, que te contesta aquí.';
  if (s.has('no_asesorada')) return 'Cartera no asesorada: Hedge te informa y calcula lo que tú elijas, pero no te dice qué hacer.';
  return 'Gestión discrecional: decide tu gestor dentro del mandato; Hedge te explica qué hace y por qué.';
}
