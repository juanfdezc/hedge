import Link from 'next/link';
import { Mascota } from '@/components/Mascota';
import { SubirTusDatos } from '@/components/SubirTusDatos';
import { hayVolver } from '@/lib/oauth';
import { hedgeDe, plataforma } from '@/lib/servidor';
import { leerVisita } from '@/lib/sesion';
import { borrarMisDatos, entrar } from '../acciones';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hedge · Pruébalo con tus datos' };


/**
 * Pruébalo con tus datos (decisión 93): el punto de partida. Un espacio tuyo, vacío, donde subes el extracto de tu banco o
 * el informe de tu cartera y lo ves analizado con las mismas reglas que cualquier cliente. Los ejemplos, aparte.
 */
export default async function Empezar({ searchParams }: { searchParams: Promise<{ aviso?: string; borrado?: string }> }) {
  const { aviso, borrado } = await searchParams;
  const porVisitante = (await plataforma()).espacios === 'por_visitante';
  const visita = porVisitante ? await leerVisita('tuyo') : null;
  const personas = visita ? (await (await hedgeDe(null, visita.espacio)).personas.directorio()).todas() : [];
  const clientes = personas.filter(([, u]) => u.rol === 'cliente');
  const gestora = clientes.some(([, u]) => u.gestor) ? personas.find(([, u]) => u.rol === 'gestor') : undefined;
  // Cumplimiento revisa lo que Hedge ha contestado en este espacio: también en el tuyo (decisión 102).
  const cumplimiento = clientes.length ? personas.find(([, u]) => u.rol === 'cumplimiento') : undefined;

  return (
    <main className="pagina pagina-empezar">
      <header className="cabeza-entrar">
        <div className="titulo-entrar">
          <Mascota />
          <div>
            <div className="mono sobre">HEDGE · TUS DATOS</div>
            <h1>Pruébalo con <em className="gr">tus datos</em></h1>
          </div>
        </div>
        <p>
          Sube el extracto de tu banco o el informe de tu cartera. Hedge lo lee con las mismas reglas que a cualquier
          cliente y te enseña tu cartera, tus impuestos y tu informe: cada cifra la calcula el código y lleva su fuente.
        </p>
        <p className="nota-demo">
          <span className="mono">SOLO PARA LA DEMO</span>
          Subir tu fichero aquí es para probar Hedge hoy. En el día a día no subes nada: te das de alta a través de tu banco,
          que le pasa a Hedge tus datos, o conectas Hedge a tu asistente (Claude, ChatGPT…) por MCP.
        </p>
      </header>

      {(await hayVolver()) && <p className="aviso-espacio" role="status">Un asistente te pide permiso para entrar en Hedge: sube tu fichero o entra como uno de tus clientes (o, en «Ver un ejemplo», como un cliente de ejemplo o la gestora) y volverás a la pregunta.</p>}
      {borrado && <p className="aviso-ok" role="status">Hecho: tu espacio y lo que subiste ya no se pueden abrir, y se borran del todo en un minuto.</p>}
      {aviso && <p className="aviso-espacio" role="alert">{aviso.slice(0, 200)}</p>}

      {!porVisitante ? (
        <section className="tarjeta subir-tus-datos">
          <p>En esta instalación los datos no se suben desde la web: la entidad los deja en su carpeta (<code className="mono">datos/entrada/</code>) y aparecen solos.</p>
          <p><Link href="/entrar" className="boton">Ver los clientes</Link></p>
        </section>
      ) : (
        <>
          {clientes.length > 0 && (
            <section className="tarjeta ya-en-tu-espacio" aria-label="Ya en tu espacio">
              <h2>Ya en tu espacio</h2>
              <ul>
                {clientes.map(([alias, u]) => (
                  <li key={alias}>
                    <form action={entrar}>
                      <input type="hidden" name="donde" value="tuyo" />
                      <button name="usuario" value={alias} className="boton primario">Entrar como {u.nombre}</button>
                    </form>
                  </li>
                ))}
                {gestora && (
                  <li>
                    <form action={entrar}>
                      <input type="hidden" name="donde" value="tuyo" />
                      <button name="usuario" value={gestora[0]} className="boton">Verlo como su gestora, {gestora[1].nombre}</button>
                    </form>
                  </li>
                )}
                {cumplimiento && (
                  <li>
                    <form action={entrar}>
                      <input type="hidden" name="donde" value="tuyo" />
                      <button name="usuario" value={cumplimiento[0]} className="boton">Revisarlo como cumplimiento normativo, {cumplimiento[1].nombre}</button>
                    </form>
                  </li>
                )}
              </ul>
            </section>
          )}

          <SubirTusDatos hayDatos={clientes.length > 0} />

          <section className="tus-datos-privacidad" aria-label="Qué pasa con tus datos">
            <h2>Qué pasa con tus datos</h2>
            <ul>
              <li><b>Solo los ves tú.</b> Van a un espacio tuyo, en servidores de la Unión Europea (Fráncfort). Ningún otro visitante lo ve.</li>
              <li><b>Los lee el código, no un modelo de IA.</b> Si después haces una pregunta libre, el asistente ve las cifras que necesita para contestarla.</li>
              <li><b>Se borran solos</b> si pasan dos semanas sin que uses Hedge, aquí o desde tu asistente, o cuando tú quieras.</li>
              <li><b>No subas datos de otra persona</b> sin su permiso: si es de un cliente, quita su nombre o usa uno de prueba.</li>
            </ul>
            {visita && (
              <form action={borrarMisDatos}>
                <button className="boton-cabeza boton-borrar">Borrar mis datos ahora</button>
              </form>
            )}
          </section>
        </>
      )}

      <Link href="/entrar" className="ver-un-ejemplo">
        ¿Solo quieres mirar? <b>Ver un ejemplo</b> con clientes inventados <span aria-hidden="true">→</span>
      </Link>
    </main>
  );
}
