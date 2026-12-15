import Link from 'next/link';
import { abrirEnlace, estadoDelEnlace } from 'faro/plataforma';
import { Mascota } from '@/components/Mascota';
import { SubirConEnlace } from '@/components/SubirConEnlace';
import { secreto } from '@/lib/oauth';
import { plataforma } from '@/lib/servidor';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hedge · Sube tu documento', robots: { index: false, follow: false } };

const HORA = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

/**
 * Donde lleva el enlace de `subir_documento` (decisión 95): un documento nuevo para Hedge, sin entrar en la web. Solo se
 * puede subir uno; lo que ya tiene el cliente no se ve aquí.
 */
export default async function Subir({ params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params;
  const p = await plataforma();
  const a = await abrirEnlace(p, secreto(), codigo);
  const ya = await estadoDelEnlace(p, secreto(), codigo);

  return (
    <main className="pagina-conectar pagina-permiso">
      <div className="cabeza-permiso"><Mascota /> <span className="mono sobre">HEDGE · TU DOCUMENTO</span></div>
      <section className="tarjeta tarjeta-conectar">
        {!a.ok && !ya ? (
          <>
            <h1>Este enlace no vale</h1>
            <p className="gris">{a.ok ? '' : a.motivo}</p>
            <p><Link href="/empezar" className="boton-cabeza">Ir a Hedge</Link></p>
          </>
        ) : (
          <>
            <h1>Sube tu documento{a.ok ? <> para <em className="gr">{a.nombre}</em></> : null}</h1>
            <p className="gris">
              Tu asistente te ha dado este enlace para que Hedge lea un documento tuyo: el extracto de tu banco (Excel o CSV) o el
              informe de tu cartera en PDF. Lo lee el código, sin modelo, y comprueba cada tabla con su total. Tus datos en Hedge
              pasan a ser los de este documento.
            </p>
            {a.ok && !a.usado && <p className="gris">Vale para un documento, hasta las {HORA.format(new Date(a.enlace.hasta))}.</p>}
            <SubirConEnlace codigo={codigo} inicial={ya ? { fichero: ya.fichero, estado: ya.estado, errores: ya.errores } : null} />
          </>
        )}
      </section>
    </main>
  );
}
