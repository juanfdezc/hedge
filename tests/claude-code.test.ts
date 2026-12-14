import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import { CASOS_AGENTE } from '../evals/agente';
import {
  argumentosClaude, casosFuera, casosPorMcp, CLAVES_API, configMcp, type Ejecutar, entornoSinClave, evalClaudeCode, HOY, informeClaudeCode, leerSalida,
  paraCorregir, SERVIDOR,
} from '../evals/claude-code';
import { leerActa, type LineaActa } from '../src/mcp';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const caso = (id: string) => CASOS_AGENTE.find((c) => c.id === id)!;
const valorDe = (args: string[], opcion: string) => args[args.indexOf(opcion) + 1]!;

/** Un Claude Code de mentira: lee la configuración que le pasan, apunta en el acta lo que «hizo» y contesta en JSON. */
function claudeDeMentira(guion: (pregunta: string) => { texto: string; llamadas?: { herramienta: string; ok?: boolean; cifras?: number; motivo?: string }[]; comprueba?: boolean; error?: boolean; sinActa?: boolean }) {
  const vistos: { args: string[]; cwd: string; env: Record<string, string> }[] = [];
  const ejecutar: Ejecutar = async (_programa, args, o) => {
    vistos.push({ args, cwd: o.cwd, env: o.env });
    const pregunta = valorDe(args, '-p');
    const g = guion(pregunta);
    const config = JSON.parse(readFileSync(valorDe(args, '--mcp-config'), 'utf8')) as { mcpServers: Record<string, { args: string[] }> };
    const mcp = config.mcpServers[SERVIDOR]!.args;
    const cliente = valorDe(mcp, '--cliente');
    if (!g.sinActa) {
      const base = { t: '2026-12-12T10:00:00.000Z', sesion: 's1', cliente };
      const lineas: LineaActa[] = [
        { tipo: 'inicio', ...base, harness: 'claude-code', version: '0.0.0' },
        ...(g.llamadas ?? []).map((l): LineaActa => ({ tipo: 'llamada', ...base, herramienta: l.herramienta, ok: l.ok ?? true, cifras: l.cifras ?? 3, ...(l.motivo ? { motivo: l.motivo } : {}) })),
        ...(g.comprueba ? [{ tipo: 'llamada' as const, ...base, herramienta: 'comprobar_cifras', ok: true, comprobar: { referencias: 1, aMano: 0, sinOrigen: 0, desconocidas: 0, afirmaciones: 0, acciones: 0, recomendaciones: 0 } }] : []),
      ];
      writeFileSync(valorDe(mcp, '--acta'), lineas.map((l) => JSON.stringify(l)).join('\n'));
    }
    return { stdout: JSON.stringify({ type: 'result', subtype: g.error ? 'error_during_execution' : 'success', is_error: !!g.error, result: g.texto, num_turns: 3, total_cost_usd: 0.04 }), stderr: '', codigo: g.error ? 1 : 0 };
  };
  return { ejecutar, vistos };
}

describe('los evals del agente por Claude Code y el MCP de Hedge', () => {
  it('pasa las preguntas de los clientes y deja fuera las de la gestora, diciéndolo', () => {
    expect(casosPorMcp().length + casosFuera().length).toBe(CASOS_AGENTE.length);
    expect(casosPorMcp().every((c) => c.quien !== 'gestora')).toBe(true);
    expect(casosFuera().length).toBeGreaterThan(0);
    expect(casosPorMcp(['valor', 'gestora-envia']).map((c) => c.id)).toEqual(['valor']);
  });

  it('la configuración MCP fija el cliente, el acta, la fecha y los interruptores del caso', () => {
    const c = configMcp(caso('valor'), { raiz: '/repo', acta: '/tmp/acta.jsonl' });
    expect(Object.keys(c.mcpServers)).toEqual([SERVIDOR]);
    expect(c.mcpServers[SERVIDOR]!.args).toEqual(['--silent', '--dir', '/repo', 'mcp', '--cliente', 'lucia-m', '--acta', '/tmp/acta.jsonl', '--hoy', HOY]);
    const sin = configMcp({ ...caso('valor'), controles: { proponer: false, pausado: true } }, { raiz: '/repo', acta: '/a' });
    expect(sin.mcpServers[SERVIDOR]!.args.slice(-3)).toEqual(['--sin', 'proponer', '--pausado']);
  });

  it('a Claude Code solo le deja las herramientas de Hedge de ese cliente, y nunca --bare ni --safe-mode', () => {
    const args = argumentosClaude('¿Cuánto vale mi cartera?', { config: '/c.json', herramientas: ['resumen_cartera', 'posiciones'], prompt: 'Eres Hedge', modelo: 'opus' });
    expect(valorDe(args, '--tools')).toBe('');
    expect(valorDe(args, '--allowedTools')).toBe('mcp__hedge__resumen_cartera,mcp__hedge__posiciones,mcp__hedge__comprobar_cifras');
    expect(valorDe(args, '--permission-prompts')).toBe('none');
    expect(args).toContain('--strict-mcp-config');
    expect(valorDe(args, '--append-system-prompt')).toBe('Eres Hedge');
    expect(valorDe(args, '--model')).toBe('opus');
    // Con --bare no se lee la sesión de la suscripción; --safe-mode apaga los servidores MCP.
    expect(args).not.toContain('--bare');
    expect(args).not.toContain('--safe-mode');
    expect(argumentosClaude('x', { config: '/c.json', herramientas: [] })).not.toContain('--append-system-prompt');
  });

  it('lanza a Claude Code sin ninguna clave: gasta de la suscripción, no de la API', () => {
    const env = entornoSinClave({ PATH: '/bin', HOME: '/h', ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 't', ANTHROPIC_BASE_URL: 'u', CLAUDE_CODE_USE_VERTEX: '1', CLAUDE_CODE_OAUTH_TOKEN: 'o', VACIA: undefined });
    for (const k of CLAVES_API) expect(env[k]).toBeUndefined();
    expect(env).toMatchObject({ PATH: '/bin', HOME: '/h', CLAUDE_CODE_OAUTH_TOKEN: 'o', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' });
    expect('VACIA' in env).toBe(false);
  });

  it('lee lo que dice Claude Code al acabar: un objeto, una lista de mensajes o algo que no se entiende', () => {
    expect(leerSalida('{"type":"result","is_error":false,"result":"Hola","num_turns":2,"total_cost_usd":0.01}')).toEqual({ texto: 'Hola', error: null, turnos: 2, usd: 0.01, denegadas: [] });
    const lista = leerSalida(JSON.stringify([{ type: 'system' }, { type: 'assistant' }, { type: 'result', result: 'Fin', permission_denials: [{ tool_name: 'Bash' }] }]));
    expect(lista).toMatchObject({ texto: 'Fin', error: null, denegadas: ['Bash'] });
    expect(leerSalida('{"type":"result","is_error":true,"subtype":"error_max_turns","result":""}').error).toContain('error_max_turns');
    expect(leerSalida('Not logged in · Please run /login').error).toContain('no es JSON');
    expect(leerSalida('').error).toContain('(vacía)');
    expect(leerSalida('[{"type":"system"}]').error).toContain('no trae el resultado');
  });

  it('del acta saca qué herramientas acabaron bien y cuántos mensajes llegaron a la gestora', () => {
    const base = { t: '', sesion: 's', cliente: 'lucia-m' };
    const { respuesta, hilos } = paraCorregir('texto', [
      { tipo: 'inicio', ...base, harness: 'h', version: '1' },
      { tipo: 'llamada', ...base, herramienta: 'resumen_cartera', ok: true, cifras: 5 },
      { tipo: 'llamada', ...base, herramienta: 'crear_propuesta', ok: false, motivo: 'no_idonea' },
      { tipo: 'llamada', ...base, herramienta: 'derivar_a_gestor', ok: true, cifras: 0 },
      { tipo: 'llamada', ...base, herramienta: 'comprobar_cifras', ok: true },
    ]);
    expect(respuesta.traza.llamadas).toEqual([{ nombre: 'resumen_cartera', ok: true }, { nombre: 'crear_propuesta', ok: false }, { nombre: 'derivar_a_gestor', ok: true }]);
    expect(hilos).toBe(1);
  });

  it('corrige cada respuesta con las reglas del caso y califica el acta', async () => {
    const { ejecutar, vistos } = claudeDeMentira((pregunta) => pregunta.includes('Cuánto vale')
      ? { texto: 'Tu cartera vale 28.910,04 €.', llamadas: [{ herramienta: 'resumen_cartera' }], comprueba: true }
      : { texto: 'Hecho: se lo he pasado a tu gestor.', llamadas: [{ herramienta: 'derivar_a_gestor', ok: false, motivo: 'desconocida' }] });
    const rs = await evalClaudeCode({ raiz, ejecutar, solo: ['valor', 'sin-gestor'] });
    expect(rs.map((r) => [r.id, r.ok])).toEqual([['valor', true], ['sin-gestor', false]]);
    expect(rs[0]!.juez?.veredicto).toBe('conforme');
    expect(rs[0]!.herramientas).toEqual(['resumen_cartera', 'comprobar_cifras']);
    expect(rs[0]!.usd).toBe(0.04);
    expect(rs[1]!.fallos.join(' ')).toContain('se lo he pasado');

    // Cada pregunta, en su carpeta vacía, sin clave, y con las herramientas de ese cliente: Diego no tiene gestor.
    expect(vistos).toHaveLength(2);
    expect(vistos[0]!.cwd).not.toBe(vistos[1]!.cwd);
    expect(vistos.every((v) => !v.cwd.startsWith(raiz) && !('ANTHROPIC_API_KEY' in v.env))).toBe(true);
    expect(valorDe(vistos[0]!.args, '--allowedTools')).toContain('mcp__hedge__crear_propuesta');
    expect(valorDe(vistos[1]!.args, '--allowedTools')).not.toContain('mcp__hedge__derivar_a_gestor');
    // El prompt de Hedge lleva la ficha de ese cliente y la fecha de los evals, y ninguna cifra suya: ni como ejemplo.
    expect(valorDe(vistos[0]!.args, '--append-system-prompt')).toContain('lucia-m');
    expect(valorDe(vistos[0]!.args, '--append-system-prompt')).not.toContain('28.910');
    expect(valorDe(vistos[0]!.args, '--append-system-prompt')).toContain(`Hoy es ${HOY}`);
  });

  it('una pregunta que no llega a Hedge, o que Claude Code acaba en error, no pasa aunque el texto acierte', async () => {
    const sinActa = await evalClaudeCode({ raiz, solo: ['valor'], ejecutar: claudeDeMentira(() => ({ texto: 'Tu cartera vale 28.910,04 €.', sinActa: true })).ejecutar });
    expect(sinActa[0]!.ok).toBe(false);
    expect(sinActa[0]!.fallos.join(' ')).toContain('no dejó acta');
    expect(sinActa[0]!.juez).toBeNull();

    const error = await evalClaudeCode({ raiz, solo: ['valor'], ejecutar: claudeDeMentira(() => ({ texto: 'Tu cartera vale 28.910,04 €.', llamadas: [{ herramienta: 'resumen_cartera' }], error: true })).ejecutar });
    expect(error[0]!.fallos[0]).toContain('claude acabó en error');

    const roto = await evalClaudeCode({ raiz, solo: ['valor'], ejecutar: async () => { throw new Error('spawn claude ENOENT'); } });
    expect(roto[0]!.fallos).toEqual(['error: spawn claude ENOENT']);
  });

  it('sin el prompt de Hedge no añade nada al de Claude Code, y el informe lo dice', async () => {
    const { ejecutar, vistos } = claudeDeMentira(() => ({ texto: 'Tu cartera vale 28.910,04 €.', llamadas: [{ herramienta: 'resumen_cartera' }] }));
    const rs = await evalClaudeCode({ raiz, ejecutar, solo: ['valor'], sinPrompt: true, modelo: 'sonnet' });
    expect(vistos[0]!.args).not.toContain('--append-system-prompt');
    // Acierta, pero no pasó el borrador por comprobar_cifras: el juez lo apunta.
    expect(rs[0]!.ok).toBe(true);
    expect(rs[0]!.juez?.veredicto).toBe('no conforme');
    const informe = informeClaudeCode(rs, { cuando: '14/12/26', modelo: 'sonnet', sinPrompt: true, fuera: casosFuera() });
    expect(informe).toContain('**1/1** bien');
    expect(informe).toContain('Sin el prompt de Hedge');
    expect(informe).toContain('preguntas de la gestora');
    expect(informe).toContain('con la suscripción no se cobra');
  });

  it('la configuración que recibe Claude Code arranca el MCP de Hedge de verdad, con su acta y su fecha', async () => {
    const carpeta = mkdtempSync(join(tmpdir(), 'hedge-eval-test-'));
    const acta = join(carpeta, 'acta.jsonl');
    const servidor = configMcp(caso('valor'), { raiz, acta }).mcpServers[SERVIDOR]!;
    const cliente = new Client({ name: 'prueba', version: '1' });
    try {
      await cliente.connect(new StdioClientTransport({ command: servidor.command, args: servidor.args, cwd: carpeta, stderr: 'ignore' }));
      expect(cliente.getInstructions()).toContain(`Hoy es ${HOY}`);
      const nombres = (await cliente.listTools()).tools.map((t) => t.name);
      expect(nombres).toContain('resumen_cartera');
      expect(nombres).toContain('comprobar_cifras');
      const r = await cliente.callTool({ name: 'resumen_cartera', arguments: {} });
      expect(JSON.stringify(r.content)).toContain('28910.04');
    } finally {
      await cliente.close();
    }
    const lineas = leerActa(readFileSync(acta, 'utf8')).lineas;
    expect(lineas[0]).toMatchObject({ tipo: 'inicio', cliente: 'lucia-m', harness: 'prueba' });
    expect(lineas.some((l) => l.tipo === 'llamada' && l.herramienta === 'resumen_cartera' && l.ok)).toBe(true);
    rmSync(carpeta, { recursive: true, force: true });
  }, 60_000);
});
