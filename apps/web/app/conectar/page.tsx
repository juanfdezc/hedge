import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { ConectarAsistente } from '@/components/ConectarAsistente';
import { hedge } from '@/lib/servidor';
import { directorio, inicioDe, leerSesion, titularDe } from '@/lib/sesion';
import { direccionMcp, retirarAcceso } from './acciones';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hedge · Conéctalo a tu asistente' };

const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
// Un permiso de OAuth se apunta con el nombre del asistente y «(conectado con OAuth)»: a la persona le basta el nombre.
const nombreDe = (nota: string | null) => (nota ?? 'Un asistente').replace(/\s*\(conectado con OAuth\)$/, '');

/**
 * Conectar Hedge a un asistente por MCP (decisiones 90 y 102): primero qué asistente, después sus pasos. Claude y ChatGPT
 * piden permiso por su cuenta (OAuth); los demás, con una llave que se enseña una vez. Abajo, los asistentes conectados,
 * para quitarlos. El asistente entra como esta persona y con sus mismas barreras.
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
  const gestora = s.rol === 'gestor';

  return (
    <>
      <Cabecera titulo={await titularDe(s.espacio)} nombre={u.nombre} iniciales={u.iniciales} gestor={gestora} />
      <main className="pagina-conectar">
        <p><Link href={inicioDe(s.rol)} className="volver-conectar">← Volver a Hedge</Link></p>
        <header className="cabeza-conectar">
          <h1>Hedge, en tu asistente</h1>
          <p>
            {gestora
              ? 'Habla con tu Hedge desde Claude, ChatGPT u otro asistente: tus clientes, tu semana y sus carteras.'
              : 'Pregunta por tu cartera desde Claude, ChatGPT u otro asistente, sin entrar en esta web.'}
          </p>
          <ul className="garantias-conectar">
            <li><b>Las mismas cifras</b><span>Las calcula Hedge, no el asistente.</span></li>
            <li><b>Las mismas reglas</b><span>{gestora ? 'Nunca envía nada a un cliente ni opera.' : 'Nunca hace una operación por ti.'}</span></li>
            <li><b>Lo quitas cuando quieras</b><span>Abajo, en «Tus asistentes».</span></li>
          </ul>
        </header>
        {local ? <p className="aviso-conectar">Esta web está en este ordenador: solo un asistente de este ordenador (Claude Code, Claude Desktop) llega a ella. Desde claude.ai o ChatGPT, cuando esté publicada.</p> : null}

        <ConectarAsistente url={url} gestora={gestora} conLlaves={h.accesos.disponible} />

        <section className="tarjeta tarjeta-conectar">
          <h2>Tus asistentes</h2>
          {mios.length ? (
            <ul className="lista-asistentes">
              {mios.map((a) => (
                <li key={a.id} data-vivo={vivo(a.caduca) ? 'si' : 'no'}>
                  <div>
                    <b>{nombreDe(a.nota)}</b>
                    <small>
                      {vivo(a.caduca) ? `Conectado el ${fecha(a.creado)}` : 'Caducado'}
                      {' · '}{a.usado ? `usado por última vez el ${fecha(a.usado)}` : 'aún sin usar'}
                    </small>
                  </div>
                  <form action={retirarAcceso}>
                    <input type="hidden" name="id" value={a.id} />
                    <button className="boton-cabeza">{vivo(a.caduca) ? 'Desconectar' : 'Quitar'}</button>
                  </form>
                </li>
              ))}
            </ul>
          ) : <p className="gris">Aún no has conectado ninguno.</p>}
        </section>
      </main>
    </>
  );
}
