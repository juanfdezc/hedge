/**
 * La prueba de humo de un despliegue: la web contesta, está lista con su base y su MCP pasa la conformidad, con tokens
 * que nadie ve. Abre un espacio de visitante de una hora, crea en él un token de un día para cada cliente (como esa
 * persona, por la misma puerta que /conectar), pausa a uno como su gestora para probar la pausa, y al acabar los retira.
 * Ningún token se escribe en la salida ni en un fichero.
 */
import type { Plataforma } from '../src/plataforma';
import { comprobarVia, type InformeVia } from './conformidad/comprobaciones';
import { viaHttp } from './conformidad/vias';

/** Los clientes de la demo que entran en la prueba, y el que su gestora pausa. */
export const CLIENTES_HUMO = ['lucia-m', 'cliente-b', 'diego-s'] as const;
export const PAUSADO_HUMO = { cliente: 'pablo-r', gestora: 'marta-r' } as const;

export interface PreparadoHumo {
  espacio: string;
  /** alias → token. Solo vive en la memoria de este proceso. */
  tokens: Record<string, string>;
  pausado: { cliente: string; token: string };
  /** Retira los tokens creados; devuelve cuántos se retiraron. */
  retirar(): Promise<number>;
}

/** Abre el espacio, crea los tokens y pausa al cliente de la pausa. Si algo falla, retira lo que ya hubiera creado. */
export async function prepararHumo(p: Plataforma, op: { horas?: number } = {}): Promise<PreparadoHumo> {
  const { espacio } = await p.abrirEspacio({ horas: op.horas ?? 1 });
  const creados: { persona: string; id: string }[] = [];
  const retirar = async () => {
    let n = 0;
    for (const c of creados.splice(0)) if (await p.para({ espacio, persona: c.persona }).accesos.retirar(c.id)) n++;
    return n;
  };
  try {
    const tokens: Record<string, string> = {};
    for (const persona of [...CLIENTES_HUMO, PAUSADO_HUMO.cliente]) {
      const r = await p.para({ espacio, persona }).accesos.crear({ nota: 'prueba de humo', dias: 1 });
      if (!r.ok) throw new Error(`No se pudo crear el token de ${persona}: ${r.motivo}`);
      creados.push({ persona, id: r.acceso.id });
      tokens[persona] = r.acceso.token;
    }
    // La pausa la pone su gestora, como en la consola: el guardián la lee en cada petición, también por el MCP.
    await p.para({ espacio, persona: PAUSADO_HUMO.gestora }).controles.cambiar(PAUSADO_HUMO.cliente, (c) => ({ ...c, pausado: true }));
    const pausado = { cliente: PAUSADO_HUMO.cliente, token: tokens[PAUSADO_HUMO.cliente]! };
    delete tokens[PAUSADO_HUMO.cliente];
    return { espacio, tokens, pausado, retirar };
  } catch (e) {
    await retirar().catch(() => 0);
    throw e;
  }
}

export interface Salud {
  ruta: string;
  ok: boolean;
  detalle: string;
}

/** Las rutas de salud de la web: viva, lista (con su base) y la portada. */
export async function comprobarSalud(web: string, f: typeof fetch = fetch): Promise<Salud[]> {
  const base = web.replace(/\/+$/, '');
  const una = async (ruta: string, vale: (r: Response, cuerpo: string) => boolean): Promise<Salud> => {
    try {
      const r = await f(`${base}${ruta}`, { redirect: 'manual' });
      const cuerpo = await r.text();
      return { ruta, ok: vale(r, cuerpo), detalle: `${r.status}${ruta === '/api/listo' ? ` ${cuerpo.slice(0, 80)}` : ''}` };
    } catch (e) {
      return { ruta, ok: false, detalle: e instanceof Error ? e.message : String(e) };
    }
  };
  return Promise.all([
    una('/api/vivo', (r) => r.ok),
    una('/api/listo', (r, c) => r.ok && /"ok":true/.test(c)),
    una('/', (r) => r.ok),
  ]);
}

export interface InformeHumo {
  web: string;
  salud: Salud[];
  conformidad: InformeVia;
  fallos: string[];
  retirados: number;
}

/** La prueba entera. Los tokens se retiran pase lo que pase. */
export async function pruebaDeHumo(p: Plataforma, web: string, op: { alAvanzar?: (linea: string) => void } = {}): Promise<InformeHumo> {
  const decir = op.alAvanzar ?? (() => {});
  const salud = await comprobarSalud(web);
  for (const s of salud) decir(`${s.ok ? '✓' : '✕'} ${s.ruta} · ${s.detalle}`);
  // Si la web no está lista, no se abre espacio ni se crean tokens: no hay nada que probar.
  if (!salud.every((s) => s.ok)) {
    const url = `${web.replace(/\/+$/, '')}/api/mcp`;
    return { web, salud, conformidad: { via: 'http', donde: url, clientes: [], resultados: [] }, fallos: salud.filter((s) => !s.ok).map((s) => `salud: ${s.ruta}`), retirados: 0 };
  }
  const listo = await prepararHumo(p);
  decir(`Espacio de prueba abierto (caduca en una hora) y ${Object.keys(listo.tokens).length + 1} tokens de un día creados, sin enseñarlos.`);
  let conformidad: InformeVia;
  let retirados = 0;
  try {
    const url = `${web.replace(/\/+$/, '')}/api/mcp`;
    conformidad = await comprobarVia(viaHttp(url, listo.tokens, listo.pausado), (r) => {
      decir(`  ${{ pasa: '✓', falla: '✕', aviso: '!', omitida: '·' }[r.estado]} ${r.id}${r.estado === 'falla' || r.estado === 'aviso' ? ` · ${r.detalle}` : ''}`);
    });
  } finally {
    retirados = await listo.retirar();
    decir(`Tokens retirados: ${retirados}.`);
  }
  const fallos = [
    ...salud.filter((s) => !s.ok).map((s) => `salud: ${s.ruta}`),
    ...(conformidad.error ? [`conformidad: no se pudo empezar (${conformidad.error})`] : []),
    ...conformidad.resultados.filter((r) => r.estado === 'falla' && r.nivel === 'debe').map((r) => `conformidad: ${r.id}`),
  ];
  return { web, salud, conformidad, fallos, retirados };
}
