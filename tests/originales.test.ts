import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { originalesEnCarpeta, originalesEnMemoria, originalesEnStorage, rutaDeOriginal } from '../src/plataforma/originales';
import { contratoOriginales } from './contrato/originales';

describe('los originales, en memoria', () => {
  contratoOriginales(() => originalesEnMemoria());
});

describe('los originales, en una carpeta', () => {
  let carpeta = '';
  contratoOriginales(
    () => originalesEnCarpeta((carpeta = mkdtempSync(join(tmpdir(), 'faro-originales-')))),
    (sha256) => writeFileSync(join(carpeta, rutaDeOriginal(sha256)), 'otra cosa'),
  );

  it('otra instancia sobre la misma carpeta lee lo mismo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faro-originales-'));
    const { sha256 } = await originalesEnCarpeta(dir).poner(new TextEncoder().encode('queda en disco'));
    expect(new TextDecoder().decode((await originalesEnCarpeta(dir).leer(sha256))!)).toBe('queda en disco');
  });
});

/** Un Storage de mentira, con las rutas y las respuestas del de Supabase: no sale a la red. */
function storageDeMentira(clave: string) {
  const objetos = new Map<string, Uint8Array>();
  const pedidos: { metodo: string; url: string; cabeceras: Record<string, string> }[] = [];
  const pedir = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url));
    const cabeceras = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const metodo = init?.method ?? 'GET';
    pedidos.push({ metodo, url: u.pathname, cabeceras });
    // Como la pasarela de Supabase: la clave va en apikey; si además va como portador, tiene que ser la misma.
    if (cabeceras.apikey !== clave || (cabeceras.authorization !== undefined && cabeceras.authorization !== `Bearer ${clave}`)) {
      return new Response('{"message":"Unauthorized"}', { status: 401 });
    }
    const m = u.pathname.match(/^\/storage\/v1\/object\/originales\/(.+)$/);
    if (!m) return new Response('{"error":"Bucket not found"}', { status: 404 });
    if (metodo === 'POST') {
      if (objetos.has(m[1]!) && cabeceras['x-upsert'] !== 'true') return new Response('{"error":"Duplicate"}', { status: 409 });
      objetos.set(m[1]!, new Uint8Array(init!.body as Uint8Array));
      return new Response('{"Key":"x"}', { status: 200 });
    }
    if (metodo === 'DELETE') return objetos.delete(m[1]!) ? new Response('{}', { status: 200 }) : new Response('{"statusCode":"404","error":"not_found","message":"Object not found"}', { status: 400 });
    const b = objetos.get(m[1]!);
    return b ? new Response(new Uint8Array(b), { status: 200 }) : new Response('{"statusCode":"404","error":"not_found","message":"Object not found"}', { status: 400 });
  }) as typeof fetch;
  return { objetos, pedidos, pedir };
}

describe('los originales, en Supabase Storage (de mentira)', () => {
  let s = storageDeMentira('clave-de-prueba');
  contratoOriginales(
    () => {
      s = storageDeMentira('clave-de-prueba');
      return originalesEnStorage({ url: 'https://proyecto.supabase.co/', clave: 'clave-de-prueba', fetch: s.pedir });
    },
    (sha256) => void s.objetos.set(rutaDeOriginal(sha256), new TextEncoder().encode('otra cosa')),
  );

  it('habla con el cubo privado con la clave del servicio, y un fallo de Storage es un error claro', async () => {
    const o = originalesEnStorage({ url: 'https://proyecto.supabase.co', clave: 'clave-de-prueba', fetch: s.pedir });
    const { sha256, ruta } = await o.poner(new TextEncoder().encode('hola'));
    expect(s.pedidos.at(-1)).toMatchObject({ metodo: 'POST', url: `/storage/v1/object/originales/${ruta}` });
    // Una clave nueva (sb_secret_…, aquí «clave-de-prueba») no es un JWT: solo en apikey.
    expect(s.pedidos.at(-1)!.cabeceras).toMatchObject({ apikey: 'clave-de-prueba', 'x-upsert': 'true' });
    expect(s.pedidos.at(-1)!.cabeceras.authorization).toBeUndefined();
    const sinClave = originalesEnStorage({ url: 'https://proyecto.supabase.co', clave: 'otra', fetch: s.pedir });
    await expect(sinClave.leer(sha256)).rejects.toThrow(/Storage no ha dejado leer un original \(401\)/);
    await expect(sinClave.poner(new Uint8Array([1]))).rejects.toThrow(/401/);
    // El mensaje de error no lleva la clave.
    await expect(sinClave.leer(sha256)).rejects.not.toThrow(/otra\b.*Bearer|Bearer otra/);
    expect(() => originalesEnStorage({ url: 'https://x', clave: 'c', cubo: '../otro' })).toThrow(/cubo/);
  });

  it('la clave antigua (service_role, un JWT) va también como portador', async () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.e30.firma';
    const t = storageDeMentira(jwt);
    const o = originalesEnStorage({ url: 'https://proyecto.supabase.co', clave: jwt, fetch: t.pedir });
    const { sha256 } = await o.poner(new TextEncoder().encode('hola'));
    expect(t.pedidos.at(-1)!.cabeceras).toMatchObject({ authorization: `Bearer ${jwt}`, apikey: jwt });
    expect(new TextDecoder().decode((await o.leer(sha256))!)).toBe('hola');
  });
});
