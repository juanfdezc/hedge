/**
 * El servicio de ingesta aparte (decisión D3, `docs/plataforma.md` §9 y §13): lo que sube un visitante se lee en otro
 * servicio, con su propia cuenta y **sin nada**: ni la base, ni Storage, ni claves. El trabajador le manda la petición
 * entera (el fichero en base64, el catálogo y los formatos) y recibe lo leído; quien escribe en la base sigue siendo el
 * trabajador, por la puerta del servicio. Dentro del servicio, cada lectura va además en su propio proceso
 * (`leerAislado`: memoria, tiempo y entorno vacío), así que un fichero hostil tiene dos paredes delante.
 *
 * En Cloud Run el servicio no admite peticiones sin identificar: el trabajador presenta un token de identidad de su
 * cuenta de servicio (lo da el servidor de metadatos) y solo esa cuenta puede llamarlo.
 */
import { esFallo, type FalloLectura, type Lectura, leerAislado, type OpcionesAislado, type PeticionLectura } from './aislado';
import { comprobarSubida } from './seguridad';

export type Leer = (p: PeticionLectura, op?: OpcionesAislado) => Promise<Lectura | FalloLectura>;

/** Lo más grande que acepta: un fichero de 8 MB en base64 ocupa unos 11, más el catálogo y los formatos. */
export const MAX_PETICION = 16 * 1024 * 1024;

const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });

/** Si una petición tiene la forma de una lectura (lo demás lo comprueba el lector). */
function esPeticion(x: unknown): x is PeticionLectura {
  const p = x as Partial<PeticionLectura> | null;
  return !!p && typeof p.fichero === 'string' && typeof p.contenido === 'string' && typeof p.alias === 'string' && typeof p.nombre === 'string'
    && typeof p.perfil === 'string' && typeof p.servicio === 'string' && Array.isArray(p.formatos) && typeof p.catalogo === 'object' && p.catalogo !== null;
}

/** El manejador del servicio: `GET /vivo` y `POST /leer`. Request → Response, como el del MCP. */
export function manejadorLectura(op: { leer?: Leer; lector?: OpcionesAislado; max?: number; concurrencia?: number } = {}): (req: Request) => Promise<Response> {
  const leer = op.leer ?? leerAislado;
  const max = op.max ?? MAX_PETICION;
  const maxConcurrentes = op.concurrencia ?? 4;
  let enCurso = 0;
  return async (req) => {
    const ruta = new URL(req.url).pathname;
    if (ruta === '/vivo' && req.method === 'GET') return json(200, { ok: true });
    if (ruta !== '/leer') return json(404, { error: 'No existe.' });
    if (req.method !== 'POST') return json(405, { error: 'Solo POST.' });
    if (enCurso >= maxConcurrentes) return json(503, { error: 'El servicio de lectura está ocupado: vuelve a intentarlo en unos segundos.' });
    const largo = Number(req.headers.get('content-length') ?? 0);
    if (largo > max) return json(413, { error: 'La petición es demasiado grande.' });
    // Se lee con tope aunque no diga su tamaño.
    const trozos: Uint8Array[] = [];
    let tam = 0;
    const lector = req.body?.getReader();
    if (!lector) return json(400, { error: 'Sin cuerpo.' });
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      tam += value.length;
      if (tam > max) {
        await lector.cancel();
        return json(413, { error: 'La petición es demasiado grande.' });
      }
      trozos.push(value);
    }
    let p: unknown;
    try {
      p = JSON.parse(Buffer.concat(trozos).toString('utf8'));
    } catch {
      return json(400, { error: 'El cuerpo no es JSON.' });
    }
    if (!esPeticion(p)) return json(400, { error: 'No es una petición de lectura.' });
    // Defensa en profundidad: el servicio también comprueba los bytes antes de abrir otro proceso.
    const bytes = new Uint8Array(Buffer.from(p.contenido, 'base64'));
    const okBytes = comprobarSubida(bytes);
    if (!okBytes.ok) return json(200, { fallo: 'proceso', mensaje: okBytes.motivo } satisfies FalloLectura);
    enCurso++;
    try {
      return json(200, await leer(p, op.lector));
    } finally {
      enCurso--;
    }
  };
}

/** El token de identidad de la cuenta de servicio de esta instancia, para llamar a otro servicio de Cloud Run. */
export function tokenDeGoogle(audiencia: string, op: { fetch?: typeof fetch } = {}): () => Promise<string> {
  const pedir = op.fetch ?? fetch;
  return async () => {
    const r = await pedir(`http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(audiencia)}`, {
      headers: { 'metadata-flavor': 'Google' },
    });
    if (!r.ok) throw new Error(`El servidor de metadatos no da un token (${r.status}).`);
    return (await r.text()).trim();
  };
}

/** Leer en el servicio de ingesta. Si no contesta, se dice en palabras, como un fallo del lector. */
export function leerEnServicio(url: string, op: { token?: () => Promise<string>; fetch?: typeof fetch; tiempo?: number } = {}): Leer {
  const pedir = op.fetch ?? fetch;
  const base = url.replace(/\/+$/, '');
  return async (p) => {
    try {
      const cabeceras: Record<string, string> = { 'content-type': 'application/json' };
      if (op.token) cabeceras.authorization = `Bearer ${await op.token()}`;
      const r = await pedir(`${base}/leer`, { method: 'POST', headers: cabeceras, body: JSON.stringify(p), signal: AbortSignal.timeout(op.tiempo ?? 90_000) });
      if (!r.ok) return { fallo: 'proceso', mensaje: `El servicio de lectura ha contestado ${r.status}.` };
      const x = (await r.json()) as unknown;
      if (x && typeof x === 'object' && ('informe' in x || esFallo(x as FalloLectura))) return x as Lectura | FalloLectura;
      return { fallo: 'proceso', mensaje: 'El servicio de lectura ha contestado algo que no es una lectura.' };
    } catch (e) {
      return { fallo: 'proceso', mensaje: `No se ha podido llamar al servicio de lectura: ${e instanceof Error ? e.message : String(e)}` };
    }
  };
}
