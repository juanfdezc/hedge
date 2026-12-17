'use client';

import { useActionState, useState } from 'react';
import { enviarAvisoClientes } from '@/app/gestor/acciones';
import { BotonGmailCampo } from './BotonGmail';

/**
 * «Escribe a tus clientes» (decisión 79): si pasa algo (cae la bolsa, cambia un tipo), la gestora lo cuenta con sus palabras
 * y Hedge lo lleva al chat de cada cliente, con su nombre. Lo escribe y lo envía ella: Hedge no cambia ni una palabra.
 */
export function AvisoClientes({ clientes }: { clientes: { alias: string; nombre: string; detalle: string }[] }) {
  const [estado, enviar, enviando] = useActionState(enviarAvisoClientes, null);
  const [elegidos, setElegidos] = useState<string[]>(() => estado?.para ?? clientes.map((c) => c.alias));
  const todos = elegidos.length === clientes.length;
  const cambiar = (alias: string) => setElegidos((e) => (e.includes(alias) ? e.filter((x) => x !== alias) : [...e, alias]));
  return (
    <details className="tarjeta aviso-clientes" open={estado ? true : undefined}>
      <summary>
        <span>
          <b>Escribe a tus clientes</b>
          <small>Si ha pasado algo, cuéntaselo tú. Hedge lo lleva al chat de cada uno, con tu nombre.</small>
        </span>
        <span className="boton">Escribir</span>
      </summary>
      <form action={enviar} aria-label="Aviso a tus clientes">
        <label>
          <span className="oculto">Tu aviso</span>
          <textarea id="aviso-clientes-texto" key={estado?.enviado ? `enviado-${estado.enviado.cuando}` : 'aviso'} name="texto" required minLength={10} maxLength={1200} rows={3} defaultValue={estado?.enviado ? '' : estado?.texto}
            placeholder="Hoy la bolsa ha caído por… No cambia nada en tu cartera; si quieres, lo vemos." />
        </label>
        <details className="aviso-para">
          <summary>Para {todos ? `tus ${clientes.length} clientes` : elegidos.length === 1 ? 'un cliente' : `${elegidos.length} de tus ${clientes.length} clientes`} <span>cambiar</span></summary>
          <div>
            <button type="button" className="chip-boton" onClick={() => setElegidos(todos ? [] : clientes.map((c) => c.alias))}>{todos ? 'Quitar todos' : 'Marcar todos'}</button>
            {clientes.map((c) => (
              <label key={c.alias}>
                <input type="checkbox" name="para" value={c.alias} checked={elegidos.includes(c.alias)} onChange={() => cambiar(c.alias)} />
                <span>{c.nombre}<small>{c.detalle}</small></span>
              </label>
            ))}
          </div>
        </details>
        {estado?.error && <p className="cerrar-error" role="alert">{estado.error}</p>}
        {estado?.enviado && <p className="aviso-enviado" role="status">Enviado a {estado.enviado.nombres.length > 6 ? `${estado.enviado.nombres.length} clientes` : estado.enviado.nombres.join(', ').replace(/\.$/, '')}. Lo verán en su chat la próxima vez que entren.</p>}
        <div className="aviso-pie">
          <small>Sale tal cual lo escribes. Si recomienda algo, solo llega a quien tiene una cartera asesorada.</small>
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <BotonGmailCampo campoId="aviso-clientes-texto" asunto="Actualización sobre tu cartera · Hedge" />
            <button className="boton oscuro" disabled={enviando || !elegidos.length}>{enviando ? 'Enviando…' : `Enviar a ${elegidos.length === 1 ? 'un cliente' : `${elegidos.length} clientes`}`}</button>
          </span>
        </div>
      </form>
    </details>
  );
}
