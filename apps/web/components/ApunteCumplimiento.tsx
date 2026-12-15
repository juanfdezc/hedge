'use client';

import { useState } from 'react';
import { TextoSello } from './TextoSello';

interface Detalle { texto: string; herramientas: { nombre: string; ok: boolean; motivo?: string }[]; modelo: string; versiones: { prompt: string; motor: string }; recibo: string | null; huella: string }
interface Comprobacion { ok: boolean; integro: boolean; resumen: string; texto: string; fuentes: { estado: string }[]; cifras: { estado: string }[]; llamadas: { estado: string }[] }

const MOTIVO: Record<string, string> = { no_permitida: 'la paró el guardián', entrada_invalida: 'la entrada no valía', no_encontrada: 'no encontró lo pedido', error: 'falló' };

/**
 * Lo que cumplimiento abre de una respuesta: el texto que vio quien preguntó, las consultas al motor y «Repetir la cuenta».
 * Se pide al abrirlo (y queda apuntado que se miró): la lista de arriba no trae el texto de nadie.
 */
export function ApunteCumplimiento({ n, conRecibo }: { n: number; conRecibo: boolean }) {
  const [d, setD] = useState<Detalle | null>(null);
  const [c, setC] = useState<Comprobacion | null>(null);
  const [errorRepetir, setErrorRepetir] = useState(false);
  const [estado, setEstado] = useState<'cerrado' | 'cargando' | 'abierto' | 'error'>('cerrado');
  const [repitiendo, setRepitiendo] = useState(false);

  async function abrir() {
    if (estado === 'abierto') return setEstado('cerrado');
    if (d) return setEstado('abierto');
    setEstado('cargando');
    const r = await fetch(`/api/cumplimiento?n=${n}`).catch(() => null);
    if (!r?.ok) return setEstado('error');
    setD((await r.json()) as Detalle);
    setEstado('abierto');
  }
  async function repetir() {
    setRepitiendo(true);
    setErrorRepetir(false);
    const r = await fetch(`/api/cumplimiento?n=${n}`, { method: 'POST' }).catch(() => null);
    setRepitiendo(false);
    if (r?.ok) setC(((await r.json()) as { comprobacion: Comprobacion }).comprobacion);
    else setErrorRepetir(true);
  }

  return (
    <div className="cum-detalle">
      <div className="cum-acciones">
        <button type="button" className="cum-boton" onClick={abrir} aria-expanded={estado === 'abierto'}>
          {estado === 'abierto' ? 'Cerrar' : estado === 'cargando' ? 'Abriendo…' : 'Ver la respuesta'}
        </button>
        {conRecibo && (
          <button type="button" className="cum-boton" onClick={repetir} disabled={repitiendo}>
            {repitiendo ? 'Repitiendo…' : 'Repetir la cuenta'}
          </button>
        )}
        {errorRepetir && <span className="cum-comprobada" data-ok={false} role="status">No se ha podido repetir la cuenta.</span>}
        {c && (
          <span className="cum-comprobada" data-ok={c.ok} role="status">
            <i aria-hidden="true" />
            {c.ok ? 'Sale igual' : 'No sale igual'}
            <small>
              {c.integro ? 'recibo entero' : 'recibo tocado'} · {c.fuentes.filter((f) => f.estado === 'igual').length} de {c.fuentes.length} documentos iguales ·{' '}
              {c.cifras.filter((x) => x.estado === 'igual').length} de {c.cifras.length} cifras iguales · texto {c.texto === 'igual' ? 'igual' : c.texto === 'distinto' ? 'distinto' : 'sin repetir'}
            </small>
          </span>
        )}
        {estado === 'error' && <span className="cum-comprobada" data-ok="false" role="alert"><i aria-hidden="true" />No se ha podido abrir</span>}
      </div>
      {estado === 'abierto' && d && (
        <div className="cum-abierto entra">
          <div className="cum-texto">
            <span className="mono sobre">LO QUE VIO QUIEN PREGUNTÓ</span>
            <TextoSello texto={d.texto} />
          </div>
          <div className="cum-consultas">
            <span className="mono sobre">CONSULTAS AL MOTOR</span>
            {d.herramientas.length === 0 ? <p>Ninguna.</p> : (
              <ul>
                {d.herramientas.map((h, i) => (
                  <li key={i} data-ok={h.ok}><code className="mono">{h.nombre}</code>{!h.ok && <span>{MOTIVO[h.motivo ?? 'error'] ?? 'falló'}</span>}</li>
                ))}
              </ul>
            )}
            <p className="mono cum-versiones">
              {d.modelo} · prompt {d.versiones.prompt} · motor {d.versiones.motor}
              {d.recibo && <><br />recibo {d.recibo.slice(0, 16)}</>}
              <br />apunte {d.huella.slice(0, 16)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
