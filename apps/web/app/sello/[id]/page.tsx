import { comprobarRecibo, rehacerFija } from 'faro/agente';
import { eur, fecha, pct } from 'faro/formato';
import type { Metadata } from 'next';
import { Marca } from '@/components/Mascota';
import { TextoSello } from '@/components/TextoSello';
import { datos, plantillasEscritas, sellos } from '@/lib/servidor';

export const dynamic = 'force-dynamic';
// Un enlace compartido no se indexa ni deja rastro en el destino al salir de él.
export const metadata: Metadata = { title: 'Respuesta con sello · Hedge', robots: { index: false, follow: false }, referrer: 'no-referrer' };

const valor = (c: { valor: string; unidad: string }) => (c.unidad === 'EUR' ? eur(c.valor) : c.unidad === '%' ? pct(c.valor) : c.unidad === 'pp' ? `${c.valor.replace('.', ',')} puntos` : `${c.valor.replace('.', ',')}${c.unidad && c.unidad !== 'nivel' ? ` ${c.unidad}` : ''}`);

function Fuera({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <main className="sello-pagina">
      <header className="sello-cabeza"><Marca tam={30} href="/" /></header>
      <section className="tarjeta sello-fuera">
        <h1>{titulo}</h1>
        <p>{texto}</p>
      </section>
    </main>
  );
}

/**
 * Respuesta con sello (decisión 74): lo que ve quien recibe el enlace, sin cuenta. Solo esta respuesta, cada cifra con su
 * fuente, y la cuenta repetida ahora mismo con los datos del banco: si sale igual, lo dice; si no, también.
 */
export default async function PaginaSello({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const e = sellos().ver(id);
  if (e.estado !== 'vigente') {
    if (e.estado === 'retirado') return <Fuera titulo="Este enlace ya no está compartido" texto="Quien lo compartió lo ha retirado. Si lo necesitas, pídele que lo comparta otra vez." />;
    if (e.estado === 'caducado') return <Fuera titulo="Este enlace ha caducado" texto="Los enlaces con sello duran 30 días. Pídele a quien te lo mandó que lo comparta otra vez." />;
    return <Fuera titulo="Este enlace no existe" texto="Comprueba que lo has copiado entero. Si te lo ha mandado alguien, pídele que lo comparta otra vez." />;
  }
  const s = e.sello;
  const d = await datos();
  const c = await comprobarRecibo(s.recibo, d, rehacerFija(d, plantillasEscritas()));
  const cambiado = c.fuentes.some((f) => f.estado === 'cambiado' || f.estado === 'no_esta');
  return (
    <main className="sello-pagina">
      <header className="sello-cabeza">
        <Marca tam={30} href="/" />
        <span className="sello-marca" data-ok={c.ok}><i aria-hidden="true" />{c.ok ? 'Comprobada ahora' : 'No sale igual'}</span>
      </header>

      <section className="tarjeta sello-respuesta">
        <p className="sello-quien">{s.nombre} comparte contigo esta respuesta de Hedge, del {fecha(s.creado.slice(0, 10))}.</p>
        {s.pregunta && <h1>{s.pregunta}</h1>}
        <TextoSello texto={s.recibo.texto} />
      </section>

      <section className={`tarjeta sello-comprobacion ${c.ok ? 'bien' : 'mal'}`} aria-labelledby="t-comprobacion">
        <h2 id="t-comprobacion">{c.ok ? 'La cuenta, repetida ahora, sale igual' : cambiado ? 'Los datos del banco han cambiado desde esta respuesta' : 'Al repetir la cuenta no sale igual'}</h2>
        <p>
          {c.ok
            ? 'Al abrir esta página, Hedge ha vuelto a hacer las mismas consultas con los mismos documentos del banco, sin ningún modelo de lenguaje, y ha comparado cada cifra y el texto.'
            : cambiado
              ? 'Esta respuesta se hizo con datos anteriores. Las cifras de abajo son las de entonces; pídele que te comparta una nueva.'
              : 'Trátala con cuidado y pídele que te comparta una nueva.'}
        </p>
        <ul className="sello-pasos">
          <li data-ok={c.integro}>{c.integro ? 'El recibo está entero: nadie lo ha cambiado.' : 'El recibo no cuadra con su huella.'}</li>
          <li data-ok={c.fuentes.every((f) => f.estado === 'igual' || f.estado === 'sin_huella')}>{c.fuentes.length ? `${c.fuentes.length === 1 ? 'El documento del banco es el mismo' : `Los ${c.fuentes.length} documentos del banco son los mismos`}${cambiado ? ': no, alguno ha cambiado' : ''}.` : 'No cita documentos del banco.'}</li>
          <li data-ok={c.cifras.every((x) => x.estado === 'igual')}>{c.cifras.filter((x) => x.estado === 'igual').length} de {c.cifras.length} cifras salen iguales.</li>
          <li data-ok={c.texto !== 'distinto'}>{c.texto === 'igual' ? 'El texto, vuelto a escribir por el código, es el mismo.' : c.texto === 'distinto' ? 'El texto no sale igual.' : 'El texto no se ha vuelto a escribir.'}</li>
        </ul>
        <p className="mono sello-huella">Recibo {s.recibo.id.slice(0, 16)} · motor {s.recibo.versiones.motor} · {s.recibo.versiones.modelo}</p>
      </section>

      <section className="tarjeta sello-cifras" aria-labelledby="t-cifras">
        <h2 id="t-cifras">De dónde sale cada cifra</h2>
        <ul>
          {s.cifras.map((x) => (
            <li key={`${x.id}-${x.valor}`}>
              <div><span>{x.etiqueta}</span><b className="mono">{valor(x)}</b></div>
              {x.fuentes.map((f) => <small key={f}>{f}</small>)}
              {x.calculo && <small className="sello-calculo">Cómo se calcula: {x.calculo}</small>}
            </li>
          ))}
        </ul>
      </section>

      <footer className="sello-pie">
        <p>Las cifras las calcula el código de Hedge con los documentos del banco, no un modelo de lenguaje. Esta página enseña solo esta respuesta: no da acceso a la cuenta de {s.nombre} ni a sus documentos. Es información, no asesoramiento fiscal ni de inversión.</p>
        <p>El enlace deja de funcionar el {fecha(s.caduca.slice(0, 10))}, o antes si {s.nombre} lo retira.</p>
      </footer>
    </main>
  );
}
