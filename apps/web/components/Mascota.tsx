/**
 * Hedge, el seto con ojos (decisión 49). `estado` cambia la animación: respira y parpadea en reposo,
 * se agita más deprisa cuando piensa y se queda gris y quieto en pausa.
 * El relleno es un degradado global (DefinicionesMarca) que cambia con el tema verde, naranja o GPTadvisor.
 */
export function Mascota({ estado = 'quieto', tam = 48, className = '', style }: { estado?: 'quieto' | 'piensa' | 'dormido'; tam?: number; className?: string; style?: React.CSSProperties }) {
  const dormido = estado === 'dormido';
  return (
    <svg
      className={`hz ${estado === 'piensa' ? 'piensa' : ''} ${dormido ? 'dormido' : ''} ${className}`}
      width={tam}
      height={Math.round(tam * 0.952 * 10) / 10}
      viewBox="6 12 84 80"
      aria-hidden="true"
      style={style}
    >
      <path d="M28 74 V86 M68 74 V86" stroke="#575c7a" strokeWidth={5} strokeLinecap="round" />
      <g className="hz-arbusto" style={{ fill: dormido ? 'url(#hz-gris)' : 'var(--hz-relleno)' }}>
        <circle cx={28} cy={52} r={18} />
        <circle cx={48} cy={40} r={22} />
        <circle cx={68} cy={52} r={18} />
        <rect x={12} y={50} width={72} height={26} rx={12} />
      </g>
      {dormido ? (
        <path d="M35 55 h10 M51 55 h10" stroke="#fff" strokeWidth={3} strokeLinecap="round" />
      ) : (
        <g className="hz-ojos">
          <ellipse cx={40} cy={54} rx={5} ry={6.5} fill="#fff" />
          <ellipse cx={56} cy={54} rx={5} ry={6.5} fill="#fff" />
          <g className="hz-pupila">
            <ellipse cx={40} cy={54.6} rx={2.6} ry={3.2} fill="#0e1020" />
            <ellipse cx={56} cy={54.6} rx={2.6} ry={3.2} fill="#0e1020" />
          </g>
        </g>
      )}
      {!dormido && <circle className="hz-chispa" cx={72} cy={26} r={3} style={{ fill: 'var(--chispa)' }} />}
    </svg>
  );
}

/** Los degradados de la mascota, una vez por página (van en el layout). */
export function DefinicionesMarca() {
  const g = (id: string, a: string, b: string, c: string) => (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor={a} />
      <stop offset=".55" stopColor={b} />
      <stop offset="1" stopColor={c} />
    </linearGradient>
  );
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <defs>
        {g('hz-verde', '#3fd39a', '#19a974', '#0a8fbe')}
        {g('hz-naranja', '#fdcd54', '#e88145', '#cf7571')}
        {g('hz-gptadvisor', '#d33d82', '#6a4ff0', '#0a8fbe')}
        {g('hz-gris', '#c9cbd8', '#a3a6ba', '#8a8da6')}
      </defs>
    </svg>
  );
}

/** El logotipo: la mascota y «hedge» con el degradado de la marca. */
export function Marca({ tam = 32, oscuro = false, href = '/' }: { tam?: number; oscuro?: boolean; href?: string | null }) {
  const contenido = (
    <>
      <Mascota tam={tam} />
      <span className={oscuro ? 'palabra-marca noche' : 'palabra-marca'} style={{ fontSize: Math.round(tam * 0.78) }}>hedge</span>
    </>
  );
  return href ? <a href={href} className="marca" aria-label="Hedge, inicio">{contenido}</a> : <span className="marca">{contenido}</span>;
}
