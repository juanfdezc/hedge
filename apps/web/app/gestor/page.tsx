import Decimal from 'decimal.js';
import type { Cifra, Evidencia, Hilo } from 'faro/herramientas';
import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { Chat } from '@/components/Chat';
import { sugerenciasGestora } from 'faro/agente';
import { Mascota } from '@/components/Mascota';
import { ParaRevisar, type Tarjeta } from '@/components/ParaRevisar';
import { Pestanas } from '@/components/Pestanas';
import { BotonFuente, type FuenteAbrible } from '@/components/VisorFuente';
import { type DatosEventos, diaCita } from '@/lib/eventos';
import { datosPanel } from '@/lib/faro';
import { eur, eurPartes, fecha, pct, perfil, SERVICIO } from '@/lib/formato';
import Link from 'next/link';
import { controlesPropios, datos, fuentes, novedades, pausaGeneral } from '@/lib/servidor';
import { clientesDe, leerSesion, usuario } from '@/lib/sesion';
import type { Comparacion, Resumen } from '@/lib/tipos';
import { cambiarControl, cambiarPausaGeneral, marcarVisto, responder } from './acciones';

export const dynamic = 'force-dynamic';

/** A partir de cuántos puntos de desvío en renta variable una cartera se marca fuera de perfil. */
const UMBRAL_PP = 10;

const hora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function Interruptor({ cliente, control, activo, titulo, detalle, deshabilitado = false }: { cliente: string; control: string; activo: boolean; titulo: string; detalle: string; deshabilitado?: boolean }) {
  return (
    <form action={cambiarControl} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '14px 0', borderTop: '1px solid var(--linea)', opacity: deshabilitado ? 0.55 : 1 }}>
      <input type="hidden" name="cliente" value={cliente} />
      <input type="hidden" name="control" value={control} />
      <span style={{ flex: 1 }}>
        <span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{titulo}</span>
        <span style={{ display: 'block', fontSize: 13, color: 'var(--gris)' }}>{detalle}</span>
      </span>
      <button className="sw" role="switch" aria-checked={activo} aria-label={`${titulo} · ${usuario(cliente)?.nombre ?? cliente}`} disabled={deshabilitado}><i /></button>
    </form>
  );
}

/** «Faro, bajo control»: qué puede hacer Faro con cada cliente, y el botón para pararlo con todos. Lo aplica el guardián, no el prompt. */
function BajoControl({ clientes, elegido }: { clientes: { alias: string; servicios: Set<string>; pausado: boolean }[]; elegido: string }) {
  const general = pausaGeneral();
  const c = controlesPropios(elegido);
  const cu = usuario(elegido)!;
  const asesorada = clientes.find((x) => x.alias === elegido)?.servicios.has('asesorada') ?? false;
  const apagado = general || !!c.pausado;
  return (
    <section id="bajo-control" className="tarjeta" style={{ borderRadius: 32, padding: '26px 28px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <Mascota estado={general ? 'dormido' : 'quieto'} />
        <div>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Faro, bajo control</h2>
          <p style={{ fontSize: 14, color: 'var(--gris)' }}>Decide qué puede hacer. Páralo con un toque. Vale al momento en el chat y en el MCP.</p>
        </div>
      </div>
      <nav aria-label="Cliente" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {clientes.map((x) => {
          const u = usuario(x.alias)!;
          const sel = x.alias === elegido;
          return (
            <Link key={x.alias} href={`/gestor?control=${x.alias}#bajo-control`} scroll={false} aria-current={sel ? 'true' : undefined}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 999, fontSize: 14, textDecoration: 'none', border: '1px solid var(--linea)', background: sel ? 'var(--tinta)' : 'transparent', color: sel ? '#fff' : 'var(--tinta)' }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: general || x.pausado ? 'var(--gris)' : 'var(--cian)' }} />
              {u.nombre}
            </Link>
          );
        })}
      </nav>
      <div>
        <Interruptor cliente={elegido} control="proponer" activo={c.proponer !== false && asesorada} deshabilitado={apagado || !asesorada}
          titulo="Proponer cambios" detalle={asesorada ? 'Solo en carteras asesoradas. Tú decides y lo haces en el banco.' : `Solo en carteras asesoradas: ${cu.nombre} no tiene ninguna.`} />
        <Interruptor cliente={elegido} control="eventos" activo={c.eventos !== false} deshabilitado={apagado}
          titulo="Avisar al cliente de eventos" detalle="Comité, bancos centrales, desvíos de su perfil. Sin que pregunte, al entrar." />
        <Interruptor cliente={elegido} control="fiscalidad" activo={c.fiscalidad !== false} deshabilitado={apagado}
          titulo="Responder sobre fiscalidad" detalle="Con el motor fiscal y su fuente. También las simulaciones." />
        <Interruptor cliente={elegido} control="pausado" activo={!c.pausado} deshabilitado={general}
          titulo={`Faro con ${cu.nombre}`} detalle={c.pausado ? 'En pausa: no contesta nada a este cliente.' : 'Activo con este cliente.'} />
      </div>
      <form action={cambiarPausaGeneral}>
        <button className="boton" style={{ width: '100%', justifyContent: 'center', padding: '16px 20px', fontSize: 16, fontWeight: 600, borderRadius: 20, background: general ? 'var(--violeta)' : 'var(--tinta)', color: '#fff', border: 0 }}>
          {general ? 'Reactivar Faro' : 'Pausar Faro'}
        </button>
        <p style={{ fontSize: 12, color: 'var(--gris)', textAlign: 'center', marginTop: 8 }}>
          {general ? 'Faro está parado con todos tus clientes. Tus hilos y los datos siguen aquí.' : 'Lo para con todos tus clientes a la vez, en el chat y por MCP.'}
        </p>
      </form>
    </section>
  );
}

export default async function Gestor({ searchParams }: { searchParams: Promise<{ control?: string }> }) {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') redirect('/entrar');
  const { control } = await searchParams;
  const general = pausaGeneral();
  const u = usuario(s.usuario)!;
  const d = await datos();

  const clientes = await Promise.all(clientesDe(s.usuario).map(async (alias) => {
    const resumen = await datosPanel<Resumen>(alias, 'resumen_cartera');
    const comparacion = resumen && resumen.carteras.length === 1 ? await datosPanel<Comparacion>(alias, 'comparar_con_modelo') : null;
    const rv = comparacion?.clases.find((c) => c.clase === 'renta_variable');
    const eventos = await datosPanel<DatosEventos>(alias, 'eventos');
    return { alias, resumen, rv, eventos, controles: controlesPropios(alias) };
  }));
  const total = clientes.reduce((t, c) => t.add(c.resumen ? (c.resumen.valorTotal ?? c.resumen.carteras[0]!.valor) : 0), new Decimal(0)).toFixed(2);
  const carteras = clientes.reduce((n, c) => n + (c.resumen?.carteras.length ?? 0), 0);
  const fueraDePerfil = clientes.filter((c) => c.rv && Math.abs(Number(c.rv.desvio)) > UMBRAL_PP).length;
  const hilos = await d.hilos();
  const sinLeer = hilos.filter((h) => h.estado === 'nuevo').length;
  const abiertos = hilos.filter((h) => h.estado !== 'respondido' && h.estado !== 'confirmado');
  const t = eurPartes(total);
  const nombres = new Map(clientes.flatMap((c) => c.resumen?.carteras.map((k) => [k.id, k.nombre] as const) ?? []));
  const tarjetas = paraRevisar(clientes);
  const bienvenida = await resumenDeEntrada({ carteras, revisar: tarjetas.length, sinLeer, porContestar: abiertos.length, fuera: clientes.filter((c) => c.rv && Math.abs(Number(c.rv.desvio)) > UMBRAL_PP).map((c) => c.alias) });

  return (
    <div className="app">
      <Cabecera titulo="Consola del gestor" nombre={u.nombre} iniciales={u.iniciales} gestor />
      <Pestanas tipo="gestora" inicio="panel"
        nombrePanel={<>Consola{abiertos.length ? <small>{abiertos.length} por contestar</small> : null}</>}
        nombreChat="Tu Faro"
        panel={<>
        <section className="tarjeta" style={{ borderRadius: 32, padding: '26px 28px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div style={{ fontSize: 15, color: 'var(--gris)' }}>Hola, {u.nombre.split(' ')[0]}. Esto es lo que gestionas con Faro</div>
            <div className="cifra-grande" style={{ fontSize: 'clamp(36px, 7vw, 52px)', marginTop: 4 }}>{t.entero}<span className="cent">{t.resto}</span></div>
            <div style={{ fontSize: 14, color: 'var(--gris)', marginTop: 6 }}>{clientes.length} clientes · {carteras} carteras · valoración de cada cartera a la fecha de sus datos</div>
          </div>
          <div className="kpis-gestora">
            <div style={{ background: 'var(--violeta)', color: '#fff', boxShadow: '0 10px 24px rgba(106,79,240,.3)' }}>
              <span style={{ color: '#E4DDFF' }}>Sin leer</span>
              <b>{sinLeer}</b>
              <span style={{ color: '#E4DDFF' }}>mensajes de clientes</span>
            </div>
            <div style={{ background: 'var(--naranja-claro)' }}>
              <span style={{ color: '#7A2E0A' }}>Por contestar</span>
              <b style={{ color: 'var(--naranja)' }}>{abiertos.length}</b>
              <span style={{ color: '#7A2E0A' }}>de tus clientes</span>
            </div>
            <div style={{ background: 'var(--tinta)', color: '#fff' }}>
              <span style={{ color: '#A9AECB' }}>Fuera de perfil</span>
              <b>{fueraDePerfil} <small style={{ fontSize: 16, color: '#A9AECB' }}>de {clientes.filter((c) => c.rv).length}</small></b>
              <span style={{ color: '#A9AECB' }}>más de {UMBRAL_PP} puntos de renta variable sobre el modelo</span>
            </div>
          </div>
        </section>

        <ParaRevisar tarjetas={tarjetas} />

        <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ margin: '8px 4px 0' }}>
            <h2 style={{ fontSize: 20, fontWeight: 700 }}>Lo que tus clientes te dicen a través de Faro</h2>
            <p style={{ fontSize: 13, color: 'var(--gris)', marginTop: 4 }}>Faro no ejecuta nada. Tú contestas y, si hay que hacer algo, lo haces en el banco. Tu respuesta le aparece al cliente en su chat, y cuando el extracto del banco trae la operación, Faro le avisa de que ya está hecha.</p>
          </div>
          {!hilos.length && (
            <div className="tarjeta" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <Mascota estado="dormido" />
              <p style={{ color: 'var(--gris)', fontSize: 14 }}>Todavía nada. Cuando un cliente quiera proponerte un cambio o preguntarte algo, Faro te lo traerá aquí con las cifras ya calculadas.</p>
            </div>
          )}
          {hilos.map((h) => <TarjetaHilo key={h.id} h={h} cartera={h.cartera ? (nombres.get(h.cartera) ?? h.cartera) : null} />)}
        </section>

        <Alertas clientes={clientes} />

        <BajoControl
          clientes={clientes.map((c) => ({ alias: c.alias, servicios: new Set(c.resumen?.carteras.map((k) => k.servicio)), pausado: !!c.controles.pausado }))}
          elegido={clientes.some((c) => c.alias === control) ? control! : clientes[0]!.alias} />

        <ResumenFuentes />

        <section className="tarjeta" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '20px 24px 8px' }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Clientes</h2>
            <p style={{ fontSize: 13, color: 'var(--gris)' }}>Los que te ha pasado la entidad, con la fecha de sus datos.</p>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: 900, borderCollapse: 'collapse', fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--gris)', fontSize: 12 }}>
                  {['Cliente', 'Patrimonio', 'Servicio', 'Renta variable', 'Faro'].map((h) => <th key={h} scope="col" style={{ padding: '10px 24px', fontWeight: 500 }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {clientes.map(({ alias, resumen, rv, controles }) => {
                  const cu = usuario(alias)!;
                  const servicios = new Set(resumen?.carteras.map((k) => k.servicio));
                  return (
                    <tr key={alias} style={{ borderTop: '1px solid var(--linea)', verticalAlign: 'top' }}>
                      <th scope="row" style={{ padding: '14px 24px', textAlign: 'left', fontWeight: 600 }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span className="avatar" style={{ width: 36, height: 36, fontSize: 12, boxShadow: 'none', cursor: 'default' }}>{cu.iniciales}</span>
                          <span>{cu.nombre}<br /><span style={{ fontSize: 12, color: 'var(--gris)', fontWeight: 400 }}>{resumen ? `${perfil(resumen.perfil)}${resumen.perfilEscala ? ` (${resumen.perfilEscala})` : ''}` : ''}</span></span>
                        </span>
                      </th>
                      <td style={{ padding: '14px 24px', fontWeight: 600, whiteSpace: 'nowrap' }}>
                        {resumen ? eur(resumen.valorTotal ?? resumen.carteras[0]!.valor) : '—'}
                        <br /><span className="mono" style={{ fontSize: 11, color: 'var(--gris)', fontWeight: 400 }}>a {resumen ? fecha(resumen.carteras[0]!.fechaDatos) : '—'}</span>
                      </td>
                      <td style={{ padding: '14px 24px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                          {resumen?.carteras.map((k) => (
                            <span key={k.id}>
                              <span style={{ display: 'inline-flex', padding: '2px 8px', borderRadius: 8, background: k.servicio === 'discrecional' ? 'var(--tinta)' : k.servicio === 'asesorada' ? 'var(--violeta-claro)' : 'var(--cian-claro)', color: k.servicio === 'discrecional' ? '#fff' : k.servicio === 'asesorada' ? 'var(--violeta-osc)' : 'var(--cian-osc)' }}>{SERVICIO[k.servicio]}</span>
                              {servicios.size > 1 || resumen.carteras.length > 1 ? <span className="mono"> {eur(k.valor)}</span> : null}
                              {k.servicioSupuesto ? <span style={{ color: 'var(--gris)' }}> · supuesto</span> : null}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td style={{ padding: '14px 24px', minWidth: 180 }}>
                        {rv ? (
                          <>
                            <div style={{ fontSize: 13 }}><b>{pct(rv.cartera)}</b> <span style={{ color: 'var(--gris)' }}>· modelo {pct(rv.modelo)}</span></div>
                            <div className="barra" style={{ height: 8 }}>
                              <div style={{ height: 8, width: `${Math.min(100, Number(rv.cartera))}%` }} />
                              <span style={{ left: `${Number(rv.modelo)}%`, height: 14, top: -3 }} />
                            </div>
                          </>
                        ) : <span style={{ fontSize: 12, color: 'var(--gris)' }}>{servicios.has('asesorada') ? 'Sin detalle de posiciones en el informe' : 'Sin cartera modelo: no asesorada'}</span>}
                      </td>
                      <td style={{ padding: '14px 24px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                          <span>{general || controles.pausado ? 'En pausa' : [controles.proponer === false || !servicios.has('asesorada') ? null : 'propone', controles.fiscalidad === false ? null : 'fiscalidad', controles.eventos === false ? null : 'avisos'].filter(Boolean).join(' · ') || 'Solo consulta'}</span>
                          <Link href={`/gestor?control=${alias}#bajo-control`} scroll={false} style={{ color: 'var(--violeta-osc)' }}>Cambiar</Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
        </>}
        chat={<Chat modo="gestor" nombre={u.nombre} simulado={process.env.FARO_CLAUDE === 'simulado'} bienvenida={bienvenida}
          nombres={Object.fromEntries(clientes.map((c) => [c.alias, usuario(c.alias)?.nombre ?? c.alias]))}
          nota="Analiza y prepara. No envía ni ejecuta nada."
          sugerencias={sugerenciasGestora(abiertos[0] ? usuario(abiertos[0].cliente)?.nombre.split(' ')[0] : undefined,
            ((a) => a ? { alias: a, nombre: usuario(a)?.nombre ?? a } : undefined)(abiertos[0]?.cliente ?? clientes[0]?.alias))} />}
      />
    </div>
  );
}

/**
 * Lo que Faro le cuenta a la gestora al entrar. Son recuentos y fechas de sus datos: se calcula aquí, sin modelo,
 * así que sale al momento, no cuesta nada y siempre dice lo mismo con los mismos datos.
 */
async function resumenDeEntrada(n: { carteras: number; revisar: number; sinLeer: number; porContestar: number; fuera: string[] }): Promise<string[]> {
  const nombre = (a: string) => usuario(a)?.nombre ?? a;
  const lineas: string[] = [];
  if (n.porContestar) lineas.push(`Tienes ${n.porContestar === 1 ? 'un mensaje' : `${n.porContestar} mensajes`} de clientes por contestar${n.sinLeer ? `, ${n.sinLeer === n.porContestar ? 'sin leer' : `${n.sinLeer} sin leer`}` : ''}.`);
  const semana = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const extractos = novedades().filter((x) => x.cuando >= semana && !x.nuevo && x.movimientos.length);
  if (extractos.length) lineas.push(`Han llegado extractos nuevos de ${[...new Set(extractos.map((x) => nombre(x.alias)))].join(', ')}.`);
  lineas.push(`He repasado tus ${n.carteras} carteras con el motor${n.revisar ? `: te dejo ${n.revisar === 1 ? 'un cliente' : `${n.revisar} clientes`} en «Para revisar»` : ' y no hay nada que revisar'}.`);
  if (n.fuera.length) lineas.push(`${n.fuera.map(nombre).join(', ')} ${n.fuera.length === 1 ? 'está' : 'están'} fuera de perfil: más de ${UMBRAL_PP} puntos de renta variable sobre su modelo.`);
  const cal = await (await datos()).calendario();
  const hoy = new Date().toISOString().slice(0, 10);
  const prox = cal?.eventos.find((e) => e.fecha >= hoy);
  if (prox) lineas.push(`Lo próximo del calendario del banco: ${prox.aproximada ? 'hacia el' : 'el'} ${fecha(prox.fecha).slice(0, 5)}, ${prox.evento}.`);
  return lineas;
}

/**
 * «Para revisar»: una tarjeta por cliente con lo que Faro ha visto. Carteras que se alejan del perfil (motor) y extractos
 * nuevos de la entidad, con lo que confirman. Todo sale de las herramientas y de las fuentes, no del modelo.
 */
function paraRevisar(clientes: { alias: string; eventos: DatosEventos | null; resumen: Resumen | null }[]): Tarjeta[] {
  const semana = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const extractos = novedades().filter((n) => n.cuando >= semana && (n.movimientos.length || n.confirmados.length || n.nuevo));
  const tarjetas: Tarjeta[] = [];
  for (const c of clientes) {
    const nombre = usuario(c.alias)?.nombre ?? c.alias;
    const desvios = c.eventos?.desvios ?? [];
    const suyos = extractos.filter((n) => n.alias === c.alias);
    if (!desvios.length && !suyos.length) continue;
    const etiquetas: Tarjeta['etiquetas'] = [];
    const motivos: string[] = [];
    for (const n of suyos) {
      if (n.nuevo) {
        etiquetas.push({ texto: 'CLIENTE NUEVO', tono: 'nuevo' });
        motivos.push(`La entidad ha pasado sus datos (${n.fichero}).`);
      } else {
        etiquetas.push({ texto: 'EXTRACTO NUEVO', tono: 'extracto' });
        motivos.push(`Extracto nuevo con ${n.movimientos.length === 1 ? 'un movimiento' : `${n.movimientos.length} movimientos`}${n.confirmados.length ? '. Confirma lo que propuso, y Faro ya se lo ha dicho' : ''}.`);
      }
    }
    for (const d of desvios) {
      if (!etiquetas.some((e) => e.tono === 'perfil')) etiquetas.push({ texto: 'FUERA DE PERFIL', tono: 'perfil' });
      motivos.push(`${desvios.length > 1 || (c.resumen?.carteras.length ?? 0) > 1 ? `${d.nombre}: r` : 'R'}enta variable ${pct(d.rentaVariable)}, frente al ${pct(d.modelo)} de su modelo (${SERVICIO[d.servicio as keyof typeof SERVICIO].toLowerCase()}).`);
    }
    const discrecional = desvios.length > 0 && desvios.every((d) => d.servicio === 'discrecional');
    const valor = c.resumen ? (c.resumen.valorTotal ?? c.resumen.carteras[0]!.valor) : null;
    tarjetas.push({
      id: c.alias,
      cliente: nombre,
      etiquetas: [...new Map(etiquetas.map((e) => [e.texto, e])).values()],
      motivos,
      cifras: valor ? `Patrimonio de ${eur(valor)} a ${fecha(c.resumen!.carteras[0]!.fechaDatos)}.` : undefined,
      propone: desvios.length
        ? discrecional ? 'Repasar el desvío dentro del mandato antes de la próxima revisión.' : 'Prepararte la reunión: cómo volvería a su perfil, con los traspasos primero y lo que costaría en impuestos.'
        : 'Repasar con su hoja lo que ha cambiado.',
      accion: { texto: 'Prepárame la reunión', pregunta: `Prepárame la reunión con ${nombre}`, plantilla: `reunion:${c.alias}` },
    });
  }
  // Primero, quien se sale de su perfil; dentro, por patrimonio.
  return tarjetas.sort((a, b) => Number(b.etiquetas.some((e) => e.tono === 'perfil')) - Number(a.etiquetas.some((e) => e.tono === 'perfil')));
}

/** Las próximas citas del calendario del banco (la gestora ve la página: abre el original). */
function Alertas({ clientes }: { clientes: { alias: string; eventos: DatosEventos | null }[] }) {
  const hoy = new Date().toISOString().slice(0, 10);
  const citas = (clientes.find((c) => c.eventos)?.eventos?.proximos ?? []).filter((x) => x.fecha <= new Date(Date.parse(hoy) + 10 * 86_400_000).toISOString().slice(0, 10) && ['comite', 'banco_central'].includes(x.tipo));
  if (!citas.length) return null;
  const fila = { display: 'flex', gap: 12, alignItems: 'baseline', padding: '10px 0', borderTop: '1px solid var(--linea)', fontSize: 14 } as const;
  const chip = (texto: string, fondo: string, color: string) => <span className="mono" style={{ flex: 'none', fontSize: 11, padding: '3px 8px', borderRadius: 8, background: fondo, color }}>{texto}</span>;
  return (
    <section className="tarjeta" style={{ borderRadius: 28, padding: '22px 26px' }}>
      <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Lo que viene</h2>
      <p style={{ fontSize: 13, color: 'var(--gris)', margin: '4px 0 8px' }}>Las citas de los próximos días en el calendario del banco. A tus clientes se lo cuenta Faro al entrar, en palabras claras, si les dejas avisar de eventos.</p>
      {citas.map((x) => (
        <div key={x.fecha + x.evento} style={fila}>
          {chip(diaCita(x).toUpperCase(), 'var(--violeta-claro)', 'var(--violeta-osc)')}
          <span><b>{x.evento}</b>: {x.esperamos}. <span style={{ color: 'var(--gris)' }}>{x.impacto}. Calendario del banco, p. {x.fuente.pagina}.</span></span>
        </div>
      ))}
    </section>
  );
}

interface OpPropuesta { tipo: string; origen?: string; destino?: string; importe?: string; impuestos?: string; gananciaAplazada?: string; resultado?: string }
interface DatosPropuesta {
  operaciones?: OpPropuesta[];
  idoneidad?: { idonea: boolean; norma: string; comprobaciones: { regla: string; resultado: 'cumple' | 'no_cumple' | 'aviso'; texto: string; fuente?: string }[] };
  total?: { impuestoAdicional?: string; pesos?: { clase: string; antes: string; despues: string }[]; distanciaModelo?: { antes: string; despues: string } };
}

const ESTADO = {
  nuevo: { texto: 'SIN LEER', fondo: 'var(--violeta)', color: '#fff' },
  visto: { texto: 'LEÍDO', fondo: 'var(--violeta-claro)', color: 'var(--violeta-osc)' },
  respondido: { texto: 'CONTESTADO', fondo: 'var(--naranja-claro)', color: 'var(--naranja)' },
  confirmado: { texto: 'HECHO · LO TRAE EL EXTRACTO', fondo: 'var(--cian-claro)', color: 'var(--cian-osc)' },
} as const;

const MOTIVO: Record<string, string> = { pide_gestor: 'quiere hablar contigo', recomendacion: 'pide una recomendación', faltan_datos: 'faltan datos', queja: 'queja', otro: 'consulta' };

function TarjetaHilo({ h, cartera }: { h: Hilo; cartera: string | null }) {
  const cu = usuario(h.cliente);
  const e = ESTADO[h.estado];
  return (
    <article className="tarjeta" style={{ padding: 0, overflow: 'hidden', boxShadow: h.estado === 'nuevo' ? '0 0 0 2px var(--violeta), 0 24px 60px rgba(106,79,240,.16)' : undefined }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '18px 24px', borderBottom: '1px solid var(--linea)' }}>
        <span className="avatar" style={{ width: 40, height: 40, boxShadow: 'none', cursor: 'default' }}>{cu?.iniciales ?? '?'}</span>
        <span style={{ display: 'flex', flexDirection: 'column' }}>
          <b style={{ fontWeight: 600, fontSize: 16 }}>{cu?.nombre ?? h.cliente} · {h.tipo === 'propuesta' ? 'propone un cambio' : MOTIVO[h.motivo] ?? 'consulta'}</b>
          <span style={{ fontSize: 13, color: 'var(--gris)' }}>{cartera ?? 'Todas sus carteras'}{h.tipo === 'propuesta' ? ` · ${h.motivo}` : ''}</span>
        </span>
        <span className="mono" style={{ marginLeft: 'auto', fontSize: 11, padding: '6px 12px', borderRadius: 12, background: e.fondo, color: e.color }}>{e.texto}</span>
      </div>
      <div style={{ padding: '20px 24px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {h.mensajes.map((m) => (
          m.de === 'faro' ? (
            <div key={m.id} style={{ alignSelf: 'center', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, padding: '8px 14px', borderRadius: 14, background: 'var(--cian-claro)', color: 'var(--cian-osc)' }}>
              <span className="punto" /> {m.texto} <span className="mono" style={{ fontSize: 11 }}>· {hora(m.cuando)}</span>
              {m.evidencia && <BotonFuente compacto fuente={{ tipo: 'excel', fichero: m.evidencia.fichero, filas: m.evidencia.filas }} titulo="Lo que confirma el extracto" />}
            </div>
          ) : (
          <div key={m.id} style={{ alignSelf: m.de === 'gestor' ? 'flex-end' : 'flex-start', maxWidth: '82%', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="mono" style={{ fontSize: 11, color: 'var(--gris)', alignSelf: m.de === 'gestor' ? 'flex-end' : 'flex-start' }}>
              {m.de === 'gestor' ? (usuario(m.quien)?.nombre ?? m.quien) : `${cu?.nombre ?? h.cliente}, por boca de Faro`} · {hora(m.cuando)}{m.de === 'gestor' && m.entregado ? ' · visto en su chat' : ''}
            </span>
            <div style={{ fontSize: 15, lineHeight: 1.5, padding: '12px 16px', borderRadius: m.de === 'gestor' ? '20px 20px 6px 20px' : '20px 20px 20px 6px', background: m.de === 'gestor' ? 'var(--tinta)' : 'var(--fondo)', color: m.de === 'gestor' ? '#fff' : undefined }}>{m.texto}</div>
          </div>
          )
        ))}

        {h.propuesta && <DetallePropuesta d={h.propuesta.datos as DatosPropuesta} cifras={h.propuesta.cifras} />}

          <form action={responder} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input type="hidden" name="id" value={h.id} />
            <label htmlFor={`resp-${h.id}`} className="oculto">Tu respuesta a {cu?.nombre ?? h.cliente}</label>
            {h.borrador && (
              <span className="mono" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--violeta-osc)' }}>
                <span className="punto" style={{ background: 'var(--violeta)' }} />BORRADOR DE FARO · {hora(h.borrador.cuando)} · REVÍSALO Y ENVÍALO TÚ
              </span>
            )}
            <textarea key={h.borrador?.cuando ?? 'vacio'} defaultValue={h.borrador?.texto} id={`resp-${h.id}`} name="texto" maxLength={1200} rows={h.borrador ? 4 : 2} placeholder={`Contesta a ${cu?.nombre.split(' ')[0] ?? 'tu cliente'}: le llegará a su chat con Faro`} style={{ borderRadius: 18, border: '1px solid var(--linea)', padding: '12px 16px', fontFamily: 'inherit', fontSize: 14, resize: 'vertical' }} />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <button className="boton primario">Responder</button>
              {h.estado === 'nuevo' && <button className="boton" formAction={marcarVisto} style={{ color: 'var(--gris)' }}>Marcar como leído</button>}
            </div>
          </form>

        <ol className="mono" style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--gris)', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {h.historial.map((p, i) => (
            <li key={i}>{hora(p.cuando)} · {ESTADO[p.estado].texto.toLowerCase()} · {p.quien}</li>
          ))}
        </ol>
      </div>
    </article>
  );
}

/** Las evidencias que se pueden abrir, juntas por fichero: todas las filas de un extracto en un botón y cada página de un PDF en otro. */
function fuentesAbribles(ev: Evidencia[]): FuenteAbrible[] {
  const filas = new Map<string, Set<number>>();
  const paginas = new Map<string, FuenteAbrible>();
  for (const e of ev) {
    if (e.tipo === 'excel') {
      const s = filas.get(e.fichero) ?? new Set<number>();
      for (const f of e.filas) s.add(f);
      filas.set(e.fichero, s);
    } else if (e.tipo === 'pdf') paginas.set(`${e.fichero}#${e.pagina}`, { tipo: 'pdf', fichero: e.fichero, pagina: e.pagina });
  }
  return [...[...filas].map(([fichero, s]): FuenteAbrible => ({ tipo: 'excel', fichero, filas: [...s].sort((a, b) => a - b) })), ...paginas.values()];
}

function DetallePropuesta({ d, cifras }: { d: DatosPropuesta; cifras: Cifra[] }) {
  // Cada operación abre las filas de sus propias cifras (los lotes FIFO que mueve); abajo, todo lo que usó el motor.
  const deOperacion = (i: number) => fuentesAbribles(cifras.filter((c) => c.id.includes(`.op${i + 1}.`)).flatMap((c) => c.evidencias));
  const todas = fuentesAbribles(cifras.flatMap((c) => c.evidencias));
  const rv = d.total?.pesos?.find((x) => x.clase === 'renta_variable');
  const rf = d.total?.pesos?.find((x) => x.clase === 'renta_fija');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, borderRadius: 24, boxShadow: '0 0 0 1px var(--linea)' }}>
      {d.operaciones?.map((o, i) => (
        <div key={i} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14, padding: '14px 16px', borderRadius: 20, background: 'var(--fondo)' }}>
          <div style={{ flex: '1 1 160px' }}>
            <span style={{ fontSize: 12, color: 'var(--gris)' }}>{o.tipo[0]!.toUpperCase() + o.tipo.slice(1)}</span>
            {o.importe && <div className="cifra-grande" style={{ fontSize: 28 }}>{eurPartes(o.importe).entero}<span className="cent">{eurPartes(o.importe).resto}</span></div>}
          </div>
          {(o.origen || o.destino) && (
            <div style={{ flex: '2 1 300px', display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
              {o.origen && <span style={{ flex: 1, padding: '10px 12px', borderRadius: 16, background: '#fff' }}><span style={{ fontSize: 12, color: 'var(--gris)' }}>Desde</span><br /><b style={{ fontWeight: 600 }}>{o.origen}</b></span>}
              {o.destino && <span style={{ flex: 1, padding: '10px 12px', borderRadius: 16, background: '#fff' }}><span style={{ fontSize: 12, color: 'var(--gris)' }}>Hacia</span><br /><b style={{ fontWeight: 600 }}>{o.destino}</b></span>}
            </div>
          )}
          {deOperacion(i).length > 0 && (
            <div style={{ flexBasis: '100%', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {deOperacion(i).map((f) => <BotonFuente compacto key={f.tipo === 'pdf' ? `${f.fichero}#${f.pagina}` : f.fichero} fuente={f} titulo={`Lotes que mueve la operación ${i + 1}`} />)}
            </div>
          )}
        </div>
      ))}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {rv && <Dato titulo="Renta variable" valor={`${pct(rv.antes)} → ${pct(rv.despues)}`} />}
        {rf && <Dato titulo="Renta fija" valor={`${pct(rf.antes)} → ${pct(rf.despues)}`} />}
        {d.total?.impuestoAdicional && <Dato titulo="Impuestos que añade" valor={eur(d.total.impuestoAdicional)} />}
        {d.operaciones?.some((o) => o.gananciaAplazada) && <Dato titulo="Ganancia aplazada" valor={eur(d.operaciones.find((o) => o.gananciaAplazada)!.gananciaAplazada!)} />}
        {d.total?.distanciaModelo && <Dato titulo="Fuera del modelo" valor={`${pct(d.total.distanciaModelo.antes)} → ${pct(d.total.distanciaModelo.despues)}`} />}
      </div>
      {d.idoneidad && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="mono" style={{ fontSize: 11, color: 'var(--gris)' }}>IDONEIDAD · {d.idoneidad.norma}</span>
          {d.idoneidad.comprobaciones.map((c, i) => (
            <span key={i} title={c.fuente} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 13 }}>
              <b style={{ fontWeight: 600, color: c.resultado === 'cumple' ? 'var(--cian-osc)' : c.resultado === 'aviso' ? 'var(--naranja)' : '#B42318', flex: 'none' }}>
                {c.resultado === 'cumple' ? 'Cumple' : c.resultado === 'aviso' ? 'Aviso' : 'No cumple'}
              </b>
              {c.texto}
            </span>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <span className="mono" style={{ fontSize: 11, color: 'var(--gris)', marginRight: 4 }}>Calculado por el motor al enviarla · {cifras.length} cifras con fuente</span>
        {todas.map((f) => <BotonFuente compacto key={f.tipo === 'pdf' ? `${f.fichero}#${f.pagina}` : f.fichero} fuente={f} titulo="Todo lo que usó el motor" />)}
      </div>
    </div>
  );
}

/** Lo que la entidad le ha pasado a Faro. El gestor no sube nada: solo ve si todo ha entrado bien. */
function ResumenFuentes() {
  const f = fuentes();
  const ficheros = f.ficheros();
  const mal = ficheros.filter((x) => x.estado !== 'cargado').length + (f.errorFichas ? 1 : 0);
  return (
    <a href="/fuentes" className="tarjeta" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 14px', textDecoration: 'none', color: 'inherit', padding: '16px 24px' }}>
      <span className="punto" style={mal ? { background: 'var(--naranja)' } : undefined} />
      <b style={{ fontWeight: 600 }}>Datos de la entidad</b>
      <span style={{ fontSize: 14, color: 'var(--gris)' }}>
        {ficheros.length} {ficheros.length === 1 ? 'fichero' : 'ficheros'} en la carpeta de entrada · {mal ? `${mal} por revisar` : 'todo cargado y cuadrado'}
        {f.ultimaSincronizacion ? ` · mirado a las ${new Date(f.ultimaSincronizacion).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}` : ''}
      </span>
      <span style={{ marginLeft: 'auto', fontSize: 14, color: 'var(--violeta)', fontWeight: 600 }}>Ver fuentes →</span>
    </a>
  );
}

function Dato({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div style={{ flex: '1 1 150px', background: '#fff', boxShadow: '0 0 0 1px var(--linea)', borderRadius: 18, padding: '12px 14px' }}>
      <div style={{ fontSize: 12, color: 'var(--gris)' }}>{titulo}</div>
      <div style={{ fontSize: 18, fontWeight: 600, marginTop: 2 }}>{valor}</div>
    </div>
  );
}
