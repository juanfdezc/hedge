/**
 * Los originales: el contenido de cada fichero que llega a Hedge (un extracto, un informe, la ficha que sube alguien),
 * guardado por su huella (sha256). La base apunta que existe y de quién es (bronze.ficheros y espacio_ficheros); aquí
 * está el contenido. El mismo fichero, llegue las veces que llegue y a los espacios que llegue, se guarda una vez.
 *
 * Tres sitios con el mismo contrato (tests/contrato/originales.ts): la memoria (tests), una carpeta (en local) y
 * Supabase Storage (la web desplegada). Lo que se lee se comprueba contra su huella: un original cambiado no se usa.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export interface Originales {
  /** Guarda el contenido. Si ya estaba, no hace nada. Devuelve su huella y dónde queda (lo que se apunta en la base). */
  poner(bytes: Uint8Array): Promise<{ sha256: string; ruta: string }>;
  /** El contenido de esa huella, o null si no está. */
  leer(sha256: string): Promise<Uint8Array | null>;
  /** Lo olvida (un espacio que caduca y nadie más lo conoce). Si no estaba, no pasa nada. */
  quitar(sha256: string): Promise<void>;
}

export const huellaDe = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

const HUELLA = /^[0-9a-f]{64}$/;
function comprobada(sha256: string): string {
  if (!HUELLA.test(sha256)) throw new Error('Eso no es la huella de un fichero.');
  return sha256;
}

/** Dónde queda un original: en dos niveles, para que ninguna carpeta tenga miles de ficheros. */
export const rutaDeOriginal = (sha256: string) => `${sha256.slice(0, 2)}/${comprobada(sha256)}`;

/** Un original que no dice lo que dice su huella: alguien lo ha cambiado o se ha roto. */
export class OriginalCambiado extends Error {
  constructor(sha256: string) {
    super(`El original ${sha256.slice(0, 12)}… no coincide con su huella: no se usa.`);
    this.name = 'OriginalCambiado';
  }
}

function integro(sha256: string, bytes: Uint8Array): Uint8Array {
  if (huellaDe(bytes) !== sha256) throw new OriginalCambiado(sha256);
  return bytes;
}

export function originalesEnMemoria(): Originales {
  const todo = new Map<string, Uint8Array>();
  return {
    async poner(bytes) {
      const sha256 = huellaDe(bytes);
      if (!todo.has(sha256)) todo.set(sha256, new Uint8Array(bytes));
      return { sha256, ruta: rutaDeOriginal(sha256) };
    },
    async leer(sha256) {
      const b = todo.get(comprobada(sha256));
      return b ? integro(sha256, new Uint8Array(b)) : null;
    },
    async quitar(sha256) {
      todo.delete(comprobada(sha256));
    },
  };
}

const noExiste = (e: unknown) => (e as { code?: string })?.code === 'ENOENT';

/** En una carpeta. Se escribe aparte y se renombra: nadie lee un original a medias, aunque dos lo guarden a la vez. */
export function originalesEnCarpeta(carpeta: string): Originales {
  const donde = (sha256: string) => join(carpeta, rutaDeOriginal(sha256));
  return {
    async poner(bytes) {
      const sha256 = huellaDe(bytes);
      const destino = donde(sha256);
      const ya = await readFile(destino).catch((e) => (noExiste(e) ? null : Promise.reject(e)));
      if (!ya || huellaDe(ya) !== sha256) {
        await mkdir(dirname(destino), { recursive: true });
        const temporal = `${destino}.${randomBytes(6).toString('hex')}.tmp`;
        await writeFile(temporal, bytes);
        await rename(temporal, destino);
      }
      return { sha256, ruta: rutaDeOriginal(sha256) };
    },
    async leer(sha256) {
      const b = await readFile(donde(sha256)).catch((e) => (noExiste(e) ? null : Promise.reject(e)));
      return b ? integro(sha256, new Uint8Array(b)) : null;
    },
    async quitar(sha256) {
      await rm(donde(sha256), { force: true });
    },
  };
}

export interface OpcionesStorage {
  /** La dirección del proyecto: https://<ref>.supabase.co */
  url: string;
  /** La clave del servicio. Solo la tiene el servidor: nunca llega al navegador ni a un registro. */
  clave: string;
  /** El cubo, privado. Por defecto, `originales`. */
  cubo?: string;
  /** Para los tests. */
  fetch?: typeof fetch;
}

/**
 * En Supabase Storage, en un cubo privado, con la clave del servicio (la API de objetos de Storage: subir con POST,
 * leer con GET y borrar con DELETE sobre /storage/v1/object/<cubo>/<ruta>). El navegador nunca habla con Storage: los
 * originales los pide a la web, que comprueba antes quién es.
 */
export function originalesEnStorage(op: OpcionesStorage): Originales {
  const pedir = op.fetch ?? fetch;
  const cubo = op.cubo ?? 'originales';
  if (!/^[a-z0-9][a-z0-9-]{1,61}$/.test(cubo)) throw new Error('El nombre del cubo no vale.');
  const base = `${op.url.replace(/\/+$/, '')}/storage/v1/object/${cubo}`;
  // La clave antigua (service_role) es un JWT y va también como portador; la nueva (sb_secret_…) no lo es: va solo en
  // apikey, y la pasarela de Supabase la cambia por el papel del servicio.
  const cabeceras: Record<string, string> = op.clave.startsWith('eyJ') ? { authorization: `Bearer ${op.clave}`, apikey: op.clave } : { apikey: op.clave };
  const fallo = async (que: string, r: Response) => new Error(`Storage no ha dejado ${que} (${r.status}): ${(await r.text().catch(() => '')).slice(0, 200)}`);
  return {
    async poner(bytes) {
      const sha256 = huellaDe(bytes);
      const ruta = rutaDeOriginal(sha256);
      // La ruta es la huella: si ya está, es el mismo contenido. Se sube «por encima» para que repetirlo no sea un error.
      const r = await pedir(`${base}/${ruta}`, {
        method: 'POST', headers: { ...cabeceras, 'content-type': 'application/octet-stream', 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }, body: new Uint8Array(bytes),
      });
      if (!r.ok) throw await fallo('guardar un original', r);
      return { sha256, ruta };
    },
    async leer(sha256) {
      const r = await pedir(`${base}/${rutaDeOriginal(sha256)}`, { headers: cabeceras });
      // Storage contesta 400 con «not_found» a un objeto que no existe (y 404 en versiones nuevas).
      if (r.status === 404 || (r.status === 400 && /not.?found/i.test(await r.clone().text().catch(() => '')))) return null;
      if (!r.ok) throw await fallo('leer un original', r);
      return integro(sha256, new Uint8Array(await r.arrayBuffer()));
    },
    async quitar(sha256) {
      const r = await pedir(`${base}/${rutaDeOriginal(sha256)}`, { method: 'DELETE', headers: cabeceras });
      if (!r.ok && r.status !== 404 && !(r.status === 400 && /not.?found/i.test(await r.clone().text().catch(() => '')))) throw await fallo('borrar un original', r);
    },
  };
}

/**
 * Dónde están los originales según el entorno: `FARO_ORIGINALES=storage` los lee de Supabase Storage (la web desplegada,
 * con `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`, y el cubo de `FARO_ORIGINALES_CUBO`); si no, de una carpeta
 * (`FARO_ORIGINALES`, por defecto `datos/originales` dentro de `raiz`).
 */
export function originalesDeEntorno(raiz: string, env: Record<string, string | undefined> = process.env): Originales {
  if (env.FARO_ORIGINALES === 'storage') {
    const url = env.SUPABASE_URL?.trim();
    const clave = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!url || !clave) throw new Error('FARO_ORIGINALES=storage necesita SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.');
    return originalesEnStorage({ url, clave, ...(env.FARO_ORIGINALES_CUBO ? { cubo: env.FARO_ORIGINALES_CUBO } : {}) });
  }
  return originalesEnCarpeta(resolve(raiz, env.FARO_ORIGINALES ?? 'datos/originales'));
}
