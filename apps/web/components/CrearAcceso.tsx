'use client';

import { useActionState, useState } from 'react';
import { type Creado, crearAcceso } from '@/app/conectar/acciones';

const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' }) : 'sin fecha');

/** Un botón que copia un texto y dice «Copiado» un momento. */
export function Copiar({ texto, etiqueta = 'Copiar', primario = false }: { texto: string; etiqueta?: string; primario?: boolean }) {
  const [hecho, setHecho] = useState(false);
  return (
    <button type="button" className={primario ? 'boton primario copiar' : 'boton-cabeza copiar'}
      onClick={() => void navigator.clipboard?.writeText(texto).then(() => { setHecho(true); setTimeout(() => setHecho(false), 1800); }).catch(() => {})}>
      {hecho ? '✓ Copiado' : etiqueta}
    </button>
  );
}

/** Un texto para copiar tal cual: una línea de órdenes o un trozo de configuración. */
export function ParaCopiar({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  return (
    <div className="para-copiar">
      <pre className="mono">{texto}</pre>
      <Copiar texto={texto} etiqueta={etiqueta} />
    </div>
  );
}

export type AsistenteConToken = 'claude-code' | 'gemini' | 'otro';
const NOMBRE: Record<AsistenteConToken, string> = { 'claude-code': 'Claude Code', gemini: 'Gemini CLI', otro: 'Otro asistente' };

/**
 * Para los asistentes que no piden permiso por su cuenta (Claude Code, Gemini CLI…): Hedge crea una llave, la enseña una
 * vez y da lo que hay que pegar en ese asistente, ya con la llave dentro.
 */
export function CrearAcceso({ asistente }: { asistente: AsistenteConToken }) {
  const [r, accion, enviando] = useActionState<Creado, FormData>(crearAcceso, null);
  if (r && 'token' in r) {
    const pegar = asistente === 'claude-code'
      ? `claude mcp add --transport http hedge ${r.url} --header "Authorization: Bearer ${r.token}"`
      : asistente === 'gemini'
        ? JSON.stringify({ mcpServers: { hedge: { httpUrl: r.url, headers: { Authorization: `Bearer ${r.token}` } } } }, null, 2)
        : JSON.stringify({ mcpServers: { hedge: { url: r.url, headers: { Authorization: `Bearer ${r.token}` } } } }, null, 2);
    return (
      <div className="acceso-nuevo" role="status">
        <ol className="pasos-conectar">
          {asistente === 'claude-code' && <li><span>Pega esta orden en una terminal:</span><ParaCopiar texto={pegar} etiqueta="Copiar la orden" /></li>}
          {asistente === 'gemini' && <li><span>Añádelo a <code className="mono">~/.gemini/settings.json</code> (si ya tienes <code className="mono">mcpServers</code>, solo la parte de <code className="mono">hedge</code>):</span><ParaCopiar texto={pegar} etiqueta="Copiar" /></li>}
          {asistente === 'otro' && <li><span>En su configuración de servidores MCP (Cursor, VS Code, Windsurf…), algo así:</span><ParaCopiar texto={pegar} etiqueta="Copiar" /></li>}
          <li><span>Abre el asistente y pregúntale por {r.gestora ? 'tus clientes' : 'tu cartera'}.</span></li>
        </ol>
        <p className="nota-llave">
          <b>Va con tu llave dentro</b>, y solo se enseña ahora. Quien la tenga entra como tú: no la compartas. Vale hasta el {fecha(r.caduca)};
          la puedes quitar cuando quieras abajo, en «Tus asistentes».
        </p>
      </div>
    );
  }
  return (
    <form action={accion} className="crear-llave">
      <input type="hidden" name="nota" value={NOMBRE[asistente]} />
      <input type="hidden" name="dias" value="30" />
      <p className="gris">Este asistente no pide permiso por su cuenta: necesita una llave tuya. Hedge la crea y te da lo que tienes que pegar, ya con ella dentro.</p>
      {r && 'error' in r ? <p className="error-ejemplo">{r.error}</p> : null}
      <button className="boton primario" disabled={enviando}>{enviando ? 'Preparándolo…' : `Preparar ${NOMBRE[asistente]}`}</button>
    </form>
  );
}
