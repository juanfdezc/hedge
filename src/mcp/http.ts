import { createHash, randomUUID } from 'node:crypto';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { Controles, Datos, ResultadoHerramienta } from '../herramientas';
import type { Apuntar } from './acta';
import { admitePantallas } from './pantallas';
import { crearServidorMcp } from './servidor';
import { pareceJwt } from './supabase-oauth';
import { type SesionesMcp, sesionesEnMemoria } from './sesiones';
import type { SubidaMcp } from './subida';

/** A quién da acceso un token: un cliente, o una gestora con sus clientes (decisión 90). */
export interface Acceso {
  cliente?: string;
  /** Una gestora: sus herramientas, sobre estos clientes y solo ellos. */
  gestora?: { alias: string; clientes: string[] | (() => Promise<string[]>) };
  /** Fijos, o una función para leer en cada petición los que tenga el gestor en ese momento. */
  controles?: Controles | (() => Controles | Promise<Controles>);
  /** Sus datos, si son suyos (con Postgres, una puerta que entra en su espacio como esa persona). Si no, los de `OpcionesHttp`. */
  datos?: () => Promise<Datos>;
  /** Dónde viven sus sesiones (con Postgres, el cajón de evidencias, como esa persona). Si no, las de `OpcionesHttp`. */
  sesiones?: SesionesMcp;
  /** Si es un cliente en un espacio de visitante: cómo trae un documento nuevo (decisión 95). */
  subir?: SubidaMcp;
}

/** Quién es un acceso: el alias del cliente o de la gestora. */
export const personaDe = (a: Acceso) => a.gestora?.alias ?? a.cliente ?? '';

export interface OpcionesHttp {
  /** Los datos, o cómo pedirlos para un acceso en cada llamada (con Postgres, entrando como esa persona). */
  datos?: Datos | ((a: Acceso) => Promise<Datos>);
  /** Token → acceso, fijos (por variable de entorno). Solo se guarda su huella. */
  tokens?: Record<string, Acceso>;
  /**
   * O cómo saber de quién es un token por su huella, en cada petición (con Postgres, `plataforma.resolver_acceso`): un
   * acceso nuevo vale al momento y uno retirado deja de valer, sin reiniciar nada.
   */
  accesos?: (huella: string, req: Request) => Promise<Acceso | null>;
  /**
   * Un token que no es de Hedge (un JWT de OAuth, decisión D4): quién es y una huella estable, la misma aunque el token se
   * renueve, para que su sesión siga. Solo se le pregunta por lo que parece un JWT.
   */
  identificar?: (token: string, req: Request) => Promise<{ huella: string; acceso: Acceso } | null>;
  /** Dónde viven las sesiones. Por defecto, en la memoria del proceso (`pnpm mcp:http`, los tests). */
  sesiones?: SesionesMcp;
  hoy?: string;
  alLlamar?: (persona: string, nombre: string, entrada: unknown, r: ResultadoHerramienta) => void;
  /**
   * Orígenes de navegador que pueden llamar (`https://…`). La especificación pide validar la cabecera Origin contra el
   * DNS rebinding: una petición con un Origin que no está en la lista recibe 403. Los harnesses de escritorio y de
   * servidor no la mandan. Por defecto, ninguno.
   */
  origenes?: string[];
  /** El acta de cada sesión (decisión 64). */
  acta?: Apuntar;
  /**
   * Dónde están los metadatos del recurso protegido (RFC 9728), si los hay: cada 401 lo dice, para que un asistente que
   * entra con OAuth sepa a quién pedir el token (decisión 90).
   */
  metadatosRecurso?: string;
}

export { pareceJwt };

export const huellaDeToken = (token: string) => createHash('sha256').update(token).digest('hex');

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

/** Lo que dice el que se conecta al saludar, para el acta. Null si no es un saludo. */
function saludo(cuerpo: unknown): { harness: string; version: string; pantallas: boolean } | null {
  const mensajes = Array.isArray(cuerpo) ? cuerpo : [cuerpo];
  const init = mensajes.find((m) => (m as { method?: unknown } | null)?.method === 'initialize') as { params?: { clientInfo?: { name?: unknown; version?: unknown }; capabilities?: unknown } } | undefined;
  if (!init) return null;
  const texto = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, 80) : '¿?');
  return { harness: texto(init.params?.clientInfo?.name), version: texto(init.params?.clientInfo?.version), pantallas: admitePantallas(init.params?.capabilities) };
}

/**
 * Servidor MCP por Streamable HTTP, como un manejador Request → Response (vale para Node y para Next.js).
 * **Sin estado en el proceso** (decisión 90): cada petición arma su servidor; la sesión (de quién es y lo que han devuelto
 * las herramientas) vive en `sesiones`, así que cualquier instancia contesta cualquier petición. El cliente o la gestora
 * salen del token, nunca de la entrada; una sesión solo la usa el token que la abrió.
 */
export function crearManejadorMcp(op: OpcionesHttp): (req: Request) => Promise<Response> {
  const fijos = new Map(Object.entries(op.tokens ?? {}).map(([t, a]) => [huellaDeToken(t), a]));
  const sesionesPorDefecto = op.sesiones ?? sesionesEnMemoria();
  const origenes = new Set(op.origenes ?? []);

  const json = (status: number, mensaje: string, cabeceras: Record<string, string> = {}) =>
    new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: mensaje }, id: null }), {
      status, headers: { 'content-type': 'application/json', ...cabeceras },
    });
  const sinToken = () =>
    json(401, 'Falta un token válido (Authorization: Bearer …).', {
      'www-authenticate': op.metadatosRecurso ? `Bearer realm="faro", resource_metadata="${op.metadatosRecurso}"` : 'Bearer realm="faro"',
    });

  const datosDe = (a: Acceso): Datos | (() => Promise<Datos>) => {
    if (a.datos) return a.datos;
    const d = op.datos;
    if (!d) throw new Error('Este acceso no tiene datos.');
    return typeof d === 'function' ? () => (d as (a: Acceso) => Promise<Datos>)(a) : d;
  };

  /** Arma el servidor de esta petición y la contesta. */
  async function atender(req: Request, acceso: Acceso, sesion: string, token: string, sesiones: SesionesMcp, pantallas: boolean): Promise<Response> {
    const persona = personaDe(acceso);
    let servidor;
    try {
      const g = acceso.gestora;
      const clientes = g ? (typeof g.clientes === 'function' ? await g.clientes() : g.clientes) : [];
      servidor = await crearServidorMcp({
        datos: datosDe(acceso),
        ...(g ? { gestora: { alias: g.alias, clientes } } : { cliente: persona }),
        ...(acceso.controles ? { controles: acceso.controles } : {}),
        ...(op.hoy ? { hoy: op.hoy } : {}),
        ...(op.acta ? { acta: op.acta } : {}),
        ...(op.alLlamar ? { alLlamar: (n: string, e: unknown, r: ResultadoHerramienta) => op.alLlamar!(persona, n, e, r) } : {}),
        estado: sesiones.estado(sesion, token), sesion, sinInicio: true, pantallas,
        ...(acceso.subir ? { subir: acceso.subir } : {}),
      });
    } catch {
      return json(500, 'No se puede abrir la sesión en este momento.');
    }
    // Sin estado: el transporte no recuerda nada; la sesión la comprueba este manejador antes de llegar aquí.
    const transporte = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await servidor.connect(transporte);
    try {
      return await transporte.handleRequest(req);
    } finally {
      await servidor.close();
    }
  }

  const conCors = (res: Response, origen: string | null) => {
    if (!origen || !origenes.has(origen)) return res;
    const h = new Headers(res.headers);
    h.set('access-control-allow-origin', origen);
    h.set('access-control-expose-headers', 'Mcp-Session-Id');
    h.set('vary', 'Origin');
    return new Response(res.body, { status: res.status, headers: h });
  };

  return async (req) => {
    const origen = req.headers.get('origin');
    if (origen !== null && !origenes.has(origen)) return json(403, `Origen no permitido: ${origen.slice(0, 100)}.`);
    if (req.method === 'OPTIONS') {
      if (origen === null) return new Response(null, { status: 204, headers: { allow: 'POST, DELETE, OPTIONS' } });
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': origen,
          'access-control-allow-methods': 'POST, DELETE, OPTIONS',
          'access-control-allow-headers': 'Authorization, Content-Type, Mcp-Session-Id, Accept',
          'access-control-expose-headers': 'Mcp-Session-Id',
          'access-control-max-age': '600',
          vary: 'Origin',
        },
      });
    }
    const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]?.trim();
    if (!token) return conCors(sinToken(), origen);
    let h = huellaDeToken(token);
    let acceso = fijos.get(h) ?? null;
    if (!acceso && op.identificar && pareceJwt(token)) {
      // Un token de OAuth: lo comprueba quien lo emitió, y la sesión va con la persona, no con el token de esta hora.
      const quien = await op.identificar(token, req);
      if (quien) ({ huella: h, acceso } = quien);
    } else if (!acceso && op.accesos) acceso = await op.accesos(h, req);
    if (!acceso || !personaDe(acceso)) return conCors(sinToken(), origen);
    const sesiones = acceso.sesiones ?? sesionesPorDefecto;
    const persona = personaDe(acceso);

    const id = req.headers.get('mcp-session-id');
    if (id) {
      // Una sesión de otro token responde igual que una que no existe.
      const s = await sesiones.de(id, h);
      if (!s) return conCors(json(404, 'La sesión no existe o ha caducado. Vuelve a conectar.'), origen);
      if (req.method === 'DELETE') {
        await sesiones.cerrar(id, h);
        return conCors(new Response(null, { status: 200 }), origen);
      }
      // No hay un canal abierto del servidor al asistente: Hedge no manda nada sin que se lo pidan.
      if (req.method === 'GET') return conCors(json(405, 'Este servidor no abre un canal de avisos.', { allow: 'POST, DELETE' }), origen);
      return conCors(await atender(req, acceso, id, h, sesiones, s.pantallas ?? false), origen);
    }
    if (req.method !== 'POST') return conCors(json(400, 'Falta la cabecera mcp-session-id.'), origen);
    if (Number(req.headers.get('content-length') ?? 0) > 64 * 1024) return conCors(json(413, 'El saludo es demasiado grande.'), origen);
    let cuerpo: unknown;
    try {
      cuerpo = await req.clone().json();
    } catch {
      return conCors(json(400, 'El cuerpo no es JSON.'), origen);
    }
    const hola = saludo(cuerpo);
    if (!hola) return conCors(json(400, 'Falta la cabecera mcp-session-id.'), origen);
    if (Array.isArray(cuerpo) && cuerpo.length > 1) return conCors(json(400, 'El saludo (initialize) va solo.'), origen);

    const nueva = randomUUID();
    // Se abre antes de contestar: el asistente puede mandar lo siguiente en cuanto tenga la respuesta.
    await sesiones.abrir({ id: nueva, token: h, persona, ...hola });
    const r = await atender(req, acceso, nueva, h, sesiones, hola.pantallas);
    if (!r.ok) {
      await sesiones.cerrar(nueva, h);
      return conCors(r, origen);
    }
    try {
      await op.acta?.({ tipo: 'inicio', t: new Date().toISOString(), sesion: nueva, cliente: persona, harness: hola.harness, version: hola.version });
    } catch { /* el acta nunca para una respuesta */ }
    const cabeceras = new Headers(r.headers);
    cabeceras.set('mcp-session-id', nueva);
    return conCors(new Response(r.body, { status: r.status, headers: cabeceras }), origen);
  };
}
