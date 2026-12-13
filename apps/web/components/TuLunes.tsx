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
  objetivo: { texto: 'OBJETIVO', tono: 'memoria' },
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

/**
 * «Tu lunes» (decisión 63): quién te necesita esta semana, en el orden que pone el código, con la nota que Hedge escribió de
 * noche con la API por lotes y que el código comprobó cifra a cifra. Lo que cambió después lo cuenta el código.
 */
export function TuLunes({ lunes, nombres }: { lunes: Lunes & { cambiados: string[] }; nombres: Record<string, string> }) {
  const conNota = lunes.clientes.filter((c) => c.nota);
  const sinNota = lunes.clientes.filter((c) => !c.nota);
  const via = lunes.lote?.via;
  const nModelo = conNota.filter((c) => c.nota!.de === 'modelo').length;
  const preparado = new Date(lunes.preparado);
  const cuando = `${fecha(lunes.preparado.slice(0, 10)).slice(0, 5)} a las ${preparado.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`;
  const explica = !via
    ? 'Esta noche no se ha preparado con el modelo: el orden y las notas son del código.'
    : `Hedge escribió ${nModelo === 1 ? 'una nota' : `${nModelo} notas`} el ${cuando} con ${via === 'simulado' ? 'el lote simulado (sin API)' : 'la API por lotes, a mitad de precio'}. El orden lo pone el código y cada cifra se ha comprobado.`;
  const nombre = (a: string) => nombres[a] ?? a;
  return (
    <section className="tu-lunes" aria-labelledby="titulo-lunes">
      <div className="titulo-seccion">
        <h2 id="titulo-lunes">Tu semana</h2>
        <span>Del {fecha(lunes.semana.desde).slice(0, 5)} al {fecha(lunes.semana.hasta)}. {explica}</span>
      </div>
      {!conNota.length && !sinNota.length && (
        <p className="tarjeta" style={{ fontSize: 15, color: 'var(--gris)' }}>Semana tranquila: ningún cliente tiene mensajes, compromisos, citas ni avisos pendientes.</p>
      )}
      <ol className="lista-lunes">
        {conNota.map((c, i) => (
          <li key={c.cliente} className="tarjeta entra">
            <div className="cabeza-lunes">
              <span className="orden-lunes" aria-hidden>{i + 1}</span>
              <b>{nombre(c.cliente)}</b>
              <span className="etiquetas">
                {[...new Map(c.motivos.map((m) => [ETIQUETA[m.tipo].texto, ETIQUETA[m.tipo]])).values()].slice(0, 3).map((e) => (
                  <span key={e.texto} className={`mono etiqueta-lunes ${e.tono}`}>{e.texto}</span>
                ))}
              </span>
            </div>
            <Nota nota={c.nota!} nombres={nombres} />
            <div className="pie-lunes">
              <small>
                {c.nota!.de === 'modelo' ? `Escrita por Hedge en el lote${via === 'simulado' ? ' simulado' : ' de la noche'}. Cifras comprobadas.` : `Escrita por el código. ${c.nota!.porque ?? ''}`}
              </small>
              <PedirAFaro texto={`Prepárame la reunión con ${nombre(c.cliente)}`} plantilla={`reunion:${c.cliente}`} className="boton">Prepárame la reunión</PedirAFaro>
            </div>
          </li>
        ))}
      </ol>
      {(sinNota.length > 0 || lunes.tranquilos.length > 0) && (
        <p className="resto-lunes">
          {sinNota.length > 0 && <>También te necesitan, con menos prisa: {sinNota.map((c) => nombre(c.cliente)).join(', ')}. </>}
          {lunes.tranquilos.length > 0 && <>Sin nada pendiente: {lunes.tranquilos.map(nombre).join(', ')}.</>}
        </p>
      )}
    </section>
  );
}
