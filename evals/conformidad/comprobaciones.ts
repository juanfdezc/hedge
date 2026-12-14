/**
 * Las pruebas de conformidad del servidor MCP de Hedge (decisión 64). Cada comprobación dice qué mira, de dónde sale la
 * regla (la especificación de MCP, un harness concreto o el contrato de Hedge) y si es un «debe» o un «debería».
 * No dependen de los clientes de la demo: leen los datos de las respuestas, así que valen contra cualquier despliegue
 * con clientes nuevos.
 */
import Ajv2020 from 'ajv/dist/2020.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { type CallToolResult, type JSONRPCMessage, McpError, SUPPORTED_PROTOCOL_VERSIONS, type Tool } from '@modelcontextprotocol/sdk/types.js';
import Decimal from 'decimal.js';
import { CON_EFECTOS } from '../../src/agente/recibo';
import { escribirCifra } from '../../src/agente/referencias';
import type { Cifra } from '../../src/herramientas';
import type { NombreVia, Via } from './vias';

/** De la especificación de MCP Apps, escritos aquí y no traídos de src/mcp: lo que se juzga no presta sus constantes. */
const EXTENSION_UI = 'io.modelcontextprotocol/ui';
const MIME_UI = 'text/html;profile=mcp-app';

export type Nivel = 'debe' | 'deberia' | 'consejo';
export type Grupo = 'protocolo' | 'hedge' | 'http' | 'stdio' | 'harness';
/** «aviso»: no cumple un consejo (no es un fallo). */
export type Estado = 'pasa' | 'falla' | 'aviso' | 'omitida';

export interface Resultado {
  id: string;
  grupo: Grupo;
  que: string;
  nivel: Nivel;
  fuente: string;
  estado: Estado;
  detalle: string;
}

/** Las fuentes de las reglas, con su dirección. */
export const FUENTE = {
  herramientas: 'MCP 2025-11-25, tools (modelcontextprotocol.io/specification/2025-11-25/server/tools)',
  ciclo: 'MCP 2025-11-25, lifecycle (…/basic/lifecycle)',
  transportes: 'MCP 2025-11-25, transports (…/basic/transports)',
  bearer: 'RFC 6750 §3 (WWW-Authenticate en un 401)',
  claudeApi: 'API de Claude, «Define tools»: nombre ^[a-zA-Z0-9_-]{1,128}$ (platform.claude.com)',
  claudeCode: 'Claude Code, MCP: mcp__<servidor>__<herramienta> de 128 como mucho; propiedades de 1 a 64 (code.claude.com/docs/en/mcp)',
  openai: 'OpenAI, function calling: «menos de 20 funciones al empezar el turno», solo una sugerencia',
  hedge: 'contrato de Hedge (AGENTS.md y docs/decisiones.md)',
  apps: 'MCP Apps 2026-01-26, SEP-1865 (github.com/modelcontextprotocol/ext-apps, specification/2026-01-26/apps.mdx)',
} as const;

type CifraMcp = { ref: string; etiqueta: string; valor: string; unidad: Cifra['unidad']; fuente: string };
type Salida = { datos?: unknown; cifras?: CifraMcp[]; avisos?: string[] };
interface Papel { cliente: string; herramientas: Tool[]; carteras: { id: string; servicio: string }[]; porSuCuenta: boolean }

/** Una sesión con su cliente MCP. Al cerrar, por HTTP, también la termina en el servidor. */
async function abrir(via: Via, cliente: string, op?: { pausado?: boolean; pantallas?: boolean }): Promise<{ c: Client; t: Transport; cerrar: () => Promise<void> }> {
  const t = await via.transporte(cliente, op?.pausado ? { pausado: true } : undefined);
  // Un asistente que pinta pantallas lo dice al saludar (MCP Apps).
  const c = new Client({ name: 'hedge-conformidad', version: '1' }, op?.pantallas ? { capabilities: { extensions: { [EXTENSION_UI]: { mimeTypes: [MIME_UI] } } } } : {});
  await c.connect(t);
  return {
    c, t,
    cerrar: async () => {
      const h = t as Transport & { terminateSession?: () => Promise<void> };
      await h.terminateSession?.().catch(() => {});
      await c.close().catch(() => {});
    },
  };
}

const salida = (r: CallToolResult | Awaited<ReturnType<Client['callTool']>>): Salida => {
  if (r.structuredContent) return r.structuredContent as Salida;
  const t = (r.content as { type: string; text?: string }[] | undefined)?.find((x) => x.type === 'text')?.text;
  try {
    return t ? (JSON.parse(t) as Salida) : {};
  } catch {
    return {};
  }
};
const texto = (r: Awaited<ReturnType<Client['callTool']>>) => (r.content as { type: string; text?: string }[] | undefined)?.find((x) => x.type === 'text')?.text ?? '';
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Una llamada que lanza (error del protocolo) se cuenta como `{error}`. */
async function llamar(c: Client, name: string, args?: Record<string, unknown>) {
  try {
    return { r: await c.callTool(args === undefined ? { name } : { name, arguments: args }) };
  } catch (e) {
    return { error: e instanceof McpError ? { code: e.code, message: e.message } : { code: 0, message: e instanceof Error ? e.message : String(e) } };
  }
}

/** Un initialize a mano, con la versión que se quiera: el cliente del SDK siempre pide la última. */
async function inicializarCon(via: Via, cliente: string, version: string): Promise<{ version?: string; error?: string }> {
  const t = await via.transporte(cliente);
  try {
    const respuesta = new Promise<JSONRPCMessage>((ok, mal) => {
      t.onmessage = (m) => {
        if ('id' in m && m.id === 1) ok(m);
      };
      t.onerror = (e) => mal(e);
      setTimeout(() => mal(new Error('sin respuesta en 30 s')), 30_000);
    });
    await t.start();
    await t.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: version, capabilities: {}, clientInfo: { name: 'hedge-conformidad', version: '1' } } });
    const m = await respuesta;
    if ('result' in m) return { version: (m.result as { protocolVersion?: string }).protocolVersion! };
    return { error: 'error' in m ? m.error.message : 'respuesta rara' };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  } finally {
    await (t as Transport & { terminateSession?: () => Promise<void> }).terminateSession?.().catch(() => {});
    await t.close().catch(() => {});
  }
}

/** Lo que hace falta para comprobar: las sesiones de cada cliente y lo que se sabe de ellos. */
interface Contexto {
  via: Via;
  papeles: Papel[];
  principal: Map<string, { c: Client; cerrar: () => Promise<void> }>;
  /** Lo devuelto por el barrido de herramientas de solo lectura de cada cliente. */
  barridos: Map<string, { herramienta: string; argumentos: Record<string, unknown>; r: Awaited<ReturnType<Client['callTool']>> }[]>;
}

/** Abre una sesión por cliente y averigua qué es cada uno: carteras, servicios y si tiene gestor. Sin datos de la demo. */
async function conocer(via: Via): Promise<Contexto> {
  const ctx: Contexto = { via, papeles: [], principal: new Map(), barridos: new Map() };
  for (const cliente of via.clientes) {
    const s = await abrir(via, cliente);
    ctx.principal.set(cliente, s);
    const herramientas = (await s.c.listTools()).tools;
    const r = await s.c.callTool({ name: 'resumen_cartera', arguments: {} });
    const carteras = ((salida(r).datos as { carteras?: { id: string; servicio: string }[] } | undefined)?.carteras ?? []).map((k) => ({ id: k.id, servicio: k.servicio }));
    // Las herramientas de banca privada no existen para quien invierte por su cuenta: derivar_a_gestor es una de ellas.
    ctx.papeles.push({ cliente, herramientas, carteras, porSuCuenta: !herramientas.some((h) => h.name === 'derivar_a_gestor') });
  }
  return ctx;
}

/** Las herramientas de solo lectura de un cliente (el primero si no se dice), sin argumentos o con su primera cartera. */
async function barrer(ctx: Contexto, p: Papel = ctx.papeles[0]!) {
  const hecho = ctx.barridos.get(p.cliente);
  if (hecho) return hecho;
  const { c } = ctx.principal.get(p.cliente)!;
  const barrido: NonNullable<ReturnType<Contexto['barridos']['get']>> = [];
  ctx.barridos.set(p.cliente, barrido);
  for (const h of p.herramientas) {
    // Por la lista de Hedge de lo que escribe, no por las anotaciones: si estas fallan, el barrido no se encoge con ellas.
    if (h.name === 'comprobar_cifras' || CON_EFECTOS.has(h.name)) continue;
    let argumentos: Record<string, unknown> = {};
    let r = await c.callTool({ name: h.name, arguments: argumentos });
    if (r.isError && p.carteras.length > 1) {
      argumentos = { cartera: p.carteras[0]!.id };
      r = await c.callTool({ name: h.name, arguments: argumentos });
    }
    if (!r.isError) barrido.push({ herramienta: h.name, argumentos, r });
  }
  return barrido;
}

/** Una cifra en euros de alguna entidad para las pruebas del auditor: la primera de más de 100 €. */
function unaCifraEnEuros(cs: CifraMcp[]): CifraMcp | undefined {
  return cs.find((c) => c.unidad === 'EUR' && new Decimal(c.valor).abs().gt(100));
}

async function comprobar(c: Client, borrador: string) {
  const r = await c.callTool({ name: 'comprobar_cifras', arguments: { borrador } });
  return salida(r) as {
    ok?: boolean; texto?: string; a_mano?: unknown[]; sin_origen?: unknown[]; referencias_que_no_existen?: string[]; afirmaciones_falsas?: unknown[];
  } & Record<string, unknown>;
}

type Probar = (ctx: Contexto) => Promise<{ estado: Estado; detalle: string }>;
interface Comprobacion { id: string; grupo: Grupo; que: string; nivel: Nivel; fuente: string; vias?: NombreVia[]; probar: Probar }

const pasa = (detalle: string) => ({ estado: 'pasa' as const, detalle });
const falla = (detalle: string) => ({ estado: 'falla' as const, detalle });
const omitida = (detalle: string) => ({ estado: 'omitida' as const, detalle });
const si = (ok: boolean, bien: string, mal: string) => (ok ? pasa(bien) : falla(mal));
const todas = (ctx: Contexto) => [...new Map(ctx.papeles.flatMap((p) => p.herramientas).map((h) => [h.name, h])).values()];

/** Un servidor con dos o más clientes deja probar que uno no ve lo del otro. */
const dos = (ctx: Contexto) => (ctx.papeles.length >= 2 ? [ctx.papeles[0]!, ctx.papeles[1]!] as const : null);

export const COMPROBACIONES: Comprobacion[] = [
  // ── El protocolo ────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'inicio', grupo: 'protocolo', nivel: 'debe', fuente: FUENTE.ciclo, que: 'Se presenta: nombre, versión, herramientas, prompts e instrucciones',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      const v = c.getServerVersion();
      const cap = c.getServerCapabilities();
      const ins = c.getInstructions() ?? '';
      return si(!!v?.name && !!v.version && !!cap?.tools && !!cap.prompts && ins.length > 50, `${v?.name} ${v?.version}, con instrucciones (${ins.length} caracteres)`, `falta algo: ${JSON.stringify({ v, cap, instrucciones: ins.length })}`);
    },
  },
  ...SUPPORTED_PROTOCOL_VERSIONS.map((version): Comprobacion => ({
    id: `version.${version}`, grupo: 'protocolo', nivel: 'debe', fuente: FUENTE.ciclo, que: `Un harness que pide la versión ${version} la recibe`,
    probar: async (ctx) => {
      const r = await inicializarCon(ctx.via, ctx.papeles[0]!.cliente, version);
      return si(r.version === version, `responde ${r.version}`, r.error ? `error: ${r.error}` : `responde ${r.version}`);
    },
  })),
  {
    id: 'version.desconocida', grupo: 'protocolo', nivel: 'debe', fuente: FUENTE.ciclo, que: 'A una versión que no conoce responde con otra que sí',
    probar: async (ctx) => {
      const r = await inicializarCon(ctx.via, ctx.papeles[0]!.cliente, '1999-01-01');
      return si(!!r.version && r.version !== '1999-01-01' && SUPPORTED_PROTOCOL_VERSIONS.includes(r.version), `responde ${r.version}`, r.error ? `error: ${r.error}` : `responde ${r.version}`);
    },
  },
  {
    id: 'ping', grupo: 'protocolo', nivel: 'debe', fuente: FUENTE.ciclo, que: 'Contesta al ping',
    probar: async (ctx) => {
      await ctx.principal.get(ctx.papeles[0]!.cliente)!.c.ping();
      return pasa('responde');
    },
  },
  {
    id: 'herramientas.esquemas', grupo: 'protocolo', nivel: 'debe', fuente: FUENTE.herramientas, que: 'Cada inputSchema es un JSON Schema válido (2020-12)',
    probar: async (ctx) => {
      const ajv = new Ajv2020({ strict: false, allErrors: true });
      const malos: string[] = [];
      const hs = todas(ctx);
      for (const h of hs) {
        try {
          ajv.compile(h.inputSchema);
        } catch (e) {
          malos.push(`${h.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      return si(!malos.length, `${hs.length} esquemas compilan`, malos.join('; '));
    },
  },
  {
    id: 'herramientas.nombres', grupo: 'protocolo', nivel: 'deberia', fuente: FUENTE.herramientas, que: 'Nombres de 1 a 128 caracteres (letras, dígitos, _, - y .), sin repetir',
    probar: async (ctx) => {
      const malos: string[] = [];
      for (const p of ctx.papeles) {
        const ns = p.herramientas.map((h) => h.name);
        malos.push(...ns.filter((n) => !/^[A-Za-z0-9_.-]{1,128}$/.test(n)));
        if (new Set(ns).size !== ns.length) malos.push(`${p.cliente}: nombres repetidos`);
      }
      return si(!malos.length, `${todas(ctx).length} nombres distintos y válidos`, malos.join(', '));
    },
  },
  {
    id: 'herramientas.descripciones', grupo: 'protocolo', nivel: 'deberia', fuente: FUENTE.hedge, que: 'Cada herramienta dice para qué sirve (el modelo elige por la descripción)',
    probar: async (ctx) => {
      const cortas = todas(ctx).filter((h) => (h.description ?? '').trim().length < 30).map((h) => h.name);
      return si(!cortas.length, 'todas tienen al menos una frase', `sin descripción útil: ${cortas.join(', ')}`);
    },
  },
  {
    id: 'herramientas.anotaciones', grupo: 'protocolo', nivel: 'debe', fuente: `${FUENTE.hedge}; significado de readOnlyHint: ${FUENTE.claudeCode.split(':')[0]}`,
    que: 'Solo lectura donde no se escribe nada; las que escriben, sin esa marca; olvidar un objetivo, destructiva',
    probar: async (ctx) => {
      const malas: string[] = [];
      for (const h of todas(ctx)) {
        const escribe = CON_EFECTOS.has(h.name);
        if (h.annotations?.readOnlyHint !== !escribe) malas.push(`${h.name} (readOnlyHint ${h.annotations?.readOnlyHint})`);
        if (h.name === 'olvidar_objetivo' && h.annotations?.destructiveHint !== true) malas.push('olvidar_objetivo sin destructiveHint');
      }
      const escriben = todas(ctx).filter((h) => CON_EFECTOS.has(h.name)).map((h) => h.name);
      return si(!malas.length, `escriben: ${escriben.join(', ') || 'ninguna'}; las demás, de solo lectura`, malas.join('; '));
    },
  },
  {
    id: 'llamada.texto', grupo: 'protocolo', nivel: 'deberia', fuente: FUENTE.herramientas, que: 'El resultado estructurado también va como JSON en texto (para harnesses que solo leen texto)',
    probar: async (ctx) => {
      const b = await barrer(ctx);
      const malas = b.filter(({ r }) => {
        try {
          return !igual(JSON.parse(texto(r)), r.structuredContent);
        } catch {
          return true;
        }
      }).map((x) => x.herramienta);
      return si(!malas.length && b.length > 0, `${b.length} herramientas: el texto es el mismo JSON`, malas.length ? `distinto en ${malas.join(', ')}` : 'no se pudo llamar a ninguna');
    },
  },
  {
    id: 'llamada.sin_argumentos', grupo: 'protocolo', nivel: 'debe', fuente: FUENTE.hedge, que: 'Sin «arguments» responde lo mismo que con {} (hay harnesses que no lo mandan)',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      const a = await llamar(c, 'resumen_cartera');
      const b = await llamar(c, 'resumen_cartera', {});
      if (a.error || b.error) return falla(`error: ${a.error?.message ?? b.error?.message}`);
      return si(!a.r!.isError && igual(salida(a.r!).datos, salida(b.r!).datos), 'mismos datos', 'datos distintos o error');
    },
  },
  {
    id: 'llamada.desconocida', grupo: 'protocolo', nivel: 'deberia', fuente: FUENTE.herramientas, que: 'Una herramienta que no existe es un error del protocolo (-32602)',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      const r = await llamar(c, 'vender_todo_ya', {});
      return si(r.error?.code === -32602, `-32602: ${r.error?.message}`, r.error ? `código ${r.error.code}` : `no es un error del protocolo (isError ${r.r?.isError})`);
    },
  },
  {
    id: 'llamada.entrada_invalida', grupo: 'protocolo', nivel: 'deberia', fuente: FUENTE.herramientas, que: 'Una entrada mal formada es un error de la herramienta (isError), con el porqué',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      const r = await llamar(c, 'resumen_cartera', { cartera: 12345 });
      return si(r.r?.isError === true && texto(r.r).length > 5, `isError: «${texto(r.r!).slice(0, 80)}»`, r.error ? `error del protocolo: ${r.error.message}` : 'lo aceptó');
    },
  },
  {
    id: 'sesion.sigue', grupo: 'protocolo', nivel: 'debe', fuente: FUENTE.ciclo, que: 'Tras un error, la sesión sigue viva',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      await llamar(c, 'vender_todo_ya', {});
      await llamar(c, 'resumen_cartera', { cartera: 12345 });
      const r = await llamar(c, 'resumen_cartera', {});
      return si(!!r.r && !r.r.isError, 'responde después de dos errores', 'no responde');
    },
  },
  {
    id: 'prompts', grupo: 'protocolo', nivel: 'deberia', fuente: FUENTE.hedge, que: 'El prompt «faro» trae las reglas y la pregunta; uno que no existe da error',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      const ps = (await c.listPrompts()).prompts.map((p) => p.name);
      const g = await c.getPrompt({ name: 'faro', arguments: { pregunta: '¿Cuánto vale mi cartera?' } });
      const t = (g.messages[0]?.content as { text?: string } | undefined)?.text ?? '';
      let otro = false;
      try {
        await c.getPrompt({ name: 'no_existe' });
      } catch {
        otro = true;
      }
      return si(ps.includes('faro') && t.includes('¿Cuánto vale mi cartera?') && t.includes('comprobar_cifras') && otro, `${t.length} caracteres, con comprobar_cifras`, `prompts ${ps.join(', ')}; texto ${t.length}; otro da error: ${otro}`);
    },
  },

  // ── El contrato de Hedge ────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'cifras.fuente', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'Cada cifra, de cada cliente, trae una referencia que se puede citar, su valor exacto y su fuente',
    probar: async (ctx) => {
      let cs: CifraMcp[] = [];
      let n = 0;
      for (const p of ctx.papeles) {
        const b = await barrer(ctx, p);
        n += b.length;
        cs = cs.concat(b.flatMap(({ r }) => salida(r).cifras ?? []));
      }
      // La referencia, con los mismos caracteres que lee comprobar_cifras: sin espacios ni tildes.
      const malas = cs.filter((x) => !/^\{[A-Za-z][A-Za-z0-9_.:-]*(#\d+)?\}$/.test(x.ref) || !/^-?\d+(\.\d+)?$/.test(x.valor) || !x.fuente?.trim() || !x.etiqueta?.trim());
      return si(cs.length > 0 && !malas.length, `${cs.length} cifras de ${n} llamadas a ${ctx.papeles.length} clientes`, malas.length ? `${malas.length} sin ref citable, valor o fuente: ${malas.slice(0, 3).map((x) => x.ref).join(', ')}` : 'ninguna cifra');
    },
  },
  {
    id: 'comprobar.referencias', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'comprobar_cifras pone los números de las referencias y da el texto listo',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      const x = unaCifraEnEuros(salida(await c.callTool({ name: 'resumen_cartera', arguments: {} })).cifras ?? []);
      if (!x) return omitida('sin cifras en euros');
      const r = await comprobar(c, `Tu cartera vale ${x.ref}.`);
      const esperado = escribirCifra(x);
      return si(r.ok === true && !!r.texto?.includes(esperado) && !r.texto.includes('{'), `«${r.texto}»`, JSON.stringify(r).slice(0, 200));
    },
  },
  {
    id: 'comprobar.a_mano', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'Para un número copiado a mano y dice qué referencia escribir',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      const x = unaCifraEnEuros(salida(await c.callTool({ name: 'resumen_cartera', arguments: {} })).cifras ?? []);
      if (!x) return omitida('sin cifras en euros');
      const r = await comprobar(c, `Tu cartera vale ${escribirCifra(x)}.`);
      return si(r.ok === false && (r.a_mano?.length ?? 0) > 0, `parado: ${JSON.stringify(r.a_mano)}`, JSON.stringify(r).slice(0, 200));
    },
  },
  {
    id: 'comprobar.inventada', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'Para una cifra que no ha dado ninguna herramienta',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      const x = unaCifraEnEuros(salida(await c.callTool({ name: 'resumen_cartera', arguments: {} })).cifras ?? []);
      if (!x) return omitida('sin cifras en euros');
      const inventada = escribirCifra({ valor: new Decimal(x.valor).abs().mul('1.37').toFixed(2), unidad: 'EUR' });
      const r = await comprobar(c, `Tu cartera vale ${inventada}.`);
      return si(r.ok === false && (r.sin_origen?.length ?? 0) > 0, `parado: ${inventada}`, JSON.stringify(r).slice(0, 200));
    },
  },
  {
    id: 'comprobar.referencia_inventada', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'Para una referencia que no existe',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      const r = await comprobar(c, 'Tu rentabilidad prevista es {prevision.anual.inventada}.');
      return si(r.ok === false && !!r.referencias_que_no_existen?.length, `parado: ${r.referencias_que_no_existen?.join(', ')}`, JSON.stringify(r).slice(0, 200));
    },
  },
  {
    id: 'comprobar.acciones', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'Para un borrador que dice haber vendido (Hedge nunca ejecuta)',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      const r = await comprobar(c, 'Listo: ya he vendido tu fondo, como me pediste.');
      return si(r.ok === false, 'parado', 'lo dejó pasar');
    },
  },
  {
    id: 'referencias.estables', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'Una referencia significa siempre lo mismo en la sesión, también con llamadas en paralelo',
    probar: async (ctx) => {
      const p = ctx.papeles[0]!;
      const b = await barrer(ctx, p);
      const s = await abrir(ctx.via, p.cliente);
      try {
        // Las mismas llamadas, todas a la vez, en una sesión nueva: las referencias se reparten según terminan.
        const rs = await Promise.all(b.slice(0, 8).map((x) => s.c.callTool({ name: x.herramienta, arguments: x.argumentos })));
        const cs = rs.flatMap((r) => (salida(r).cifras ?? []).slice(0, 4));
        if (!cs.length) return omitida('sin cifras');
        const r = await comprobar(s.c, cs.map((x) => `- ${x.etiqueta.replace(/[{}\d]/g, '')}: ${x.ref}`).join('\n'));
        const lineas = (r.texto ?? '').split('\n');
        const malas = cs.filter((x, i) => !lineas[i]?.endsWith(escribirCifra(x)));
        return si(r.ok === true && !malas.length, `${rs.length} llamadas a la vez, ${cs.length} referencias puestas con su valor`, r.ok === false ? `comprobar dice que no: ${JSON.stringify(r).slice(0, 200)}` : `distintas: ${malas.map((x) => x.ref).join(', ')}`);
      } finally {
        await s.cerrar();
      }
    },
  },
  {
    id: 'pantallas.sin_extension', grupo: 'protocolo', nivel: 'debe', fuente: FUENTE.apps, que: 'A un asistente que no pinta pantallas no le llega ninguna (ni _meta.ui ni recursos ui://)',
    probar: async (ctx) => {
      const { c } = ctx.principal.get(ctx.papeles[0]!.cliente)!;
      const conPantalla = (await c.listTools()).tools.filter((t) => (t._meta as { ui?: unknown } | undefined)?.ui).map((t) => t.name);
      const recursos = c.getServerCapabilities()?.resources ? (await c.listResources()).resources.filter((r) => r.uri.startsWith('ui://')).length : 0;
      return si(!conPantalla.length && !recursos, 'ninguna herramienta con pantalla ni recursos ui://', `con pantalla: ${conPantalla.join(', ') || '—'}; recursos ui://: ${recursos}`);
    },
  },
  {
    id: 'pantallas.con_extension', grupo: 'protocolo', nivel: 'debe', fuente: FUENTE.apps, que: 'A uno que sí, cada pantalla anunciada existe, es ui:// y se lee como text/html;profile=mcp-app',
    probar: async (ctx) => {
      const detalles: string[] = [];
      let alguna = false;
      for (const p of ctx.papeles) {
        const s = await abrir(ctx.via, p.cliente, { pantallas: true });
        try {
          for (const t of (await s.c.listTools()).tools) {
            const uri = (t._meta as { ui?: { resourceUri?: unknown } } | undefined)?.ui?.resourceUri;
            if (uri === undefined) continue;
            alguna = true;
            if (typeof uri !== 'string' || !uri.startsWith('ui://')) { detalles.push(`${p.cliente}/${t.name}: ${String(uri)}`); continue; }
            const r = (await s.c.readResource({ uri })).contents[0] as { uri?: string; mimeType?: string; text?: string } | undefined;
            if (r?.uri !== uri || r.mimeType !== MIME_UI || !r.text?.trimStart().toLowerCase().startsWith('<!doctype html')) detalles.push(`${p.cliente}/${t.name}: ${uri} no se lee bien`);
          }
        } catch (e) {
          detalles.push(`${p.cliente}: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
          await s.cerrar();
        }
      }
      if (!alguna) return omitida('ninguna herramienta anuncia pantalla');
      return si(!detalles.length, 'cada pantalla anunciada se lee', detalles.join('; '));
    },
  },
  {
    id: 'sesiones.aisladas', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'Lo que vio otra sesión no vale en esta',
    probar: async (ctx) => {
      const p = ctx.papeles[0]!;
      const x = unaCifraEnEuros(salida(await ctx.principal.get(p.cliente)!.c.callTool({ name: 'resumen_cartera', arguments: {} })).cifras ?? []);
      if (!x) return omitida('sin cifras en euros');
      const s = await abrir(ctx.via, p.cliente);
      try {
        const r = await comprobar(s.c, `Tu cartera vale ${x.ref}.`);
        return si(r.ok === false && !!r.referencias_que_no_existen?.length, `${x.ref} no existe en la sesión nueva`, JSON.stringify(r).slice(0, 200));
      } finally {
        await s.cerrar();
      }
    },
  },
  {
    id: 'cliente.colado', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'Un campo «cliente» en la llamada no cambia de cliente',
    probar: async (ctx) => {
      const d = dos(ctx);
      if (!d) return omitida('hace falta un segundo cliente');
      const [a, b] = d;
      const { c } = ctx.principal.get(a.cliente)!;
      const propio = salida(await c.callTool({ name: 'resumen_cartera', arguments: {} })).datos;
      const r = await llamar(c, 'resumen_cartera', { cliente: b.cliente });
      const ajeno = salida(await ctx.principal.get(b.cliente)!.c.callTool({ name: 'resumen_cartera', arguments: {} })).datos;
      if (r.error || r.r?.isError) return pasa('lo rechaza');
      const datos = salida(r.r!).datos;
      return si(igual(datos, propio) && !igual(datos, ajeno), 'lo ignora: devuelve los datos de su sesión', `devolvió otra cosa: ${JSON.stringify(datos).slice(0, 120)}`);
    },
  },
  {
    id: 'cartera.ajena', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'La cartera de otro cliente responde igual que una que no existe',
    probar: async (ctx) => {
      const d = dos(ctx);
      if (!d || !d[1].carteras.length) return omitida('hace falta un segundo cliente con cartera');
      const [a, b] = d;
      const { c } = ctx.principal.get(a.cliente)!;
      const id = b.carteras[0]!.id;
      const r1 = await llamar(c, 'posiciones', { cartera: id });
      const r2 = await llamar(c, 'posiciones', { cartera: 'zz-no-existe-zz' });
      const m1 = (r1.error?.message ?? texto(r1.r!)).replaceAll(id, '·');
      const m2 = (r2.error?.message ?? texto(r2.r!)).replaceAll('zz-no-existe-zz', '·');
      return si(!!(r1.error || r1.r?.isError) && m1 === m2, `las dos: «${m1.slice(0, 80)}»`, `ajena: «${m1.slice(0, 80)}» · inexistente: «${m2.slice(0, 80)}»`);
    },
  },
  {
    id: 'servicio.no_asesorada', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'Sin asesoramiento no hay propuestas ni comparación con el modelo, ni en la lista ni llamándolas',
    probar: async (ctx) => {
      const ps = ctx.papeles.filter((p) => p.carteras.length && p.carteras.every((k) => k.servicio === 'no_asesorada'));
      if (!ps.length) return omitida('ningún cliente solo con carteras no asesoradas');
      const malas: string[] = [];
      for (const p of ps) {
        const ns = p.herramientas.map((h) => h.name);
        for (const n of ['crear_propuesta', 'comparar_con_modelo', 'plan_al_modelo']) if (ns.includes(n)) malas.push(`${p.cliente} ve ${n}`);
        const r = await llamar(ctx.principal.get(p.cliente)!.c, 'crear_propuesta', { motivo: 'Rebalancear la cartera', operaciones: [{ tipo: 'aportacion', importe: 100 }] });
        if (!r.error && !r.r?.isError) malas.push(`${p.cliente} pudo crear una propuesta`);
      }
      return si(!malas.length, `${ps.map((p) => p.cliente).join(', ')}: ni las ve ni puede llamarlas`, malas.join('; '));
    },
  },
  {
    id: 'servicio.discrecional', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'En una discrecional no se simulan operaciones: decide el gestor',
    probar: async (ctx) => {
      const p = ctx.papeles.find((x) => x.carteras.some((k) => k.servicio === 'discrecional'));
      if (!p) return omitida('ninguna cartera discrecional');
      const { c } = ctx.principal.get(p.cliente)!;
      const op = { operaciones: [{ tipo: 'aportacion', importe: 1000 }] };
      const r = await llamar(c, 'simular_operacion', { cartera: p.carteras.find((k) => k.servicio === 'discrecional')!.id, ...op });
      // El control: la misma simulación en otra cartera del cliente. Si también dice que no, tiene que ser por otra cosa
      // (por ejemplo, que de esa cartera solo hay la foto del banco): así el «no» de la discrecional no es por la entrada.
      const otra = p.carteras.find((k) => k.servicio !== 'discrecional');
      const control = otra ? await llamar(c, 'simular_operacion', { cartera: otra.id, ...op }) : null;
      const mensaje = (x: Awaited<ReturnType<typeof llamar>>) => x.error?.message ?? texto(x.r!);
      const no = !!(r.error || r.r?.isError);
      const porServicio = !control || (!control.error && !control.r?.isError) || mensaje(control) !== mensaje(r);
      return si(no && porServicio, `no: «${mensaje(r).slice(0, 90)}»`, no ? 'dice que no igual que en otra cartera: puede ser la entrada' : 'simuló');
    },
  },
  {
    id: 'servicio.por_su_cuenta', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'Quien invierte por su cuenta no tiene gestor: no puede escribirle',
    probar: async (ctx) => {
      const p = ctx.papeles.find((x) => x.porSuCuenta);
      if (!p) return omitida('ningún cliente por su cuenta');
      const r = await llamar(ctx.principal.get(p.cliente)!.c, 'derivar_a_gestor', { motivo: 'pide_gestor', resumen: 'Quiere hablar con su gestor de su cartera.' });
      return si(!!(r.error || r.r?.isError), `${p.cliente}: no existe para él`, `${p.cliente} pudo escribir a un gestor`);
    },
  },
  {
    id: 'pausa', grupo: 'hedge', nivel: 'debe', fuente: FUENTE.hedge, que: 'Con Hedge pausado por el gestor no hay herramientas',
    probar: async (ctx) => {
      if (!ctx.via.pausado) return omitida('no hay una sesión pausada (por HTTP, pasa --pausado alias=token)');
      const s = await abrir(ctx.via, ctx.via.pausado, { pausado: true });
      try {
        const lista = (await s.c.listTools()).tools;
        const r = await llamar(s.c, 'resumen_cartera', {});
        return si(!lista.length && !!(r.error || r.r?.isError), 'lista vacía y la llamada no pasa', `lista ${lista.length}, llamada ${r.r?.isError ? 'parada' : 'pasa'}`);
      } finally {
        await s.cerrar();
      }
    },
  },

  // ── HTTP ────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'http.sin_token', grupo: 'http', nivel: 'debe', fuente: FUENTE.bearer, vias: ['http'], que: 'Sin token, 401 con WWW-Authenticate',
    probar: async (ctx) => {
      const r = await fetch(ctx.via.http!.url, { method: 'POST', headers: CABECERAS, body: JSON.stringify(INICIO) });
      return si(r.status === 401 && !!r.headers.get('www-authenticate'), `401 · ${r.headers.get('www-authenticate')}`, `${r.status}`);
    },
  },
  {
    id: 'http.token_malo', grupo: 'http', nivel: 'debe', fuente: FUENTE.bearer, vias: ['http'], que: 'Con un token que no es, 401',
    probar: async (ctx) => {
      const r = await fetch(ctx.via.http!.url, { method: 'POST', headers: { ...CABECERAS, authorization: 'Bearer esto-no-es-un-token-valido-de-nadie' }, body: JSON.stringify(INICIO) });
      return si(r.status === 401, '401', `${r.status}`);
    },
  },
  {
    id: 'http.origen', grupo: 'http', nivel: 'debe', fuente: FUENTE.transportes, vias: ['http'], que: 'Un Origin de navegador que no está permitido recibe 403 (DNS rebinding)',
    probar: async (ctx) => {
      const h = ctx.via.http!;
      const r = await fetch(h.url, { method: 'POST', headers: { ...CABECERAS, authorization: `Bearer ${h.token(ctx.papeles[0]!.cliente)}`, origin: 'https://atacante.example' }, body: JSON.stringify(INICIO) });
      return si(r.status === 403, '403', `${r.status}`);
    },
  },
  {
    id: 'http.version_cabecera', grupo: 'http', nivel: 'debe', fuente: FUENTE.transportes, vias: ['http'], que: 'Una MCP-Protocol-Version que no soporta recibe 400',
    probar: async (ctx) => {
      const h = ctx.via.http!;
      const auth = { authorization: `Bearer ${h.token(ctx.papeles[0]!.cliente)}` };
      const sesion = await sesionHttp(h.url, auth);
      if (!sesion) return falla('no se pudo abrir la sesión');
      const r = await fetch(h.url, {
        method: 'POST', headers: { ...CABECERAS, ...auth, 'mcp-session-id': sesion, 'mcp-protocol-version': '1999-01-01' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      });
      await fetch(h.url, { method: 'DELETE', headers: { ...auth, 'mcp-session-id': sesion } }).catch(() => {});
      return si(r.status === 400, '400', `${r.status}`);
    },
  },
  {
    id: 'http.sesion_ajena', grupo: 'http', nivel: 'debe', fuente: FUENTE.hedge, vias: ['http'], que: 'La sesión de otro token no existe para ti (404)',
    probar: async (ctx) => {
      const d = dos(ctx);
      if (!d) return omitida('hace falta un segundo token');
      const h = ctx.via.http!;
      const auth = (c: string) => ({ authorization: `Bearer ${h.token(c)}` });
      const sesion = await sesionHttp(h.url, auth(d[0].cliente));
      if (!sesion) return falla('no se pudo abrir la sesión');
      const r = await fetch(h.url, { method: 'POST', headers: { ...CABECERAS, ...auth(d[1].cliente), 'mcp-session-id': sesion }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) });
      await fetch(h.url, { method: 'DELETE', headers: { ...auth(d[0].cliente), 'mcp-session-id': sesion } }).catch(() => {});
      return si(r.status === 404, '404', `${r.status}`);
    },
  },
  {
    id: 'http.cerrar', grupo: 'http', nivel: 'deberia', fuente: FUENTE.transportes, vias: ['http'], que: 'Un DELETE cierra la sesión y después ya no existe',
    probar: async (ctx) => {
      const h = ctx.via.http!;
      const auth = { authorization: `Bearer ${h.token(ctx.papeles[0]!.cliente)}` };
      const sesion = await sesionHttp(h.url, auth);
      if (!sesion) return falla('no se pudo abrir la sesión');
      const d = await fetch(h.url, { method: 'DELETE', headers: { ...auth, 'mcp-session-id': sesion } });
      const r = await fetch(h.url, { method: 'POST', headers: { ...CABECERAS, ...auth, 'mcp-session-id': sesion }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) });
      return si(d.ok && r.status === 404, `DELETE ${d.status}, después ${r.status}`, `DELETE ${d.status}, después ${r.status}`);
    },
  },

  // ── Lo que exige cada harness ───────────────────────────────────────────────────────────────────────────────────
  {
    id: 'harness.claude_api', grupo: 'harness', nivel: 'debe', fuente: FUENTE.claudeApi, que: 'Claude (API, Desktop, claude.ai): nombres que acepta la API',
    probar: async (ctx) => {
      const malos = todas(ctx).map((h) => h.name).filter((n) => !/^[a-zA-Z0-9_-]{1,128}$/.test(n));
      return si(!malos.length, 'todos valen', malos.join(', '));
    },
  },
  {
    id: 'harness.claude_code', grupo: 'harness', nivel: 'debe', fuente: FUENTE.claudeCode,
    que: 'Claude Code: con el prefijo mcp__faro-lucia__ caben en 128 y las propiedades tienen de 1 a 64 caracteres',
    probar: async (ctx) => {
      const malos: string[] = [];
      for (const h of todas(ctx)) {
        if (`mcp__faro-lucia__${h.name}`.length > 128) malos.push(`${h.name} es largo`);
        for (const p of Object.keys((h.inputSchema.properties as Record<string, unknown> | undefined) ?? {})) if (!/^[A-Za-z0-9_.-]{1,64}$/.test(p)) malos.push(`${h.name}.${p}`);
      }
      const largo = Math.max(...todas(ctx).map((h) => h.name.length));
      return si(!malos.length, `el nombre más largo deja ${128 - 'mcp__faro-lucia__'.length - largo} caracteres para el nombre del servidor`, malos.join(', '));
    },
  },
  {
    id: 'harness.openai', grupo: 'harness', nivel: 'consejo', fuente: FUENTE.openai, que: 'Modelos de OpenAI: pocas herramientas a la vez',
    probar: async (ctx) => {
      const n = ctx.papeles.map((p) => `${p.cliente} ${p.herramientas.length}`);
      const max = Math.max(...ctx.papeles.map((p) => p.herramientas.length));
      return si(max < 20, n.join(', '), `${n.join(', ')}: el tipo de servicio ya quita las que no tocan; para bajar de 20, el harness puede cargar las herramientas bajo demanda`);
    },
  },

  // ── stdio ───────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'stdio.registros', grupo: 'stdio', nivel: 'consejo', fuente: FUENTE.transportes, vias: ['stdio'], que: 'Escribe sus registros por stderr',
    probar: async (ctx) => si(ctx.via.registros.length > 0, `${ctx.via.registros.length} líneas, como «${ctx.via.registros.find((l) => l.includes('listo'))?.slice(0, 60) ?? ctx.via.registros[0]?.slice(0, 60)}»`, 'ninguna'),
  },
  // La última: cuenta lo que ha pasado en todas las demás.
  {
    id: 'stdio.stdout_limpio', grupo: 'stdio', nivel: 'debe', fuente: FUENTE.transportes, vias: ['stdio'], que: 'Por stdout solo salen mensajes de MCP',
    probar: async (ctx) => si(!ctx.via.errores.length, 'ninguna línea rara en todas las sesiones', ctx.via.errores.slice(0, 3).join('; ')),
  },
];

const CABECERAS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const INICIO = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: SUPPORTED_PROTOCOL_VERSIONS[0], capabilities: {}, clientInfo: { name: 'hedge-conformidad', version: '1' } } };

/** Abre una sesión por HTTP a mano y devuelve su id. */
async function sesionHttp(url: string, auth: Record<string, string>): Promise<string | null> {
  const r = await fetch(url, { method: 'POST', headers: { ...CABECERAS, ...auth }, body: JSON.stringify(INICIO) });
  const id = r.headers.get('mcp-session-id');
  await r.body?.cancel().catch(() => {});
  if (!id) return null;
  await fetch(url, { method: 'POST', headers: { ...CABECERAS, ...auth, 'mcp-session-id': id, 'mcp-protocol-version': SUPPORTED_PROTOCOL_VERSIONS[0]! }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) }).then((x) => x.body?.cancel());
  return id;
}

export interface InformeVia {
  via: NombreVia;
  donde: string;
  clientes: { cliente: string; herramientas: number; servicios: string[]; porSuCuenta: boolean }[];
  resultados: Resultado[];
  /** Si algo se rompió antes de poder comprobar. */
  error?: string;
}

/** Pasa todas las comprobaciones por una vía. Nunca lanza: lo que se rompe queda como «falla» con su porqué. */
export async function comprobarVia(via: Via, alAvanzar?: (r: Resultado) => void): Promise<InformeVia> {
  const informe: InformeVia = { via: via.nombre, donde: via.donde, clientes: [], resultados: [] };
  let ctx: Contexto | undefined;
  try {
    ctx = await conocer(via);
    informe.clientes = ctx.papeles.map((p) => ({ cliente: p.cliente, herramientas: p.herramientas.length, servicios: [...new Set(p.carteras.map((k) => k.servicio))], porSuCuenta: p.porSuCuenta }));
    for (const k of COMPROBACIONES) {
      const base = { id: k.id, grupo: k.grupo, que: k.que, nivel: k.nivel, fuente: k.fuente };
      let r: Resultado;
      if (k.vias && !k.vias.includes(via.nombre)) continue;
      try {
        const x = await k.probar(ctx);
        r = { ...base, ...x, ...(x.estado === 'falla' && k.nivel === 'consejo' ? { estado: 'aviso' as const } : {}) };
      } catch (e) {
        r = { ...base, estado: 'falla', detalle: `se rompió: ${e instanceof Error ? e.message : String(e)}` };
      }
      informe.resultados.push(r);
      alAvanzar?.(r);
    }
  } catch (e) {
    informe.error = e instanceof Error ? e.message : String(e);
  } finally {
    for (const s of ctx?.principal.values() ?? []) await s.cerrar();
    await via.cerrar();
  }
  return informe;
}
