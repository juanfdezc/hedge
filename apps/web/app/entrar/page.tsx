import { Mascota } from '@/components/Mascota';
import { datos } from '@/lib/servidor';
import { usuarios } from '@/lib/sesion';
import { entrar } from '../acciones';

// Los clientes que la entidad deja en su carpeta de entrada aparecen aquí sin reiniciar.
export const dynamic = 'force-dynamic';

export default async function Entrar() {
  await datos(); // sincroniza las fuentes de la entidad antes de listar
  return (
    <main className="pagina" style={{ maxWidth: 880, margin: '0 auto', paddingTop: 72 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <Mascota />
        <div>
          <div className="mono" style={{ fontSize: 12, color: 'var(--gris)', letterSpacing: '.04em' }}>FARO · DEMO</div>
          <h1 style={{ margin: '4px 0 0', fontSize: 44, fontWeight: 600, letterSpacing: '-0.04em', lineHeight: 1.05 }}>
            Habla con <em className="gr">tu cartera</em>
          </h1>
        </div>
      </div>
      <p style={{ marginTop: 16, fontSize: 17, color: 'var(--gris)', maxWidth: 620, lineHeight: 1.5 }}>
        Elige con quién entras. En el banco esto lo haría su acceso: Faro solo ve las carteras de la persona que ha entrado.
      </p>
      <form action={entrar} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginTop: 32 }}>
        {Object.entries(usuarios()).map(([alias, u]) => (
          <button key={alias} name="usuario" value={alias} className="tarjeta" style={{ border: 0, textAlign: 'left', cursor: 'pointer', display: 'flex', gap: 14, alignItems: 'center', padding: '20px 22px' }}>
            <span className="avatar" style={u.rol === 'gestor' ? { background: 'var(--degradado)' } : undefined}>{u.iniciales}</span>
            <span style={{ flex: 1 }}>
              <b style={{ fontSize: 17, fontWeight: 600 }}>{u.nombre}</b>
              <span className="mono" style={{ marginLeft: 8, fontSize: 11, color: u.rol === 'gestor' ? 'var(--violeta)' : 'var(--cian-osc)' }}>{u.rol.toUpperCase()}</span>
              <br />
              <span style={{ fontSize: 13, color: 'var(--gris)' }}>{u.detalle}</span>
            </span>
          </button>
        ))}
      </form>
    </main>
  );
}
