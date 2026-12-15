import { datosPanel } from '@/lib/faro';
import { eur, eurPartes, fecha, pct, SERVICIO } from '@/lib/formato';
import { nombreTrimestre, trimestreDe } from 'faro/herramientas';
import type { Posicion, Resumen } from '@/lib/tipos';
import { PedirAFaro } from './PedirAFaro';
import { type Capsula, type Mov, type Producto, TuCartera } from './TuCartera';
import { TusAvisos } from './TusAvisos';
import { TusObjetivos } from './TusObjetivos';

type Obj = Record<string, any>;
const CLASES = ['renta_variable', 'renta_fija', 'liquidez', 'alternativos', 'oro'];
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const COLOR_SERVICIO: Record<string, string> = { asesorada: 'var(--acento)', no_asesorada: 'var(--cian)', discrecional: 'var(--tinta)' };
const mes = (iso: string) => `${MES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

function Euros({ v, tam }: { v: string; tam: number | string }) {
  const p = eurPartes(v);
  return (
    <span className="cifra-grande" style={{ fontSize: tam }}>
      {p.entero}
      <span className="cent">{p.resto}</span>
    </span>
  );
}

/** La evolución del valor frente a lo aportado, a fin de cada mes (herramienta `evolucion`). Sin ejes: es un vistazo. */
function Linea({ puntos }: { puntos: { fecha: string; valor: string; aportado: string }[] }) {
  const W = 600, H = 120, M = 6;
  const todos = puntos.flatMap((p) => [Number(p.valor), Number(p.aportado)]);
  const min = Math.min(...todos), max = Math.max(...todos);
  const x = (j: number) => M + (j * (W - 2 * M)) / (puntos.length - 1);
  const y = (v: number) => M + (1 - (v - min) / (max - min || 1)) * (H - 2 * M);
  const camino = (k: 'valor' | 'aportado') => puntos.map((p, j) => `${j ? 'L' : 'M'}${x(j).toFixed(1)},${y(Number(p[k])).toFixed(1)}`).join(' ');
  const valor = camino('valor');
  const fin = y(Number(puntos.at(-1)!.valor));
  return (
    <figure style={{ margin: '20px 0 0' }} aria-label="Cómo ha ido tu cartera, mes a mes">
      <div className="lienzo-hero">
        <svg viewBox={`0 0 ${W} ${H}`} className="linea-hero" preserveAspectRatio="none" role="img">
          <defs>
            <linearGradient id="area-hero" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--acento)" stopOpacity="0.16" />
              <stop offset="1" stopColor="var(--acento)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path className="area-hero" d={`${valor} L${x(puntos.length - 1)},${H} L${x(0)},${H} Z`} fill="url(#area-hero)" />
          <path d={camino('aportado')} fill="none" stroke="var(--gris-claro)" strokeWidth="1.5" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" />
          <path className="trazo-hero" d={valor} fill="none" stroke="var(--acento)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" pathLength={1} />
        </svg>
        {/* El punto de hoy va fuera del SVG: dentro se deformaría al estirarlo. */}
        <i className="hoy-hero" style={{ left: `${(x(puntos.length - 1) / W) * 100}%`, top: `${(fin / H) * 100}%` }} aria-hidden="true" />
      </div>
      <figcaption className="mono pie-hero">
        <span>{mes(puntos[0]!.fecha)}</span>
        <span className="leyenda-hero">
          <span><i style={{ width: 12, height: 3, borderRadius: 2, background: 'var(--acento)' }} />Valor</span>
          <span><i style={{ width: 12, height: 0, borderTop: '2px dashed var(--gris-claro)' }} />Lo que has aportado</span>
        </span>
        <span>{mes(puntos.at(-1)!.fecha)}</span>
      </figcaption>
    </figure>
  );
}

/**
 * Arriba del chat: cuánto vale su cartera, cuánto lleva ganado y cómo ha ido. Como en Tuyo, el saldo grande y los céntimos
 * en gris. Todo sale de las herramientas (el motor), no de la página.
 */
export async function Hero({ cliente, nombre }: { cliente: string; nombre: string }) {
  const resumen = await datosPanel<Resumen>(cliente, 'resumen_cartera');
  if (!resumen) return null;
  const varias = resumen.carteras.length > 1;
  const k = resumen.carteras[0]!;
  const rent = varias ? null : await datosPanel<Obj>(cliente, 'rentabilidad');
  const evo = varias ? null : await datosPanel<{ puntos: { fecha: string; valor: string; aportado: string }[] }>(cliente, 'evolucion');
  const anual = rent && Number(rent.dias) >= 365;
  const valor = varias ? resumen.valorTotal! : k.valor;
  const plazo = anual ? 'al año' : `en ${rent?.dias} días`;
  return (
    <section className="tarjeta hero">
      {/* «Cliente B» es un alias, no un nombre: entonces, solo «Hola». */}
      <p className="saludo-hero">Hola{/^cliente\b/i.test(nombre) ? '' : `, ${nombre.split(' ')[0]}`}. {varias ? 'Tus carteras valen' : 'Tu cartera vale'}</p>
      <div style={{ marginTop: 4 }}><Euros v={valor} tam={valor.length > 9 ? 'clamp(34px, 9vw, 42px)' : 'clamp(40px, 11vw, 54px)'} /></div>
      {!varias && k.resultado && (
        <p className={`resultado-hero${k.resultado.startsWith('-') ? ' baja' : ''}`}>
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2 L10.5 9.5 H1.5 Z" fill="currentColor" /></svg>
          <b>{eur(k.resultado, true)}</b> desde que empezaste
        </p>
      )}
      {/* Lo de su dinero (TIR) y lo de sus productos (TWR), lado a lado: al tocar el segundo, Hedge explica la diferencia sin modelo. */}
      {rent?.tirAnual && (
        <div className="datos-hero">
          <div>
            <span>{rent.productos ? 'Tu dinero' : 'Rentabilidad'}</span>
            <b>{pct(anual ? rent.tirAnual : rent.tirPeriodo)}</b>
            <small>{plazo}</small>
          </div>
          {rent.productos && (
            <PedirAFaro texto="¿Me ha salido bien el momento de aportar?" plantilla="momento" className="dato-boton">
              <span>Tus productos <i aria-hidden="true">›</i></span>
              <b>{pct(anual ? rent.productos.anual : rent.productos.periodo)}</b>
              <small>{plazo}</small>
            </PedirAFaro>
          )}
        </div>
      )}
      {/* Con varias carteras: una barra con lo que pesa cada una (sin cifras: el detalle está debajo, en «Tus carteras»). */}
      {varias && (
        <div className="carteras-hero">
          <div className="barra-carteras" aria-hidden="true">
            {resumen.carteras.map((c) => <i key={c.id} style={{ flexGrow: Number(c.valor), background: COLOR_SERVICIO[c.servicio] }} />)}
          </div>
          <ul>
            {resumen.carteras.map((c) => <li key={c.id}><span className="punto" style={{ background: COLOR_SERVICIO[c.servicio] }} />{SERVICIO[c.servicio]}</li>)}
          </ul>
        </div>
      )}
      {evo && evo.puntos.length >= 4 && <Linea puntos={evo.puntos} />}
      <p className="mono fuente-hero">Datos a {fecha(k.fechaDatos)} · {k.fuente}</p>
    </section>
  );
}

/** «Tu cartera»: clases, productos y movimientos, y quién es su gestora. */
export async function Panel({ cliente, gestora, porSuCuenta }: { cliente: string; gestora: string | null; porSuCuenta: boolean }) {
  const resumen = await datosPanel<Resumen & { carteras: (Resumen['carteras'][number] & Obj)[] }>(cliente, 'resumen_cartera');
  if (!resumen) return <section className="tarjeta">No hay datos de este cliente.</section>;
  const varias = resumen.carteras.length > 1;
  const k = resumen.carteras[0]!;
  const posiciones = varias ? null : await datosPanel<{ posiciones: Posicion[] }>(cliente, 'posiciones');
  // Los últimos movimientos: los de los cuatro meses antes de la fecha de los datos.
  const desde = new Date(new Date(k.fechaDatos).getTime() - 120 * 864e5).toISOString().slice(0, 10);
  const movs = varias ? null : await datosPanel<{ movimientos: Obj[] }>(cliente, 'movimientos', { desde });

  const capsulas: Capsula[] = !varias && k.importePorClase
    ? CLASES.filter((c) => k.importePorClase[c] && k.importePorClase[c] !== '0.00').map((c) => ({ clase: c, importe: k.importePorClase[c], peso: k.porClase?.[c] ?? '0' }))
    : [];
  // La ficha de cada producto (riesgo del KID), si la entidad la ha pasado.
  const costes = varias ? null : await datosPanel<{ carteras: { productos?: { isin: string; riesgo: number }[] }[] }>(cliente, 'costes_cartera');
  const riesgo = new Map((costes?.carteras[0]?.productos ?? []).map((p) => [p.isin, p.riesgo]));
  const productos: Producto[] = [...(posiciones?.posiciones ?? [])]
    .sort((a, b) => Number(b.valor) - Number(a.valor))
    .map((p) => ({
      isin: p.isin, nombre: p.nombre ?? p.producto, tipo: p.tipo, clase: p.clase, valor: p.valor, peso: p.peso, latente: p.latente ?? null, rentabilidad: p.rentabilidad ?? null,
      ...(p.grupo !== undefined ? { grupo: p.grupo } : {}),
      ...(riesgo.has(p.isin) ? { riesgo: riesgo.get(p.isin)! } : {}),
    }));
  const movimientos: Mov[] = (movs?.movimientos ?? []).slice(-8).reverse()
    .map((m) => ({ fila: m.fila, fecha: m.fecha, tipo: m.tipo, producto: m.producto, importe: m.importe }));
  // Lo que Hedge recuerda (decisión 60): sus objetivos vigilados y lo que le ha prometido su gestora.
  const memoria = await datosPanel<{ objetivos: Obj[]; compromisos: Obj[]; vigias?: Obj[]; comparten?: string }>(cliente, 'objetivos');
  // Todas sus entidades juntas (decisión 77): solo si ha traído lo que tiene en otra.
  const entidades = await datosPanel<{ total: string; entidades: Obj[]; repetidos: Obj[] }>(cliente, 'todas_mis_entidades');
  // El acta de su última reunión con la gestora (decisión 76): la misma hoja que ve ella.
  const reunion = porSuCuenta ? null : (await datosPanel<{ acta: Obj | null }>(cliente, 'acta_reunion'))?.acta ?? null;
  // Su próxima cita con la gestora (decisión 81): cuándo, cómo y, si ella lo ha puesto, el enlace para entrar.
  const hoy = new Date().toISOString().slice(0, 10);
  const hilos = gestora ? (await datosPanel<{ hilos: { hilo: string; cita?: { inicio: string; cuando: string; modo: string; estado: string; enlace?: string } }[] }>(cliente, 'mensajes_gestor'))?.hilos ?? [] : [];
  const proxima = hilos.filter((h) => h.cita && h.cita.estado !== 'el gestor propone otra hora' && h.cita.inicio.slice(0, 10) >= hoy).sort((a, b) => a.cita!.inicio.localeCompare(b.cita!.inicio))[0];
  const cita = proxima?.cita ? { hilo: proxima.hilo, cuando: proxima.cita.cuando, modo: proxima.cita.modo, confirmada: proxima.cita.estado === 'confirmada', ...(proxima.cita.enlace ? { enlace: proxima.cita.enlace } : {}) } : null;
  return (
    <>
    <TuCartera
      capsulas={capsulas} productos={productos} movimientos={movimientos} gestora={gestora} porSuCuenta={porSuCuenta} cita={cita}
      carteras={resumen.carteras.map((c) => ({ id: c.id, nombre: c.nombre, servicio: SERVICIO[c.servicio], valor: c.valor, ...(c.rentabilidadAnioPct ? { rentabilidadAnioPct: c.rentabilidadAnioPct } : {}) }))}
      fuente={`${k.fuente} · datos a ${fecha(k.fechaDatos)}`}
      informe={k.fechaDatos ? (!varias && k.aportadoNeto
        ? { titulo: `Informe del ${nombreTrimestre(trimestreDe(k.fechaDatos))}`, detalle: 'En PDF: el trimestre, tu reparto, tus productos y lo que te cuestan, con cada cifra y de dónde sale.' }
        : { titulo: varias ? 'Informe de tus carteras' : 'Informe de tu cartera', detalle: `En PDF: la foto a ${fecha(k.fechaDatos)}, con cada cifra y de dónde sale.` }) : null}
    />
    {entidades && (
      <section className="tarjeta objetivos entidades" aria-labelledby="titulo-entidades">
        <div className="objetivos-cabeza">
          <h2 id="titulo-entidades">Todas tus entidades</h2>
          <PedirAFaro className="boton" texto="¿Cuánto tengo entre todas mis entidades?" plantilla="entidades">Verlo junto</PedirAFaro>
        </div>
        <div className="entidades-barra" aria-hidden="true">
          {entidades.entidades.map((e) => <i key={e.entidad} data-otra={e.deOtra ? '' : undefined} style={{ flexGrow: Number(e.valor) }} />)}
        </div>
        <ul className="entidades-lista">
          {entidades.entidades.map((e) => (
            <li key={e.entidad} data-otra={e.deOtra ? '' : undefined}>
              <span><i aria-hidden="true" />{e.entidad}{e.deOtra && <small>La has traído tú{gestora ? ` · ${gestora.split(' ')[0]} no la ve` : ''}</small>}</span>
              <b className="mono">{eur(e.valor)}</b>
              <small className="mono">{pct(e.peso)}</small>
            </li>
          ))}
        </ul>
        <p className="objetivos-nota">
          {entidades.repetidos.length === 0 ? 'No tienes ningún producto repetido entre entidades.'
            : entidades.repetidos.length === 1 ? `Tienes un producto repetido: ${entidades.repetidos[0]!.nombre} (${pct(entidades.repetidos[0]!.peso)} de todo).`
              : `Tienes ${entidades.repetidos.length} productos repetidos. El mayor, ${entidades.repetidos[0]!.nombre}: ${pct(entidades.repetidos[0]!.peso)} de todo.`}
          {' '}Hedge suma lo que hay; no te dice dónde tener el dinero.
        </p>
      </section>
    )}
    {reunion && (
      <section className="tarjeta objetivos reunion" aria-labelledby="titulo-reunion">
        <div className="objetivos-cabeza">
          <h2 id="titulo-reunion">Tu última reunión</h2>
          <a className="boton" href={reunion.enlace}>Ver el acta</a>
        </div>
        <p className="objetivos-nota">Con {gestora ?? 'tu gestora'}, el {fecha(reunion.fecha)}. El acta es la misma hoja para los dos: tus cifras de aquel día, lo que hablasteis y lo acordado.</p>
        {(reunion.acuerdos as Obj[]).length > 0 && (
          <ul className="reunion-acuerdos">
            {(reunion.acuerdos as Obj[]).map((a, i) => (
              <li key={i} data-estado={a.estado}>
                <span>{a.quien === 'gestora' ? (gestora ?? 'Tu gestora') : 'Tú'}</span>
                {a.texto}
                <small>{a.estado === 'hecho' ? 'Hecho' : a.estado === 'vencido' ? 'Fuera de plazo' : a.estado === 'retirado' ? 'Retirado' : a.para ? `Antes del ${fecha(a.para)}` : ''}</small>
              </li>
            ))}
          </ul>
        )}
        <PedirAFaro className="boton reunion-preguntar" texto="¿Qué quedamos en la reunión?" plantilla="acta">¿Qué quedamos?</PedirAFaro>
      </section>
    )}
    {memoria && <TusObjetivos objetivos={memoria.objetivos} compromisos={memoria.compromisos} porSuCuenta={porSuCuenta} fechaDatos={k.fechaDatos ?? null} {...(memoria.comparten ? { comparten: memoria.comparten } : {})} />}
    {/* Sus vigías (decisión 73): solo con extracto, que es con lo que se comprueban. Son suyos: la gestora no los ve. */}
    {memoria && !varias && k.aportadoNeto && <TusAvisos vigias={memoria.vigias ?? []} carteras={[{ id: k.id, nombre: k.nombre }]} productos={productos.map((p) => ({ isin: p.isin, nombre: p.nombre }))} conGestora={!porSuCuenta} />}
    </>
  );
}
