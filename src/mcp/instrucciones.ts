import { AUDITOR_CHAT, fichaCliente, FUENTES_CHAT, GRAFICOS_CHAT, SISTEMA, VERSION_PROMPT } from '../agente/prompt';
import { fichaGestor, SISTEMA_GESTOR, VERSION_PROMPT_GESTOR } from '../agente/prompt-gestor';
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
- Las herramientas devuelven los números en formato técnico (12345.67): no los copies; cita su referencia y comprobar_cifras los escribe en formato español (12.345,67 €).`;

/**
 * Las fuentes para el cliente: cada cifra trae la suya en palabras (como en la web), y no se dice salvo que pregunte.
 * La gestora, en cambio, las cita con su fichero, sus filas o su página (FUENTES).
 */
const FUENTES_CLIENTE = `

## Fuentes
- Cada cifra de las herramientas trae su "fuente", ya escrita para el cliente («Tu extracto del banco: …»). No la menciones en tu respuesta salvo que el cliente pregunte de dónde sale una cifra; entonces, díselo con esas palabras, sin nombres de ficheros ni números de fila.
- Las herramientas devuelven los números en formato técnico (12345.67): no los copies; cita su referencia y comprobar_cifras los escribe en formato español (12.345,67 €).`;

/** No calcular: la regla más dura, igual para el cliente y la gestora. */
const NO_CALCULES =
  '- No calcules ninguna cifra, tampoco un porcentaje, una diferencia, una suma o una media a partir de otras que te den las herramientas (por ejemplo, el resultado sobre lo aportado): si ninguna herramienta la da, di que Hedge no la tiene calculada.';

/** Por MCP no hay gráficos (el harness no los dibuja); las tablas sí. */
/** Por MCP no hay cifras que tocar: la fuente va en el texto si el cliente la pide. */
const FUENTES_MCP = '- Si el cliente pregunta de dónde sale una cifra, díselo con la fuente que trae la herramienta.';
const TABLAS_MCP = '## Tablas\n- Si comparas varios productos con varias cifras cada uno, usa una tabla en markdown: se lee mejor que una lista.';
if (!SISTEMA.includes(GRAFICOS_CHAT)) throw new Error('prompt.ts ha cambiado: revisa los gráficos en src/mcp/instrucciones.ts');
if (!SISTEMA.includes(FUENTES_CHAT)) throw new Error('prompt.ts ha cambiado: revisa las fuentes en src/mcp/instrucciones.ts');
if (!SISTEMA.includes(AUDITOR_CHAT)) throw new Error('prompt.ts ha cambiado: revisa la frase del auditor en src/mcp/instrucciones.ts');

/** El sistema completo de Faro adaptado a un harness externo, con la ficha del cliente. Es el prompt "faro" del servidor. */
export function promptFaro(f: FichaCliente, hoy: string, controles: Controles = {}): string {
  return `${SISTEMA.replace(AUDITOR_CHAT, `${AUDITOR_MCP}\n${NO_CALCULES}`).replace(GRAFICOS_CHAT, TABLAS_MCP).replace(FUENTES_CHAT, FUENTES_MCP)}${FUENTES_CLIENTE}\n\n${fichaCliente(f, hoy, controles)}\n\n(prompt ${VERSION_PROMPT}, servidor MCP)`;
}

/**
 * Instrucciones del servidor (initialize): Claude Desktop y Claude Code las meten en el contexto del modelo.
 * Cortas, porque algunos clientes las recortan. El comportamiento completo está en el prompt "faro".
 */
export function instruccionesFaro(f: FichaCliente, hoy: string, controles: Controles = {}): string {
  return [
    `Hedge da herramientas sobre las carteras de inversión de un solo cliente, el de esta sesión (alias ${f.alias}). El servidor lo fija: no se puede consultar a otro cliente.`,
    '- Toda cifra que digas al cliente sale de una herramienta. No la copies: escribe su referencia entre llaves, como viene en "cifras" ({resumen.principal.valor}).',
    NO_CALCULES,
    '- Antes de responder con cifras, pasa el borrador por comprobar_cifras: pone los números y lo revisa. Envía el texto que devuelve tal cual, sin añadir nada después (una frase nueva con una cifra, también un porcentaje o una proporción, vuelve a pasar), o reescríbelo si hay algo mal. Nunca envíes un texto con «{…}».',
    '- Habla al cliente de tú y por su nombre, nunca por su alias.',
    '- No digas de dónde sale cada cifra salvo que el cliente lo pregunte: entonces, con la "fuente" que trae, que ya está escrita para él. Transmite los avisos de cada herramienta.',
    '- El tipo de servicio de cada cartera decide qué se puede hacer. Si una herramienta devuelve un error, explica el motivo y no lo intentes por otro camino.',
    '- Nunca se ejecutan operaciones: crear_propuesta y derivar_a_gestor llevan el mensaje al gestor, que lo tramita él en el banco si procede. mensajes_gestor dice qué ha contestado.',
    '- Para hablar como Hedge con todas sus reglas, usa el prompt "faro".',
    '',
    fichaCliente(f, hoy, controles),
  ].join('\n');
}

/** El sistema de la gestora adaptado a un harness externo, con su ficha (decisión 90). Es su prompt "faro". */
export function promptGestora(gestor: string, clientes: FichaCliente[], hoy: string): string {
  return `${SISTEMA_GESTOR}\n\n## Antes de enviar\n${AUDITOR_MCP}\n${NO_CALCULES}${FUENTES}\n\n${fichaGestor(gestor, clientes, hoy)}\n\n(prompt ${VERSION_PROMPT_GESTOR}, servidor MCP)`;
}

/** Las instrucciones del servidor para una gestora: cortas, como las del cliente. */
export function instruccionesGestora(gestor: string, clientes: FichaCliente[], hoy: string): string {
  return [
    `Hedge da herramientas sobre las carteras de los clientes de una gestora de banca privada, la de esta sesión (alias ${gestor}). El servidor lo fija: solo ve a sus clientes, y de ellos solo lo de su entidad.`,
    '- Toda cifra sale de una herramienta. No la copies: escribe su referencia entre llaves, como viene en "cifras".',
    NO_CALCULES,
    '- Antes de responder con cifras (también días o fechas por referencia), pasa el borrador por comprobar_cifras y envía el texto que devuelve tal cual, sin añadir nada después, o reescríbelo si hay algo mal. Nunca envíes un texto con «{…}».',
    '- Nunca se ejecutan operaciones ni se envía nada a un cliente: borrador_respuesta deja un borrador en el hilo, y ella lo revisa y lo envía desde su consola.',
    '- Los objetivos que un cliente apunta en Hedge, sus vigías y sus conversaciones son suyos: no los ve ninguna herramienta.',
    '- Para hablar como Hedge con todas sus reglas, usa el prompt "faro".',
    '',
    fichaGestor(gestor, clientes, hoy),
  ].join('\n');
}
