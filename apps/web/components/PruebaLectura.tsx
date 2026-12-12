'use client';

import { useState, useTransition } from 'react';
import { type PruebaLectura as Resultado, probarLectura } from '@/app/fuentes/acciones';

export interface UltimoInforme {
  cuando: string;
  clientes: number;
  validos: number;
  exactos: number;
  silenciosos: number;
  bancos: number;
  rotos: number;
  detectados: number;
  barreras: { total: number; aguantan: number };
}

const fecha = (iso: string) => new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/**
 * ¿Se puede fiar la gestora de lo que lee Faro? Esta tarjeta lo enseña: el último informe de los evals y una prueba en vivo
 * con clientes y bancos que nadie ha visto, comparados al céntimo con la verdad.
 */
export function PruebaLectura({ ultimo }: { ultimo: UltimoInforme | null }) {
  const [r, setR] = useState<Resultado | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, empezar] = useTransition();
  const probar = () =>
    empezar(async () => {
      setError(null);
      try {
        setR(await probarLectura());
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <section className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '24px 30px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 16 }}>
        <div style={{ flex: '1 1 420px' }}>
          <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.01em' }}>¿Lee bien un extracto que no ha visto nunca?</h2>
          <p style={{ marginTop: 6, fontSize: 14, color: 'var(--gris)', lineHeight: 1.55, maxWidth: 680 }}>
            Hedge se inventa clientes con su historia completa (compras, ventas, traspasos, aportaciones) y escribe sus extractos como los exportarían
            bancos distintos, algunos inventados en el momento: otras columnas, otro orden, fechas y decimales a la inglesa, con o sin ISIN.
            Como sabe la verdad, compara al céntimo lo que lee. Y le mete ficheros rotos a propósito para ver si los para.
          </p>
          {ultimo && (
            <p style={{ marginTop: 10, fontSize: 14 }}>
              Última prueba completa ({fecha(ultimo.cuando)}): <b>{ultimo.exactos} de {ultimo.validos}</b> extractos de {ultimo.bancos} bancos leídos al céntimo,{' '}
              <b>{ultimo.silenciosos === 0 ? 'ninguno' : ultimo.silenciosos}</b> leído mal sin avisar y <b>{ultimo.detectados} de {ultimo.rotos}</b> ficheros rotos detectados.
            </p>
          )}
        </div>
        <button type="button" className="boton primario" onClick={probar} disabled={cargando} style={{ flex: 'none' }}>
          {cargando ? 'Probando…' : r ? 'Probar con otros clientes' : 'Probar ahora con clientes nuevos'}
        </button>
      </div>

      {error && <p style={{ fontSize: 14, color: 'var(--rojo)' }}>{error}</p>}

      {r && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, borderTop: '1px solid var(--linea)', paddingTop: 14 }}>
          <p style={{ fontSize: 15 }}>
            {r.clientes} clientes nuevos, {r.validos} extractos de {r.bancos} bancos: <b style={{ color: r.exactos === r.validos ? 'var(--cian-osc)' : 'var(--rojo)' }}>{r.exactos} iguales al céntimo</b>
            {r.silenciosos > 0 && <b style={{ color: 'var(--rojo)' }}> · {r.silenciosos} leídos mal sin avisar</b>}. Ficheros rotos: <b style={{ color: r.detectados === r.rotos ? 'var(--cian-osc)' : 'var(--rojo)' }}>{r.detectados} de {r.rotos} detectados</b>.
            <span className="mono" style={{ fontSize: 11, color: 'var(--gris)' }}> · semilla {r.semilla} · {(r.ms / 1000).toFixed(1)} s</span>
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 8 }}>
            {r.ejemplos.map((e) => (
              <div key={e.banco} style={{ fontSize: 13, padding: '8px 12px', borderRadius: 12, background: 'var(--fondo)', lineHeight: 1.45 }}>
                <span style={{ color: e.ok ? 'var(--cian-osc)' : 'var(--rojo)', fontWeight: 600 }}>{e.ok ? '✓ igual al céntimo' : `✗ ${e.veredicto}`}</span>
                <span style={{ color: 'var(--gris)' }}> · {e.cliente}, {e.movimientos} movimientos</span>
                <div>{e.banco}</div>
              </div>
            ))}
          </div>
          <details>
            <summary style={{ cursor: 'pointer', fontSize: 13, color: 'var(--gris)' }}>Qué ha dicho Hedge de cada fichero roto</summary>
            <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
              {r.casosRotos.map((c) => (
                <li key={c.que}>
                  <b style={{ color: c.ok ? 'var(--cian-osc)' : 'var(--rojo)' }}>{c.ok ? '✓' : '✗'} {c.que}.</b> <span style={{ color: 'var(--gris)' }}>{c.detalle}</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </section>
  );
}
