import { comprobarRecibo, rehacerFija } from 'faro/agente';
import { eur, fecha, pct } from 'faro/formato';
import type { Metadata } from 'next';
import { Marca, Mascota } from '@/components/Mascota';
import { GuardarEnPdf, RespuestaCompartida } from '@/components/RespuestaCompartida';
import { datos, plantillasEscritas, sellos } from '@/lib/servidor';

export const dynamic = 'force-dynamic';
// Un enlace compartido no se indexa ni deja rastro en el destino al salir de él.
export const metadata: Metadata = { title: 'Respuesta compartida · Hedge', robots: { index: false, follow: false }, referrer: 'no-referrer' };

const valor = (c: { valor: string; unidad: string }) => (c.unidad === 'EUR' ? eur(c.valor) : c.unidad === '%' ? pct(c.valor) : c.unidad === 'pp' ? `${c.valor.replace('.', ',')} puntos` : `${c.valor.replace('.', ',')}${c.unidad && c.unidad !== 'nivel' ? ` ${c.unidad}` : ''}`);

function Fuera({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <main className="comp-pagina">
      <header className="comp-cabeza"><Marca tam={30} href="/" /></header>
      <section className="tarjeta comp-fuera">
        <Mascota estado="dormido" tam={72} />
        <h1>{titulo}</h1>
        <p>{texto}</p>
      </section>
    </main>
  );
}

/**
 * Una respuesta compartida (decisiones 74 y 84): lo que ve quien recibe el enlace, sin cuenta. Una sola tarjeta con la
 * respuesta, cada cifra se toca para ver su fuente, y una línea que dice si la cuenta, repetida ahora mismo con los datos
 * del banco, sale igual. El detalle técnico va plegado: quien lo abre suele ser un asesor fiscal o un familiar.
 */
export default async function PaginaSello({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const e = sellos().ver(id);
  if (e.estado !== 'vigente') {
    if (e.estado === 'retirado') return <Fuera titulo="Esta respuesta ya no está compartida" texto="Quien la compartió la ha retirado. Si la necesitas, pídele que la comparta otra vez." />;
    if (e.estado === 'caducado') return <Fuera titulo="Este enlace ha caducado" texto="Los enlaces duran 30 días. Pídele a quien te lo mandó que comparta la respuesta otra vez." />;
    return <Fuera titulo="Este enlace no existe" texto="Comprueba que lo has copiado entero. Si te lo ha mandado alguien, pídele que lo comparta otra vez." />;
  }
  const s = e.sello;
  const d = await datos();
  const c = await comprobarRecibo(s.recibo, d, rehacerFija(d, plantillasEscritas()));
  const cambiado = c.fuentes.some((f) => f.estado === 'cambiado' || f.estado === 'no_esta');
  const hoy = fecha(new Date().toISOString().slice(0, 10));
  const cifras = s.cifras.map((x) => ({ id: `${x.id}-${x.valor}`, etiqueta: x.etiqueta, forma: valor(x), fuentes: x.fuentes, ...(x.calculo ? { calculo: x.calculo } : {}) }));
  return (
    <main className="comp-pagina">
      <header className="comp-cabeza">
        <Marca tam={30} href="/" />
        <GuardarEnPdf />
      </header>

      <article className="tarjeta comp-tarjeta">
        <p className="comp-quien"><span className="comp-avatar" aria-hidden="true">{s.nombre.slice(0, 1)}</span><span><b>{s.nombre}</b> comparte contigo esta respuesta de Hedge<small>Del {fecha(s.creado.slice(0, 10))}</small></span></p>
        {s.pregunta && <h1>{s.pregunta}</h1>}
        <p className="comp-estado" data-ok={c.ok}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{c.ok ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M12 7v6M12 17h.01" />}</svg>
          <span>
            {c.ok
              ? <><b>Comprobada hoy, {hoy}: sale igual.</b> Hedge ha repetido la cuenta con los documentos del banco.</>
              : cambiado
                ? <><b>Los datos del banco han cambiado desde esta respuesta.</b> Las cifras son las de entonces: pídele una nueva.</>
                : <><b>Al repetir la cuenta hoy no sale igual.</b> Trátala con cuidado y pídele una nueva.</>}
          </span>
        </p>

        <RespuestaCompartida texto={s.recibo.texto} cifras={cifras} />
        {cifras.length > 0 && <p className="comp-pista">Toca una cifra para ver de dónde sale.</p>}

        <details className="comp-detalle">
          <summary>Las {cifras.length} cifras y su fuente</summary>
          <ul className="comp-lista">
            {cifras.map((x) => (
              <li key={x.id}>
                <div><span>{x.etiqueta}</span><b className="mono">{x.forma}</b></div>
                {x.fuentes.map((f) => <small key={f}>{f}</small>)}
                {x.calculo && <small className="comp-como">Cómo se calcula: {x.calculo}</small>}
              </li>
            ))}
          </ul>
        </details>
        <details className="comp-detalle">
          <summary>Cómo se ha comprobado</summary>
          <p>Al abrir esta página, Hedge vuelve a hacer las mismas consultas con los mismos documentos del banco, sin ningún modelo de lenguaje, y compara cada cifra y el texto.</p>
          <ul className="comp-pasos">
            <li data-ok={c.integro}>{c.integro ? 'La respuesta está entera: nadie la ha cambiado.' : 'La respuesta no cuadra con su huella.'}</li>
            <li data-ok={c.fuentes.every((f) => f.estado === 'igual' || f.estado === 'sin_huella')}>{c.fuentes.length ? `${c.fuentes.length === 1 ? 'El documento del banco es el mismo' : `Los ${c.fuentes.length} documentos del banco son los mismos`}${cambiado ? ': no, alguno ha cambiado' : ''}.` : 'No cita documentos del banco.'}</li>
            <li data-ok={c.cifras.every((x) => x.estado === 'igual')}>{c.cifras.filter((x) => x.estado === 'igual').length} de {c.cifras.length} cifras salen iguales.</li>
            <li data-ok={c.texto !== 'distinto'}>{c.texto === 'igual' ? 'El texto, vuelto a escribir por el código, es el mismo.' : c.texto === 'distinto' ? 'El texto no sale igual.' : 'El texto no se ha vuelto a escribir.'}</li>
          </ul>
          <p className="mono comp-huella">Recibo {s.recibo.id.slice(0, 16)} · motor {s.recibo.versiones.motor} · {s.recibo.versiones.modelo}</p>
        </details>
      </article>

      <footer className="comp-pie">
        <p>Las cifras las calcula el código de Hedge con los documentos del banco, no un modelo de lenguaje. Esta página enseña solo esta respuesta: no da acceso a la cuenta de {s.nombre} ni a sus documentos. Es información, no asesoramiento fiscal ni de inversión.</p>
        <p>El enlace deja de funcionar el {fecha(s.caduca.slice(0, 10))}, o antes si {s.nombre} lo retira.</p>
      </footer>
    </main>
  );
}
