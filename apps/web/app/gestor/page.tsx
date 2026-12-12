import Decimal from 'decimal.js';
import type { Hilo } from 'faro/herramientas';
import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { Mascota } from '@/components/Mascota';
import { datosPanel } from '@/lib/faro';
import { eur, eurPartes, fecha, pct, perfil, SERVICIO } from '@/lib/formato';
import { controlesDe, datos, fuentes } from '@/lib/servidor';
import { clientes as listaClientes, leerSesion, usuario } from '@/lib/sesion';
import type { Comparacion, Resumen } from '@/lib/tipos';
import { cambiarControl, marcarVisto, responder } from './acciones';

export const dynamic = 'force-dynamic';

/** A partir de cuántos puntos de desvío en renta variable una cartera se marca fuera de perfil. */
const UMBRAL_PP = 10;

const hora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function Interruptor({ cliente, control, activo, etiqueta, deshabilitado = false }: { cliente: string; control: string; activo: boolean; etiqueta: string; deshabilitado?: boolean }) {
  return (
    <form action={cambiarControl} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <input type="hidden" name="cliente" value={cliente} />
      <input type="hidden" name="control" value={control} />
      <button className="sw" role="switch" aria-checked={activo} aria-label={`${etiqueta} · ${usuario(cliente)?.nombre ?? cliente}`} disabled={deshabilitado}><i /></button>
      <span style={{ fontSize: 13 }}>{etiqueta}</span>
    </form>
  );
}

export default async function Gestor() {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') redirect('/entrar');
  const u = usuario(s.usuario)!;
  const d = await datos();

  const clientes = await Promise.all(listaClientes().map(async (alias) => {
    const resumen = await datosPanel<Resumen>(alias, 'resumen_cartera');
    const comparacion = resumen && resumen.carteras.length === 1 ? await datosPanel<Comparacion>(alias, 'comparar_con_modelo') : null;
    const rv = comparacion?.clases.find((c) => c.clase === 'renta_variable');
    return { alias, resumen, rv, controles: controlesDe(alias) };
  }));
  const total = clientes.reduce((t, c) => t.add(c.resumen ? (c.resumen.valorTotal ?? c.resumen.carteras[0]!.valor) : 0), new Decimal(0)).toFixed(2);
  const carteras = clientes.reduce((n, c) => n + (c.resumen?.carteras.length ?? 0), 0);
  const fueraDePerfil = clientes.filter((c) => c.rv && Math.abs(Number(c.rv.desvio)) > UMBRAL_PP).length;
  const hilos = await d.hilos();
  const sinLeer = hilos.filter((h) => h.estado === 'nuevo').length;
  const abiertos = hilos.filter((h) => h.estado !== 'tramitado');
  const cerrados = hilos.filter((h) => h.estado === 'tramitado');
  const t = eurPartes(total);
  const nombres = new Map(clientes.flatMap((c) => c.resumen?.carteras.map((k) => [k.id, k.nombre] as const) ?? []));

  return (
    <div className="pagina">
      <Cabecera titulo="Consola del gestor" nombre={u.nombre} iniciales={u.iniciales} gestor />
      <div style={{ maxWidth: 1360, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <section className="tarjeta" style={{ borderRadius: 32, padding: '30px 32px', display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div>
            <div style={{ fontSize: 15, color: 'var(--gris)' }}>Hola, {u.nombre.split(' ')[0]}. Esto es lo que gestionas con Faro</div>
            <div className="cifra-grande" style={{ fontSize: 52, marginTop: 4 }}>{t.entero}<span className="cent">{t.resto}</span></div>
            <div style={{ fontSize: 14, color: 'var(--gris)', marginTop: 6 }}>{clientes.length} clientes · {carteras} carteras · valoración de cada cartera a la fecha de sus datos</div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ flex: '1 1 150px', borderRadius: 22, padding: '16px 18px', background: 'var(--violeta)', color: '#fff', boxShadow: '0 10px 24px rgba(106,79,240,.3)' }}>
              <div style={{ fontSize: 13, color: '#E4DDFF' }}>Sin leer</div>
              <div style={{ fontSize: 30, fontWeight: 700 }}>{sinLeer}</div>
              <div style={{ fontSize: 12, color: '#E4DDFF' }}>mensajes de clientes</div>
            </div>
            <div style={{ flex: '1 1 150px', borderRadius: 22, padding: '16px 18px', background: 'var(--naranja-claro)' }}>
              <div style={{ fontSize: 13, color: '#7A2E0A' }}>Abiertos</div>
              <div style={{ fontSize: 30, fontWeight: 700, color: 'var(--naranja)' }}>{abiertos.length}</div>
              <div style={{ fontSize: 12, color: '#7A2E0A' }}>sin tramitar todavía</div>
            </div>
            <div style={{ flex: '1 1 150px', borderRadius: 22, padding: '16px 18px', background: 'var(--tinta)', color: '#fff' }}>
              <div style={{ fontSize: 13, color: '#A9AECB' }}>Fuera de perfil</div>
              <div style={{ fontSize: 30, fontWeight: 700 }}>{fueraDePerfil} <span style={{ fontSize: 16, color: '#A9AECB' }}>de {clientes.filter((c) => c.rv).length}</span></div>
              <div style={{ fontSize: 12, color: '#A9AECB' }}>más de {UMBRAL_PP} puntos de renta variable sobre el modelo</div>
            </div>
          </div>
        </section>

        <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ margin: '8px 4px 0' }}>
            <h2 style={{ fontSize: 20, fontWeight: 700 }}>Lo que tus clientes te dicen a través de Faro</h2>
            <p style={{ fontSize: 13, color: 'var(--gris)', marginTop: 4 }}>Faro no ejecuta nada. Tú contestas y, si hay que hacer algo, lo tramitas en el banco. Tu respuesta le aparece al cliente en su chat.</p>
          </div>
          {!hilos.length && (
            <div className="tarjeta" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <Mascota estado="dormido" />
              <p style={{ color: 'var(--gris)', fontSize: 14 }}>Todavía nada. Cuando un cliente quiera proponerte un cambio o preguntarte algo, Faro te lo traerá aquí con las cifras ya calculadas.</p>
            </div>
          )}
          {abiertos.map((h) => <TarjetaHilo key={h.id} h={h} cartera={h.cartera ? (nombres.get(h.cartera) ?? h.cartera) : null} />)}
          {cerrados.length > 0 && (
            <details className="tarjeta">
              <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 15 }}>Tramitados ({cerrados.length})</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
                {cerrados.map((h) => <TarjetaHilo key={h.id} h={h} cartera={h.cartera ? (nombres.get(h.cartera) ?? h.cartera) : null} />)}
              </div>
            </details>
          )}
        </section>

        <ResumenFuentes />

        <section className="tarjeta" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '20px 24px 8px', display: 'flex', alignItems: 'center', gap: 14 }}>
            <Mascota estado={clientes.every((c) => c.controles.pausado) ? 'dormido' : 'quieto'} />
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Clientes y Faro, bajo control</h2>
              <p style={{ fontSize: 13, color: 'var(--gris)' }}>Decide qué puede hacer Faro con cada cliente. Lo aplica el guardián en el chat y en el MCP, no el prompt.</p>
            </div>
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
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <Interruptor cliente={alias} control="proponer" activo={controles.proponer !== false && servicios.has('asesorada')} etiqueta={servicios.has('asesorada') ? 'Proponer cambios' : 'Proponer (sin asesorada)'} deshabilitado={!!controles.pausado || !servicios.has('asesorada')} />
                          <Interruptor cliente={alias} control="fiscalidad" activo={controles.fiscalidad !== false} etiqueta="Fiscalidad y simulaciones" deshabilitado={!!controles.pausado} />
                          <Interruptor cliente={alias} control="pausado" activo={!controles.pausado} etiqueta={controles.pausado ? 'Faro en pausa' : 'Faro activo'} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

interface OpPropuesta { tipo: string; origen?: string; destino?: string; importe?: string; impuestos?: string; gananciaAplazada?: string; resultado?: string }
interface DatosPropuesta {
  operaciones?: OpPropuesta[];
  total?: { impuestoAdicional?: string; pesos?: { clase: string; antes: string; despues: string }[]; distanciaModelo?: { antes: string; despues: string } };
}

const ESTADO = {
  nuevo: { texto: 'SIN LEER', fondo: 'var(--violeta)', color: '#fff' },
  visto: { texto: 'LEÍDO', fondo: 'var(--violeta-claro)', color: 'var(--violeta-osc)' },
  respondido: { texto: 'CONTESTADO', fondo: 'var(--naranja-claro)', color: 'var(--naranja)' },
  tramitado: { texto: 'TRAMITADO', fondo: 'var(--cian-claro)', color: 'var(--cian-osc)' },
} as const;

const MOTIVO: Record<string, string> = { pide_gestor: 'quiere hablar contigo', recomendacion: 'pide una recomendación', faltan_datos: 'faltan datos', queja: 'queja', otro: 'consulta' };

function TarjetaHilo({ h, cartera }: { h: Hilo; cartera: string | null }) {
  const cu = usuario(h.cliente);
  const e = ESTADO[h.estado];
  const abierto = h.estado !== 'tramitado';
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
          <div key={m.id} style={{ alignSelf: m.de === 'gestor' ? 'flex-end' : 'flex-start', maxWidth: '82%', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="mono" style={{ fontSize: 11, color: 'var(--gris)', alignSelf: m.de === 'gestor' ? 'flex-end' : 'flex-start' }}>
              {m.de === 'gestor' ? `${usuario(m.quien)?.nombre ?? m.quien}${m.tramitado ? ' · tramitado' : ''}` : `${cu?.nombre ?? h.cliente}, por boca de Faro`} · {hora(m.cuando)}{m.de === 'gestor' && m.entregado ? ' · visto en su chat' : ''}
            </span>
            <div style={{ fontSize: 15, lineHeight: 1.5, padding: '12px 16px', borderRadius: m.de === 'gestor' ? '20px 20px 6px 20px' : '20px 20px 20px 6px', background: m.de === 'gestor' ? 'var(--tinta)' : 'var(--fondo)', color: m.de === 'gestor' ? '#fff' : undefined }}>{m.texto}</div>
          </div>
        ))}

        {h.propuesta && <DetallePropuesta d={h.propuesta.datos as DatosPropuesta} cifras={h.propuesta.cifras.length} />}

        {abierto && (
          <form action={responder} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input type="hidden" name="id" value={h.id} />
            <label htmlFor={`resp-${h.id}`} className="oculto">Tu respuesta a {cu?.nombre ?? h.cliente}</label>
            <textarea id={`resp-${h.id}`} name="texto" maxLength={1200} rows={2} placeholder={`Contesta a ${cu?.nombre.split(' ')[0] ?? 'tu cliente'}: le llegará a su chat con Faro`} style={{ borderRadius: 18, border: '1px solid var(--linea)', padding: '12px 16px', fontFamily: 'inherit', fontSize: 14, resize: 'vertical' }} />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <button className="boton primario">Responder</button>
              <button className="boton" name="tramitado" value="1">Responder y marcar tramitado</button>
              {h.estado === 'nuevo' && <button className="boton" formAction={marcarVisto} style={{ color: 'var(--gris)' }}>Marcar como leído</button>}
              <span style={{ fontSize: 12, color: 'var(--gris)' }}>«Tramitado» quiere decir que ya lo has hecho tú en el banco.</span>
            </div>
          </form>
        )}

        <ol className="mono" style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--gris)', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {h.historial.map((p, i) => (
            <li key={i}>{hora(p.cuando)} · {ESTADO[p.estado].texto.toLowerCase()} · {p.quien}</li>
          ))}
        </ol>
      </div>
    </article>
  );
}

function DetallePropuesta({ d, cifras }: { d: DatosPropuesta; cifras: number }) {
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
        </div>
      ))}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {rv && <Dato titulo="Renta variable" valor={`${pct(rv.antes)} → ${pct(rv.despues)}`} />}
        {rf && <Dato titulo="Renta fija" valor={`${pct(rf.antes)} → ${pct(rf.despues)}`} />}
        {d.total?.impuestoAdicional && <Dato titulo="Impuestos que añade" valor={eur(d.total.impuestoAdicional)} />}
        {d.operaciones?.some((o) => o.gananciaAplazada) && <Dato titulo="Ganancia aplazada" valor={eur(d.operaciones.find((o) => o.gananciaAplazada)!.gananciaAplazada!)} />}
        {d.total?.distanciaModelo && <Dato titulo="Fuera del modelo" valor={`${pct(d.total.distanciaModelo.antes)} → ${pct(d.total.distanciaModelo.despues)}`} />}
      </div>
      <p className="mono" style={{ fontSize: 11, color: 'var(--gris)' }}>Calculado por el motor al enviarla · {cifras} cifras con fuente</p>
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
