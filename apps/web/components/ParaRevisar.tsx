'use client';

import { useState } from 'react';

export interface Tarjeta {
  id: string;
  cliente: string;
  etiquetas: { texto: string; tono: 'perfil' | 'extracto' | 'nuevo' }[];
  motivos: string[];
  cifras?: string;
  propone: string;
  /** El botón: lo que dice, la pregunta que deja en el chat y la respuesta fija que pide. */
  accion?: { texto: string; pregunta: string; plantilla: string };
}

const TONO = {
  perfil: { fondo: '#fde8f1', tinta: '#a3245f' },
  extracto: { fondo: 'var(--cian-claro)', tinta: 'var(--cian-osc)' },
  nuevo: { fondo: 'var(--violeta-claro)', tinta: 'var(--violeta-osc)' },
};

/**
 * «Para revisar»: lo que Faro ha visto en los datos, una tarjeta por cliente. Las cifras las calcula el motor en el servidor.
 * El botón pide a su Faro una respuesta fija (la reunión con ese cliente), sin modelo; Faro nunca envía nada al cliente.
 */
export function ParaRevisar({ tarjetas }: { tarjetas: Tarjeta[] }) {
  const [fuera, setFuera] = useState<string[]>([]);
  const vivas = tarjetas.filter((t) => !fuera.includes(t.id));
  const pedir = (a: { pregunta: string; plantilla: string }) => window.dispatchEvent(new CustomEvent('faro:preguntar', { detail: { texto: a.pregunta, plantilla: a.plantilla } }));
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 12px', margin: '6px 4px 0' }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Para revisar</h2>
        <span style={{ fontSize: 13, color: 'var(--gris)' }}>Faro lo ha calculado con el motor. Tú decides qué se hace.</span>
      </div>
      {!vivas.length && (
        <p className="tarjeta" style={{ fontSize: 15, color: 'var(--gris)' }}>Todo revisado. Faro te avisará aquí cuando entre algo nuevo.</p>
      )}
      <div className="tarjetas-revisar">
        {vivas.map((t) => (
          <article key={t.id} className="tarjeta entra">
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <b style={{ fontSize: 17, flex: 1, minWidth: 120 }}>{t.cliente}</b>
              {t.etiquetas.map((e) => (
                <span key={e.texto} className="mono" style={{ fontSize: 11, letterSpacing: '0.05em', padding: '4px 10px', borderRadius: 10, background: TONO[e.tono].fondo, color: TONO[e.tono].tinta }}>{e.texto}</span>
              ))}
            </div>
            <dl>
              <dt>Qué pasa</dt>
              <dd>{t.motivos.map((m) => <span key={m} style={{ display: 'block' }}>{m}</span>)}</dd>
              {t.cifras && <><dt>En cifras</dt><dd>{t.cifras}</dd></>}
              <dt>Faro propone</dt>
              <dd>{t.propone}</dd>
            </dl>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 'auto' }}>
              {t.accion && <button className="boton oscuro" onClick={() => pedir(t.accion!)}>{t.accion.texto}</button>}
              <button className="boton" onClick={() => setFuera((f) => [...f, t.id])}>Descartar</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
