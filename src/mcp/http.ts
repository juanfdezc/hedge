import { createHash, randomUUID } from 'node:crypto';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { Controles, Datos, ResultadoHerramienta } from '../herramientas';
import type { Apuntar } from './acta';
import { crearServidorMcp } from './servidor';

/** A quién da acceso un token: un cliente, con los interruptores de su gestor. */
export interface Acceso {
  cliente: string;
  /** Fijos, o una función para leer en cada petición los que tenga el gestor en ese momento. */
  controles?: Controles | (() => Controles | Promise<Controles>);
}

export interface OpcionesHttp {
  /** Los datos, o cómo pedirlos para un cliente en cada llamada (con Postgres, entrando como él). */
  datos: Datos | ((cliente: string) => Promise<Datos>);
  /** Token → acceso. Solo se guarda su hash. */
  tokens: Record<string, Acceso>;
  hoy?: string;
  alLlamar?: (cliente: string, nombre: string, entrada: unknown, r: ResultadoHerramienta) => void;
  /** Sesiones abiertas a la vez; al pasarse se cierra la más antigua. */
  maxSesiones?: number;
  /**
   * Orígenes de navegador que pueden llamar (`https://…`). La especificación pide validar la cabecera Origin contra el
   * DNS rebinding: una petición con un Origin que no está en la lista recibe 403. Los harnesses de escritorio y de
   * servidor no la mandan. Por defecto, ninguno.
   */
  origenes?: string[];
  /** El acta de cada sesión (decisión 64). */
  acta?: Apuntar;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** "https://a.es,https://b.es" → la lista de orígenes permitidos. */
export const leerOrigenes = (texto: string | undefined) => (texto ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** "lucia-m:token1,pablo-r:token2" → { token1: { cliente: 'lucia-m' }, … }. Así se configura por variable de entorno. */
export function leerTokens(texto: string | undefined): Record<string, Acceso> {
  const tokens: Record<string, Acceso> = {};
  for (const par of (texto ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const i = par.indexOf(':');
    const cliente = par.slice(0, i).trim();
    const token = par.slice(i + 1).trim();
    if (i <= 0 || token.length < 16) throw new Error('Cada token va como alias:token, con al menos 16 caracteres.');
    tokens[token] = { cliente };
  }
  return tokens;
}

/**
 * Servidor MCP por Streamable HTTP, como un manejador Request → Response (vale para Node y para Next.js/Vercel).
 * El cliente sale del token Bearer, nunca de la entrada. Cada sesión tiene su servidor y sus evidencias,
 * y solo la puede usar el mismo token que la abrió.
 */
export function crearManejadorMcp(op: OpcionesHttp): (req: Request) => Promise<Response> {
  const accesos = new Map(Object.entries(op.tokens).map(([t, a]) => [hash(t), a]));
  const sesiones = new Map<string, { transporte: WebStandardStreamableHTTPServerTransport; token: string }>();
  const max = op.maxSesiones ?? 100;

  const json = (status: number, mensaje: string, cabeceras: Record<string, string> = {}) =>
    new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: mensaje }, id: null }), {
      status, headers: { 'content-type': 'application/json', ...cabeceras },
    });

  const origenes = new Set(op.origenes ?? []);
  return async (req) => {
    const origen = req.headers.get('origin');
    if (origen !== null && !origenes.has(origen)) return json(403, `Origen no permitido: ${origen.slice(0, 100)}.`);
    const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]?.trim();
    const h = token ? hash(token) : '';
    const acceso = accesos.get(h);
    if (!acceso) return json(401, 'Falta un token válido (Authorization: Bearer …).', { 'www-authenticate': 'Bearer realm="faro"' });

    const id = req.headers.get('mcp-session-id');
    if (id) {
      const s = sesiones.get(id);
      // Una sesión de otro token responde igual que una que no existe.
      if (!s || s.token !== h) return json(404, 'La sesión no existe o ha caducado. Vuelve a conectar.');
      return s.transporte.handleRequest(req);
    }
    if (req.method !== 'POST') return json(400, 'Falta la cabecera mcp-session-id.');

    let servidor;
    try {
      servidor = await crearServidorMcp({
        datos: typeof op.datos === 'function' ? () => (op.datos as (c: string) => Promise<Datos>)(acceso.cliente) : op.datos, cliente: acceso.cliente, ...(acceso.controles ? { controles: acceso.controles } : {}), ...(op.hoy ? { hoy: op.hoy } : {}),
        ...(op.acta ? { acta: op.acta } : {}),
        ...(op.alLlamar ? { alLlamar: (n: string, e: unknown, r: ResultadoHerramienta) => op.alLlamar!(acceso.cliente, n, e, r) } : {}),
      });
    } catch (err) {
      return json(500, `No se puede abrir la sesión: ${err instanceof Error ? err.message : String(err)}`);
    }
    const transporte = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: randomUUID,
      onsessioninitialized: (sid) => {
        sesiones.set(sid, { transporte, token: h });
        while (sesiones.size > max) {
          const [antigua, s] = sesiones.entries().next().value!;
          sesiones.delete(antigua);
          void s.transporte.close();
        }
      },
      onsessionclosed: (sid) => void sesiones.delete(sid),
    });
    await servidor.connect(transporte);
    // Si no es un initialize, el transporte responde 400 y la sesión nunca se guarda.
    return transporte.handleRequest(req);
  };
}
