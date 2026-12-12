import { datosPanel } from '@/lib/faro';
import { CLASE, eur, eurPartes, fecha, pct, perfil as perfilTexto, SERVICIO } from '@/lib/formato';
import type { Comparacion, Posicion, Resumen } from '@/lib/tipos';

function Euros({ v, tam, signo = false }: { v: string; tam: number; signo?: boolean }) {
  const p = eurPartes(v, signo);
  return (
    <span className="cifra-grande" style={{ fontSize: tam }}>
      {p.entero}
      <span className="cent">{p.resto}</span>
    </span>
  );
}

const SIGLAS: Record<string, string> = { renta_variable: 'RV', renta_fija: 'RF', liquidez: 'LQ', alternativos: 'AL', oro: 'AU' };

/**
 * Panel izquierdo del cliente: saldo, perfil frente al modelo y posiciones. Cada cifra sale de las mismas
 * herramientas que usa Faro (el motor), no de la página: si el motor cambia, el panel cambia con él.
 */
const VISION: Record<string, { texto: string; fondo: string; color: string }> = {
  sobreponderar: { texto: 'Comité: sobreponderar', fondo: 'var(--cian-claro)', color: 'var(--cian-osc)' },
  neutral: { texto: 'Comité: neutral', fondo: 'var(--fondo)', color: 'var(--gris)' },
  infraponderar: { texto: 'Comité: infraponderar', fondo: 'var(--naranja-claro)', color: '#7A2E0A' },
};

/** La visión del comité sobre la línea de la matriz en la que, por su nombre, cae el producto (supuesto), con su página. */
function Vision({ v }: { v: { linea: string | null; vision?: string; antes?: string; pagina?: number } }) {
  const e = VISION[v.vision ?? 'neutral']!;
  const cambio = v.antes && v.antes !== v.vision ? ` (antes ${v.antes})` : '';
  return (
    <span title={`${v.linea}: así lo encuadra Faro por el nombre del producto (supuesto). Comité de inversiones, p. ${v.pagina}.`}
      className="mono" style={{ display: 'inline-block', marginTop: 4, fontSize: 11, padding: '2px 8px', borderRadius: 8, background: e.fondo, color: e.color, fontWeight: 400 }}>
      {e.texto}{cambio} · p. {v.pagina}
    </span>
  );
}

export async function Panel({ cliente }: { cliente: string }) {
  const resumen = await datosPanel<Resumen>(cliente, 'resumen_cartera');
  if (!resumen) return <section className="tarjeta">No hay datos de este cliente.</section>;
  const varias = resumen.carteras.length > 1;
  const principal = resumen.carteras[0]!;
  const comparacion = varias ? null : await datosPanel<Comparacion>(cliente, 'comparar_con_modelo');
  const posiciones = varias ? null : await datosPanel<{ posiciones: Posicion[] }>(cliente, 'posiciones');
  // Lo que dice el comité de cada producto (solo asesoradas y discrecionales: la herramienta no cruza las no asesoradas).
  const comite = varias ? null : await datosPanel<{ tusProductos: { productos: { producto: string; linea: string | null; vision?: string; antes?: string; pagina?: number }[] }[] }>(cliente, 'vision_comite');
  const vision = new Map((comite?.tusProductos[0]?.productos ?? []).filter((p) => p.linea).map((p) => [p.producto, p]));
  const perfil = `${perfilTexto(resumen.perfil).toUpperCase()}${resumen.perfilEscala ? ` · ${resumen.perfilEscala}` : ''}`;

  return (
    <aside style={{ flex: '1 1 340px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="tarjeta" style={{ borderRadius: 32, padding: '32px 28px 24px', textAlign: 'center' }}>
        <div style={{ fontSize: 15, color: 'var(--gris)' }}>{varias ? 'Tus carteras' : 'Tu cartera'}</div>
        <div style={{ marginTop: 6 }}>
          <Euros v={varias ? resumen.valorTotal! : principal.valor} tam={50} />
        </div>
        {principal.resultado && !varias && (
          <div style={{ display: 'inline-flex', marginTop: 12, padding: '6px 12px', borderRadius: 14, background: 'var(--cian-claro)', color: 'var(--cian-osc)', fontSize: 13, fontWeight: 600 }}>
            {eur(principal.resultado, true)} sobre lo aportado
          </div>
        )}
        {!varias && principal.efectivo && principal.invertido && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginTop: 22, textAlign: 'left' }}>
            <div style={{ background: 'var(--suave)', borderRadius: 22, padding: 16 }}>
              <div style={{ fontSize: 13, color: 'var(--gris)' }}>Liquidez</div>
              <div style={{ marginTop: 4 }}><Euros v={principal.efectivo} tam={22} /></div>
            </div>
            <div style={{ background: 'var(--tinta)', color: '#fff', borderRadius: 22, padding: 16 }}>
              <div style={{ fontSize: 13, color: '#B9B7D6' }}>Invertido</div>
              <div style={{ marginTop: 4 }}><Euros v={principal.invertido} tam={22} /></div>
            </div>
          </div>
        )}
        {varias && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 20, textAlign: 'left' }}>
            {resumen.carteras.map((k) => (
              <div key={k.id} style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'var(--suave)', borderRadius: 18, padding: '12px 14px' }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14 }}>
                  <b style={{ fontWeight: 600 }}>{k.nombre}</b>
                  <br />
                  <span style={{ fontSize: 12, color: 'var(--gris)' }}>{SERVICIO[k.servicio]}{k.rentabilidadAnioPct ? ` · ${pct(k.rentabilidadAnioPct)} en el año` : ''}</span>
                </span>
                <b style={{ fontSize: 15, fontWeight: 600 }}>{eur(k.valor)}</b>
              </div>
            ))}
          </div>
        )}
        <p className="mono" style={{ marginTop: 14, fontSize: 11, color: 'var(--gris)' }}>
          {principal.fuente} · datos a {fecha(principal.fechaDatos)}
        </p>
      </section>

      {comparacion && (
        <section className="tarjeta">
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Tú frente a tu perfil</h2>
            <span className="mono etiqueta">{perfil}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 18 }}>
            {comparacion.clases.filter((c) => Number(c.cartera) > 0 || Number(c.modelo) > 0).map((c) => (
              <div key={c.clase}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                  <span>{CLASE[c.clase as keyof typeof CLASE] ?? c.clase}</span>
                  <span><b>{pct(c.cartera)}</b> <span style={{ color: 'var(--gris)' }}>· modelo {pct(c.modelo)}</span></span>
                </div>
                <div className="barra">
                  <div style={{ width: `${Math.min(100, Number(c.cartera))}%` }} />
                  <span style={{ left: `${Math.min(99, Number(c.modelo))}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 16, marginTop: 16, fontSize: 12, color: 'var(--gris)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 14, height: 8, borderRadius: 4, background: 'var(--violeta)', display: 'inline-block' }} />Tú</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 4, height: 12, borderRadius: 2, background: 'var(--cian)', display: 'inline-block' }} />Cartera modelo del comité del {fecha(comparacion.comite)}</span>
          </div>
        </section>
      )}

      {posiciones && posiciones.posiciones.length > 0 && (
        <section className="tarjeta" style={{ padding: '22px 24px' }}>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Posiciones</h2>
          <p style={{ margin: '2px 0 6px', fontSize: 12, color: 'var(--gris)' }}>Valor hoy · lo que ganas o pierdes y su rentabilidad sobre lo que invertiste</p>
          {[...posiciones.posiciones].sort((a, b) => Number(b.valor) - Number(a.valor)).map((p) => {
            const rv = p.clase === 'renta_variable';
            return (
              <div key={p.isin} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0' }}>
                <span style={{ width: 40, height: 40, borderRadius: 14, background: rv ? 'var(--violeta-claro)' : 'var(--cian-claro)', color: rv ? 'var(--violeta)' : 'var(--cian-osc)', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 12, flex: 'none' }}>
                  {SIGLAS[p.clase] ?? '··'}
                </span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 500 }}>
                  {p.nombre}
                  <br />
                  <span style={{ fontSize: 12, color: 'var(--gris)', fontWeight: 400 }}>{p.tipo === 'etf' ? 'ETF' : 'Fondo'} · {CLASE[p.clase as keyof typeof CLASE] ?? p.clase} · {pct(p.peso)}</span>
                  {vision.get(p.nombre) && <Vision v={vision.get(p.nombre)!} />}
                </span>
                <span style={{ textAlign: 'right', fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap' }}>
                  {eur(p.valor)}
                  <br />
                  <span title="Plusvalía latente y rentabilidad sobre lo invertido (coste FIFO)" style={{ fontSize: 12, fontWeight: 500, color: p.latente.startsWith('-') ? 'var(--naranja)' : 'var(--cian-osc)' }}>
                    {eur(p.latente, true)}{p.rentabilidad != null && <> · {p.rentabilidad.startsWith('-') ? '' : '+'}{pct(p.rentabilidad)}</>}
                  </span>
                </span>
              </div>
            );
          })}
        </section>
      )}
    </aside>
  );
}
