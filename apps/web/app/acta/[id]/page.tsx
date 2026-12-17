import { type Cifra, FuentesCliente, Registro, textoEvidencia, verActa } from 'faro/herramientas';
import { eur, fecha, pct, SERVICIO } from 'faro/formato';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Fragment } from 'react';
import { Marca } from '@/components/Mascota';
import { EnlaceGmail } from '@/components/BotonGmail';
import { datos } from '@/lib/servidor';
import { directorio, inicioDe, leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Acta de la reunión · Hedge', robots: { index: false, follow: false } };

const valor = (c: { valor: string; unidad: string }) => (c.unidad === 'EUR' ? eur(c.valor) : c.unidad === '%' ? pct(c.valor) : c.valor.replace('.', ','));
const ESTADO: Record<string, string> = { hecho: 'Hecho', pendiente: 'Pendiente', vence_pronto: 'Vence pronto', vencido: 'Fuera de plazo', retirado: 'Retirado', escrito: 'Queda escrito' };

/** Lo hablado, con lo que se dijo y no sale de los datos marcado. */
function Hablado({ texto, sueltas }: { texto: string; sueltas: string[] }) {
  if (!sueltas.length) return <p>{texto}</p>;
  const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const trozos = texto.split(new RegExp(`(${sueltas.map(escapar).join('|')})`, 'g'));
  return <p>{trozos.map((t, i) => (sueltas.includes(t) ? <mark key={i} className="acta-dicho" title="Se dijo en la reunión: no sale de los datos del banco">{t}</mark> : <Fragment key={i}>{t}</Fragment>))}</p>;
}

/**
 * El acta de una reunión (decisión 76): la misma hoja para el cliente y su gestora. Las cifras son las de aquel día, cada una
 * con su fuente; lo que prometió la gestora lleva su estado de hoy. Nadie más la ve.
 */
export default async function PaginaActa({ params }: { params: Promise<{ id: string }> }) {
  const dir = await directorio();
  const { id } = await params;
  const s = await leerSesion();
  if (!s) redirect('/empezar');
  const d = await datos();
  const acta = (await d.actas?.una(id)) ?? null;
  const esCliente = s.rol === 'cliente' && acta?.cliente === s.usuario;
  const esGestora = s.rol === 'gestor' && acta?.gestor === s.usuario && dir.clientesDe(s.usuario).includes(acta.cliente);
  // El acta de otro responde igual que una que no existe.
  if (!acta || (!esCliente && !esGestora)) {
    return (
      <main className="sello-pagina">
        <header className="sello-cabeza"><Marca tam={30} href={inicioDe(s.rol)} /></header>
        <section className="tarjeta sello-fuera"><h1>Esta acta no existe</h1><p>Solo la ven el cliente de la reunión y su gestora.</p></section>
      </main>
    );
  }
  if (esCliente) await d.actas?.marcarVista(s.usuario, id);
  const reg = new Registro(`acta.${acta.id}`);
  const vista = await verActa(d, acta, new Date().toISOString().slice(0, 10), reg);
  const ficha = (await d.cliente(acta.cliente))!;
  const fuentes = esCliente ? await FuentesCliente.crear(d, ficha) : null;
  // Las cifras de la hoja van las primeras en el registro, en el mismo orden.
  const explicar = (c: Cifra) => (fuentes ? fuentes.explicar(c) : c.evidencias.map(textoEvidencia));
  let n = 0;
  const cliente = dir.usuario(acta.cliente)?.nombre ?? acta.cliente;
  const gestora = dir.usuario(acta.gestor)?.nombre ?? acta.gestor;
  const nombre = cliente.split(' ')[0];
  const lineasAcuerdos = vista.acuerdos.map((a) => `- ${a.quien === 'gestora' ? gestora : cliente}: ${a.texto}${a.para ? ` (antes del ${fecha(a.para)})` : ''} [${ESTADO[a.estado] ?? a.estado}]`);
  const lineasCifras = vista.hoja.flatMap((h) => h.cifras.slice(0, 6).map((c) => `- ${c.etiqueta}: ${valor(c)}`));
  const cuerpoActa = [
    `Acta de la reunión del ${fecha(acta.fecha)} (${cliente} y ${gestora})`,
    '',
    'Lo que se habló:',
    vista.resumen,
    ...(lineasAcuerdos.length ? ['', 'Lo acordado:', ...lineasAcuerdos] : []),
    ...(lineasCifras.length ? ['', 'Cifras principales de aquel día:', ...lineasCifras] : []),
  ].join('\n');
  return (
    <main className="sello-pagina acta-pagina">
      <header className="sello-cabeza">
        <Marca tam={30} href={inicioDe(s.rol)} />
        <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <EnlaceGmail asunto={`Acta de la reunión · ${fecha(acta.fecha)}`} cuerpo={cuerpoActa} etiqueta="Enviar por Gmail" />
          <Link className="boton" href={inicioDe(s.rol)}>Volver</Link>
        </span>
      </header>

      <section className="tarjeta acta-cabeza">
        <p className="acta-sobre mono">ACTA DE LA REUNIÓN</p>
        <h1>{fecha(acta.fecha)} · {esCliente ? `Tú y ${gestora}` : `${cliente} y tú`}</h1>
        <p className="acta-igual"><i aria-hidden="true" />{esCliente ? `${gestora} ve esta misma hoja` : `${nombre} ve esta misma hoja`}, y no se puede cambiar después de guardarla.</p>
        {esGestora && <p className="acta-vista">{acta.vista ? `${nombre} la abrió el ${fecha(acta.vista.slice(0, 10))}.` : `${nombre} aún no la ha abierto.`}</p>}
      </section>

      <section className="tarjeta" aria-labelledby="t-hablado">
        <h2 id="t-hablado">Lo que se habló</h2>
        <Hablado texto={vista.resumen} sueltas={vista.sinComprobar} />
        {vista.sinComprobar.length > 0 && <p className="acta-aviso"><mark className="acta-dicho">Lo marcado</mark> se dijo en la reunión y no sale de los datos del banco: Hedge no lo ha comprobado.</p>}
      </section>

      <section className="tarjeta" aria-labelledby="t-acordado">
        <h2 id="t-acordado">Lo acordado</h2>
        {vista.acuerdos.length ? (
          <ul className="acta-acuerdos">
            {vista.acuerdos.map((a, i) => (
              <li key={i} data-estado={a.estado}>
                <span className="acta-quien">{a.quien === 'gestora' ? (esCliente ? gestora : 'Tú') : esCliente ? 'Tú' : nombre}</span>
                <span className="acta-que">{a.texto}{a.para && <small>Antes del {fecha(a.para)}{'como' in a && a.como ? ` · ${a.como}` : ''}</small>}</span>
                <span className="acta-estado">{ESTADO[a.estado] ?? a.estado}</span>
              </li>
            ))}
          </ul>
        ) : <p className="vacio">No quedó ningún acuerdo apuntado.</p>}
        <p className="acta-aviso">Lo que promete {esCliente ? gestora : 'la gestora'} lo vigila Hedge y aquí sale su estado de hoy. Lo {esCliente ? 'tuyo' : `de ${nombre}`} queda escrito: Hedge no lo vigila ni hace ninguna operación.</p>
      </section>

      <section className="tarjeta sello-cifras" aria-labelledby="t-hoja">
        <h2 id="t-hoja">Las cifras de aquel día</h2>
        <p className="acta-aviso" style={{ marginTop: 0 }}>Calculadas por Hedge con los datos del banco el día de la reunión. Las de hoy pueden ser otras.</p>
        {vista.hoja.map((h) => {
          // La fuente que más se repite en la cartera se dice una vez, abajo; en cada cifra, solo si es otra.
          const filas = h.cifras.map((c) => ({ c, cifra: reg.cifras[n++]! })).map((x) => ({ ...x, fuentes: explicar(x.cifra).slice(1) }));
          const veces = new Map<string, number>();
          for (const f of filas) veces.set(f.fuentes.join('|'), (veces.get(f.fuentes.join('|')) ?? 0) + 1);
          const comun = [...veces].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
          return (
            <div key={h.cartera} className="acta-cartera">
              {vista.hoja.length > 1 && <h3>{h.nombre} <small>· {SERVICIO[h.servicio].toLowerCase()}</small></h3>}
              <ul>
                {filas.map(({ c, cifra, fuentes: fs }) => (
                  <li key={cifra.id}>
                    <div><span>{c.etiqueta}</span><b className="mono">{valor(c)}</b></div>
                    {fs.join('|') !== comun && fs.map((f) => <small key={f}>{f}</small>)}
                  </li>
                ))}
              </ul>
              {comun && <p className="acta-fuente">De dónde salen{veces.size > 1 ? ', si no se dice otra cosa' : ''}: {comun.split('|').join(' ')}</p>}
              {h.fechaDatos && <p className="mono sello-huella">Datos del banco a {fecha(h.fechaDatos)}</p>}
            </div>
          );
        })}
      </section>

      <p className="mono acta-huella" data-ok={vista.entera}>{vista.entera ? 'El acta está entera' : 'El acta no cuadra con su huella'} · huella {acta.huella.slice(0, 16)}</p>
    </main>
  );
}
