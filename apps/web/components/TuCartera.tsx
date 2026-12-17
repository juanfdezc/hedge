'use client';

import { CLASE, eur, fecha, pct } from 'faro/formato';
import { useState } from 'react';
import { EnlaceGmail } from './BotonGmail';

export interface Capsula { clase: string; importe: string; peso: string }
export interface Producto {
  isin: string; nombre: string; tipo: string; clase: string; valor: string; peso: string; latente: string | null; rentabilidad: string | null;
  /** De un informe del banco: el grupo en que lo pone (no trae tipo de producto). */
  grupo?: string | null;
  /** Indicador de riesgo de su ficha (KID), de 1 a 7, si la entidad la ha pasado. */
  riesgo?: number;
}
export interface Mov { fila: number; fecha: string; tipo: string; producto: string; importe: string }
export interface CarteraResumen { id: string; nombre: string; servicio: string; valor: string; rentabilidadAnioPct?: string }

const COLOR: Record<string, string> = { renta_variable: 'var(--acento)', renta_fija: 'var(--cian)', liquidez: 'var(--gris-claro)', alternativos: '#cf7571', oro: '#d4a017' };
const FONDO: Record<string, string> = { renta_variable: 'var(--acento-claro)', renta_fija: 'var(--cian-claro)', liquidez: 'var(--suave)', alternativos: '#fde8f1', oro: '#fbf3dc' };
const ENTRA = new Set(['Ingreso', 'Venta', 'Traspaso entrada', 'Dividendo', 'Cupón', 'Interés']);

/** Deja una pregunta escrita en el chat. El cliente la lee y la envía él: el panel nunca pregunta por su cuenta. */
const escribir = (texto: string) => window.dispatchEvent(new CustomEvent('faro:escribir', { detail: texto }));
/** La ficha de un producto: es una respuesta fija (sin modelo), así que se pide directamente. */
const verFicha = (p: Producto) => window.dispatchEvent(new CustomEvent('faro:preguntar', { detail: { texto: `Enséñame la ficha de ${p.nombre}`, plantilla: `ficha:${p.isin}` } }));

/**
 * «Tu cartera», a la derecha del chat (debajo, en el móvil). Las cifras llegan ya calculadas por las herramientas del motor;
 * aquí solo se ordenan y se pintan. Sin etiquetas del comité: si importa, lo dice Faro en el chat.
 */
export function TuCartera({ capsulas, productos, movimientos, carteras, gestora, porSuCuenta, fuente, informe, cita }: {
  capsulas: Capsula[]; productos: Producto[]; movimientos: Mov[]; carteras: CarteraResumen[];
  gestora: string | null; porSuCuenta: boolean; fuente: string;
  /** Su próxima cita con la gestora, si la hay: con el enlace de la videollamada cuando ella lo ha puesto. */
  cita?: { hilo: string; cuando: string; modo: string; confirmada: boolean; enlace?: string } | null;
  /** El informe en PDF que se puede descargar: qué periodo cubre. */
  informe: { titulo: string; detalle: string } | null;
}) {
  const [vista, setVista] = useState<'productos' | 'movimientos'>('productos');
  const varias = carteras.length > 1;
  const max = Math.max(...productos.map((p) => Number(p.peso)), 1);
  return (
    <>
      <section className="tarjeta" style={{ padding: '22px 22px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, flex: 1 }}>{varias ? 'Tus carteras' : 'Tu cartera'}</h2>
          {!varias && movimientos.length > 0 && (
            <div className="conmutador" role="tablist" aria-label="Qué ver">
              {(['productos', 'movimientos'] as const).map((v) => (
                <button key={v} role="tab" aria-selected={vista === v} onClick={() => setVista(v)}>{v === 'productos' ? 'Productos' : 'Movimientos'}</button>
              ))}
            </div>
          )}
        </div>

        {capsulas.length > 0 && (
          <div className="capsulas">
            {capsulas.map((c) => (
              <div key={c.clase} style={{ background: FONDO[c.clase] ?? 'var(--suave)' }}>
                <span><i style={{ background: COLOR[c.clase] }} />{CLASE[c.clase as keyof typeof CLASE] ?? c.clase}</span>
                <b>{eur(c.importe)}</b>
                <small>{pct(c.peso)}</small>
              </div>
            ))}
          </div>
        )}

        {varias && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
            {carteras.map((k) => (
              <button key={k.id} className="fila-producto" onClick={() => escribir(`¿Cómo va mi ${k.nombre.toLowerCase()}?`)}>
                <span className="nombre"><b>{k.nombre}</b><small>{k.servicio}{k.rentabilidadAnioPct ? ` · ${pct(k.rentabilidadAnioPct)} en el año` : ''}</small></span>
                <span className="cifras"><b>{eur(k.valor)}</b></span>
              </button>
            ))}
          </div>
        )}

        {!varias && vista === 'productos' && (
          <div style={{ display: 'flex', flexDirection: 'column', marginTop: 10 }}>
            {productos.map((p) => (
              <div key={p.isin} className="fila-ficha">
              <button className="fila-producto" onClick={() => escribir(`¿Cómo va ${p.nombre}?`)} title="Preguntar a Hedge por este producto">
                <span className="nombre">
                  <b>{p.nombre}</b>
                  <small>{p.tipo === 'etf' ? 'ETF' : p.tipo === 'fondo' ? 'Fondo' : p.tipo ? p.tipo.toUpperCase() : p.grupo ?? 'Producto'} · {pct(p.peso)} de tu cartera</small>
                  <span className="peso"><i style={{ width: `${(Number(p.peso) / max) * 100}%`, background: COLOR[p.clase] ?? 'var(--acento)' }} /></span>
                </span>
                <span className="cifras">
                  <b>{eur(p.valor)}</b>
                  {p.latente != null && (
                    <small style={{ color: p.latente.startsWith('-') ? 'var(--naranja)' : 'var(--cian-osc)' }}>
                      {eur(p.latente, true)}{p.rentabilidad != null && ` · ${p.rentabilidad.startsWith('-') ? '' : '+'}${pct(p.rentabilidad)}`}
                    </small>
                  )}
                </span>
              </button>
              {p.riesgo !== undefined && (
                <button className="ficha-boton" onClick={() => verFicha(p)} title="Su ficha oficial (KID): riesgo, plazo y costes" aria-label={`Ficha de ${p.nombre}: riesgo ${p.riesgo} de 7`}>
                  <span className="escala" aria-hidden="true">{[1, 2, 3, 4, 5, 6, 7].map((n) => <i key={n} className={n <= p.riesgo! ? 'lleno' : undefined} />)}</span>
                  Ficha
                </button>
              )}
              </div>
            ))}
          </div>
        )}

        {!varias && vista === 'movimientos' && (
          <div style={{ display: 'flex', flexDirection: 'column', marginTop: 10 }}>
            {movimientos.map((m) => (
              <div key={m.fila} className="fila-producto" style={{ cursor: 'default' }}>
                <span className="nombre"><b>{m.tipo}</b><small>{fecha(m.fecha)} · {m.producto}</small></span>
                <span className="cifras"><b style={{ color: ENTRA.has(m.tipo) ? 'var(--cian-osc)' : 'var(--tinta)' }}>{ENTRA.has(m.tipo) ? '+' : '−'}{eur(m.importe)}</b></span>
              </div>
            ))}
          </div>
        )}
        <p className="mono" style={{ margin: '12px 0 0', fontSize: 11, color: 'var(--gris)' }}>{fuente}</p>
      </section>

      {informe && (
        <section className="tarjeta informe-pdf">
          <span className="icono-informe" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22"><path d="M6 2.8h8.2L19 7.6v13.6H6z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /><path d="M14 3v5h5M9 12.5h7M9 15.5h7M9 18.5h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b style={{ display: 'block', fontSize: 15 }}>{informe.titulo}</b>
            <span style={{ fontSize: 13, color: 'var(--gris)', lineHeight: 1.45 }}>{informe.detalle}</span>
          </div>
          <div className="botones-gestora">
            <a className="boton oscuro" href="/api/informe" download>Descargar PDF</a>
            <a className="boton" href="/api/excel" download>Descargar Excel</a>
            <a className="boton" href="/api/informe?ver=1" target="_blank" rel="noopener">Abrir</a>
          </div>
        </section>
      )}

      {gestora ? (
        <section className="tarjeta gestora">
          <span className="avatar" aria-hidden="true" style={{ cursor: 'default', boxShadow: '0 0 0 3px #fff, 0 0 0 5px var(--acento)' }}>{gestora.split(' ').map((x) => x[0]).join('')}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b style={{ display: 'block', fontSize: 15 }}>{gestora}, tu gestora</b>
            <span style={{ fontSize: 13, color: 'var(--gris)', lineHeight: 1.45 }}>Hedge le lleva lo que quieras decirle o te busca una hora en su agenda. Te contesta aquí, en el chat.</span>
          </div>
          <div className="botones-gestora">
            <button className="boton oscuro" onClick={() => window.dispatchEvent(new CustomEvent('faro:preguntar', { detail: { texto: 'Quiero una cita con mi gestora', plantilla: 'cita' } }))}>Pedir cita</button>
            <button className="boton" onClick={() => escribir('Quiero decirle a mi gestora que ')}>Escribirle</button>
            <EnlaceGmail
              asunto="Consulta sobre mi cartera · Hedge"
              cuerpo={`Hola ${gestora.split(' ')[0]},\n\nQuería comentarte sobre mi cartera:\n\n`}
              etiqueta="Gmail"
            />
          </div>
          {cita && (
            <div className="proxima-cita" data-confirmada={cita.confirmada}>
              <span>
                <b>{cita.confirmada ? 'Tu próxima cita' : 'Has pedido cita'}</b>: {cita.cuando.replace(/^el /, '')}, {cita.modo}.
                {!cita.confirmada && <small> Falta que {gestora.split(' ')[0]} la confirme.</small>}
                {cita.confirmada && cita.modo === 'por videollamada' && !cita.enlace && <small> {gestora.split(' ')[0]} te pasará el enlace.</small>}
              </span>
              {cita.confirmada && (
                <span className="botones-cita">
                  {cita.enlace && <a className="boton oscuro" href={cita.enlace} target="_blank" rel="noopener noreferrer">Entrar en la videollamada</a>}
                  <a className="boton" href={`/api/cita?hilo=${encodeURIComponent(cita.hilo)}`} download>Al calendario</a>
                </span>
              )}
            </div>
          )}
        </section>
      ) : porSuCuenta && (
        <section className="tarjeta gestora">
          <div style={{ flex: 1 }}>
            <b style={{ display: 'block', fontSize: 15 }}>Inviertes por tu cuenta</b>
            <span style={{ fontSize: 13, color: 'var(--gris)', lineHeight: 1.45 }}>Hedge te informa, calcula y simula. Las decisiones y las órdenes son tuyas.</span>
          </div>
        </section>
      )}
    </>
  );
}
