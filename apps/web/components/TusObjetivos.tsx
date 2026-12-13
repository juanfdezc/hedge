'use client';

import { eur, fecha, pct } from 'faro/formato';
import { useActionState, useState } from 'react';
import { apuntarObjetivo, olvidarObjetivo } from '@/app/cliente/acciones';

type Obj = Record<string, any>;

const ESTADO: Record<string, [string, string]> = {
  conseguido: ['Conseguido', 'bien'], al_dia: ['Al día', 'bien'], cumple: ['Lo cumples', 'bien'], cubierta: ['Cubierta', 'bien'],
  por_detras: ['Por detrás', 'ojo'], no_cumple: ['No llega', 'ojo'], no_cubierta: ['Falta liquidez', 'ojo'], vencido: ['Plazo acabado', 'ojo'],
  en_curso: ['En curso', 'neutro'], sin_datos: ['Sin datos', 'neutro'], pasada: ['Fecha pasada', 'neutro'],
};
const QUIEN: Record<string, string> = { cliente: 'Lo apuntaste tú', gestora: 'Lo apuntó tu gestora', entidad: 'Lo apuntó tu banco' };
const CADA: Record<string, string> = { mes: 'al mes', trimestre: 'al trimestre', una_vez: 'de una vez' };

/** Cuánto se llena la barra de cada objetivo, de 0 a 100: con lo que dice el motor, sin calcular nada aquí. */
function lleno(o: Obj): number | null {
  if (o.tipo === 'meta' && o.llevasPct) return Math.min(100, Number(o.llevasPct));
  if (o.tipo === 'aportacion' && o.periodos?.length) {
    const cerrados = o.periodos.filter((p: Obj) => p.estado === 'cumple' || p.estado === 'no_cumple');
    return cerrados.length ? (100 * cerrados.filter((p: Obj) => p.estado === 'cumple').length) / cerrados.length : null;
  }
  if ((o.tipo === 'retirada' || o.tipo === 'colchon') && o.liquidez) return Math.min(100, (100 * Number(o.liquidez)) / Number(o.importe));
  return null;
}

/** Una línea corta con lo que importa. El detalle, en el chat («¿Cómo van?»). */
function detalle(o: Obj): string {
  if (o.estado === 'sin_datos') return o.motivo ?? 'No se puede vigilar con estos datos.';
  if (o.tipo === 'meta') return o.estado === 'conseguido' ? `Ya tienes ${eur(o.valor)}.` : `Llevas ${eur(o.valor)} (${pct(o.llevasPct)}); faltan ${eur(o.falta)}.`;
  if (o.tipo === 'aportacion') return o.cada === 'una_vez' ? `Por ahora, ${eur(o.periodos?.[0]?.aportado ?? '0')}.` : `Cumplido ${o.cumplidos} de ${Number(o.cumplidos) + Number(o.incumplidos)} ${o.cada === 'mes' ? 'meses' : 'trimestres'} cerrados.`;
  if (o.tipo === 'retirada') return o.estado === 'pasada' ? 'Esa fecha ya ha pasado.' : `Dentro de ${o.dias} días. Sin invertir tienes ${eur(o.liquidez)}${o.estado === 'cubierta' ? '.' : `: faltan ${eur(o.falta)}.`}`;
  return `Sin invertir tienes ${eur(o.liquidez)}${o.estado === 'cumple' ? '.' : `: faltan ${eur(o.falta)}.`}`;
}

function cabecera(o: Obj): string {
  if (o.tipo === 'meta') return `${eur(o.importe)} para el ${fecha(o.fecha)}`;
  if (o.tipo === 'aportacion') return `${eur(o.importe)} ${CADA[o.cada] ?? ''}${o.fecha ? ` hasta el ${fecha(o.fecha)}` : ''}`;
  if (o.tipo === 'retirada') return `Sacar ${eur(o.importe)} el ${fecha(o.fecha)}`;
  return `Tener siempre ${eur(o.importe)} sin invertir`;
}

const preguntar = () => window.dispatchEvent(new CustomEvent('faro:preguntar', { detail: { texto: '¿Cómo van mis objetivos?', plantilla: 'objetivos' } }));

/**
 * «Tus objetivos»: lo único que Hedge recuerda del cliente (decisión 60), con lo que dicen sus datos y lo que le ha prometido su
 * gestora. Sin previsiones: lo que falta y lo que hay.
 */
export function TusObjetivos({ objetivos, compromisos, porSuCuenta, fechaDatos, comparten }: { objetivos: Obj[]; compromisos: Obj[]; porSuCuenta: boolean; fechaDatos: string | null; comparten?: string }) {
  const [abierto, setAbierto] = useState(false);
  const [tipo, setTipo] = useState('meta');
  const [hecho, enviar, enviando] = useActionState(apuntarObjetivo, null);
  const vivos = compromisos.filter((c) => c.estado !== 'retirado');
  return (
    <section className="tarjeta objetivos" aria-labelledby="titulo-objetivos">
      <div className="objetivos-cabeza">
        <h2 id="titulo-objetivos">Tus objetivos</h2>
        {objetivos.length > 0 && <button className="boton" onClick={preguntar}>¿Cómo van?</button>}
      </div>
      <p className="objetivos-nota">Hedge solo recuerda lo que apuntas aquí y lo vigila con tu extracto{fechaDatos ? ` (datos a ${fecha(fechaDatos)})` : ''}. No guarda lo que habláis en el chat.</p>

      {objetivos.length === 0 && <p className="objetivos-vacio">Aún no tienes ninguno. Apunta lo que quieres conseguir: una meta, lo que vas a aportar cada mes o un dinero que vas a necesitar.</p>}
      <ul className="lista-objetivos">
        {objetivos.map((o) => {
          const [etiqueta, tono] = ESTADO[o.estado] ?? [o.estado, 'neutro'];
          const barra = lleno(o);
          return (
            <li key={o.id}>
              <div className="fila-objetivo">
                <b>{o.titulo}</b>
                <span className="estado-objetivo" data-tono={tono}>{etiqueta}</span>
              </div>
              <small className="que">{cabecera(o)}{!porSuCuenta && ` · ${QUIEN[o.origen] ?? ''}`}</small>
              {barra !== null && <span className="barra-objetivo" data-tono={tono} aria-hidden="true"><span style={{ width: `${barra}%` }} /></span>}
              <small>{detalle(o)}</small>
              <form action={olvidarObjetivo} onSubmit={(e) => { if (!confirm(`¿Olvidar «${o.titulo}»? Hedge dejará de vigilarlo.`)) e.preventDefault(); }}>
                <input type="hidden" name="id" value={o.id} />
                <button className="enlace-olvidar" type="submit">Olvidar</button>
              </form>
            </li>
          );
        })}
      </ul>
      {comparten && <p className="objetivos-nota">{comparten}</p>}

      {abierto ? (
        <form className="nuevo-objetivo" action={enviar}>
          <label>Qué quieres
            <select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="meta">Llegar a un importe en una fecha</option>
              <option value="aportacion">Aportar cada cierto tiempo</option>
              <option value="retirada">Sacar dinero en una fecha</option>
              <option value="colchon">Tener siempre un colchón sin invertir</option>
            </select>
          </label>
          <label>Para qué<input name="titulo" required minLength={3} maxLength={80} placeholder={tipo === 'colchon' ? 'Colchón para imprevistos' : tipo === 'aportacion' ? 'Ahorro de cada mes' : 'Entrada de un piso'} /></label>
          <label>Importe (€)<input name="importe" required inputMode="decimal" placeholder="10.000" /></label>
          {tipo === 'aportacion' && (
            <label>Cada cuánto
              <select name="cada" defaultValue="mes"><option value="mes">Cada mes</option><option value="trimestre">Cada trimestre</option><option value="una_vez">Una vez</option></select>
            </label>
          )}
          {tipo !== 'colchon' && <label>{tipo === 'aportacion' ? 'Hasta (opcional)' : 'Fecha'}<input type="date" name="fecha" required={tipo !== 'aportacion'} /></label>}
          {hecho && <p className="aviso-objetivo" data-ok={hecho.ok} role="status">{hecho.mensaje}</p>}
          <div className="botones-gestora">
            <button className="boton oscuro" type="submit" disabled={enviando}>{enviando ? 'Apuntando…' : 'Apuntar'}</button>
            <button className="boton" type="button" onClick={() => setAbierto(false)}>Cerrar</button>
          </div>
        </form>
      ) : (
        <button className="boton anadir-objetivo" onClick={() => setAbierto(true)}>+ Apuntar un objetivo</button>
      )}

      {vivos.length > 0 && (
        <div className="compromisos-cliente">
          <b>Lo que te ha prometido tu gestora</b>
          <ul>
            {vivos.map((c) => (
              <li key={c.id}>
                <span>{c.texto}</span>
                <small>{c.estado === 'hecho' ? `Hecho el ${fecha(c.cuando)}` : c.estado === 'vencido' ? `Era antes del ${fecha(c.vence)}` : `Antes del ${fecha(c.vence)}`}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
