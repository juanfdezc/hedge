'use client';

import { useEffect, useRef, useState } from 'react';

/** Una evidencia que se puede abrir: filas de un extracto o la página de un PDF. */
export type FuenteAbrible = { tipo: 'excel'; fichero: string; filas: number[] } | { tipo: 'pdf'; fichero: string; pagina: number };

interface Hoja {
  nombre: string;
  columnas: string[];
  filas: { n: number; celdas: { texto: string; formula?: string }[]; citada: boolean }[];
  principal: boolean;
  recortada: boolean;
}

const url = (fichero: string, extra = '') => `/api/documento?fichero=${encodeURIComponent(fichero)}${extra}`;

/** El botón que abre el original. Solo para el gestor: el cliente ve la fuente en palabras. */
export function BotonFuente({ fuente, titulo, compacto = false }: { fuente: FuenteAbrible; titulo?: string; compacto?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const texto = fuente.tipo === 'pdf'
    ? `Ver ${fuente.fichero.replace(/\.pdf$/i, '').replace(/_/g, ' ')}, p. ${fuente.pagina}`
    : `Ver en el extracto · fila${fuente.filas.length > 1 ? 's' : ''} ${resumirFilas(fuente.filas)}`;
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className="mono" title={`Abrir ${fuente.fichero}`}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: 0, cursor: 'pointer', fontSize: compacto ? 11 : 12, padding: compacto ? '6px 10px' : '8px 12px', borderRadius: 12, background: 'var(--violeta-claro)', color: 'var(--violeta-osc)', textAlign: 'left' }}>
        <Icono pdf={fuente.tipo === 'pdf'} /> {texto}
      </button>
      {abierto && <VisorFuente fuente={fuente} titulo={titulo} alCerrar={() => setAbierto(false)} />}
    </>
  );
}

/** «3, 7» o «3, 4, 5 … 77 (12)». */
function resumirFilas(f: number[]) {
  return f.length > 5 ? `${f.slice(0, 3).join(', ')} … ${f.at(-1)} (${f.length})` : f.join(', ');
}

function Icono({ pdf }: { pdf: boolean }) {
  return pdf ? (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.5h5.5L13 5v9.5H4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /><path d="M9.5 1.5V5H13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
  ) : (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M2 6.5h12M2 10h12M6.5 2.5v11" stroke="currentColor" strokeWidth="1.2" /></svg>
  );
}

/**
 * El fichero original dentro de Faro. Un extracto se pinta como en Excel y se acerca a las filas citadas, resaltadas;
 * se puede saltar de una a otra. Un PDF se abre en la página citada.
 */
export function VisorFuente({ fuente, titulo, alCerrar }: { fuente: FuenteAbrible; titulo?: string; alCerrar: () => void }) {
  const [hojas, setHojas] = useState<Hoja[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activa, setActiva] = useState(0);
  const [foco, setFoco] = useState(0);
  const caja = useRef<HTMLDivElement>(null);
  const cerrar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cerrar.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') alCerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [alCerrar]);

  useEffect(() => {
    if (fuente.tipo !== 'excel') return;
    let vivo = true;
    fetch(url(fuente.fichero, `&filas=${fuente.filas.join(',')}`))
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json()).error ?? 'No se ha podido abrir.'))))
      .then((d: { hojas: Hoja[] }) => {
        if (!vivo) return;
        setHojas(d.hojas);
        setActiva(Math.max(0, d.hojas.findIndex((h) => h.principal)));
      })
      .catch((e: Error) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [fuente]);

  const hoja = hojas?.[activa];
  const citadas = hoja?.filas.filter((f) => f.citada).map((f) => f.n) ?? [];

  // Se acerca a la fila citada que toca: la centra y la deja enfocada.
  useEffect(() => {
    const n = citadas[foco];
    if (n == null) return;
    const fila = caja.current?.querySelector<HTMLElement>(`[data-fila="${n}"]`);
    fila?.scrollIntoView({ block: 'center', behavior: foco === 0 ? 'auto' : 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoja, foco]);

  const descripcion = fuente.tipo === 'pdf' ? `Página ${fuente.pagina}` : `Fila${fuente.filas.length > 1 ? 's' : ''} ${resumirFilas(fuente.filas)}`;

  return (
    <div role="dialog" aria-modal="true" aria-label={`Fuente: ${fuente.fichero}`} onClick={(e) => e.target === e.currentTarget && alCerrar()}
      style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(14,16,32,.45)', backdropFilter: 'blur(4px)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div className="visor-entra" style={{ width: 'min(1180px, 100%)', height: 'min(820px, calc(100vh - 32px))', background: '#fff', borderRadius: 28, overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: '0 40px 80px rgba(14,16,32,.35)' }}>
        <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '16px 20px', borderBottom: '1px solid var(--linea)' }}>
          <span style={{ width: 36, height: 36, borderRadius: 12, display: 'grid', placeItems: 'center', background: fuente.tipo === 'pdf' ? '#FDECEC' : '#E7F6EC', color: fuente.tipo === 'pdf' ? '#B42318' : '#1E7B3C' }}><Icono pdf={fuente.tipo === 'pdf'} /></span>
          <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: '1 1 260px' }}>
            <b style={{ fontWeight: 600, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fuente.fichero}</b>
            <span style={{ fontSize: 13, color: 'var(--gris)' }}>{titulo ? `${titulo} · ` : ''}{descripcion} · el original que pasó la entidad, sin tocar</span>
          </span>
          {fuente.tipo === 'excel' && citadas.length > 1 && (
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button type="button" className="boton" onClick={() => setFoco((f) => (f - 1 + citadas.length) % citadas.length)} aria-label="Fila citada anterior" style={{ padding: '8px 12px' }}>‹</button>
              <span className="mono" style={{ fontSize: 12, minWidth: 86, textAlign: 'center' }}>fila {citadas[foco]} · {foco + 1}/{citadas.length}</span>
              <button type="button" className="boton" onClick={() => setFoco((f) => (f + 1) % citadas.length)} aria-label="Fila citada siguiente" style={{ padding: '8px 12px' }}>›</button>
            </span>
          )}
          <a className="boton" href={url(fuente.fichero, '&original=1')} style={{ fontSize: 13 }}>Descargar original</a>
          <button ref={cerrar} type="button" onClick={alCerrar} aria-label="Cerrar" style={{ width: 40, height: 40, borderRadius: 20, border: 0, background: 'var(--suave)', cursor: 'pointer', fontSize: 20 }}>×</button>
        </header>

        {fuente.tipo === 'pdf' ? (
          <iframe title={`${fuente.fichero}, página ${fuente.pagina}`} src={`${url(fuente.fichero)}#page=${fuente.pagina}&navpanes=0&view=FitH`} style={{ flex: 1, border: 0, background: 'var(--fondo)' }} />
        ) : error ? (
          <p style={{ padding: 24, color: '#B42318' }}>{error}</p>
        ) : !hoja ? (
          <p style={{ padding: 24, color: 'var(--gris)' }}>Abriendo el extracto…</p>
        ) : (
          <>
            <div ref={caja} style={{ flex: 1, overflow: 'auto', background: '#fff' }}>
              <table className="hoja-excel">
                <thead>
                  <tr>
                    <th className="esquina" />
                    {hoja.columnas.map((c) => <th key={c}>{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {hoja.filas.map((f) => (
                    <tr key={f.n} data-fila={f.n} className={f.citada ? (f.n === citadas[foco] ? 'citada foco' : 'citada') : undefined}>
                      <th>{f.n}</th>
                      {f.celdas.map((c, j) => (
                        <td key={j} title={c.formula ? `=${c.formula}` : undefined} className={c.formula && !c.texto ? 'formula' : undefined}>
                          {c.texto || (c.formula ? `=${c.formula}` : '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {hoja.recortada && <p style={{ padding: 12, fontSize: 12, color: 'var(--gris)' }}>El fichero es muy largo: se enseñan las primeras filas. Descarga el original para verlo entero.</p>}
            </div>
            <nav aria-label="Hojas del fichero" style={{ display: 'flex', gap: 2, padding: '6px 12px', borderTop: '1px solid var(--linea)', background: 'var(--fondo)' }}>
              {hojas!.map((h, i) => (
                <button key={h.nombre} type="button" onClick={() => { setActiva(i); setFoco(0); }} aria-current={i === activa}
                  style={{ border: 0, cursor: 'pointer', fontSize: 13, padding: '6px 14px', borderRadius: 8, background: i === activa ? '#fff' : 'transparent', fontWeight: i === activa ? 600 : 400, boxShadow: i === activa ? '0 1px 2px rgba(14,16,32,.12)' : 'none', color: i === activa ? '#1E7B3C' : 'var(--gris)' }}>
                  {h.nombre}
                </button>
              ))}
            </nav>
          </>
        )}
      </div>
    </div>
  );
}
