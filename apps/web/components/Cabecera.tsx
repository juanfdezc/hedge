import { salir } from '@/app/acciones';
import { Marca } from './Mascota';
import { TemaMarca } from './TemaMarca';

/** Cabecera común: marca, quién ha entrado, verde o naranja y botón para salir (cambiar de usuario en la demo). */
export function Cabecera({ titulo, nombre, iniciales, gestor = false, children }: { titulo: string; nombre: string; iniciales: string; gestor?: boolean; children?: React.ReactNode }) {
  return (
    <header className="cabecera">
      <Marca tam={30} />
      <span className="titulo-cabecera" style={{ color: 'var(--gris)', fontSize: 14 }}>
        {titulo} · <b style={{ color: 'var(--tinta)', fontWeight: 600 }}>{nombre}</b>
      </span>
      {children}
      <div style={{ flex: 1 }} />
      <TemaMarca compacto />
      <form action={salir}>
        <button className="avatar" title="Cambiar de usuario" aria-label={`Salir (${nombre})`} style={gestor ? { background: 'var(--degradado)' } : undefined}>
          {iniciales}
        </button>
      </form>
    </header>
  );
}
