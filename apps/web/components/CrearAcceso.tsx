'use client';

import { useActionState, useState } from 'react';
import { type Creado, crearAcceso } from '@/app/conectar/acciones';

const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'sin fecha');

function Copiar({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const [hecho, setHecho] = useState(false);
  return (
    <button type="button" className="boton-cabeza" onClick={() => void navigator.clipboard?.writeText(texto).then(() => setHecho(true)).catch(() => {})}>
      {hecho ? 'Copiado' : etiqueta}
    </button>
  );
}

/** Crea un token y lo enseña una vez, con cómo ponerlo en cada asistente. */
export function CrearAcceso() {
  const [r, accion, enviando] = useActionState<Creado, FormData>(crearAcceso, null);
  if (r && 'token' in r) {
    const claude = `claude mcp add --transport http hedge ${r.url} --header "Authorization: Bearer ${r.token}"`;
    return (
      <div className="acceso-nuevo" role="status">
        <b>Tu token</b>
        <p className="gris">Cópialo ahora: no se vuelve a enseñar. Vale hasta el {fecha(r.caduca)}. Quien lo tenga entra como tú: no lo compartas.</p>
        <code className="mono token-acceso">{r.token}</code>
        <div className="botones-ejemplo"><Copiar texto={r.token} etiqueta="Copiar el token" /></div>
        <p><b>Claude Code</b>: en una terminal,</p>
        <code className="mono token-acceso">{claude}</code>
        <div className="botones-ejemplo"><Copiar texto={claude} etiqueta="Copiar la orden" /></div>
        <p className="gris">En otro asistente: la dirección <code className="mono">{r.url}</code> y la cabecera <code className="mono">Authorization: Bearer …</code> con el token.</p>
      </div>
    );
  }
  return (
    <form action={accion} className="form-ejemplo">
      <label>
        Para qué asistente (solo para que lo reconozcas)
        <input name="nota" maxLength={80} placeholder="Por ejemplo, Claude Code en mi portátil" />
      </label>
      <label>
        Cuánto tiempo vale
        <select name="dias" defaultValue="30">
          <option value="1">Un día</option>
          <option value="7">Una semana</option>
          <option value="30">Un mes</option>
          <option value="90">Tres meses</option>
        </select>
      </label>
      {r && 'error' in r ? <p className="error-ejemplo">{r.error}</p> : null}
      <div className="botones-ejemplo">
        <button className="boton" disabled={enviando}>{enviando ? 'Creando…' : 'Crear un token'}</button>
      </div>
    </form>
  );
}
