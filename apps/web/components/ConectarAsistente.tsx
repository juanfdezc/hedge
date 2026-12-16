'use client';

import { useState } from 'react';
import { Copiar, CrearAcceso } from './CrearAcceso';

type Asistente = 'claude' | 'chatgpt' | 'claude-code' | 'gemini' | 'otro';

const ASISTENTES: { id: Asistente; nombre: string; donde: string }[] = [
  { id: 'claude', nombre: 'Claude', donde: 'claude.ai y Claude Desktop' },
  { id: 'chatgpt', nombre: 'ChatGPT', donde: 'en la web o la app' },
  { id: 'claude-code', nombre: 'Claude Code', donde: 'en una terminal' },
  { id: 'gemini', nombre: 'Gemini CLI', donde: 'en una terminal' },
  { id: 'otro', nombre: 'Otro', donde: 'Cursor, VS Code…' },
];

/**
 * Cómo conectar Hedge a un asistente (decisión 102): primero el asistente; después, sus pasos, de uno en uno. Claude y
 * ChatGPT piden permiso por su cuenta (OAuth): basta con la dirección y decir «Permitir». Los demás, con una llave que
 * Hedge crea y mete en lo que hay que pegar.
 */
export function ConectarAsistente({ url, gestora, conLlaves }: { url: string; gestora: boolean; conLlaves: boolean }) {
  const [cual, setCual] = useState<Asistente>('claude');
  const direccion = (
    <div className="direccion-mcp">
      <code className="mono">{url}</code>
      <Copiar texto={url} etiqueta="Copiar la dirección" primario />
    </div>
  );
  return (
    <section className="tarjeta conectar-pasos" aria-label="Cómo conectarlo">
      <h2>¿Qué asistente usas?</h2>
      <div className="elige-asistente" role="tablist" aria-label="Elige tu asistente">
        {ASISTENTES.map((a) => (
          <button key={a.id} role="tab" type="button" aria-selected={cual === a.id} className="opcion-asistente" onClick={() => setCual(a.id)}>
            <b>{a.nombre}</b>
            <small>{a.donde}</small>
          </button>
        ))}
      </div>

      <div role="tabpanel" className="panel-asistente">
        {cual === 'claude' && (
          <ol className="pasos-conectar">
            <li><span>Copia la dirección de Hedge.</span>{direccion}</li>
            <li><span>En Claude, abre <b>Configuración → Conectores</b> y pulsa <b>Añadir conector personalizado</b>. Ponle de nombre «Hedge» y pega la dirección.</span></li>
            <li><span>Pulsa <b>Conectar</b>. Claude te trae a esta web: di <b>Permitir</b> (si te lo pide, entra antes en Hedge).</span></li>
            <li><span>Listo. En una conversación nueva, pregúntale por {gestora ? 'tus clientes' : 'tu cartera'}: Hedge te enseña las cifras en sus propias pantallas.</span></li>
          </ol>
        )}
        {cual === 'chatgpt' && (
          <ol className="pasos-conectar">
            <li><span>Copia la dirección de Hedge.</span>{direccion}</li>
            <li><span>En ChatGPT, abre <b>Configuración → Aplicaciones y conectores → Configuración avanzada</b> y enciende el <b>modo desarrollador</b> (si tu cuenta lo tiene).</span></li>
            <li><span>Pulsa <b>Crear</b>, ponle de nombre «Hedge», pega la dirección y elige <b>OAuth</b> como autenticación.</span></li>
            <li><span>ChatGPT te trae a esta web: di <b>Permitir</b>. Después, en una conversación, activa Hedge y pregúntale.</span></li>
          </ol>
        )}
        {(cual === 'claude-code' || cual === 'gemini' || cual === 'otro') && (conLlaves
          ? <CrearAcceso key={cual} asistente={cual} />
          : <p className="gris">Aquí las llaves necesitan la base de datos (<code className="mono">FARO_DATOS=postgres</code>). Mientras, el MCP de esta web usa las de <code className="mono">FARO_MCP_TOKENS</code>.</p>)}
      </div>

      <div className="pregunta-ejemplo">
        <span className="mono">PRUEBA A PREGUNTARLE</span>
        <p>{gestora ? '«¿Qué tengo esta semana?» · «Prepárame la reunión con Lucía M.» · «¿Quién tiene Repsol?»' : '«¿Cómo va mi cartera?» · «¿Cuánto me cuestan mis fondos?» · «¿Qué quedamos en la última reunión?»'}</p>
      </div>
    </section>
  );
}
