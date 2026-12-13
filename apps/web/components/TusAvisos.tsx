'use client';

import { eur, pct } from 'faro/formato';
import { useActionState, useState } from 'react';
import { ponerVigia, quitarVigia } from '@/app/cliente/acciones';

type Obj = Record<string, any>;

const QUE: [string, string, string][] = [
  ['peso_clase:renta_variable', 'Mi renta variable (% de la cartera)', '80'],
  ['peso_clase:renta_fija', 'Mi renta fija (% de la cartera)', '20'],
  ['peso_clase:liquidez', 'Mi liquidez (% de la cartera)', '5'],
  ['liquidez', 'Mi dinero sin invertir (€)', '1.000'],
  ['valor', 'Lo que vale mi cartera (€)', '25.000'],
  ['peso_producto', 'Un producto (% de la cartera)', '30'],
  ['resultado_producto', 'Lo que gana o pierde un producto (%)', '-10'],
];

const n = (v: Obj, x: string) => (v.unidad === 'eur' ? eur(x) : pct(x));
const preguntar = () => window.dispatchEvent(new CustomEvent('faro:preguntar', { detail: { texto: '¿Ha saltado alguno de mis avisos?', plantilla: 'vigias' } }));

/**
 * «Tus avisos» (decisión 73): los vigías que el cliente pone sobre su cartera. Hedge los compara con los datos del día cada vez
 * que llega un extracto. Son suyos: su gestora no los ve. Sin previsiones.
 */
export function TusAvisos({ vigias, carteras, productos, conGestora }: { vigias: Obj[]; carteras: { id: string; nombre: string }[]; productos: { isin: string; nombre: string }[]; conGestora: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [que, setQue] = useState(QUE[0]![0]);
  const [hecho, enviar, enviando] = useActionState(ponerVigia, null);
  const deProducto = que === 'peso_producto' || que === 'resultado_producto';
  const ejemplo = QUE.find((x) => x[0] === que)?.[2] ?? '';
  return (
    <section className="tarjeta objetivos avisos" aria-labelledby="titulo-avisos">
      <div className="objetivos-cabeza">
        <h2 id="titulo-avisos">Tus avisos</h2>
        {vigias.length > 0 && <button className="boton" onClick={preguntar}>¿Ha saltado alguno?</button>}
      </div>
      <p className="objetivos-nota">Dile a Hedge qué quieres que vigile y con qué número. Lo comprueba con cada extracto y te lo dice al entrar. No prevé nada{conGestora ? ', y tu gestora no los ve' : ''}.</p>

      {vigias.length === 0 && <p className="objetivos-vacio">Aún no tienes ninguno. Por ejemplo: «avísame si mi renta variable pasa del 80 %».</p>}
      <ul className="lista-objetivos">
        {vigias.map((v) => (
          <li key={v.id}>
            <div className="fila-objetivo">
              <b>{v.titulo}</b>
              <span className="estado-objetivo" data-tono={v.estado === 'saltado' ? 'ojo' : v.estado === 'tranquilo' ? 'bien' : 'neutro'}>{v.estado === 'saltado' ? 'Ha saltado' : v.estado === 'tranquilo' ? 'Tranquilo' : 'Sin datos'}</span>
            </div>
            <small>{v.estado === 'sin_datos' ? v.motivo : `Hoy: ${n(v, v.ahora)}. Tu umbral: ${n(v, v.umbral)}.`}</small>
            <form action={quitarVigia}>
              <input type="hidden" name="id" value={v.id} />
              <button className="enlace-olvidar" type="submit">Quitar</button>
            </form>
          </li>
        ))}
      </ul>

      {abierto ? (
        <form className="nuevo-objetivo" action={enviar}>
          <label>Qué vigilo
            <select name="que" value={que} onChange={(e) => setQue(e.target.value)}>
              {QUE.map(([id, texto]) => <option key={id} value={id}>{texto}</option>)}
            </select>
          </label>
          {deProducto && (
            <label>Qué producto
              <select name="producto">{productos.map((p) => <option key={p.isin} value={p.isin}>{p.nombre}</option>)}</select>
            </label>
          )}
          {carteras.length > 1 && (
            <label>De qué cartera
              <select name="cartera">{carteras.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
            </label>
          )}
          <label>Avísame si
            <select name="cuando" defaultValue={que === 'liquidez' || que === 'resultado_producto' ? 'menor' : 'mayor'} key={que}>
              <option value="mayor">pasa de</option>
              <option value="menor">baja de</option>
            </select>
          </label>
          <label>{que === 'liquidez' || que === 'valor' ? 'Importe (€)' : 'Porcentaje (%)'}<input name="umbral" required inputMode="decimal" placeholder={ejemplo} /></label>
          {hecho && <p className="aviso-objetivo" data-ok={hecho.ok} role="status">{hecho.mensaje}</p>}
          <div className="botones-gestora">
            <button className="boton oscuro" type="submit" disabled={enviando}>{enviando ? 'Poniendo…' : 'Poner aviso'}</button>
            <button className="boton" type="button" onClick={() => setAbierto(false)}>Cerrar</button>
          </div>
        </form>
      ) : (
        <button className="boton anadir-objetivo" onClick={() => setAbierto(true)}>+ Poner un aviso</button>
      )}
    </section>
  );
}
