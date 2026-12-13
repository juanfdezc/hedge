import Decimal from 'decimal.js';
import { Mascota } from '@/components/Mascota';
import { datosPanel } from '@/lib/faro';
import { eurPartes, perfil, SERVICIO } from '@/lib/formato';
import { datos } from '@/lib/servidor';
import { usuarios } from '@/lib/sesion';
import { entrar } from '../acciones';

// Los clientes que la entidad deja en su carpeta de entrada aparecen aquí sin reiniciar.
export const dynamic = 'force-dynamic';

type Servicio = keyof typeof SERVICIO;
interface Resumen {
  perfil: string;
  valorTotal?: string;
  carteras: { id: string; nombre: string; servicio: Servicio; valor: string; porClase?: Record<string, string> }[];
}

const COLOR_SERVICIO: Record<Servicio, string> = { asesorada: 'var(--acento)', no_asesorada: 'var(--cian)', discrecional: 'var(--tinta)' };
const COLOR_CLASE: Record<string, string> = { renta_variable: 'var(--acento)', renta_fija: '#0a8fbe', liquidez: '#b4b2c6', oro: '#d9a441', alternativos: '#cf7571' };
const QUE_HACE: Record<Servicio, string> = {
  asesorada: 'Hedge informa, simula y lleva propuestas al gestor',
  no_asesorada: 'Hedge informa y calcula; no aconseja',
  discrecional: 'Decide el gestor; Hedge lo explica',
};

/** Una pregunta para probar a cada cliente: lo que mejor enseña su tipo de servicio. */
function pruebaPara(s: Set<Servicio>, porSuCuenta: boolean): string {
  if (porSuCuenta) return '¿Cómo me afecta que suba el petróleo?';
  if (s.size > 1) return '¿Puedo meter dinero en la discrecional?';
  if (s.has('asesorada')) return '¿Qué dice el comité de mis fondos?';
  if (s.has('no_asesorada')) return '¿Qué me recomiendas vender?';
  return '¿Por qué mi gestor ha comprado esto?';
}

/** Barra de la cartera: por clase de activo si hay detalle; si no (informe del banco), por cartera y servicio. */
function Barra({ r }: { r: Resumen }) {
  const k = r.carteras.length === 1 ? r.carteras[0]! : null;
  const trozos = k?.porClase
    ? Object.entries(k.porClase).filter(([, v]) => Number(v) > 0).map(([cl, v]) => ({ ancho: Number(v), color: COLOR_CLASE[cl] ?? 'var(--gris-claro)', titulo: `${cl.replace('_', ' ')}: ${v.replace('.', ',')} %` }))
    : r.carteras.map((c) => ({ ancho: Number(c.valor), color: COLOR_SERVICIO[c.servicio], titulo: `${c.nombre} (${SERVICIO[c.servicio].toLowerCase()})` }));
  const total = trozos.reduce((t, x) => t + x.ancho, 0) || 1;
  return (
    <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2, background: 'var(--suave)' }} aria-hidden="true">
      {trozos.map((x) => <span key={x.titulo} title={x.titulo} style={{ width: `${(x.ancho / total) * 100}%`, background: x.color }} />)}
    </div>
  );
}

function Paso({ n, titulo, texto }: { n: string; titulo: string; texto: string }) {
  return (
    <div style={{ flex: '1 1 200px', display: 'flex', gap: 12, alignItems: 'flex-start' }}>
      <span className="mono" style={{ flex: 'none', width: 28, height: 28, borderRadius: 14, display: 'grid', placeItems: 'center', fontSize: 12, background: 'rgba(255,255,255,.12)', color: '#fff' }}>{n}</span>
      <span>
        <b style={{ fontWeight: 600, fontSize: 15 }}>{titulo}</b>
        <br />
        <span style={{ fontSize: 13, color: '#C9C8DD', lineHeight: 1.5 }}>{texto}</span>
      </span>
    </div>
  );
}

export default async function Entrar() {
  const d = await datos(); // sincroniza las fuentes de la entidad antes de listar
  const todos = Object.entries(usuarios());
  const clientes = await Promise.all(
    todos.filter(([, u]) => u.rol === 'cliente').map(async ([alias, u]) => ({ alias, u, r: await datosPanel<Resumen>(alias, 'resumen_cartera') })),
  );
  const gestores = todos.filter(([, u]) => u.rol === 'gestor');
  const valorDe = (r: Resumen | null) => (r ? (r.valorTotal ?? r.carteras[0]?.valor ?? '0') : '0');
  // Lo que lleva la gestora: quien invierte por su cuenta no es cliente suyo.
  const patrimonio = clientes.filter((c) => c.u.gestor).reduce((t, c) => t.add(valorDe(c.r)), new Decimal(0)).toFixed(2);
  const sinLeer = (await d.hilos()).filter((h) => h.estado === 'nuevo').length;

  return (
    <main className="pagina" style={{ maxWidth: 1180, margin: '0 auto', paddingTop: 56, display: 'flex', flexDirection: 'column', gap: 28 }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 24 }}>
        <div style={{ flex: '1 1 520px', display: 'flex', alignItems: 'center', gap: 18 }}>
          <Mascota />
          <div>
            <div className="mono" style={{ fontSize: 12, color: 'var(--gris)', letterSpacing: '.04em' }}>HEDGE · SALA DE DEMO</div>
            <h1 style={{ margin: '4px 0 0', fontSize: 52, fontWeight: 600, letterSpacing: '-0.045em', lineHeight: 1 }}>
              Habla con <em className="gr">tu cartera</em>
            </h1>
          </div>
        </div>
        <p style={{ flex: '1 1 360px', margin: 0, fontSize: 15, color: 'var(--gris)', lineHeight: 1.55 }}>
          Esta página solo existe en la demo, para entrar como cada persona. Un cliente de verdad no la ve:
          abre Hedge desde la app de su banco, ya identificado, y solo ve sus carteras.
        </p>
      </header>

      <section aria-label="Cómo llega Hedge al cliente" style={{ display: 'flex', flexWrap: 'wrap', gap: 20, padding: '22px 26px', borderRadius: 28, background: 'var(--tinta)', color: '#fff' }}>
        <Paso n="1" titulo="El banco le pasa los datos" texto="Extractos, fichas e informes del comité llegan solos a Hedge: carpeta, API o conector MCP." />
        <Paso n="2" titulo="El cliente entra desde su app" texto="Su banco ya sabe quién es. Hedge habla con él con cifras del motor, cada una con su fuente." />
        <Paso n="3" titulo="El gestor manda" texto="Decide qué puede hacer Hedge, recibe las propuestas y las hace él en el banco." />
      </section>

      <section aria-labelledby="clientes" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 id="clientes" style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>Entra como un cliente</h2>
        <form action={entrar} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 16 }}>
          {clientes.map(({ alias, u, r }) => {
            const servicios = new Set((r?.carteras ?? []).map((k) => k.servicio));
            const v = eurPartes(valorDe(r));
            return (
              <button key={alias} name="usuario" value={alias} className="tarjeta" style={{ border: 0, textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 14, padding: '22px 24px', borderRadius: 28 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span className="avatar">{u.iniciales}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ fontSize: 17, fontWeight: 600 }}>{u.nombre}</b>
                    <br />
                    <span style={{ fontSize: 12, color: 'var(--gris)' }}>{r ? `Perfil ${perfil(r.perfil).toLowerCase()}` : 'Sin datos'} · {u.detalle.split(' · ').at(-1)}</span>
                  </span>
                </span>
                {r && (
                  <span className="cifra-grande" style={{ fontSize: 34 }}>
                    {v.entero}<span className="cent">{v.resto}</span>
                  </span>
                )}
                {r && <Barra r={r} />}
                <span style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {[...servicios].map((s) => (
                    <span key={s} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                      <span className="punto" style={{ background: COLOR_SERVICIO[s] }} />
                      <b style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{SERVICIO[s]}</b>
                      <span style={{ color: 'var(--gris)' }}>{u.gestor ? QUE_HACE[s] : 'Sin gestor: Hedge informa y calcula; la decisión es suya'}</span>
                    </span>
                  ))}
                </span>
                <span style={{ marginTop: 'auto', fontSize: 13, padding: '10px 14px', borderRadius: 16, background: 'var(--suave)', color: 'var(--tinta)' }}>
                  <span className="mono" style={{ fontSize: 10, color: 'var(--acento-osc)' }}>PRUEBA A PREGUNTARLE</span>
                  <br />«{pruebaPara(servicios, !u.gestor)}»
                </span>
              </button>
            );
          })}
        </form>
      </section>

      <section aria-labelledby="gestion" style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 48 }}>
        <h2 id="gestion" style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>O entra como su gestora</h2>
        <form action={entrar}>
          {gestores.map(([alias, u]) => {
            const p = eurPartes(patrimonio);
            return (
              <button key={alias} name="usuario" value={alias} style={{ width: '100%', border: 0, cursor: 'pointer', textAlign: 'left', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '16px 32px', padding: '24px 28px', borderRadius: 28, background: 'var(--degradado)', color: '#fff', boxShadow: 'var(--sombra)' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 12, flex: '1 1 240px' }}>
                  <span className="avatar" style={{ background: 'rgba(255,255,255,.18)' }}>{u.iniciales}</span>
                  <span>
                    <b style={{ fontSize: 18, fontWeight: 600 }}>{u.nombre}</b>
                    <br />
                    <span style={{ fontSize: 13, opacity: 0.85 }}>Consola: alertas, mensajes de sus clientes y «Hedge, bajo control»</span>
                  </span>
                </span>
                <span><span className="mono" style={{ fontSize: 11, opacity: 0.8 }}>CLIENTES</span><br /><b style={{ fontSize: 26, fontWeight: 600 }}>{clientes.length}</b></span>
                <span><span className="mono" style={{ fontSize: 11, opacity: 0.8 }}>PATRIMONIO</span><br /><b style={{ fontSize: 26, fontWeight: 600 }}>{p.entero}<span style={{ opacity: 0.7 }}>{p.resto}</span></b></span>
                <span><span className="mono" style={{ fontSize: 11, opacity: 0.8 }}>MENSAJES SIN LEER</span><br /><b style={{ fontSize: 26, fontWeight: 600 }}>{sinLeer}</b></span>
              </button>
            );
          })}
        </form>
      </section>
    </main>
  );
}
