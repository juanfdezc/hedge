'use client';

import { useState } from 'react';

export interface Tarjeta {
  id: string;
  cliente: string;
  etiquetas: { texto: string; tono: 'perfil' | 'extracto' | 'nuevo' | 'memoria' }[];
  motivos: string[];
  cifras?: string;
  propone: string;
  /** El botón: lo que dice, la pregunta que deja en el chat y la respuesta fija que pide. */
  accion?: { texto: string; pregunta: string; plantilla: string };
}

const TONO = {
  perfil: { fondo: '#fde8f1', tinta: '#a3245f' },
  extracto: { fondo: 'var(--cian-claro)', tinta: 'var(--cian-osc)' },
  nuevo: { fondo: 'var(--acento-claro)', tinta: 'var(--acento-osc)' },
  memoria: { fondo: '#fdecee', tinta: '#a32335' },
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
      <div className="titulo-seccion">
        <h2>Para revisar</h2>
        <span>Hedge lo ha calculado con el motor. Tú decides qué se hace.</span>
      </div>
      {!vivas.length && (
        <p className="tarjeta" style={{ fontSize: 15, color: 'var(--gris)' }}>Todo revisado. Hedge te avisará aquí cuando entre algo nuevo.</p>
      )}
      <div className="tarjetas-revisar">
        {vivas.map((t) => (
          <article key={t.id} className="tarjeta entra">
            <b className="nombre">{t.cliente}</b>
            <button className="descartar" onClick={() => setFuera((f) => [...f, t.id])} title="Descartar" aria-label={`Descartar lo de ${t.cliente}`}>×</button>
            <div className="etiquetas">
              {t.etiquetas.map((e) => (
                <span key={e.texto} className="mono" style={{ background: TONO[e.tono].fondo, color: TONO[e.tono].tinta }}>{e.texto}</span>
              ))}
            </div>
            <div className="dato"><span>Qué pasa</span>{t.motivos.map((m, i) => <p key={i}>{m}</p>)}</div>
            <div className="dato">{t.cifras && <><span>En cifras</span><p>{t.cifras}</p></>}</div>
            <div className="dato"><span>Hedge propone</span><p>{t.propone}</p></div>
            <div className="botones">
              {t.accion && <button className="boton oscuro" onClick={() => pedir(t.accion!)}>{t.accion.texto}</button>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
