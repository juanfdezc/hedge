import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { CrearAcceso } from '@/components/CrearAcceso';
import { hedge } from '@/lib/servidor';
import { directorio, inicioDe, leerSesion, titularDe } from '@/lib/sesion';
import { direccionMcp, retirarAcceso } from './acciones';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hedge · Conéctalo a tu asistente' };

const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

/**
 * Conectar Hedge a un asistente (Claude, Claude Code…) por MCP (decisión 90): cada persona crea sus tokens, los ve y los
 * retira. El asistente entra como ella y con sus mismas barreras: el guardián, el auditor y lo que su papel deja ver.
 */
export default async function Conectar() {
  const s = await leerSesion();
  if (!s) redirect('/empezar');
  if (s.rol !== 'cliente' && s.rol !== 'gestor') redirect(inicioDe(s.rol));
  const u = (await directorio()).usuario(s.usuario)!;
  const h = await hedge();
  const mios = await h.accesos.mios();
  const url = await direccionMcp();
  const local = /^http:\/\/(localhost|127\.)/.test(url);
  const vivo = (caduca: string | null) => !caduca || Date.parse(caduca) > Date.now();

  return (
    <>
      <Cabecera titulo={await titularDe(s.espacio)} nombre={u.nombre} iniciales={u.iniciales} gestor={s.rol === 'gestor'} />
      <main className="pagina-conectar">
        <p><Link href={inicioDe(s.rol)} className="gris">← Volver</Link></p>
        <h1>Conecta Hedge a tu asistente</h1>
        <p className="gris">
          {s.rol === 'gestor'
            ? 'Habla con tu Hedge desde Claude u otro asistente: tus clientes, tu semana y sus carteras, con las mismas reglas que aquí. Nunca envía nada a un cliente.'
            : 'Pregunta por tu cartera desde Claude u otro asistente. Hedge le da las mismas cifras, con su fuente, y las mismas barreras que aquí.'}
        </p>
        {local ? <p className="aviso-conectar">Esta web está en este ordenador: solo un asistente de este ordenador (Claude Code, Claude Desktop) llega a ella. Desde claude.ai, cuando esté publicada.</p> : null}

        {h.accesos.disponible ? (
          <section className="tarjeta tarjeta-conectar">
            <h2>Un token nuevo</h2>
            <CrearAcceso />
          </section>
        ) : (
          <section className="tarjeta tarjeta-conectar">
            <h2>Aquí no se crean tokens</h2>
            <p className="gris">Los tokens de cada persona necesitan la base de datos (<code className="mono">FARO_DATOS=postgres</code>). Mientras, el MCP de esta web usa los de <code className="mono">FARO_MCP_TOKENS</code>, en <code className="mono">{url}</code>.</p>
          </section>
        )}

        {mios.length ? (
          <section className="tarjeta tarjeta-conectar">
            <h2>Tus tokens</h2>
            <ul className="lista-ejemplos">
              {mios.map((a) => (
                <li key={a.id} data-estado={vivo(a.caduca) ? 'listo' : 'no_entra'}>
                  <div className="linea-ejemplo">
                    <b>{a.nota ?? 'Sin nombre'}</b>
                    <span className="estado-ejemplo">{vivo(a.caduca) ? 'VIVO' : 'CADUCADO'}</span>
                  </div>
                  <span className="fichero-ejemplo">Creado el {fecha(a.creado)} · vale hasta el {fecha(a.caduca)} · {a.usado ? `usado el ${fecha(a.usado)}` : 'sin usar'}</span>
                  <form action={retirarAcceso}>
                    <input type="hidden" name="id" value={a.id} />
                    <button className="boton-cabeza">Retirar</button>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
    </>
  );
}
