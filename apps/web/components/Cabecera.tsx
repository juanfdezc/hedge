import { salir } from '@/app/acciones';

/** Cabecera común: marca, quién ha entrado y botón para salir (cambiar de usuario en la demo). */
export function Cabecera({ titulo, nombre, iniciales, gestor = false, children }: { titulo: string; nombre: string; iniciales: string; gestor?: boolean; children?: React.ReactNode }) {
  return (
    <header className="cabecera">
      <a href="/" className="marca">faro</a>
      <span className="titulo-cabecera" style={{ color: 'var(--gris)', fontSize: 14 }}>
        {titulo} · <b style={{ color: 'var(--tinta)', fontWeight: 600 }}>{nombre}</b>
      </span>
      {children}
      <div style={{ flex: 1 }} />
      <form action={salir}>
        <button className="avatar" title="Cambiar de usuario" aria-label={`Salir (${nombre})`} style={gestor ? { background: 'var(--degradado)' } : undefined}>
          {iniciales}
        </button>
      </form>
    </header>
  );
}
