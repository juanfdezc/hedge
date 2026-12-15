import { Fragment } from 'react';
import type { Lunes, NotaLunes } from 'faro/lunes';
import type { TipoMotivo } from 'faro/herramientas';
import { PedirAFaro } from '@/components/PedirAFaro';
import { fecha } from '@/lib/formato';

const ETIQUETA: Record<TipoMotivo, { texto: string; tono: string; corto: string }> = {
  mensaje: { texto: 'MENSAJE', tono: 'urgente', corto: 'te ha escrito' },
  cita_pedida: { texto: 'CITA POR CONFIRMAR', tono: 'urgente', corto: 'te pide cita' },
  compromiso_vencido: { texto: 'PROMETIDO · VENCIDO', tono: 'memoria', corto: 'le prometiste algo y ha pasado de fecha' },
  cita: { texto: 'CITA', tono: 'suave', corto: 'tenéis cita' },
  compromiso: { texto: 'PROMETIDO', tono: 'suave', corto: 'le prometiste algo' },
};

/** Cuántos clientes se ven de entrada: con cincuenta clientes, la lista no puede ser de cincuenta. El resto, al desplegar. */
const A_LA_VISTA = 5;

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
const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export interface HiloAbierto { id: string; nodo: React.ReactNode }

/**
 * «Tu semana» (decisiones 63 y 79): solo quién te espera, en el orden que pone el código. De cada cliente, lo que te ha
 * pedido (su mensaje o su cita, para contestar aquí mismo), lo que le prometiste y, si Hedge la escribió de noche y el
 * código la comprobó cifra a cifra, una nota para contestarle sin abrir su cartera. Lo que ya ves en su ficha (perfil,
 * impuestos, comité) no sale aquí.
 */
export function TuLunes({ lunes, nombres, hilos }: { lunes: Lunes & { cambiados: string[] }; nombres: Record<string, string>; hilos: Record<string, HiloAbierto[]> }) {
  const via = lunes.lote?.via;
  const nModelo = lunes.clientes.filter((c) => c.nota?.de === 'modelo').length;
  const preparado = new Date(lunes.preparado);
  const cuando = `${fecha(lunes.preparado.slice(0, 10)).slice(0, 5)} a las ${preparado.toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })}`;
  const nombre = (a: string) => nombres[a] ?? a;

  const tarjeta = (c: Lunes['clientes'][number], i: number) => {
    const suyos = hilos[c.cliente] ?? [];
    const conTarjeta = new Set(suyos.map((h) => h.id));
    // Lo que se contesta en su hilo ya se lee en el hilo: aquí solo las líneas que no lo tienen debajo.
    const lineas = c.motivos.filter((m) => !(m.hilo && conTarjeta.has(m.hilo) && (m.tipo === 'mensaje' || m.tipo === 'cita_pedida')));
    const primero = c.motivos[0];
    const resumen = [...new Set(c.motivos.map((m) => ETIQUETA[m.tipo].corto))];
    return (
      <li key={c.cliente} className="tarjeta entra tarjeta-lunes" data-tono={primero ? ETIQUETA[primero.tipo].tono : 'suave'}>
        <div className="cabeza-lunes">
          <span className="avatar-lunes" aria-hidden>{iniciales(nombre(c.cliente))}<i>{i + 1}</i></span>
          <span className="quien-lunes">
            <b>{nombre(c.cliente)}</b>
            <small>{mayuscula(resumen.slice(0, 2).join(' y '))}{resumen.length > 2 ? ', y algo más' : ''}</small>
          </span>
          <PedirAFaro texto={`Prepárame la reunión con ${nombre(c.cliente)}`} plantilla={`reunion:${c.cliente}`} className="boton boton-lunes">Su hoja</PedirAFaro>
        </div>
        {c.nota?.de === 'modelo' && (
          <div className="hedge-lunes">
            <span className="mono">PARA CONTESTARLE · NOTA DE HEDGE, CIFRAS COMPROBADAS</span>
            <Nota nota={c.nota} nombres={nombres} />
          </div>
        )}
        {lineas.length > 0 && (
          <ul className="motivos-lunes" aria-label={`Lo demás de ${nombre(c.cliente)}`}>
            {lineas.slice(0, 4).map((m, j) => {
              const e = ETIQUETA[m.tipo];
              return (
                <li key={j} data-tono={e.tono}>
                  <span className={`mono etiqueta-lunes ${e.tono}`}>{e.texto}</span>
                  <span>{Object.entries(nombres).reduce((s, [a, n]) => s.replaceAll(a, n), sinPunto(m.texto))}.</span>
                </li>
              );
            })}
          </ul>
        )}
        {suyos.length > 0 && <div className="hilos-lunes">{suyos.map((h) => <Fragment key={h.id}>{h.nodo}</Fragment>)}</div>}
      </li>
    );
  };

  return (
    <section className="tu-lunes" aria-labelledby="titulo-lunes">
      <header className="cabeza-semana">
        <div>
          <h2 id="titulo-lunes">Tu semana <small>{fecha(lunes.semana.desde).slice(0, 5)} – {fecha(lunes.semana.hasta).slice(0, 5)}</small></h2>
          <p>
            Solo quien te espera: lo que te han pedido y lo que les prometiste. Contestas tú, aquí mismo.
            {via && nModelo > 0 && ` ${nModelo === 1 ? 'La nota de Hedge se preparó' : `Las ${nModelo} notas de Hedge se prepararon`} el ${cuando}${via === 'simulado' ? ' (lote simulado, sin API)' : ', de noche y a mitad de precio'}.`}
            {lunes.cambiados.length > 0 && ' Lo que ha cambiado desde entonces lo cuenta el código.'}
          </p>
        </div>
      </header>
      {!lunes.clientes.length && (
        <p className="tarjeta semana-vacia">Nadie te espera: no tienes mensajes sin contestar, citas ni nada prometido que venza esta semana.</p>
      )}
      {lunes.clientes.length > 0 && <ol className="lista-lunes">{lunes.clientes.slice(0, A_LA_VISTA).map(tarjeta)}</ol>}
      {lunes.clientes.length > A_LA_VISTA && (
        <details className="mas-lunes">
          <summary className="boton">Ver {lunes.clientes.length - A_LA_VISTA === 1 ? 'el que falta' : `los otros ${lunes.clientes.length - A_LA_VISTA}`}</summary>
          <ol className="lista-lunes" start={A_LA_VISTA + 1}>{lunes.clientes.slice(A_LA_VISTA).map((c, i) => tarjeta(c, i + A_LA_VISTA))}</ol>
        </details>
      )}
    </section>
  );
}
