import { hayVolver } from '@/lib/oauth';
import Decimal from 'decimal.js';
import { Mascota } from '@/components/Mascota';
import { datosEntidad, datosPanel } from '@/lib/faro';
import { eurPartes, perfil, SERVICIO } from '@/lib/formato';
import { datos, enLaSalaDeEjemplos, plataforma } from '@/lib/servidor';
import { directorio, leerVisita, type Usuario } from '@/lib/sesion';
import { empezarDeCero, entrar } from '../acciones';
import { FlechaEntrar } from '@/components/FlechaEntrar';
import Link from 'next/link';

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
  // Sin discrecional y con dos servicios: tiene una cartera en otra entidad (decisión 77).
  if (s.size > 1 && !s.has('discrecional')) return '¿Cuánto tengo entre todas mis entidades?';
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

const valorDe = (r: Resumen | null) => (r ? (r.valorTotal ?? r.carteras[0]?.valor ?? '0') : '0');

/** La tarjeta de un cliente: quién es, cuánto tiene, qué servicio lleva cada cartera y una pregunta para probarlo. */
function TarjetaCliente({ alias, u, r }: { alias: string; u: Usuario; r: Resumen | null }) {
  const servicios = new Set((r?.carteras ?? []).map((k) => k.servicio));
  const v = eurPartes(valorDe(r));
  return (
    <button name="usuario" value={alias} className="tarjeta tarjeta-entrar" aria-label={`Entrar como ${u.nombre}`}>
      <span className="quien">
        <span className="avatar" aria-hidden="true">{u.iniciales}</span>
        <span className="nombre">
          <b>{u.nombre}</b>
          <small>{r ? `Perfil ${perfil(r.perfil).toLowerCase()}` : 'Sin datos'} · {u.detalle.split(' · ').at(-1)}</small>
        </span>
        <FlechaEntrar alias={alias} />
      </span>
      {r && (
        <span className="cifra-grande" style={{ fontSize: 34 }}>
          {v.entero}<span className="cent">{v.resto}</span>
        </span>
      )}
      {r && <Barra r={r} />}
      <span className="servicios">
        {[...servicios].map((s) => (
          <span key={s} className="servicio">
            <span className="punto" style={{ background: COLOR_SERVICIO[s] }} />
            <b>{SERVICIO[s]}</b>
            <span>{u.gestor ? QUE_HACE[s] : 'Sin gestor: Hedge informa y calcula; la decisión es suya'}</span>
          </span>
        ))}
      </span>
      <span className="prueba">
        <span className="mono">PRUEBA A PREGUNTARLE</span>
        «{pruebaPara(servicios, !u.gestor)}»
      </span>
    </button>
  );
}

const Si = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const No = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>;

const HORA = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

/** Con espacios por visitante: el suyo, hasta cuándo vale y cómo empezar de cero. Sin espacio aún, qué pasará al entrar. */
function TuEspacio({ hasta, aviso }: { hasta: string | null; aviso?: string | undefined }) {
  return (
    <section className="tu-espacio" aria-label="Tu espacio de prueba" data-tiene={hasta ? 'si' : 'no'}>
      <span className="mono">SOLO PARA TI</span>
      {hasta ? (
        <p>
          Estos clientes son una copia solo tuya: lo que hagas (preguntas, mensajes a la gestora, citas) no lo ve ningún otro
          visitante. Puedes entrar como el cliente y después como su gestora para ver los dos lados. Se borra sola el{' '}
          <b>{HORA.format(new Date(hasta))}</b>.
        </p>
      ) : (
        <p>
          Al entrar como uno de ellos, Hedge te prepara una copia de estos clientes solo para ti: puedes preguntar, escribir a la
          gestora o pedir cita sin que lo vea ningún otro visitante. Se borra sola a los dos días.
        </p>
      )}
      {hasta && (
        <form action={empezarDeCero}>
          <button className="boton-cabeza">Empezar de cero</button>
        </form>
      )}
      {aviso && <p className="aviso-espacio" role="alert">{aviso}</p>}
    </section>
  );
}

export default async function Entrar({ searchParams }: { searchParams: Promise<{ aviso?: string }> }) {
  // Esta sala mira el espacio de los ejemplos, aunque haya una sesión abierta en el de tus datos (decisión 93).
  enLaSalaDeEjemplos();
  const { aviso } = await searchParams;
  const porVisitante = (await plataforma()).espacios === 'por_visitante';
  const visita = porVisitante ? await leerVisita('ejemplo') : null;
  const dir = await directorio();
  const d = await datos(); // sincroniza las fuentes de la entidad antes de listar
  const todos = dir.todas();
  const clientes = await Promise.all(
    todos.filter(([, u]) => u.rol === 'cliente').map(async ([alias, u]) => ({ alias, u, r: await datosPanel<Resumen>(alias, 'resumen_cartera') })),
  );
  const gestores = todos.filter(([, u]) => u.rol === 'gestor');
  const cumplimiento = todos.filter(([, u]) => u.rol === 'cumplimiento');
  // Dos tipos de cliente (decisión 35): con gestora, en banca privada; y por su cuenta, sin gestor ni visión de la casa.
  const privados = clientes.filter((c) => c.u.gestor);
  const retail = clientes.filter((c) => !c.u.gestor);
  // La gestora ve de cada cliente lo que está en su entidad: lo que tenga en otra no cuenta en su patrimonio (decisión 77).
  const enLaEntidad = await Promise.all(privados.map((c) => datosEntidad<Resumen>(c.alias, 'resumen_cartera')));
  const patrimonio = enLaEntidad.reduce((t, r) => t.add(valorDe(r)), new Decimal(0)).toFixed(2);
  const sinLeer = (await d.hilos()).filter((h) => h.estado === 'nuevo').length;

  return (
    <main className="pagina pagina-entrar">
      <header className="cabeza-entrar">
        <div className="titulo-entrar">
          <Mascota />
          <div>
            <div className="mono sobre">HEDGE · UN EJEMPLO</div>
            <h1>Elige <em className="gr">quién eres</em></h1>
          </div>
        </div>
        <p>
          Clientes inventados para ver Hedge sin subir nada. Esta página solo existe en la demo: en un banco de verdad
          cada uno abre Hedge desde su app, ya identificado, y solo ve lo suyo.
        </p>
      </header>

      {porVisitante && (
        <Link href="/empezar" className="a-tus-datos">
          <b>¿Prefieres probarlo con tus datos?</b>
          <span>Sube el extracto de tu banco o el informe de tu cartera y míralo en tu propio espacio, vacío.</span>
          <span className="flecha" aria-hidden="true">→</span>
        </Link>
      )}

      {(await hayVolver()) && <p className="aviso-espacio" role="status">Un asistente te pide permiso para entrar en Hedge: elige con quién entras y después decides.</p>}
      {porVisitante && <TuEspacio hasta={visita?.hasta ?? null} aviso={aviso?.slice(0, 200)} />}

      <section aria-label="Cómo llega Hedge al cliente" className="pasos-entrar">
        <Paso n="1" titulo="El banco le pasa los datos" texto="Extractos, fichas e informes del comité llegan solos a Hedge: carpeta, API o conector MCP." />
        <Paso n="2" titulo="Cada uno entra desde su app" texto="La entidad ya sabe quién es. Hedge le habla con cifras del motor, cada una con su fuente." />
        <Paso n="3" titulo="El tipo de servicio manda" texto="Decide qué puede hacer Hedge con cada cartera. Nunca ejecuta: lo que se hace, lo hace el banco." />
      </section>

      {/* Banca privada: los clientes con gestora y, debajo, su gestora. */}
      <section aria-labelledby="privada" className="bloque-entrar" data-tipo="privada">
        <div className="cabeza-bloque">
          <span className="chip-bloque mono">BANCA PRIVADA</span>
          <h2 id="privada">Clientes con gestora</h2>
          <p>
            Tienen a su gestora, el calendario y la visión del comité del banco. Cada cartera lleva su tipo de servicio,
            y eso decide qué hace Hedge con ella:
          </p>
          <ul className="leyenda-servicios">
            <li><i style={{ background: COLOR_SERVICIO.asesorada }} /><b>Asesorada</b> propone, y la gestora decide</li>
            <li><i style={{ background: COLOR_SERVICIO.no_asesorada }} /><b>No asesorada</b> informa y calcula</li>
            <li><i style={{ background: COLOR_SERVICIO.discrecional }} /><b>Discrecional</b> explica lo que decide la gestora</li>
          </ul>
        </div>
        {/* Un formulario por tarjeta (no uno para todas): el de subir un ejemplo no puede ir dentro de otro. */}
        <div className="rejilla-entrar">
          {privados.map((c) => (
            <form key={c.alias} action={entrar} className="forma-tarjeta">
              <TarjetaCliente {...c} />
            </form>
          ))}
          {/* Quien prueba Hedge con sus datos lo hace en su espacio (/empezar); sin espacios por visitante, por la carpeta. */}
          {porVisitante ? (
            <Link href="/empezar" className="tarjeta-nueva">
              <span className="mas" aria-hidden="true">+</span>
              <b>¿Un cliente tuyo?</b>
              <span>Sube su extracto (Excel o CSV de cualquier banco) o el informe de su banco en PDF, en tu propio espacio.</span>
            </Link>
          ) : <div className="tarjeta-nueva">
            <span className="mas" aria-hidden="true">+</span>
            <b>¿Un cliente nuevo?</b>
            <span>Deja su extracto (Excel, CSV o PDF de cualquier banco) y su ficha en <code className="mono">datos/entrada/</code> y aparece aquí solo, sin reiniciar.</span>
            <small>Cómo se hace: <code className="mono">datos/entrada/LEEME.md</code>. Lo que ha entrado se ve en Fuentes, desde la consola.</small>
          </div>}
        </div>

        <div className="sub-bloque">
          <div className="cabeza-sub">
            <h3>Su gestora</h3>
            <p>Lleva a estos {privados.length} clientes. Ve quién la necesita, contesta sus mensajes y decide qué puede hacer Hedge con cada uno.</p>
          </div>
          <form action={entrar}>
            {gestores.map(([alias, u]) => {
              const p = eurPartes(patrimonio);
              return (
                <button key={alias} name="usuario" value={alias} className="tarjeta-gestora-entrar" aria-label={`Entrar como ${u.nombre}, gestora`}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 12, flex: '1 1 240px' }}>
                    <span className="avatar" aria-hidden="true" style={{ background: 'rgba(255,255,255,.18)', boxShadow: '0 0 0 2px rgba(255,255,255,.6)' }}>{u.iniciales}</span>
                    <span>
                      <b style={{ fontSize: 18, fontWeight: 600 }}>{u.nombre}</b>
                      <br />
                      <span style={{ fontSize: 13, opacity: 0.85 }}>Su consola: su semana, los mensajes de sus clientes y «Hedge, bajo control»</span>
                    </span>
                  </span>
                  <span><span className="mono" style={{ fontSize: 11, opacity: 0.8 }}>CLIENTES</span><br /><b style={{ fontSize: 26, fontWeight: 600 }}>{privados.length}</b></span>
                  <span><span className="mono" style={{ fontSize: 11, opacity: 0.8 }}>PATRIMONIO</span><br /><b style={{ fontSize: 26, fontWeight: 600 }}>{p.entero}<span style={{ opacity: 0.7 }}>{p.resto}</span></b></span>
                  <span><span className="mono" style={{ fontSize: 11, opacity: 0.8 }}>MENSAJES SIN LEER</span><br /><b style={{ fontSize: 26, fontWeight: 600 }}>{sinLeer}</b></span>
                  <FlechaEntrar alias={alias} />
                </button>
              );
            })}
          </form>
        </div>
      </section>

      {/* Retail: quien invierte por su cuenta desde un neobanco. Sin gestor ni visión de la casa. */}
      {retail.length > 0 && (
        <section aria-labelledby="retail" className="bloque-entrar" data-tipo="retail">
          <div className="cabeza-bloque">
            <span className="chip-bloque mono">RETAIL · POR SU CUENTA</span>
            <h2 id="retail">Cliente sin gestor</h2>
            <p>
              Invierte por su cuenta desde la app de su neobanco. Hedge le informa y calcula con sus datos;
              no hay gestor ni opinión de la casa, y la decisión siempre es suya.
            </p>
          </div>
          <div className="rejilla-retail">
            <form action={entrar} className="rejilla-entrar">
              {retail.map((c) => <TarjetaCliente key={c.alias} {...c} />)}
            </form>
            <div className="que-cambia">
              <b>Qué cambia para él</b>
              <ul>
                <li data-si><Si />Su cartera, con cada cifra y su fuente</li>
                <li data-si><Si />Simulaciones, impuestos y la Renta</li>
                <li data-si><Si />Fichas y costes de sus productos</li>
                <li data-si><Si />Sus objetivos, vigilados con su extracto</li>
              </ul>
              <ul>
                <li><No />Gestor, mensajes y citas</li>
                <li><No />Propuestas de cambio</li>
                <li><No />Calendario y comité del banco</li>
                <li><No />Escenarios de la casa</li>
              </ul>
              <small>No es un texto de la demo: esas herramientas no existen para él (lo aplica el guardián, no el prompt).</small>
            </div>
          </div>
        </section>
      )}

      {/* La entidad: quien revisa lo que Hedge ha dicho. No habla con nadie ni ve carteras: solo el registro (decisión 75). */}
      <section aria-labelledby="entidad" className="bloque-entrar" data-tipo="entidad">
        <div className="cabeza-bloque">
          <span className="chip-bloque mono">LA ENTIDAD · CUMPLIMIENTO NORMATIVO</span>
          <h2 id="entidad">Quien revisa a Hedge</h2>
          <p>
            No pregunta ni cambia nada. Ve cada respuesta que Hedge ha dado, qué paró el guardián y qué devolvió el auditor,
            y repite la cuenta con su recibo. Lo que mira también queda apuntado.
          </p>
        </div>
        <form action={entrar}>
          {cumplimiento.map(([alias, u]) => (
            <button key={alias} name="usuario" value={alias} className="tarjeta-cumplimiento-entrar" aria-label={`Entrar como ${u.nombre}, cumplimiento normativo`}>
              <span className="avatar" aria-hidden="true">{u.iniciales}</span>
              <span className="quien">
                <b>{u.nombre}</b>
                <span>Su registro: cada respuesta con su recibo, lo bloqueado y por qué, y la exportación para una inspección</span>
              </span>
              <ul>
                <li><Si />Repetir la cuenta de cualquier respuesta</li>
                <li><Si />Exportar el registro (MiFID II)</li>
                <li><No />Preguntar a Hedge o tocar una cartera</li>
              </ul>
              <FlechaEntrar alias={alias} />
            </button>
          ))}
        </form>
      </section>
    </main>
  );
}
