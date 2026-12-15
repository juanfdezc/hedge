import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PeticionLectura } from '../src/ingesta/aislado';
import { leerEnServicio, manejadorLectura, tokenDeGoogle } from '../src/ingesta/servicio-lectura';
import { direccionApp, entraComo } from '../src/plataforma/base';
import { originalesDeEntorno } from '../src/plataforma/originales';

/** Lo que el despliegue necesita (docs/plataforma.md §13): la ingesta aparte (D3), la web como faro_app y los originales. */
const PETICION: PeticionLectura = {
  fichero: 'Movimientos Diego S.csv', contenido: readFileSync('datos/ejemplos/Movimientos Diego S.csv').toString('base64'),
  alias: 'diego-x', nombre: 'Diego X.', perfil: 'dinamico', servicio: 'no_asesorada', catalogo: JSON.parse(readFileSync('datos/productos.json', 'utf8')), formatos: [],
};
const URL_INGESTA = 'http://ingesta.test';

describe('el servicio de ingesta (D3)', () => {
  const manejador = manejadorLectura();
  const fetchAlServicio: typeof fetch = (url, init) => manejador(new Request(url, init));

  it('lee un extracto de verdad en otro proceso y lo devuelve', async () => {
    const r = await leerEnServicio(URL_INGESTA, { fetch: fetchAlServicio })(PETICION);
    expect('informe' in r && r.informe.ok).toBe(true);
    expect('alta' in r && r.alta?.cliente.alias).toBe('diego-x');
  });

  it('se protege: vivo, ruta, método, tamaño y forma', async () => {
    const m = manejadorLectura({ max: 1000, leer: async () => ({ fallo: 'proceso', mensaje: 'no debería llegar' }) });
    expect((await m(new Request(`${URL_INGESTA}/vivo`))).status).toBe(200);
    expect((await m(new Request(`${URL_INGESTA}/otra`))).status).toBe(404);
    expect((await m(new Request(`${URL_INGESTA}/leer`))).status).toBe(405);
    expect((await m(new Request(`${URL_INGESTA}/leer`, { method: 'POST', body: 'x'.repeat(2000) }))).status).toBe(413);
    expect((await m(new Request(`${URL_INGESTA}/leer`, { method: 'POST', body: 'no es json' }))).status).toBe(400);
    expect((await m(new Request(`${URL_INGESTA}/leer`, { method: 'POST', body: '{"fichero":1}' }))).status).toBe(400);
  });

  it('el cliente presenta el token y, si el servicio falla, lo dice en palabras', async () => {
    let auth: string | null = null;
    const espia: typeof fetch = async (url, init) => {
      auth = new Headers(init?.headers).get('authorization');
      return new Response('{}', { status: 503 });
    };
    const r = await leerEnServicio(URL_INGESTA, { fetch: espia, token: async () => 'tok' })(PETICION);
    expect(auth).toBe('Bearer tok');
    expect(r).toEqual({ fallo: 'proceso', mensaje: 'El servicio de lectura ha contestado 503.' });
    const caido = await leerEnServicio(URL_INGESTA, { fetch: async () => { throw new Error('sin red'); } })(PETICION);
    expect('fallo' in caido && caido.mensaje).toMatch(/sin red/);
    const raro = await leerEnServicio(URL_INGESTA, { fetch: async () => Response.json({ hola: 1 }) })(PETICION);
    expect('fallo' in raro && raro.mensaje).toMatch(/no es una lectura/);
  });

  it('el token de identidad se pide al servidor de metadatos, para esa audiencia', async () => {
    let pedido = '';
    const t = tokenDeGoogle('https://ingesta-x.run.app', { fetch: async (url, init) => {
      pedido = String(url);
      expect(new Headers(init?.headers).get('metadata-flavor')).toBe('Google');
      return new Response('eyJ…\n');
    } });
    expect(await t()).toBe('eyJ…');
    expect(pedido).toContain('audience=https%3A%2F%2Fingesta-x.run.app');
  });
});

describe('la web desplegada', () => {
  it('entra como faro_app con su propia dirección, sin cambiar de papel', () => {
    expect(direccionApp({ FARO_BASE_URL: 'postgres://postgres:x@h/db' })).toBe('postgres://postgres:x@h/db');
    expect(direccionApp({ FARO_BASE_URL: 'postgres://postgres:x@h/db', FARO_BASE_URL_APP: 'postgres://faro_app:y@h/db' })).toBe('postgres://faro_app:y@h/db');
    expect(entraComo('postgres://faro_app:y@h/db', 'faro_app')).toBe(true);
    // El repartidor de Supabase pone el proyecto detrás del usuario.
    expect(entraComo('postgres://faro_app.pswydxouhvhwcqmhcegt:y@aws-0-eu-central-1.pooler.supabase.com:6543/postgres', 'faro_app')).toBe(true);
    expect(entraComo('postgres://postgres:x@h/db', 'faro_app')).toBe(false);
    expect(entraComo('postgres://faro_app_otro:x@h/db', 'faro_app')).toBe(false);
  });

  it('los originales, en Storage solo si se pide y con su clave', () => {
    expect(() => originalesDeEntorno('/app', { FARO_ORIGINALES: 'storage' })).toThrow(/SUPABASE_URL/);
    expect(originalesDeEntorno('/app', { FARO_ORIGINALES: 'storage', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' })).toBeTruthy();
    expect(originalesDeEntorno('/app', {})).toBeTruthy();
  });
});
