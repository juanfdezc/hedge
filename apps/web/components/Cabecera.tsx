import { salir } from '@/app/acciones';
import { Marca } from './Mascota';
import { TemaMarca } from './TemaMarca';

/** Cabecera común: marca, quién ha entrado, verde o naranja y botón para salir (cambiar de usuario en la demo). */
export function Cabecera({ titulo, nombre, iniciales, gestor = false, conectar = false, children }: { titulo: string; nombre: string; iniciales: string; gestor?: boolean; conectar?: boolean; children?: React.ReactNode }) {
  return (
    <header className="cabecera">
      <Marca tam={30} />
      <span className="titulo-cabecera" style={{ color: 'var(--gris)', fontSize: 14 }}>
        {titulo} · <b style={{ color: 'var(--tinta)', fontWeight: 600 }}>{nombre}</b>
      </span>
      {children}
      <div style={{ flex: 1 }} />
      {conectar ? (
        <a href="/conectar" className="enlace-conectar" title="Tu asistente: conecta Hedge a Claude, Claude Code…" aria-label="Tu asistente">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 7V3M15 7V3M6 7h12v4a6 6 0 0 1-12 0V7zM12 17v4" /></svg>
          <span>Tu asistente</span>
        </a>
      ) : null}
      <TemaMarca compacto />
      <form action={salir}>
        <button className="avatar" title="Cambiar de usuario" aria-label={`Salir (${nombre})`} style={gestor ? { background: 'var(--degradado)' } : undefined}>
          <span>{iniciales}</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l4-4-4-4M14 12H4" /></svg>
        </button>
      </form>
    </header>
  );
}
