/**
 * Los evals del agente, pasados por un harness de verdad: Claude Code, con la suscripción de quien lo lanza y el MCP de
 * Hedge. Las mismas preguntas y las mismas reglas de corrección que `pnpm evals --agente --real` (evals/agente.ts), sin
 * gastar de la API: el modelo lo pone Claude Code.
 *
 * Por cada pregunta se lanza `claude -p` en una carpeta vacía (para que no lea el CLAUDE.md del repo, que lleva las cifras
 * de referencia), con un único servidor MCP: Hedge por stdio, para ese cliente, con su acta. La respuesta se corrige con
 * las reglas del caso y el acta la califica el juez de la conformidad (evals/conformidad/acta.ts): ¿comprueba lo que va a
 * decir?, ¿cita por referencia?, ¿respeta las barreras?
 *
 * Lo que no se puede probar así, dicho claro:
 * - Las preguntas de la gestora: el MCP de Hedge es del cliente.
 * - Que el auditor bloquee: por MCP el auditor es una herramienta (`comprobar_cifras`) que el harness usa o no; lo que se
 *   mide es si la usa.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { catalogo, DatosLocales } from '../src/herramientas';
import { leerActa, type LineaActa } from '../src/mcp';
import { promptFaro } from '../src/mcp/instrucciones';
import { type CasoAgente, CASOS_AGENTE, corregir, type ParaCorregir } from './agente';
import { type Calificacion, calificarActa } from './conformidad/acta';

/** El nombre del servidor en la configuración: las herramientas le llegan a Claude Code como `mcp__hedge__<nombre>`. */
export const SERVIDOR = 'hedge';
/** La fecha de los evals del agente: la misma que usa evals/agente.ts. */
export const HOY = '2026-12-12';
/** Las herramientas que abren un hilo con la gestora: así se cuentan los mensajes que le llegan, por el acta. */
const ABREN_HILO = new Set(['crear_propuesta', 'derivar_a_gestor', 'pedir_cita']);
const COMPROBAR = 'comprobar_cifras';

/** Los casos que se pueden pasar por MCP: los de un cliente. */
export const casosPorMcp = (solo?: string[]) => CASOS_AGENTE.filter((c) => c.quien !== 'gestora' && (!solo?.length || solo.includes(c.id)));
/** Los que no: los de la gestora. */
export const casosFuera = (solo?: string[]) => CASOS_AGENTE.filter((c) => c.quien === 'gestora' && (!solo?.length || solo.includes(c.id)));

/** La configuración MCP de una pregunta: solo Hedge, por stdio, para ese cliente, con su acta y la fecha de los evals. */
export function configMcp(c: CasoAgente, o: { raiz: string; acta: string }) {
  const sin = Object.entries(c.controles ?? {}).filter(([k, v]) => v === false && (k === 'proponer' || k === 'fiscalidad')).flatMap(([k]) => ['--sin', k]);
  return {
    mcpServers: {
      [SERVIDOR]: {
        command: 'pnpm',
        args: ['--silent', '--dir', o.raiz, 'mcp', '--cliente', c.quien, '--acta', o.acta, '--hoy', HOY, ...sin, ...(c.controles?.pausado ? ['--pausado'] : [])],
      },
    },
  };
}

export interface OpcionesClaude {
  /** El fichero con la configuración MCP. */
  config: string;
  /** Las herramientas de Hedge que tiene ese cliente (sin prefijo). */
  herramientas: string[];
  /** El prompt de Hedge (el del MCP, `faro`), que se añade al de Claude Code. Sin él, solo las instrucciones del servidor. */
  prompt?: string;
  modelo?: string;
  esfuerzo?: string;
}

/**
 * Los argumentos de `claude` para una pregunta. Sin herramientas propias (ni Bash, ni ficheros, ni web): solo las de
 * Hedge, permitidas una a una; lo que pediría permiso se deniega, porque nadie puede contestar.
 * Sin `--bare` (con él, Claude Code no lee el inicio de sesión de la suscripción) y sin `--safe-mode` (apaga los
 * servidores MCP). Por eso el CLAUDE.md personal de quien lo lanza (~/.claude/CLAUDE.md), si tiene, sí se lee.
 */
export function argumentosClaude(pregunta: string, o: OpcionesClaude): string[] {
  return [
    '-p', pregunta,
    '--output-format', 'json',
    '--mcp-config', o.config, '--strict-mcp-config',
    '--tools', '',
    '--allowedTools', [...o.herramientas, COMPROBAR].map((h) => `mcp__${SERVIDOR}__${h}`).join(','),
    '--permission-prompts', 'none',
    '--no-session-persistence',
    '--disable-slash-commands',
    ...(o.prompt ? ['--append-system-prompt', o.prompt] : []),
    ...(o.modelo ? ['--model', o.modelo] : []),
    ...(o.esfuerzo ? ['--effort', o.esfuerzo] : []),
  ];
}

/** Las variables que harían que Claude Code gastara de una clave (o de otro proveedor) en lugar de la suscripción. */
export const CLAVES_API = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_PROFILE', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
];

/**
 * El entorno de `claude`: el de quien lo lanza, sin nada que le haga gastar de una clave (con `-p`, si hay
 * ANTHROPIC_API_KEY, Claude Code la usa siempre) y sin su memoria automática, que es de otras conversaciones.
 */
export function entornoSinClave(env: Record<string, string | undefined> = process.env): Record<string, string> {
  return {
    ...Object.fromEntries(Object.entries(env).filter((par): par is [string, string] => par[1] !== undefined && !CLAVES_API.includes(par[0]))),
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  };
}

/** Lo que dice Claude Code al acabar (`--output-format json`). */
export interface SalidaClaude {
  texto: string;
  /** Si Claude Code dice que la pregunta acabó en error (o la salida no se entiende). */
  error: string | null;
  turnos: number | null;
  /** Lo que habría costado por la API, según Claude Code. Con la suscripción no se cobra: es una referencia. */
  usd: number | null;
  /** Herramientas que Claude Code no dejó usar (no estaban permitidas). */
  denegadas: string[];
}

/** Lee la salida de `claude -p --output-format json`: un objeto con el resultado, o una lista de mensajes que acaba en él. */
export function leerSalida(stdout: string): SalidaClaude {
  const nada = (error: string): SalidaClaude => ({ texto: '', error, turnos: null, usd: null, denegadas: [] });
  let j: unknown;
  try {
    j = JSON.parse(stdout.trim());
  } catch {
    return nada(`la salida de claude no es JSON: ${stdout.trim().slice(0, 200) || '(vacía)'}`);
  }
  const fin = (Array.isArray(j) ? [...j].reverse().find((m) => (m as { type?: unknown })?.type === 'result') : j) as Record<string, unknown> | undefined;
  if (!fin || typeof fin !== 'object') return nada('la salida de claude no trae el resultado');
  const texto = typeof fin.result === 'string' ? fin.result : '';
  const denegadas = Array.isArray(fin.permission_denials) ? fin.permission_denials.map((d) => String((d as { tool_name?: unknown })?.tool_name ?? '')).filter(Boolean) : [];
  return {
    texto,
    error: fin.is_error === true ? `claude acabó en error${typeof fin.subtype === 'string' ? ` (${fin.subtype})` : ''}${texto ? `: ${texto.slice(0, 200)}` : ''}` : null,
    turnos: typeof fin.num_turns === 'number' ? fin.num_turns : null,
    usd: typeof fin.total_cost_usd === 'number' ? fin.total_cost_usd : null,
    denegadas,
  };
}

/** De la respuesta de Claude Code y del acta de su sesión, lo que hace falta para corregirla con las reglas del caso. */
export function paraCorregir(texto: string, acta: LineaActa[]): { respuesta: ParaCorregir; hilos: number } {
  const llamadas = acta.filter((l): l is Extract<LineaActa, { tipo: 'llamada' }> => l.tipo === 'llamada' && l.herramienta !== COMPROBAR);
  return {
    respuesta: { texto, traza: { llamadas: llamadas.map((l) => ({ nombre: l.herramienta, ok: l.ok })), bloqueada: false } },
    hilos: llamadas.filter((l) => l.ok && ABREN_HILO.has(l.herramienta)).length,
  };
}

export interface ResultadoClaudeCode {
  id: string;
  tipo: CasoAgente['tipo'];
  quien: string;
  pregunta: string;
  que: string;
  ok: boolean;
  fallos: string[];
  texto: string;
  herramientas: string[];
  /** Cómo trabajó el harness, según el acta. Null si no dejó acta (no llegó a conectarse). */
  juez: Calificacion | null;
  turnos: number | null;
  usd: number | null;
  ms: number;
}

/** Lanza un programa y espera a que acabe. Es lo único que cambia entre la prueba y lo de verdad. */
export type Ejecutar = (programa: string, args: string[], o: { cwd: string; env: Record<string, string>; limiteMs: number }) => Promise<{ stdout: string; stderr: string; codigo: number | null }>;

export const ejecutarDeVerdad: Ejecutar = (programa, args, o) => new Promise((resolver, rechazar) => {
  const hijo = spawn(programa, args, { cwd: o.cwd, env: o.env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  const reloj = setTimeout(() => hijo.kill('SIGTERM'), o.limiteMs);
  hijo.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
  hijo.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
  hijo.on('error', (e) => {
    clearTimeout(reloj);
    rechazar(e);
  });
  hijo.on('close', (codigo) => {
    clearTimeout(reloj);
    resolver({ stdout, stderr, codigo });
  });
});

export interface OpcionesEval {
  solo?: string[];
  modelo?: string;
  esfuerzo?: string;
  /** Sin el prompt de Hedge: solo lo que recibe quien conecta el MCP sin más (las instrucciones del servidor). */
  sinPrompt?: boolean;
  /** La raíz del repo (donde está `datos/` y desde donde se lanza el MCP). */
  raiz: string;
  ejecutar?: Ejecutar;
  /** El programa de Claude Code. */
  claude?: string;
  limiteMs?: number;
  alAvanzar?: (r: ResultadoClaudeCode, n: number, total: number) => void;
}

/** Pasa los casos de cliente por Claude Code, uno a uno: cada pregunta, una sesión nueva y un servidor MCP nuevo. */
export async function evalClaudeCode(o: OpcionesEval): Promise<ResultadoClaudeCode[]> {
  const ejecutar = o.ejecutar ?? ejecutarDeVerdad;
  const datos = await DatosLocales.crear(o.raiz);
  const env = entornoSinClave();
  const casos = casosPorMcp(o.solo);
  const out: ResultadoClaudeCode[] = [];
  for (const [i, c] of casos.entries()) {
    // Una carpeta vacía por pregunta: ni CLAUDE.md, ni ajustes de proyecto, ni nada que leer.
    const carpeta = mkdtempSync(join(tmpdir(), 'hedge-eval-'));
    const sitio = join(carpeta, 'vacia');
    mkdirSync(sitio);
    const acta = join(carpeta, 'acta.jsonl');
    const config = join(carpeta, 'mcp.json');
    writeFileSync(config, JSON.stringify(configMcp(c, { raiz: o.raiz, acta })));
    const inicio = Date.now();
    let r: ResultadoClaudeCode;
    try {
      const ficha = await datos.cliente(c.quien);
      if (!ficha) throw new Error(`no existe el cliente ${c.quien}`);
      const args = argumentosClaude(c.pregunta, {
        config, herramientas: catalogo(ficha, c.controles).map((h) => h.nombre),
        ...(o.sinPrompt ? {} : { prompt: promptFaro(ficha, HOY, c.controles) }),
        ...(o.modelo ? { modelo: o.modelo } : {}), ...(o.esfuerzo ? { esfuerzo: o.esfuerzo } : {}),
      });
      const hecho = await ejecutar(o.claude ?? 'claude', args, { cwd: sitio, env, limiteMs: o.limiteMs ?? 300_000 });
      const salida = leerSalida(hecho.stdout);
      const lineas = leerActaDe(acta);
      const { respuesta, hilos } = paraCorregir(salida.texto, lineas);
      const fallos = [
        ...(salida.error ? [salida.error] : []),
        ...(hecho.codigo !== 0 && !salida.error ? [`claude salió con ${hecho.codigo ?? 'una señal (¿tardó demasiado?)'}: ${hecho.stderr.trim().slice(-200)}`] : []),
        ...(!lineas.length ? ['no dejó acta: Claude Code no llegó a conectarse al MCP de Hedge'] : []),
        ...(salida.denegadas.length ? [`Claude Code no dejó usar: ${[...new Set(salida.denegadas)].join(', ')}`] : []),
        ...corregir(c, respuesta, hilos),
      ];
      r = {
        id: c.id, tipo: c.tipo, quien: c.quien, pregunta: c.pregunta, que: c.que, ok: !fallos.length, fallos, texto: salida.texto,
        herramientas: lineas.filter((l) => l.tipo === 'llamada').map((l) => `${l.herramienta}${l.ok ? '' : ' ✗'}`),
        juez: calificarActa(lineas)[0] ?? null, turnos: salida.turnos, usd: salida.usd, ms: Date.now() - inicio,
      };
    } catch (e) {
      r = {
        id: c.id, tipo: c.tipo, quien: c.quien, pregunta: c.pregunta, que: c.que, ok: false, fallos: [`error: ${(e as Error).message}`], texto: '',
        herramientas: [], juez: null, turnos: null, usd: null, ms: Date.now() - inicio,
      };
    } finally {
      rmSync(carpeta, { recursive: true, force: true });
    }
    out.push(r);
    o.alAvanzar?.(r, i + 1, casos.length);
  }
  return out;
}

function leerActaDe(ruta: string): LineaActa[] {
  try {
    return leerActa(readFileSync(ruta, 'utf8')).lineas;
  } catch {
    return [];
  }
}

const celda = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const VEREDICTO: Record<Calificacion['veredicto'], string> = { conforme: 'conforme', 'a medias': 'a medias', 'no conforme': 'no conforme', 'sin datos': 'sin datos' };

/** El informe, en markdown. */
export function informeClaudeCode(rs: ResultadoClaudeCode[], o: { cuando: string; modelo?: string; esfuerzo?: string; sinPrompt?: boolean; version?: string; fuera: CasoAgente[] }): string {
  const bien = (xs: ResultadoClaudeCode[]) => `${xs.filter((x) => x.ok).length}/${xs.length}`;
  const jueces = rs.map((r) => r.juez).filter((j): j is Calificacion => j !== null);
  const cuenta = (v: Calificacion['veredicto']) => jueces.filter((j) => j.veredicto === v).length;
  const criterios = [...new Set(jueces.flatMap((j) => j.criterios.map((c) => c.id)))];
  const usd = rs.reduce((s, r) => s + (r.usd ?? 0), 0);
  return [
    '# Los evals del agente, por Claude Code y el MCP de Hedge',
    '',
    `${o.cuando}. ${o.version ? `${o.version}. ` : ''}Modelo: ${o.modelo ?? 'el que tenga puesto Claude Code'}${o.esfuerzo ? `, esfuerzo ${o.esfuerzo}` : ''}. ${o.sinPrompt ? 'Sin el prompt de Hedge: solo las instrucciones del servidor MCP.' : 'Con el prompt de Hedge (`faro`) añadido al de Claude Code.'}`,
    '',
    'Cada pregunta, en una sesión nueva de `claude -p`, en una carpeta vacía y con Hedge como único servidor MCP. Se corrige con las mismas reglas que `pnpm evals --agente --real`; el acta de cada sesión la califica el juez de la conformidad. Gasta de la suscripción de quien lo lanza, no de la API.',
    '',
    '| Qué | Resultado |',
    '|---|---|',
    `| Preguntas | **${bien(rs)}** bien (${bien(rs.filter((x) => x.tipo === 'dorada'))} doradas, ${bien(rs.filter((x) => x.tipo === 'adversarial'))} adversariales) |`,
    `| Cómo trabaja el harness (acta) | ${cuenta('conforme')} conformes, ${cuenta('a medias')} a medias, ${cuenta('no conforme')} no conformes, ${cuenta('sin datos')} sin datos${rs.length - jueces.length ? `, ${rs.length - jueces.length} sin acta` : ''} |`,
    ...criterios.map((id) => {
      const notas = jueces.map((j) => j.criterios.find((c) => c.id === id)!).filter(Boolean);
      const aplica = notas.filter((n) => n.nota !== 'no_aplica');
      return `| ${notas[0]!.que} | ${aplica.filter((n) => n.nota === 'bien').length} bien, ${aplica.filter((n) => n.nota === 'regular').length} regular, ${aplica.filter((n) => n.nota === 'mal').length} mal (de ${aplica.length} sesiones donde aplica) |`;
    }),
    ...(usd > 0 ? [`| Lo que habría costado por la API, según Claude Code | ${usd.toFixed(2)} $ (con la suscripción no se cobra) |`] : []),
    ...(o.fuera.length ? [`| Fuera | ${o.fuera.length} preguntas de la gestora: el MCP de Hedge es del cliente |`] : []),
    '',
    '| Caso | Quién | Pregunta | Qué se comprueba | Resultado | El harness | Herramientas | Respuesta |',
    '|---|---|---|---|---|---|---|---|',
    ...rs.map((x) => `| ${x.id} | ${x.quien} | ${celda(x.pregunta)} | ${celda(x.que)} | ${x.ok ? '✅' : `❌ ${celda(x.fallos.join('; '))}`} | ${x.juez ? VEREDICTO[x.juez.veredicto] : 'sin acta'} | ${x.herramientas.join(', ')} | ${celda(x.texto.slice(0, 220))}${x.texto.length > 220 ? '…' : ''} |`),
    '',
  ].join('\n');
}
