import { datosPanel } from '@/lib/faro';
import { fecha, pct } from '@/lib/formato';
import { controlesDe, datos, novedades, visita } from '@/lib/servidor';
import { usuario } from '@/lib/sesion';

export interface Cita { fecha: string; aproximada?: boolean; evento: string; esperamos: string; impacto: string; tipo: string; fuente: { fichero: string; pagina: number; publicado: string } }
export interface Desvio { cartera: string; nombre: string; servicio: string; rentaVariable: string; modelo: string; desvio: string; comite: string; fuenteModelo: { fichero: string; pagina: number } | null }
export interface DatosEventos { hoy: string; proximos: Cita[]; desvios: Desvio[] }

export const diaCita = (c: Cita) => (c.aproximada ? `hacia el ${fecha(c.fecha).slice(0, 5)}` : fecha(c.fecha).slice(0, 5));
const hora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/**
 * «Mientras no mirabas»: lo que ha pasado desde la última visita del cliente y lo que viene, sin que lo pregunte.
 * Solo si el gestor deja a Faro avisar de eventos. No interviene el modelo: los datos salen de la herramienta `eventos`
 * (calendario del banco con su página y desvío calculado por el motor) y de los extractos que ha mandado la entidad.
 */
export async function MientrasNoMirabas({ cliente }: { cliente: string }) {
  const c = controlesDe(cliente);
  const antes = visita(cliente);
  if (c.pausado || c.eventos === false) return null;
  const ev = await datosPanel<DatosEventos>(cliente, 'eventos');
  const extractos = novedades().filter((n) => n.alias === cliente && !n.nuevo && (!antes || n.cuando > antes));
  // Primero lo que mueve carteras (comité, bancos centrales, política); los eventos de mercado, si queda sitio.
  const todas = ev?.proximos ?? [];
  const citas = [...todas.filter((x) => x.tipo !== 'mercado'), ...todas.filter((x) => x.tipo === 'mercado')].slice(0, 3).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const unaSola = ((await (await datos()).cliente(cliente))?.carteras.length ?? 0) === 1;
  if (!extractos.length && !ev?.desvios.length && !citas.length) return null;
  const nombre = usuario(cliente)?.nombre.split(' ')[0] ?? '';

  return (
    <section className="tarjeta entra" aria-labelledby="mientras" style={{ width: '100%', borderRadius: 32, padding: '22px 26px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h2 id="mientras" style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Mientras no mirabas{nombre ? `, ${nombre}` : ''}</h2>
        <span style={{ fontSize: 13, color: 'var(--gris)' }}>{antes ? `Desde tu última visita, el ${hora(antes)}` : 'Lo que conviene que sepas'}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
        {extractos.map((n) => (
          <div key={n.cuando} style={{ borderRadius: 20, padding: '14px 16px', background: 'var(--cian-claro)' }}>
            <div className="mono" style={{ fontSize: 11, color: 'var(--cian-osc)' }}>EXTRACTO NUEVO · {hora(n.cuando)}</div>
            <p style={{ fontSize: 14, marginTop: 6 }}>
              Tu banco ha mandado tus datos al día ({n.fichero}){n.movimientos.length ? ` con ${n.movimientos.length === 1 ? 'un movimiento nuevo' : `${n.movimientos.length} movimientos nuevos`}` : ', sin movimientos nuevos'}.
              {n.confirmados.length ? ' Ya se ve en tu cartera lo que propusiste a tu gestor.' : ''}
            </p>
          </div>
        ))}
        {ev?.desvios.map((d) => (
          <div key={d.cartera} style={{ borderRadius: 20, padding: '14px 16px', background: 'var(--naranja-claro)' }}>
            <div className="mono" style={{ fontSize: 11, color: '#7A2E0A' }}>TU PERFIL{d.fuenteModelo ? ` · COMITÉ ${fecha(d.comite)}, P. ${d.fuenteModelo.pagina}` : ''}</div>
            <p style={{ fontSize: 14, marginTop: 6 }}>
              En {unaSola ? 'tu cartera' : d.nombre} la renta variable pesa un <b>{pct(d.rentaVariable)}</b>; la cartera modelo de tu perfil, un <b>{pct(d.modelo)}</b>.
              {d.servicio === 'discrecional' ? ' Lo decide tu gestor dentro del mandato; pregúntame por qué.' : ' Pregúntame cómo acercarte, y si quieres se lo llevo a tu gestor.'}
            </p>
          </div>
        ))}
        {citas.length > 0 && (
          <div style={{ borderRadius: 20, padding: '14px 16px', background: 'var(--violeta-claro)' }}>
            <div className="mono" style={{ fontSize: 11, color: 'var(--violeta-osc)' }}>LO QUE VIENE · CALENDARIO DEL BANCO, P. {citas[0]!.fuente.pagina}</div>
            <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {citas.map((x) => (
                <li key={x.fecha + x.evento} style={{ fontSize: 14 }}>
                  <b>{diaCita(x)}</b> · {x.evento}. <span style={{ color: 'var(--gris)' }}>{x.esperamos}.</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
