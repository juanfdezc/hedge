import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { Chat } from '@/components/Chat';
import { Panel } from '@/components/Panel';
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
      <div style={{ maxWidth: 1360, margin: '0 auto', display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
        <Panel cliente={s.usuario} />
        <Chat nombre={u.nombre} nota={nota(servicios)} sugerencias={sugerencias(servicios)} simulado={process.env.FARO_CLAUDE === 'simulado'} modo="cliente" />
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

function sugerencias(s: Set<Servicio>): string[] {
  const base = ['¿Cómo voy?', '¿Cuánto pagaría a Hacienda este año?', '¿Qué viene estas semanas?'];
  if (s.size > 1) return ['¿Cuánto vale cada una de mis carteras?', '¿Qué puedo hacer en cada cartera?', '¿Puedo meter dinero en la discrecional?', '¿Qué viene estas semanas?'];
  if (s.has('asesorada')) return [...base, '¿Me alejo mucho de mi perfil?', '¿Qué dice el comité de mis fondos?', 'Prepárame una propuesta para acercarme a mi perfil'];
  if (s.has('no_asesorada')) return [...base, '¿Qué me recomiendas vender?'];
  return base;
}
