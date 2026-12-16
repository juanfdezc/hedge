import type { Evidencias } from '../agente/auditor';
import { nombrarCifras } from '../agente/referencias';
import { type Cajon, cajonEnMemoria } from '../almacen';
import type { Cifra } from '../herramientas';

/**
 * Una sesión del MCP por HTTP, guardada fuera del proceso (decisión 90): así cualquier instancia contesta cualquier
 * petición. Lleva de quién es (la huella del token que la abrió) y lo que las herramientas han devuelto en ella, que es
 * contra lo que audita comprobar_cifras.
 */
export interface SesionMcp {
  id: string;
  /** La huella (sha256) del token que la abrió: solo ese token la usa. */
  token: string;
  /** Quién es: el cliente o la gestora. */
  persona: string;
  /** Qué asistente la abrió, como lo dijo al saludar (para el acta). */
  harness: string;
  version: string;
  /** Si dijo al saludar que admite pantallas (MCP Apps): sin estado, cada petición lo lee de aquí. */
  pantallas?: boolean;
  creada: string;
  /** Se usó por última vez. Pasadas `INACTIVA_MCP_MS` sin usarla, ya no existe. */
  usada: string;
  evidencias: Evidencias;
}

/** Una sesión parada más de 12 horas se olvida (la de la web también: decisión 88). */
export const INACTIVA_MCP_MS = 12 * 60 * 60 * 1000;
/** Lo que se guarda de cada consulta para auditar: las últimas, para que una sesión larga no crezca sin fin. */
const MAX_DATOS = 80;
const MAX_CIFRAS = 4000;

const vacias = (): Evidencias => ({ cifras: [], datos: [], usuario: [] });

/** Las evidencias de una sesión: leer y apuntar lo nuevo de una vez (dos llamadas a la vez no se pisan). */
export interface EstadoMcp {
  /** Lee las evidencias de esta sesión y, opcionalmente, las de otras sesiones válidas del mismo token. */
  leer(extra?: readonly string[]): Promise<Evidencias>;
  /** Apunta lo que devolvió una herramienta y da el nombre con el que se cita cada cifra nueva. */
  apuntar(herramienta: string, datos: unknown, cifras: Cifra[]): Promise<string[]>;
}

/** Une las evidencias de varias sesiones del mismo token conservando sus nombres de referencia. */
function unirEvidencias(lista: Evidencias[]): Evidencias {
  if (lista.length === 1) return lista[0]!;
  const out: Evidencias = { cifras: [], datos: [], usuario: [], refs: {} };
  for (const ev of lista) {
    const base = out.cifras.length;
    out.cifras.push(...ev.cifras);
    out.datos.push(...ev.datos);
    if (ev.refs) {
      for (const [nombre, i] of Object.entries(ev.refs)) out.refs![nombre] = base + i;
    } else if (ev.cifras.length) {
      nombrarCifras(out, base);
    }
  }
  return out;
}

/** Para un solo proceso (stdio, tests): en memoria, como siempre. */
export function estadoEnMemoria(): EstadoMcp {
  const ev = vacias();
  return {
    leer: async () => ev,
    apuntar: async (herramienta, datos, cifras) => anadir(ev, herramienta, datos, cifras),
  };
}

function anadir(ev: Evidencias, herramienta: string, datos: unknown, cifras: Cifra[]): string[] {
  const desde = ev.cifras.length;
  ev.cifras.push(...cifras);
  const nombres = nombrarCifras(ev, desde);
  ev.datos.push({ herramienta, datos });
  if (ev.datos.length > MAX_DATOS) ev.datos.splice(0, ev.datos.length - MAX_DATOS);
  recortar(ev);
  return nombres;
}

/** Quita las cifras más antiguas y mueve sus referencias: las que quedan se siguen citando igual. */
function recortar(ev: Evidencias) {
  const sobran = ev.cifras.length - MAX_CIFRAS;
  if (sobran <= 0) return;
  ev.cifras.splice(0, sobran);
  for (const [nombre, i] of Object.entries(ev.refs ?? {})) {
    if (i < sobran) delete ev.refs![nombre];
    else ev.refs![nombre] = i - sobran;
  }
}

/**
 * Las sesiones de quien se conecta, sobre un cajón: en memoria (un proceso) o en Postgres (`agent.mcp_evidencias`,
 * que solo lee la persona que la creó).
 */
export class SesionesMcp {
  constructor(private readonly cajon: Cajon<SesionMcp>, private readonly reloj: () => number = Date.now) {}

  async abrir(s: Omit<SesionMcp, 'creada' | 'usada' | 'evidencias'>): Promise<SesionMcp> {
    const ahora = new Date(this.reloj()).toISOString();
    const nueva: SesionMcp = { ...s, creada: ahora, usada: ahora, evidencias: vacias() };
    return (await this.cajon.cambiar(s.id, () => nueva))!;
  }

  /** La sesión, si existe, es de ese token y no ha caducado. Refresca `usada` bajo cerrojo para no caducar sesiones vivas. */
  async de(id: string, token: string): Promise<SesionMcp | null> {
    let viva: SesionMcp | null = null;
    await this.cajon.cambiar(id, (s) => {
      if (!s || s.token !== token) return s;
      if (this.reloj() - Date.parse(s.usada) > INACTIVA_MCP_MS) return null;
      const ahora = new Date(this.reloj()).toISOString();
      viva = { ...s, usada: ahora };
      return viva;
    });
    return viva;
  }

  async cerrar(id: string, token: string): Promise<boolean> {
    let era = false;
    await this.cajon.cambiar(id, (s) => {
      era = !!s && s.token === token;
      return era ? null : s;
    });
    return era;
  }

  /** Las evidencias de una sesión que ya se sabe que es de ese token. */
  estado(id: string, token?: string): EstadoMcp {
    return {
      leer: async (extra) => {
        const propia = (await this.cajon.leer(id))?.evidencias ?? vacias();
        if (!extra?.length || !token) return propia;
        const vistas = new Set<string>([id]);
        const otras: Evidencias[] = [];
        for (const otroId of extra) {
          if (otras.length >= 10 || !otroId || vistas.has(otroId)) continue;
          vistas.add(otroId);
          const s = await this.cajon.leer(otroId);
          if (!s || s.token !== token) continue;
          if (this.reloj() - Date.parse(s.usada) > INACTIVA_MCP_MS) continue;
          if (s.evidencias.cifras.length || s.evidencias.datos.length) otras.push(s.evidencias);
        }
        return otras.length ? unirEvidencias([...otras, propia]) : propia;
      },
      apuntar: async (herramienta, datos, cifras) => {
        let nombres: string[] = [];
        const ahora = new Date(this.reloj()).toISOString();
        await this.cajon.cambiar(id, (s) => {
          if (!s) return null;
          // `cambiar` puede repetir `f`: se trabaja sobre la copia que recibe, y los nombres son los de la última vez.
          nombres = anadir(s.evidencias, herramienta, datos, cifras);
          return { ...s, usada: ahora };
        });
        return nombres;
      },
    };
  }
}

/** Para `pnpm mcp:http` y los tests: un proceso, en memoria, como mucho `max` sesiones (se olvida la más antigua). */
export const sesionesEnMemoria = (max = 500, reloj?: () => number) => new SesionesMcp(cajonEnMemoria<SesionMcp>([], { max }), reloj);
