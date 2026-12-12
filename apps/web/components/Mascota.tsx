/** El faro con ojos (decisión 12). `estado` cambia la animación: piensa barre con la luz; dormido la apaga. */
export function Mascota({ estado = 'quieto' }: { estado?: 'quieto' | 'piensa' | 'dormido' }) {
  return (
    <div className={`faro ${estado === 'quieto' ? '' : estado}`} aria-hidden="true" style={{ position: 'relative', width: 48, height: 58, flex: 'none' }}>
      <span className="haz" style={{ position: 'absolute', left: '50%', bottom: 46, width: 70, height: 44, transformOrigin: '50% 100%', background: 'linear-gradient(to top, rgba(10,143,190,.65), rgba(10,143,190,0))', clipPath: 'polygon(44% 100%, 56% 100%, 100% 0, 0 0)' }} />
      <span style={{ position: 'absolute', left: 15, top: 4, width: 18, height: 11, borderRadius: '7px 7px 2px 2px', background: 'var(--tinta)', display: 'grid', placeItems: 'center' }}>
        <i style={{ width: 8, height: 4, borderRadius: 2, background: estado === 'dormido' ? '#575C7A' : 'var(--cian)', display: 'block' }} />
      </span>
      <span className="cuerpo" style={{ position: 'absolute', left: 0, top: 13, width: 48, height: 44, borderRadius: '18px 18px 20px 20px', background: 'linear-gradient(140deg, #D33D82, #6A4FF0 45%, #0A8FBE)', boxShadow: '0 8px 18px rgba(106,79,240,.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7 }}>
        {[0, 1].map((i) => (
          <span key={i} className="ojo" style={{ width: 11, height: estado === 'dormido' ? 3 : 14, borderRadius: '50%', background: '#fff', display: 'grid', placeItems: 'center' }}>
            {estado !== 'dormido' && <i className="pupila" style={{ width: 6, height: 7, borderRadius: '50%', background: 'var(--tinta)', display: 'block' }} />}
          </span>
        ))}
      </span>
    </div>
  );
}
