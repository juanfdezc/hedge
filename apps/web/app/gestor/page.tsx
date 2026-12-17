import { Fragment } from 'react';
import Decimal from 'decimal.js';
import { type Cifra, compromisosDelCliente, type Controles, cuandoTexto, dudasRecientes, type Evidencia, glosarioDe, type Hilo, MODOS, Registro, soloDeLaEntidad, vigilar, SERVICIOS_VIDEOLLAMADA } from 'faro/herramientas';
import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { Chat } from '@/components/Chat';
import { sugerenciasGestora } from 'faro/agente';
import { Mascota } from '@/components/Mascota';
import { AvisoClientes } from '@/components/AvisoClientes';
import { type HiloAbierto, TuLunes } from '@/components/TuLunes';
import { ConsolaGestora, PartesConsola } from '@/components/ConsolaGestora';
import { BotonFuente, type FuenteAbrible } from '@/components/VisorFuente';
import { type DatosEventos, diaCita } from '@/lib/eventos';
import { datosEntidad } from '@/lib/faro';
import { eur, eurPartes, fecha, pct, perfil, SERVICIO } from '@/lib/formato';
import { carpeta, controlesPropios, datos, lunesDe, novedades, pausaGeneral } from '@/lib/servidor';
import { directorio, leerSesion } from '@/lib/sesion';
import type { Comparacion, Resumen } from '@/lib/tipos';
import { PedirAFaro } from '@/components/PedirAFaro';
import { BotonGmailCampo } from '@/components/BotonGmail';
import { CerrarReunion } from '@/components/CerrarReunion';
import { apuntarCompromiso, apuntarNota, borrarNota, cambiarControl, cambiarPausaGeneral, cerrarCompromiso, confirmarCita, marcarVisto, otraHora, responder } from './acciones';

export const dynamic = 'force-dynamic';

const hora = (iso: string) => new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

async function Interruptor({ cliente, control, activo, titulo, detalle, deshabilitado = false }: { cliente: string; control: string; activo: boolean; titulo: string; detalle: string; deshabilitado?: boolean }) {
  const dir = await directorio();
  return (
    <form action={cambiarControl} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '14px 0', borderTop: '1px solid var(--linea)', opacity: deshabilitado ? 0.55 : 1 }}>
      <input type="hidden" name="cliente" value={cliente} />
      <input type="hidden" name="control" value={control} />
      <span style={{ flex: 1 }}>
        <span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{titulo}</span>
        <span style={{ display: 'block', fontSize: 13, color: 'var(--gris)' }}>{detalle}</span>
      </span>
      <button className="sw" role="switch" aria-checked={activo} aria-label={`${titulo} · ${dir.usuario(cliente)?.nombre ?? cliente}`} disabled={deshabilitado}><i /></button>
    </form>
  );
}

/** Cuántos hilos ya contestados enseña la consola, de los últimos abiertos. */
const HILOS_RECIENTES = 80;

export default async function Gestor() {
  const dir = await directorio();
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') redirect('/empezar');
  const general = await pausaGeneral();
  const u = dir.usuario(s.usuario)!;
  const d = await datos();

  const glosario = await glosarioDe(d);
  const clientes = await Promise.all(dir.clientesDe(s.usuario).map(async (alias) => {
    const resumen = await datosEntidad<Resumen>(alias, 'resumen_cartera');
    const comparacion = resumen && resumen.carteras.length === 1 ? await datosEntidad<Comparacion>(alias, 'comparar_con_modelo') : null;
    const rv = comparacion?.clases.find((c) => c.clase === 'renta_variable');
    const eventos = await datosEntidad<DatosEventos>(alias, 'eventos');
    // Lo que tienes apuntado de él (decisiones 60 y 70): tus compromisos y tus notas. Sus objetivos son suyos: aquí no salen.
    const ficha = d.memoria ? await d.cliente(alias) : null;
    const prometido = ficha ? (await compromisosDelCliente({ datos: d, cliente: alias, ficha: soloDeLaEntidad(ficha) })).compromisos as Obj[] : [];
    const memoria: MemoriaCliente = {
      // Las actas de sus reuniones (decisión 76): la misma hoja que ve él.
      actas: ((await d.actas?.de(alias)) ?? []).filter((a) => a.gestor === s.usuario).slice(0, 4).map((a) => ({ id: a.id, fecha: a.fecha, vista: !!a.vista, acuerdos: a.acuerdos.length })),
      compromisos: prometido.filter((c) => c.gestora === s.usuario),
      notas: d.memoria ? await d.memoria.notas(alias, s.usuario) : [],
      // Lo que le ha costado entender en el chat (decisión 61): palabras y veces, nunca lo que escribió.
      dudas: await dudasRecientes(d, alias, undefined, glosario),
    };
    return { alias, resumen, rv, eventos, memoria, controles: await controlesPropios(alias) };
  }));
  const total = clientes.reduce((t, c) => t.add(c.resumen ? (c.resumen.valorTotal ?? c.resumen.carteras[0]!.valor) : 0), new Decimal(0)).toFixed(2);
  const carteras = clientes.reduce((n, c) => n + (c.resumen?.carteras.length ?? 0), 0);
  // Lo que espera respuesta, entero; lo ya contestado, solo lo último (con miles de hilos, no se traen todos).
  const [esperando, recientes] = await Promise.all([d.hilos({ estado: ['nuevo', 'visto'] }), d.hilos({ ultimos: HILOS_RECIENTES })]);
  const hilos = [...new Map([...esperando, ...recientes].map((h) => [h.id, h])).values()].sort((a, b) => b.actualizado.localeCompare(a.actualizado));
  const sinLeer = hilos.filter((h) => h.estado === 'nuevo').length;
  const abiertos = hilos.filter((h) => h.estado !== 'respondido' && h.estado !== 'confirmado');
  const t = eurPartes(total);
  const nombres = new Map(clientes.flatMap((c) => c.resumen?.carteras.map((k) => [k.id, k.nombre] as const) ?? []));
  const nombreDe = (a: string) => dir.usuario(a)?.nombre ?? a;
  // Su semana (decisiones 63 y 79): solo quien la espera. La preparó de noche la API por lotes; lo que cambió después lo cuenta el código.
  const lunes = await lunesDe(s.usuario, dir.clientesDe(s.usuario)).catch((e) => { console.error('Tu semana:', e); return null; });
  const bienvenida = await resumenDeEntrada({ esperan: lunes?.clientes.length ?? 0, sinLeer, porContestar: abiertos.length, memoria: clientes.map((c) => ({ alias: c.alias, ...c.memoria })) });
  const conMensaje = new Set(abiertos.map((h) => h.cliente));
  // Las tres cifras de arriba dicen lo mismo que «Tu semana»: quién la espera. Lo que ya ve en cada ficha (perfil) no va aquí.
  const motivosSemana = lunes?.clientes.flatMap((c) => c.motivos) ?? [];
  const nEsperan = lunes ? lunes.clientes.length : conMensaje.size;
  const sinContestar = lunes ? motivosSemana.filter((m) => m.tipo === 'mensaje' || m.tipo === 'cita_pedida').length : abiertos.length;
  const citasSemana = motivosSemana.filter((m) => m.tipo === 'cita').length;

  // Lo que espera respuesta se contesta dentro de «Tu semana», con su cliente; lo demás queda plegado debajo.
  const hoyDia = new Date().toISOString().slice(0, 10);
  const espera = (h: Hilo) => h.tipo !== 'aviso' && (h.cita ? h.cita.estado === 'pedida' && h.cita.inicio.slice(0, 10) >= hoyDia : h.estado === 'nuevo' || h.estado === 'visto');
  const carteraDe = (h: Hilo) => (h.cartera ? (nombres.get(h.cartera) ?? h.cartera) : null);
  const enSemana = new Set(lunes?.clientes.map((c) => c.cliente) ?? []);
  const hilosDe: Record<string, HiloAbierto[]> = {};
  for (const h of [...hilos].reverse()) {
    if (espera(h) && enSemana.has(h.cliente)) (hilosDe[h.cliente] ??= []).push({ id: h.id, nodo: <TarjetaHilo h={h} cartera={carteraDe(h)} dentro /> });
  }
  // Si «Tu semana» no ha podido prepararse, lo que espera respuesta sale igual, sin orden ni nota.
  const sueltos = hilos.filter((h) => espera(h) && !enSemana.has(h.cliente));
  const anteriores = hilos.filter((h) => !espera(h) && h.tipo !== 'aviso');
  // Un aviso es un hilo por cliente; aquí se lee una vez, con a quién le llegó.
  const avisos = new Map<string, { texto: string; cuando: string; para: string[]; compartida?: string | null }>();
  for (const h of hilos.filter((x) => x.tipo === 'aviso')) {
    const m = h.mensajes[0]!;
    // Una respuesta compartida (decisión 84) es de un solo cliente: va sola, con la pregunta que contestaba.
    if (m.compartida) {
      avisos.set(h.id, { texto: m.texto, cuando: m.cuando, para: [nombreDe(h.cliente)], compartida: m.compartida.pregunta ?? '' });
      continue;
    }
    const a = avisos.get(m.texto) ?? { texto: m.texto, cuando: m.cuando, para: [] };
    a.para.push(nombreDe(h.cliente));
    avisos.set(m.texto, a);
  }
  const nAntes = anteriores.length + avisos.size;

  const hoy = (
    <>
      {lunes && <TuLunes lunes={lunes} nombres={Object.fromEntries(clientes.map((c) => [c.alias, nombreDe(c.alias)]))} hilos={hilosDe} />}
      {sueltos.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="titulo-seccion"><h2>Esperan tu respuesta</h2></div>
          {sueltos.map((h) => <TarjetaHilo key={h.id} h={h} cartera={carteraDe(h)} />)}
        </section>
      )}
      <AvisoClientes clientes={clientes.map((c) => ({ alias: c.alias, nombre: nombreDe(c.alias), detalle: [...new Set(c.resumen?.carteras.map((k) => SERVICIO[k.servicio].toLowerCase()) ?? [])].join(', ') }))} />
      <TusCitas hilos={hilos} />
      <Alertas clientes={clientes} />
      {nAntes > 0 && (
        <details className="anteriores">
          <summary>
            <span><b>Ya contestado</b><small>{[anteriores.length ? (anteriores.length === 1 ? 'una conversación' : `${anteriores.length} conversaciones`) : '', avisos.size ? (avisos.size === 1 ? 'un aviso tuyo' : `${avisos.size} avisos tuyos`) : ''].filter(Boolean).join(' y ').replace(/^./, (c) => c.toUpperCase())}. Si hay que hacer algo, lo haces en el banco y el siguiente extracto lo confirma.</small></span>
            <span className="boton">Ver</span>
          </summary>
          <div>
            {[...avisos.values()].map((a) => (
              <div key={a.cuando + a.texto} className="tarjeta aviso-enviado-antes">
                <span className="mono">{a.compartida === undefined ? 'AVISO TUYO' : 'RESPUESTA DE HEDGE QUE COMPARTISTE'} · {hora(a.cuando)} · {a.compartida === undefined ? 'A' : 'CON'} {a.para.length > 6 ? `${a.para.length} CLIENTES` : a.para.join(', ').toUpperCase()}</span>
                {a.compartida && <p style={{ color: 'var(--gris)' }}>A la pregunta: {a.compartida}</p>}
                <p>{a.texto}</p>
              </div>
            ))}
            {anteriores.map((h) => <TarjetaHilo key={h.id} h={h} cartera={carteraDe(h)} />)}
          </div>
        </details>
      )}
    </>
  );

  const listaClientes = (
    <>
      <div className="titulo-seccion">
        <h2>Tus clientes</h2>
        <span>Los que te ha pasado la entidad. Abre uno para decidir qué puede hacer Hedge con él: vale al momento en el chat y en el MCP.</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {clientes.map(({ alias, resumen, rv, controles, memoria }) => (
          <FichaCliente key={alias} alias={alias} resumen={resumen} rv={rv} general={general} controles={controles} pausado={general || !!controles.pausado} mensaje={conMensaje.has(alias)} memoria={memoria} />
        ))}
      </div>
      <ResumenFuentes />
    </>
  );

  return (
    <div className="app">
      <Cabecera titulo="Consola del gestor" nombre={u.nombre} iniciales={u.iniciales} gestor conectar />
      <ConsolaGestora
        aviso={bienvenida[0] ?? 'Pregúntale por tus clientes.'}
        consola={<>
          <section className="tarjeta cabeza-consola">
            <div className="saldo-consola">
              <div style={{ fontSize: 15, color: 'var(--gris)' }}>Hola, {u.nombre.split(' ')[0]}. Esto es lo que gestionas con Hedge</div>
              <div className="cifra-grande" style={{ fontSize: 'clamp(34px, 5vw, 48px)', marginTop: 4 }}>{t.entero}<span className="cent">{t.resto}</span></div>
              <div style={{ fontSize: 13, color: 'var(--gris)', marginTop: 4 }}>{clientes.length} {clientes.length === 1 ? 'cliente' : 'clientes'} · {carteras} {carteras === 1 ? 'cartera' : 'carteras'} · cada una a la fecha de sus datos</div>
            </div>
            <form action={cambiarPausaGeneral} className="pausa-general">
              <button className="sw" role="switch" aria-checked={!general} aria-label={general ? 'Reactivar Hedge con todos tus clientes' : 'Pausar Hedge con todos tus clientes'}><i /></button>
              <span><b>{general ? 'Hedge en pausa' : 'Hedge activo'}</b><small>{general ? 'con todos tus clientes' : 'Páralo con todos a la vez'}</small></span>
            </form>
            {/* El color quiere decir «hay algo que hacer»: a cero, la cifra se queda en gris. */}
            <div className="kpis-gestora">
              <div data-tono={nEsperan ? 'acento' : undefined}>
                <span>Te esperan</span>
                <b>{nEsperan} <small>de {clientes.length}</small></b>
                <span>clientes esta semana</span>
              </div>
              <div data-tono={sinContestar ? 'aviso' : undefined}>
                <span>Sin contestar</span>
                <b>{sinContestar}</b>
                <span>mensajes y citas que te han pedido</span>
              </div>
              <div>
                <span>Citas</span>
                <b>{citasSemana}</b>
                <span>confirmadas esta semana</span>
              </div>
            </div>
          </section>
          <PartesConsola hoy={hoy} clientes={listaClientes} nHoy={lunes ? lunes.clientes.length : abiertos.length} nClientes={clientes.length} />
        </>}
        chat={<Chat modo="gestor" nombre={u.nombre} simulado={process.env.FARO_CLAUDE === 'simulado'} bienvenida={bienvenida}
          nombres={Object.fromEntries(clientes.map((c) => [c.alias, nombreDe(c.alias)]))}
          nota="Analiza y prepara. No envía ni ejecuta nada."
          sugerencias={sugerenciasGestora(abiertos[0] ? dir.usuario(abiertos[0].cliente)?.nombre.split(' ')[0] : undefined,
            ((a) => a ? { alias: a, nombre: nombreDe(a) } : undefined)(abiertos[0]?.cliente ?? clientes[0]?.alias))} />}
      />
    </div>
  );
}

/** Un cliente en la lista: patrimonio, servicio, renta variable frente al modelo y, al abrirlo, lo que Faro puede hacer con él. */
type Obj = Record<string, any>;
interface MemoriaCliente { actas: { id: string; fecha: string; vista: boolean; acuerdos: number }[]; compromisos: Obj[]; notas: { id: string; texto: string; creado: string }[]; dudas: Awaited<ReturnType<typeof dudasRecientes>> }
const ESTADO_COMPROMISO: Record<string, string> = { vencido: 'Vencido', vence_pronto: 'Vence pronto', pendiente: 'Pendiente', hecho: 'Hecho' };

/**
 * Lo que la gestora tiene apuntado de un cliente, en su ficha: sus compromisos con él (los lee el cliente) y sus notas (solo
 * ella). Los objetivos que el cliente apunta en Hedge son suyos y aquí no salen (decisión 70).
 */
async function MemoriaFicha({ alias, m }: { alias: string; m: MemoriaCliente }) {
  const dir = await directorio();
  const cu = dir.usuario(alias)!;
  const manana = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const vivos = m.compromisos.filter((c) => c.estado !== 'retirado');
  return (
    <div className="memoria-gestora">
      <h3>Reuniones <small style={{ fontWeight: 400, color: 'var(--gris)' }}>· el acta la veis igual los dos</small></h3>
      {m.actas.length ? (
        <ul>{m.actas.map((a) => (
          <li key={a.id}>
            <span>Reunión del {fecha(a.fecha)}<br /><small>{a.acuerdos === 0 ? 'Sin acuerdos' : a.acuerdos === 1 ? '1 acuerdo' : `${a.acuerdos} acuerdos`} · {a.vista ? `${cu.nombre.split(' ')[0]} ya la ha abierto` : `${cu.nombre.split(' ')[0]} aún no la ha abierto`}</small></span>
            <a className="boton" href={`/acta/${a.id}`}>Ver el acta</a>
          </li>
        ))}</ul>
      ) : <p className="vacio">Ninguna reunión con acta.</p>}
      <CerrarReunion alias={alias} nombre={cu.nombre} manana={manana} />

      <h3>Lo que le has prometido</h3>
      {vivos.length ? (
        <ul>{vivos.map((c) => (
          <li key={c.id} data-tono={c.estado === 'vencido' || c.estado === 'vence_pronto' ? 'ojo' : undefined}>
            <span>«{c.texto}»<br /><small>{ESTADO_COMPROMISO[c.estado] ?? c.estado} · antes del {fecha(c.vence)}{c.estado === 'hecho' && c.como ? ` · ${c.como}` : ''}{c.comprobar === 'extracto' && c.estado !== 'hecho' ? ' · lo confirmará el extracto' : ''}</small></span>
            {c.estado !== 'hecho' && (
              <form action={cerrarCompromiso} style={{ display: 'flex', gap: 6 }}>
                <input type="hidden" name="id" value={c.id} />
                <button className="boton" name="como" value="hecho">Hecho</button>
                <button className="boton" name="como" value="retirado" style={{ color: 'var(--gris)' }}>Retirar</button>
              </form>
            )}
          </li>
        ))}</ul>
      ) : <p className="vacio">Ningún compromiso apuntado.</p>}
      <form className="en-linea" action={apuntarCompromiso} aria-label={`Apuntar un compromiso con ${cu.nombre}`}>
        <input type="hidden" name="cliente" value={alias} />
        <input name="texto" required minLength={3} maxLength={200} placeholder={`Me comprometo a… (lo leerá ${cu.nombre.split(' ')[0]})`} aria-label="Compromiso" />
        <input type="date" name="vence" required min={manana} aria-label="Antes del" />
        <button className="boton">Apuntar</button>
      </form>

      {m.dudas && (
        <>
          <h3>Le ha costado entender <small style={{ fontWeight: 400, color: 'var(--gris)' }}>· en el chat, los últimos {m.dudas.desdeDias} días</small></h3>
          <p className="dudas-cliente">
            {m.dudas.palabras.length
              ? <>{m.dudas.palabras.map((p, i) => <Fragment key={p.id}>{i > 0 && ', '}<b>{p.termino}</b>{p.veces > 1 ? ` (${p.veces} veces)` : ''}</Fragment>)}.</>
              : 'Ninguna palabra en concreto.'}
            {m.dudas.perdido > 0 && ` Se ha perdido ${m.dudas.perdido === 1 ? 'una vez' : `${m.dudas.perdido} veces`} con una respuesta.`}
            {' '}Explícaselo con su propia cartera.
          </p>
        </>
      )}

      <h3>Tus notas <small style={{ fontWeight: 400, color: 'var(--gris)' }}>· solo las ves tú</small></h3>
      {m.notas.length ? (
        <ul>{m.notas.map((n) => (
          <li key={n.id} className="nota">
            <span>{n.texto}<br /><small>{fecha(n.creado.slice(0, 10))}</small></span>
            <form action={borrarNota}><input type="hidden" name="id" value={n.id} /><button className="boton" style={{ color: 'var(--gris)' }}>Borrar</button></form>
          </li>
        ))}</ul>
      ) : <p className="vacio">Sin notas.</p>}
      <form className="en-linea" action={apuntarNota} aria-label={`Apuntar una nota sobre ${cu.nombre}`}>
        <input type="hidden" name="cliente" value={alias} />
        <textarea name="texto" required minLength={3} maxLength={600} placeholder="Una preferencia, algo que importa para su dinero… (sin contraseñas ni números de cuenta)" aria-label="Nota" />
        <button className="boton">Guardar nota</button>
      </form>
    </div>
  );
}

async function FichaCliente({ alias, resumen, rv, general, controles: c, pausado, mensaje, memoria }: { alias: string; general: boolean; controles: Controles; resumen: Resumen | null; rv?: Comparacion['clases'][number]; pausado: boolean; mensaje: boolean; memoria: MemoriaCliente }) {
  const dir = await directorio();
  const cu = dir.usuario(alias)!;
  const servicios = new Set(resumen?.carteras.map((k) => k.servicio));
  const asesorada = servicios.has('asesorada');
  const apagado = general || !!c.pausado;
  const estado = pausado ? 'En pausa' : [c.proponer === false || !asesorada ? null : 'propone', c.fiscalidad === false ? null : 'fiscalidad', c.eventos === false ? null : 'avisos'].filter(Boolean).join(' · ') || 'solo consulta';
  return (
    <details className="tarjeta ficha-cliente">
      <summary>
        <span className="avatar" style={{ width: 40, height: 40, fontSize: 13, boxShadow: 'none', cursor: 'inherit', flex: 'none' }}>{cu.iniciales}</span>
        <span className="quien">
          <b>{cu.nombre}{mensaje && <i className="punto" title="Tiene un mensaje por contestar" style={{ background: 'var(--acento)', marginLeft: 8 }} />}</b>
          <small>{resumen ? `${perfil(resumen.perfil)}${resumen.perfilEscala ? ` (${resumen.perfilEscala})` : ''}` : ''} · {[...servicios].map((x) => SERVICIO[x].toLowerCase()).join(', ')}</small>
        </span>
        <span className="rv">
          {rv ? (
            <>
              <small><b>{pct(rv.cartera)}</b> renta variable · modelo {pct(rv.modelo)}</small>
              <span className="barra" style={{ height: 6, display: 'block' }}>
                <span style={{ display: 'block', height: 6, width: `${Math.min(100, Number(rv.cartera))}%` }} />
                <span style={{ left: `${Number(rv.modelo)}%`, height: 12, top: -3 }} />
              </span>
            </>
          ) : <small>{asesorada ? 'Sin detalle de posiciones' : 'Sin cartera modelo: no asesorada'}</small>}
        </span>
        <span className="importe">
          <b>{resumen ? eur(resumen.valorTotal ?? resumen.carteras[0]!.valor) : '—'}</b>
          <small>{estado}</small>
        </span>
      </summary>
      <div className="controles-cliente">
        <Interruptor cliente={alias} control="proponer" activo={c.proponer !== false && asesorada} deshabilitado={apagado || !asesorada}
          titulo="Proponer cambios" detalle={asesorada ? 'Solo en carteras asesoradas. Tú decides y lo haces en el banco.' : `Solo en carteras asesoradas: ${cu.nombre} no tiene ninguna.`} />
        <Interruptor cliente={alias} control="eventos" activo={c.eventos !== false} deshabilitado={apagado}
          titulo="Avisar de eventos" detalle="Comité, bancos centrales y desvíos de su perfil. Sin que pregunte, al entrar." />
        <Interruptor cliente={alias} control="fiscalidad" activo={c.fiscalidad !== false} deshabilitado={apagado}
          titulo="Responder sobre fiscalidad" detalle="Con el motor fiscal y su fuente. También las simulaciones." />
        <Interruptor cliente={alias} control="pausado" activo={!c.pausado} deshabilitado={general}
          titulo={`Hedge con ${cu.nombre}`} detalle={c.pausado ? 'En pausa: no le contesta nada.' : 'Activo con este cliente.'} />
        {resumen && resumen.carteras.length > 1 && (
          <p style={{ fontSize: 13, color: 'var(--gris)', paddingTop: 12, borderTop: '1px solid var(--linea)' }}>
            {resumen.carteras.map((k) => `${k.nombre} (${SERVICIO[k.servicio].toLowerCase()}${k.servicioSupuesto ? ', supuesto' : ''}): ${eur(k.valor)}`).join(' · ')}
          </p>
        )}
        {resumen && (
          <div className="informe-gestora">
            <span>
              <b>Su informe y Excel</b>
              <small>El mismo que descarga {cu.nombre}, con el fichero y las filas de cada cifra en las notas y en el Excel.</small>
            </span>
            <a className="boton" href={`/api/informe?cliente=${encodeURIComponent(alias)}&ver=1`} target="_blank" rel="noopener">Abrir PDF</a>
            <a className="boton oscuro" href={`/api/informe?cliente=${encodeURIComponent(alias)}`} download>PDF</a>
            <a className="boton" href={`/api/excel?cliente=${encodeURIComponent(alias)}`} download>Excel</a>
          </div>
        )}
        <MemoriaFicha alias={alias} m={memoria} />
      </div>
    </details>
  );
}

/**
 * Lo que Faro le cuenta a la gestora al entrar. Son recuentos y fechas de sus datos: se calcula aquí, sin modelo,
 * así que sale al momento, no cuesta nada y siempre dice lo mismo con los mismos datos.
 */
async function resumenDeEntrada(n: { esperan: number; sinLeer: number; porContestar: number; memoria: (MemoriaCliente & { alias: string })[] }): Promise<string[]> {
  const dir = await directorio();
  const nombre = (a: string) => dir.usuario(a)?.nombre ?? a;
  const lineas: string[] = [];
  if (n.porContestar) lineas.push(`Tienes ${n.porContestar === 1 ? 'un mensaje' : `${n.porContestar} mensajes`} de clientes por contestar${n.sinLeer ? `, ${n.sinLeer === n.porContestar ? 'sin leer' : `${n.sinLeer} sin leer`}` : ''}.`);
  const semana = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const extractos = (await novedades()).filter((x) => x.cuando >= semana && !x.nuevo && x.movimientos.length);
  if (extractos.length) lineas.push(`Han llegado extractos nuevos de ${enLista([...new Set(extractos.map((x) => nombre(x.alias)))])}.`);
  // Solo quien la espera (decisión 79): lo que ya ve en la ficha de cada cliente no se repite aquí.
  lineas.push(n.esperan ? `${n.esperan === 1 ? 'Te espera un cliente' : `Te esperan ${n.esperan} clientes`} esta semana: lo tienes en «Tu semana», por orden.` : 'Esta semana nadie te espera.');
  // Lo que prometió (decisión 60). Sin cifras: el detalle, en el botón.
  const vencidos = n.memoria.flatMap((m) => m.compromisos.filter((c) => c.estado === 'vencido').map(() => m.alias));
  const pronto = n.memoria.flatMap((m) => m.compromisos.filter((c) => c.estado === 'vence_pronto').map(() => m.alias));
  if (vencidos.length || pronto.length) lineas.push(`Lo que prometiste: ${[vencidos.length ? `${vencidos.length === 1 ? 'uno ha pasado' : `${vencidos.length} han pasado`} de fecha (${enLista([...new Set(vencidos)].map(nombre))})` : '', pronto.length ? `${pronto.length === 1 ? 'uno vence' : `${pronto.length} vencen`} esta semana (${enLista([...new Set(pronto)].map(nombre))})` : ''].filter(Boolean).join(' y ')}. Te lo cuento con «¿Qué tengo pendiente con mis clientes?».`);
  const cal = await (await datos()).calendario();
  const hoy = new Date().toISOString().slice(0, 10);
  const prox = cal?.eventos.find((e) => e.fecha >= hoy);
  if (prox) lineas.push(`Lo próximo del calendario del banco: ${prox.aproximada ? 'hacia el' : 'el'} ${fecha(prox.fecha).slice(0, 5)}, ${prox.evento}.`);
  // Las señales del comité frente al último nivel de mercado: solo si alguna está cruzada o cerca. Sin cifras (el detalle, en el botón).
  const vigia = await vigilar(await datos(), new Registro('saludo')).catch(() => null);
  const vivas = vigia?.senales.filter((s) => s.estado === 'cruzada' || s.estado === 'cerca') ?? [];
  if (vivas.length) {
    const nombres = (e: string) => vivas.filter((s) => s.estado === e).map((s) => `${s.riesgo.charAt(0).toLowerCase()}${s.riesgo.slice(1)}`);
    const cruzadas = nombres('cruzada');
    const cerca = nombres('cerca');
    const frase = [cruzadas.length ? `${cruzadas.length === 1 ? 'ha cruzado su umbral la señal de' : 'han cruzado su umbral las señales de'} ${enLista(cruzadas)}` : '', cerca.length ? `${cerca.length === 1 ? 'está cerca la de' : 'están cerca las de'} ${enLista(cerca)}` : ''].filter(Boolean).join(' y ');
    lineas.push(`Señales del comité: ${frase}. Te digo a quién toca con «¿Cómo están las señales del comité?».`);
  }
  return lineas;
}

/** Sus citas con clientes desde hoy, pedidas a través de Faro: las confirmadas y las que esperan su respuesta. */
async function TusCitas({ hilos }: { hilos: Hilo[] }) {
  const dir = await directorio();
  const hoy = new Date().toISOString().slice(0, 10);
  const citas = hilos.filter((h) => h.cita && h.cita.estado !== 'otra_hora' && h.cita.inicio.slice(0, 10) >= hoy).sort((a, b) => a.cita!.inicio.localeCompare(b.cita!.inicio));
  if (!citas.length) return null;
  return (
    <section className="tarjeta" style={{ borderRadius: 26, padding: '20px 24px' }}>
      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Tus citas</h2>
      <p style={{ fontSize: 13, color: 'var(--gris)', margin: '4px 0 8px' }}>Las que te han pedido tus clientes a través de Hedge, en tus horas libres. Las confirmas tú; Hedge no reserva nada.</p>
      {citas.map((h) => {
        const c = h.cita!;
        const nombre = dir.usuario(h.cliente)?.nombre ?? h.cliente;
        return (
          <div key={h.id} className="fila-cita">
            <span className="mono chip-cita" data-estado={c.estado}>{c.estado === 'pedida' ? 'POR CONFIRMAR' : 'CONFIRMADA'}</span>
            <span style={{ flex: 1, minWidth: 0 }}><b>{nombre}</b>, {cuandoTexto(c.inicio).replace(/^el /, '')}, {MODOS[c.modo]}. <span style={{ color: 'var(--gris)' }}>«{c.tema}»</span></span>
            {c.estado === 'confirmada' && (
              <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <PedirAFaro texto={`Prepárame la reunión con ${nombre}`} plantilla={`reunion:${h.cliente}`}>Prepárame la reunión</PedirAFaro>
                {c.enlace && <a className="boton oscuro" href={c.enlace} target="_blank" rel="noopener noreferrer">Entrar</a>}
                <a className="boton" href={`/api/cita?hilo=${encodeURIComponent(h.id)}`} download>Al calendario</a>
              </span>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** Las próximas citas del calendario del banco (la gestora ve la página: abre el original). */
function Alertas({ clientes }: { clientes: { alias: string; eventos: DatosEventos | null }[] }) {
  const hoy = new Date().toISOString().slice(0, 10);
  const ev = clientes.find((c) => c.eventos)?.eventos;
  const citas = (ev?.proximos ?? []).filter((x) => x.fecha <= new Date(Date.parse(hoy) + 10 * 86_400_000).toISOString().slice(0, 10) && ['comite', 'banco_central'].includes(x.tipo));
  if (!citas.length) return null;
  const origen = citas[0]!.fuente;
  const fila = { display: 'flex', gap: 12, alignItems: 'baseline', padding: '10px 0', borderTop: '1px solid var(--linea)', fontSize: 14 } as const;
  const chip = (texto: string, fondo: string, color: string) => <span className="mono" style={{ flex: 'none', fontSize: 11, padding: '3px 8px', borderRadius: 8, background: fondo, color }}>{texto}</span>;
  return (
    <section className="tarjeta" style={{ borderRadius: 26, padding: '20px 24px' }}>
      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Lo que viene</h2>
      <p style={{ fontSize: 13, color: 'var(--gris)', margin: '4px 0 8px' }}>
        Las citas de los próximos días en el calendario del banco (publicado el {fecha(origen.publicado)}). Se pone al día solo cuando la entidad deja un informe nuevo, y el día de cada banco central sale de su calendario oficial. <a href="/fuentes#calendario" style={{ color: 'var(--acento-osc)' }}>Ver de dónde sale</a>.
      </p>
      {citas.map((x) => (
        <div key={x.fecha + x.evento} style={fila}>
          {chip(diaCita(x).toUpperCase(), 'var(--acento-claro)', 'var(--acento-osc)')}
          <span>
            <b>{x.evento}</b>: {x.esperamos.replace(/\.$/, '')}. <span style={{ color: 'var(--gris)' }}>{x.impacto.replace(/\.$/, '')}. Calendario del banco, p. {x.fuente.pagina}.</span>
            {x.aproximada && !!x.oficial?.length && <> <b style={{ fontWeight: 600 }}>Fecha oficial: {x.oficial.map((o) => `${o.nombre}, el ${fecha(o.fecha).slice(0, 5)}`).join('; ')}.</b></>}
          </span>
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
  nuevo: { texto: 'SIN LEER', fondo: 'var(--acento)', color: 'var(--sobre-acento)' },
  visto: { texto: 'LEÍDO', fondo: 'var(--acento-claro)', color: 'var(--acento-osc)' },
  respondido: { texto: 'CONTESTADO', fondo: 'var(--naranja-claro)', color: 'var(--naranja)' },
  confirmado: { texto: 'HECHO · LO TRAE EL EXTRACTO', fondo: 'var(--cian-claro)', color: 'var(--cian-osc)' },
} as const;

const MOTIVO: Record<string, string> = { pide_gestor: 'quiere hablar contigo', recomendacion: 'pide una recomendación', faltan_datos: 'faltan datos', queja: 'queja', otro: 'consulta' };

/** Un hilo con un cliente. «dentro» de «Tu semana» va sin su nombre (ya está encima) y abierto, para contestar ahí mismo. */
async function TarjetaHilo({ h, cartera, dentro = false }: { h: Hilo; cartera: string | null; dentro?: boolean }) {
  const dir = await directorio();
  const cu = dir.usuario(h.cliente);
  const e = ESTADO[h.estado];
  const pide = h.tipo === 'aviso' ? 'le escribiste tú' : h.tipo === 'propuesta' ? 'propone un cambio' : h.tipo === 'cita' ? 'pide una cita' : MOTIVO[h.motivo] ?? 'consulta';
  return (
    <details className={dentro ? 'hilo hilo-dentro' : 'tarjeta hilo'} open={dentro || h.estado === 'nuevo' || !!h.borrador} style={dentro ? undefined : { padding: 0, overflow: 'hidden', borderRadius: 26, boxShadow: h.estado === 'nuevo' ? '0 0 0 2px var(--acento), 0 24px 60px var(--sombra-acento)' : undefined }}>
      <summary style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: dentro ? '12px 16px' : '16px 22px' }}>
        {!dentro && <span className="avatar" style={{ width: 40, height: 40, boxShadow: 'none', cursor: 'default' }}>{cu?.iniciales ?? '?'}</span>}
        <span style={{ display: 'flex', flexDirection: 'column' }}>
          <b style={{ fontWeight: 600, fontSize: dentro ? 15 : 16 }}>{dentro ? pide.charAt(0).toUpperCase() + pide.slice(1) : `${cu?.nombre ?? h.cliente} · ${pide}`}</b>
          <span style={{ fontSize: 13, color: 'var(--gris)' }}>{h.tipo === 'aviso' ? 'Un aviso tuyo, enviado por Hedge' : h.cita ? `${cuandoTexto(h.cita.inicio).replace(/^el /, '')} · ${MODOS[h.cita.modo]}` : cartera ?? 'Todas sus carteras'}{h.tipo === 'propuesta' ? ` · ${h.motivo}` : ''}</span>
        </span>
        <span className="mono" style={{ marginLeft: 'auto', fontSize: 11, padding: '6px 12px', borderRadius: 12, background: e.fondo, color: e.color }}>{e.texto}</span>
        <span className="ultimo">{h.mensajes.at(-1)?.texto}</span>
      </summary>
      <div style={{ padding: '18px 22px 22px', display: 'flex', flexDirection: 'column', gap: 16, borderTop: '1px solid var(--linea)' }}>
        {h.mensajes.map((m) => (
          m.de === 'faro' ? (
            <div key={m.id} style={{ alignSelf: 'center', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, padding: '8px 14px', borderRadius: 14, background: 'var(--cian-claro)', color: 'var(--cian-osc)' }}>
              <span className="punto" /> {m.texto} <span className="mono" style={{ fontSize: 11 }}>· {hora(m.cuando)}</span>
              {m.evidencia && <BotonFuente compacto fuente={{ tipo: 'excel', fichero: m.evidencia.fichero, filas: m.evidencia.filas }} titulo="Lo que confirma el extracto" />}
            </div>
          ) : (
          <div key={m.id} style={{ alignSelf: m.de === 'gestor' ? 'flex-end' : 'flex-start', maxWidth: '82%', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="mono" style={{ fontSize: 11, color: 'var(--gris)', alignSelf: m.de === 'gestor' ? 'flex-end' : 'flex-start' }}>
              {m.de === 'gestor' ? (dir.usuario(m.quien)?.nombre ?? m.quien) : `${cu?.nombre ?? h.cliente}, por boca de Hedge`} · {hora(m.cuando)}{m.de === 'gestor' && m.entregado ? ' · visto en su chat' : ''}
            </span>
            <div style={{ fontSize: 15, lineHeight: 1.5, padding: '12px 16px', borderRadius: m.de === 'gestor' ? '20px 20px 6px 20px' : '20px 20px 20px 6px', background: m.de === 'gestor' ? 'var(--tinta)' : 'var(--fondo)', color: m.de === 'gestor' ? '#fff' : undefined }}>{m.texto}</div>
          </div>
          )
        ))}

        {h.propuesta && <DetallePropuesta d={h.propuesta.datos as DatosPropuesta} cifras={h.propuesta.cifras} />}

        {h.cita && (
          <div className="cita-pedida" data-estado={h.cita.estado}>
            <span className="mono">{h.cita.estado === 'pedida' ? 'CITA PEDIDA · EN UNA HORA LIBRE DE TU AGENDA' : h.cita.estado === 'confirmada' ? 'CITA CONFIRMADA' : 'HAS PROPUESTO OTRA HORA · ESTA QUEDA LIBRE'}</span>
            <b>{cuandoTexto(h.cita.inicio).replace(/^el /, '').replace(/^./, (x) => x.toUpperCase())} – {h.cita.fin.slice(11)} · {MODOS[h.cita.modo]}</b>
            <span>Tema: «{h.cita.tema}»</span>
            {h.cita.estado === 'confirmada' && (
              <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                <PedirAFaro texto={`Prepárame la reunión con ${cu?.nombre ?? h.cliente}`} plantilla={`reunion:${h.cliente}`}>Prepárame la reunión</PedirAFaro>
                <a className="boton" href={`/api/cita?hilo=${encodeURIComponent(h.id)}`} download>Añadir a mi calendario</a>
              </span>
            )}
          </div>
        )}

          <form action={responder} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input type="hidden" name="id" value={h.id} />
            <label htmlFor={`resp-${h.id}`} className="oculto">Tu respuesta a {cu?.nombre ?? h.cliente}</label>
            {h.borrador && (
              <span className="mono" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--acento-osc)' }}>
                <span className="punto" style={{ background: 'var(--acento)' }} />BORRADOR DE HEDGE · {hora(h.borrador.cuando)} · REVÍSALO Y ENVÍALO TÚ
              </span>
            )}
            <textarea key={h.borrador?.cuando ?? 'vacio'} defaultValue={h.borrador?.texto} id={`resp-${h.id}`} name="texto" maxLength={1200} rows={h.borrador ? 4 : 2} placeholder={h.cita?.estado === 'pedida' ? `Confirma sin escribir nada, o escribe la hora que propones a ${cu?.nombre.split(' ')[0] ?? 'tu cliente'}` : `Contesta a ${cu?.nombre.split(' ')[0] ?? 'tu cliente'}: le llegará a su chat con Hedge`} style={{ borderRadius: 18, border: '1px solid var(--linea)', padding: '12px 16px', fontFamily: 'inherit', fontSize: 14, resize: 'vertical' }} />
            {h.cita?.estado === 'pedida' && h.cita.modo === 'videollamada' && (
              <div className="enlace-cita">
                <input
                  type="url" name="enlace" maxLength={300} aria-label="Enlace de la videollamada (opcional)"
                  placeholder="Pega el enlace de la videollamada (Meet, Teams, Zoom…)"
                  pattern={`https://([a-zA-Z0-9\\-]+\\.)*(${SERVICIOS_VIDEOLLAMADA.map((x) => x.replace(/\./g, '\\.')).join('|')})/.*`}
                  title="Tiene que ser un enlace https de Meet, Teams, Zoom, Webex o Whereby"
                />
                <small>{cu?.nombre.split(' ')[0] ?? 'Tu cliente'} lo verá como un botón para entrar, en su chat y en su calendario.</small>
              </div>
            )}
            {h.cita?.estado !== 'pedida' && (
              <div className="compromiso-hilo">
                <input name="compromiso" maxLength={200} placeholder={`Si te comprometes a algo, escríbelo (lo leerá ${cu?.nombre.split(' ')[0] ?? 'tu cliente'} y Hedge lo vigila)`} aria-label="Compromiso (opcional)" />
                <input type="date" name="vence" min={new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)} aria-label="Antes del" />
              </div>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              {h.cita?.estado === 'pedida' ? (
                <>
                  <button className="boton primario" formAction={confirmarCita}>Confirmar la cita</button>
                  <button className="boton" formAction={otraHora} formNoValidate>Proponer otra hora</button>
                </>
              ) : <button className="boton primario">Responder</button>}
              <BotonGmailCampo
                campoId={`resp-${h.id}`}
                asunto={`Hedge · ${cu?.nombre ?? h.cliente} · ${pide}`}
                saludo={`Hola ${cu?.nombre.split(' ')[0] ?? ''},\n\n`}
              />
              {h.estado === 'nuevo' && <button className="boton" formAction={marcarVisto} style={{ color: 'var(--gris)' }}>Marcar como leído</button>}
            </div>
          </form>

        {/* El registro de pasos (MiFID II) se ve al abrir el hilo en «Ya contestado»; dentro de «Tu semana» sobra. */}
        {!dentro && (
          <ol className="mono" style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--gris)', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {h.historial.map((p, i) => (
              <li key={i}>{hora(p.cuando)} · {ESTADO[p.estado].texto.toLowerCase()} · {p.quien}</li>
            ))}
          </ol>
        )}
      </div>
    </details>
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
async function ResumenFuentes() {
  const f = (await carpeta()) ?? { ficheros: [], errorFichas: null, ultimaSincronizacion: null };
  const ficheros = f.ficheros;
  const mal = ficheros.filter((x) => x.estado !== 'cargado').length + (f.errorFichas ? 1 : 0);
  return (
    <a href="/fuentes" className="tarjeta" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 14px', textDecoration: 'none', color: 'inherit', padding: '16px 24px' }}>
      <span className="punto" style={mal ? { background: 'var(--naranja)' } : undefined} />
      <b style={{ fontWeight: 600 }}>Datos de la entidad</b>
      <span style={{ fontSize: 14, color: 'var(--gris)' }}>
        {ficheros.length} {ficheros.length === 1 ? 'fichero' : 'ficheros'} en la carpeta de entrada · {mal ? `${mal} por revisar` : 'todo cargado y cuadrado'}
        {f.ultimaSincronizacion ? ` · mirado a las ${new Date(f.ultimaSincronizacion).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })}` : ''}
      </span>
      <span style={{ marginLeft: 'auto', fontSize: 14, color: 'var(--acento)', fontWeight: 600 }}>Ver fuentes →</span>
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

/** «A», «A y B», «A, B y C». */
function enLista(xs: string[]): string {
  return xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`;
}
