'use client';

import { useActionState, useRef } from 'react';
import { cerrarReunion } from '@/app/gestor/acciones';

/**
 * «Cerrar la reunión» (decisión 76), en la ficha del cliente: la gestora escribe lo hablado y lo acordado; la hoja con las
 * cifras del cliente la pone el código. El cliente ve la misma acta.
 */
export function CerrarReunion({ alias, nombre, manana }: { alias: string; nombre: string; manana: string }) {
  const [estado, enviar, enviando] = useActionState(cerrarReunion, null);
  // Tras un aviso, el formulario vuelve con lo que la gestora había escrito.
  const antes = (k: string, si = '') => estado?.escrito[k] ?? si;
  // Abrirlo sin querer no obliga a escribir nada: «Cancelar» lo vacía y lo pliega.
  const caja = useRef<HTMLDetailsElement>(null);
  const cancelar = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.form?.reset();
    if (caja.current) caja.current.open = false;
  };
  return (
    <details ref={caja} className="cerrar-reunion" open={estado ? true : undefined}>
      <summary className="boton">Cerrar una reunión</summary>
      <form action={enviar} aria-label={`Cerrar la reunión con ${nombre}`}>
        <input type="hidden" name="cliente" value={alias} />
        <p className="cerrar-nota">Escribe lo que hablasteis y lo que acordasteis. Las cifras de {nombre} las pone Hedge, cada una con su fuente. {nombre} verá esta misma acta.</p>
        <label>
          <span>Lo que se habló</span>
          <textarea name="resumen" required minLength={10} maxLength={2000} rows={4} defaultValue={antes('resumen')} placeholder="Repasamos la cartera, hablamos de…" />
        </label>
        <fieldset>
          <legend>Lo acordado <small>· lo tuyo queda vigilado y necesita fecha</small></legend>
          {[1, 2, 3].map((i) => (
            <div className="acuerdo-fila" key={i}>
              <input name={`acuerdo${i}`} maxLength={300} defaultValue={antes(`acuerdo${i}`)} placeholder={i === 1 ? 'Mandarle la comparativa de fondos' : 'Otro acuerdo (opcional)'} aria-label={`Acuerdo ${i}`} />
              <select name={`quien${i}`} aria-label={`Quién hará el acuerdo ${i}`} defaultValue={antes(`quien${i}`, 'gestora')}>
                <option value="gestora">Lo hago yo</option>
                <option value="cliente">Lo hace {nombre.split(' ')[0]}</option>
              </select>
              <input type="date" name={`para${i}`} min={manana} defaultValue={antes(`para${i}`)} aria-label={`Antes de qué día, acuerdo ${i}`} />
            </div>
          ))}
        </fieldset>
        {estado?.error && <p className="cerrar-error" role="alert">{estado.error}</p>}
        <div className="cerrar-botones">
          <button className="boton oscuro" disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar el acta'}</button>
          <button type="button" className="boton" onClick={cancelar} disabled={enviando}>Cancelar</button>
        </div>
      </form>
    </details>
  );
}
