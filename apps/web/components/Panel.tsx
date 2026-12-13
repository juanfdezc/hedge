import { datosPanel } from '@/lib/faro';
import { eur, eurPartes, fecha, pct, SERVICIO } from '@/lib/formato';
import { nombreTrimestre, trimestreDe } from 'faro/herramientas';
import type { Posicion, Resumen } from '@/lib/tipos';
import { PedirAFaro } from './PedirAFaro';
import { type Capsula, type Mov, type Producto, TuCartera } from './TuCartera';
import { TusObjetivos } from './TusObjetivos';

type Obj = Record<string, any>;
const CLASES = ['renta_variable', 'renta_fija', 'liquidez', 'alternativos', 'oro'];
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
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
  return (
    <figure style={{ margin: '18px 0 0' }} aria-label="Cómo ha ido tu cartera, mes a mes">
      <svg viewBox={`0 0 ${W} ${H}`} className="linea-hero" preserveAspectRatio="none" role="img">
        <path d={`${valor} L${x(puntos.length - 1)},${H} L${x(0)},${H} Z`} fill="var(--acento)" opacity="0.08" />
        <path d={camino('aportado')} fill="none" stroke="var(--gris-claro)" strokeWidth="2" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
        <path className="trazo-hero" d={valor} fill="none" stroke="var(--acento)" strokeWidth="3" vectorEffect="non-scaling-stroke" pathLength={1} />
      </svg>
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
  return (
    <section className="tarjeta hero">
      {/* «Cliente B» es un alias, no un nombre: entonces, solo «Hola». */}
      <p style={{ fontSize: 15, color: 'var(--gris)' }}>Hola{/^cliente\b/i.test(nombre) ? '' : `, ${nombre.split(' ')[0]}`}. {varias ? 'Tus carteras valen' : 'Tu cartera vale'}</p>
      <div style={{ marginTop: 4 }}><Euros v={valor} tam={valor.length > 9 ? 'clamp(34px, 9vw, 42px)' : 'clamp(40px, 11vw, 54px)'} /></div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
        {!varias && k.resultado && (
          <span className="chip" style={{ background: k.resultado.startsWith('-') ? 'var(--naranja-claro)' : 'var(--cian-claro)', color: k.resultado.startsWith('-') ? 'var(--naranja)' : 'var(--cian-osc)' }}>
            {eur(k.resultado, true)} desde que empezaste
          </span>
        )}
        {rent?.tirAnual && <span className="chip">{rent.productos ? 'Tu dinero: ' : ''}{anual ? `${pct(rent.tirAnual)} al año` : `${pct(rent.tirPeriodo)} en ${rent.dias} días`}</span>}
        {/* Lo de sus productos (TWR), separado de lo de su dinero: al tocarlo, Hedge explica la diferencia sin modelo. */}
        {rent?.productos && (
          <PedirAFaro texto="¿Me ha salido bien el momento de aportar?" plantilla="momento" className="chip chip-boton">
            Tus productos: {pct(anual ? rent.productos.anual : rent.productos.periodo)}{anual ? ' al año' : ''} <span aria-hidden="true">›</span>
          </PedirAFaro>
        )}
        {varias && resumen.carteras.map((c) => <span key={c.id} className="chip">{SERVICIO[c.servicio]} · {eur(c.valor)}</span>)}
      </div>
      {evo && evo.puntos.length >= 4 && <Linea puntos={evo.puntos} />}
      <p className="mono" style={{ marginTop: 12, fontSize: 11, color: 'var(--gris)' }}>Datos a {fecha(k.fechaDatos)} · {k.fuente}</p>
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
      isin: p.isin, nombre: p.nombre, tipo: p.tipo, clase: p.clase, valor: p.valor, peso: p.peso, latente: p.latente, rentabilidad: p.rentabilidad ?? null,
      ...(riesgo.has(p.isin) ? { riesgo: riesgo.get(p.isin)! } : {}),
    }));
  const movimientos: Mov[] = (movs?.movimientos ?? []).slice(-8).reverse()
    .map((m) => ({ fila: m.fila, fecha: m.fecha, tipo: m.tipo, producto: m.producto, importe: m.importe }));
  // Lo que Hedge recuerda (decisión 60): sus objetivos vigilados y lo que le ha prometido su gestora.
  const memoria = await datosPanel<{ objetivos: Obj[]; compromisos: Obj[]; comparten?: string }>(cliente, 'objetivos');
  return (
    <>
    <TuCartera
      capsulas={capsulas} productos={productos} movimientos={movimientos} gestora={gestora} porSuCuenta={porSuCuenta}
      carteras={resumen.carteras.map((c) => ({ id: c.id, nombre: c.nombre, servicio: SERVICIO[c.servicio], valor: c.valor, ...(c.rentabilidadAnioPct ? { rentabilidadAnioPct: c.rentabilidadAnioPct } : {}) }))}
      fuente={`${k.fuente} · datos a ${fecha(k.fechaDatos)}`}
      informe={k.fechaDatos ? (!varias && k.aportadoNeto
        ? { titulo: `Informe del ${nombreTrimestre(trimestreDe(k.fechaDatos))}`, detalle: 'En PDF: el trimestre, tu reparto, tus productos y lo que te cuestan, con cada cifra y de dónde sale.' }
        : { titulo: varias ? 'Informe de tus carteras' : 'Informe de tu cartera', detalle: `En PDF: la foto a ${fecha(k.fechaDatos)}, con cada cifra y de dónde sale.` }) : null}
    />
    {memoria && <TusObjetivos objetivos={memoria.objetivos} compromisos={memoria.compromisos} porSuCuenta={porSuCuenta} fechaDatos={k.fechaDatos ?? null} {...(memoria.comparten ? { comparten: memoria.comparten } : {})} />}
    </>
  );
}
