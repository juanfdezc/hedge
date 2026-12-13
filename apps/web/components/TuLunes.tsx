import { Fragment } from 'react';
import type { Lunes, NotaLunes } from 'faro/lunes';
import type { TipoMotivo } from 'faro/herramientas';
import { PedirAFaro } from '@/components/PedirAFaro';
import { fecha } from '@/lib/formato';

const ETIQUETA: Record<TipoMotivo, { texto: string; tono: string }> = {
  mensaje: { texto: 'MENSAJE', tono: 'urgente' },
  compromiso_vencido: { texto: 'COMPROMISO VENCIDO', tono: 'urgente' },
  compromiso: { texto: 'COMPROMISO', tono: 'memoria' },
  cita: { texto: 'CITA', tono: 'urgente' },
  fuera_de_perfil: { texto: 'FUERA DE PERFIL', tono: 'perfil' },
  le_cuesta: { texto: 'LE CUESTA', tono: 'suave' },
  momento: { texto: 'MOMENTO', tono: 'suave' },
  comite: { texto: 'COMITÉ', tono: 'suave' },
  fiscal: { texto: 'IMPUESTOS', tono: 'suave' },
  supuesto: { texto: 'SUPUESTO', tono: 'suave' },
};

/** La nota con sus cifras subrayadas: cada una dice su fuente al pasar por encima. Los alias se leen con su nombre. */
function Nota({ nota, nombres }: { nota: NotaLunes; nombres: Record<string, string> }) {
  const conNombre = (t: string) => Object.entries(nombres).reduce((s, [a, n]) => s.replaceAll(a, n), t);
  const partes: React.ReactNode[] = [];
  let ultimo = 0;
  for (const m of nota.marcado.matchAll(/⟦([^⟧]+)⟧(.*?)⟦\/⟧/g)) {
    partes.push(conNombre(nota.marcado.slice(ultimo, m.index)));
    const c = nota.cifras.find((x) => x.nombre === m[1]);
    partes.push(<span key={m.index} className="cifra-lunes" title={c ? `${c.etiqueta}. ${c.fuente}` : undefined}>{m[2]}</span>);
    ultimo = m.index! + m[0].length;
  }
  partes.push(conNombre(nota.marcado.slice(ultimo)));
  return <p className="nota-lunes">{partes.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</p>;
}

const iniciales = (n: string) => n.split(/\s+/).map((p) => p.charAt(0)).join('').replace(/[^A-Za-zÁÉÍÓÚÑ]/g, '').slice(0, 2).toUpperCase();
const sinPunto = (t: string) => t.replace(/\.$/, '');

/**
 * «Tu semana» (decisión 63): quién te necesita esta semana, en el orden que pone el código. Cada cliente, con sus motivos en
 * una lista (el primero es por dónde empezar) y, si Hedge la escribió de noche con la API por lotes y el código la comprobó
 * cifra a cifra, su nota. Lo que cambió después lo cuenta el código.
 */
export function TuLunes({ lunes, nombres }: { lunes: Lunes & { cambiados: string[] }; nombres: Record<string, string> }) {
  const conNota = lunes.clientes.filter((c) => c.nota);
  const sinNota = lunes.clientes.filter((c) => !c.nota);
  const via = lunes.lote?.via;
  const nModelo = conNota.filter((c) => c.nota!.de === 'modelo').length;
  const preparado = new Date(lunes.preparado);
  const cuando = `${fecha(lunes.preparado.slice(0, 10)).slice(0, 5)} a las ${preparado.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`;
  const explica = !via
    ? 'Esta noche no se ha preparado con el modelo: el orden y los motivos son del código.'
    : `Preparada el ${cuando} con ${via === 'simulado' ? 'el lote simulado (sin API)' : 'la API por lotes, a mitad de precio'}. El orden lo pone el código; ${nModelo ? `${nModelo === 1 ? 'la nota de Hedge' : `las ${nModelo} notas de Hedge`} van con cada cifra comprobada` : 'esta vez las notas son del código'}.`;
  const nombre = (a: string) => nombres[a] ?? a;
  const urgentes = conNota.filter((c) => c.motivos[0] && ETIQUETA[c.motivos[0].tipo].tono === 'urgente').length;
  return (
    <section className="tu-lunes" aria-labelledby="titulo-lunes">
      <header className="cabeza-semana">
        <div>
          <h2 id="titulo-lunes">Tu semana</h2>
          <p>{explica}</p>
        </div>
        <ul className="resumen-semana" aria-label="Resumen de la semana">
          <li><b>{fecha(lunes.semana.desde).slice(0, 5)} – {fecha(lunes.semana.hasta).slice(0, 5)}</b><span>semana</span></li>
          <li><b>{conNota.length}</b><span>{conNota.length === 1 ? 'te necesita' : 'te necesitan'}</span></li>
          <li data-tono={urgentes ? 'urgente' : undefined}><b>{urgentes}</b><span>{urgentes === 1 ? 'con prisa' : 'con prisa'}</span></li>
        </ul>
      </header>
      {!conNota.length && !sinNota.length && (
        <p className="tarjeta" style={{ fontSize: 15, color: 'var(--gris)' }}>Semana tranquila: ningún cliente tiene mensajes, compromisos, citas ni avisos pendientes.</p>
      )}
      <ol className="lista-lunes">
        {conNota.map((c, i) => {
          const nota = c.nota!;
          const tono = c.motivos[0] ? ETIQUETA[c.motivos[0].tipo].tono : 'suave';
          return (
            <li key={c.cliente} className="tarjeta entra tarjeta-lunes" data-tono={tono}>
              <div className="cabeza-lunes">
                <span className="avatar-lunes" aria-hidden>{iniciales(nombre(c.cliente))}<i>{i + 1}</i></span>
                <span className="quien-lunes">
                  <b>{nombre(c.cliente)}</b>
                  <small>{c.motivos.length === 1 ? 'Un motivo' : `${c.motivos.length} motivos`} esta semana</small>
                </span>
                <PedirAFaro texto={`Prepárame la reunión con ${nombre(c.cliente)}`} plantilla={`reunion:${c.cliente}`} className="boton boton-lunes">Prepárame la reunión</PedirAFaro>
              </div>
              {nota.de === 'modelo' && (
                <div className="hedge-lunes">
                  <span className="mono">NOTA DE HEDGE · CIFRAS COMPROBADAS</span>
                  <Nota nota={nota} nombres={nombres} />
                </div>
              )}
              <ul className="motivos-lunes" aria-label={`Por qué te necesita ${nombre(c.cliente)}`}>
                {c.motivos.slice(0, 4).map((m, j) => {
                  const e = ETIQUETA[m.tipo];
                  return (
                    <li key={j} data-tono={e.tono} data-primero={j === 0 ? '' : undefined}>
                      <span className={`mono etiqueta-lunes ${e.tono}`}>{e.texto}</span>
                      <span>{Object.entries(nombres).reduce((s, [a, n]) => s.replaceAll(a, n), sinPunto(m.texto))}.</span>
                    </li>
                  );
                })}
              </ul>
              {nota.de !== 'modelo' && nota.porque && <small className="pie-lunes">Sin nota de Hedge: {nota.porque.charAt(0).toLowerCase()}{nota.porque.slice(1)}</small>}
            </li>
          );
        })}
      </ol>
      {(sinNota.length > 0 || lunes.tranquilos.length > 0) && (
        <div className="resto-lunes">
          {sinNota.length > 0 && <p><span className="mono">CON MENOS PRISA</span>{sinNota.map((c) => <b key={c.cliente}>{nombre(c.cliente)}</b>)}</p>}
          {lunes.tranquilos.length > 0 && <p><span className="mono">SIN NADA PENDIENTE</span>{lunes.tranquilos.map((a) => <b key={a}>{nombre(a)}</b>)}</p>}
        </div>
      )}
    </section>
  );
}
