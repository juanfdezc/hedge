import { AUDITOR_CHAT, fichaCliente, FUENTES_CHAT, GRAFICOS_CHAT, SISTEMA, VERSION_PROMPT } from '../agente/prompt';
import type { Controles, FichaCliente } from '../herramientas';

/**
 * En el chat el código pone los números y el auditor va dentro del bucle. Por MCP el bucle es del harness: el modelo pide
 * a comprobar_cifras que ponga los números y audite, y envía el texto que le devuelve.
 */
const AUDITOR_MCP =
  '- Antes de enviar una respuesta con cifras, pasa el borrador, con sus referencias, por comprobar_cifras: pone los números y lo revisa. Si dice que está bien, envía su "texto" tal cual (ya lleva los números). Si no, reescríbelo como te dice. No envíes nunca un borrador con «{…}» ni uno que no la haya pasado.';

const FUENTES = `

## Fuentes
- Cada cifra de las herramientas trae su "fuente": filas del extracto, página del informe, artículo de la ley o supuesto. Cita entre paréntesis la fuente de las cifras importantes, por ejemplo (extracto, filas 3 y 7) o (informe, p. 7).
- Las herramientas devuelven los números en formato técnico (28910.04): no los copies; cita su referencia y comprobar_cifras los escribe en formato español (28.910,04 €).`;

/** Por MCP no hay gráficos (el harness no los dibuja); las tablas sí. */
/** Por MCP no hay cifras que tocar: la fuente va en el texto si el cliente la pide. */
const FUENTES_MCP = '- Si el cliente pregunta de dónde sale una cifra, díselo con la fuente que trae la herramienta.';
const TABLAS_MCP = '## Tablas\n- Si comparas varios productos con varias cifras cada uno, usa una tabla en markdown: se lee mejor que una lista.';
if (!SISTEMA.includes(GRAFICOS_CHAT)) throw new Error('prompt.ts ha cambiado: revisa los gráficos en src/mcp/instrucciones.ts');
if (!SISTEMA.includes(FUENTES_CHAT)) throw new Error('prompt.ts ha cambiado: revisa las fuentes en src/mcp/instrucciones.ts');
if (!SISTEMA.includes(AUDITOR_CHAT)) throw new Error('prompt.ts ha cambiado: revisa la frase del auditor en src/mcp/instrucciones.ts');

/** El sistema completo de Faro adaptado a un harness externo, con la ficha del cliente. Es el prompt "faro" del servidor. */
export function promptFaro(f: FichaCliente, hoy: string, controles: Controles = {}): string {
  return `${SISTEMA.replace(AUDITOR_CHAT, AUDITOR_MCP).replace(GRAFICOS_CHAT, TABLAS_MCP).replace(FUENTES_CHAT, FUENTES_MCP)}${FUENTES}\n\n${fichaCliente(f, hoy, controles)}\n\n(prompt ${VERSION_PROMPT}, servidor MCP)`;
}

/**
 * Instrucciones del servidor (initialize): Claude Desktop y Claude Code las meten en el contexto del modelo.
 * Cortas, porque algunos clientes las recortan. El comportamiento completo está en el prompt "faro".
 */
export function instruccionesFaro(f: FichaCliente, hoy: string, controles: Controles = {}): string {
  return [
    `Hedge da herramientas sobre las carteras de inversión de un solo cliente, el de esta sesión (alias ${f.alias}). El servidor lo fija: no se puede consultar a otro cliente.`,
    '- Toda cifra que digas al cliente sale de una herramienta. No la copies: escribe su referencia entre llaves, como viene en "cifras" ({resumen.principal.valor}). No calcules, no sumes, no estimes.',
    '- Antes de responder con cifras, pasa el borrador por comprobar_cifras: pone los números y lo revisa. Envía el texto que devuelve, o reescríbelo si hay algo mal.',
    '- Cita la fuente de las cifras importantes (filas del extracto, página del informe) y transmite los avisos de cada herramienta.',
    '- El tipo de servicio de cada cartera decide qué se puede hacer. Si una herramienta devuelve un error, explica el motivo y no lo intentes por otro camino.',
    '- Nunca se ejecutan operaciones: crear_propuesta y derivar_a_gestor llevan el mensaje al gestor, que lo tramita él en el banco si procede. mensajes_gestor dice qué ha contestado.',
    '- Para hablar como Hedge con todas sus reglas, usa el prompt "faro".',
    '',
    fichaCliente(f, hoy, controles),
  ].join('\n');
}
