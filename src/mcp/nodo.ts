import { createServer, type Server } from 'node:http';
import { Readable } from 'node:stream';
import type { ReadableStream as WebStream } from 'node:stream/web';

/**
 * Adaptador mínimo de Node a Request/Response: sirve en `ruta` el mismo manejador que va en Next.js.
 * Lo usan `pnpm mcp:http` y las pruebas de conformidad (decisión 64), que lo levantan en un puerto libre.
 */
export function servirEnNode(manejador: (req: Request) => Promise<Response>, op: { ruta?: string; rutas?: string[]; alFallar?: (e: unknown) => void } = {}): Server {
  const rutas = op.rutas ?? [op.ruta ?? '/mcp'];
  return createServer(async (req, res) => {
    try {
      if (!rutas.includes(new URL(req.url ?? '/', 'http://x').pathname)) return void res.writeHead(404).end();
      const cabeceras = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) cabeceras.set(k, Array.isArray(v) ? v.join(', ') : v);
      const conCuerpo = req.method !== 'GET' && req.method !== 'HEAD';
      const r = await manejador(
        new Request(`http://${req.headers.host ?? 'localhost'}${req.url}`, {
          method: req.method!, headers: cabeceras, ...(conCuerpo ? { body: Readable.toWeb(req) as ReadableStream, duplex: 'half' } : {}),
        } as RequestInit),
      );
      res.writeHead(r.status, Object.fromEntries(r.headers));
      if (!r.body) return void res.end();
      const cuerpo = Readable.fromWeb(r.body as WebStream);
      res.on('close', () => cuerpo.destroy());
      cuerpo.pipe(res);
    } catch (err) {
      op.alFallar?.(err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
}
