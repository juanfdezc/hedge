import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Conversacion } from 'faro/agente';
import { CarpetaEntidad, type Controles, DatosLocales, type Novedad } from 'faro/herramientas';
import { FormatosLocales, proponerConClaude } from 'faro/ingesta';
import { registrarCliente } from './sesion';

/**
 * Estado del servidor de la demo, en memoria. Los datos salen de datos/ (los mismos que en Supabase);
 * las conversaciones, hilos e interruptores se pierden al reiniciar hasta que exista DatosSupabase.
 */
interface Estado {
  datos: Promise<DatosLocales>;
  conversaciones: Map<string, Conversacion>;
  /** Interruptores del gestor por cliente. */
  controles: Map<string, Controles>;
  /** «Pausar Faro»: el gestor lo para con todos sus clientes de un toque. */
  pausaGeneral?: boolean;
  /** Última vez que cada cliente abrió su página, para «Mientras no mirabas». */
  visitas?: Map<string, string>;
  /** La carpeta de entrada de la entidad (lib/fuentes): lo que le pasa a Faro, sincronizado solo. */
  fuentes?: CarpetaEntidad;
  sincronizando?: Promise<void> | null;
  ultimaVez?: number;
  /** Clientes que han entrado o se han puesto al día con un fichero de la entidad, con su hora. */
  novedades?: (Novedad & { cuando: string })[];
}

// La raíz del repo: apps/web está dos niveles por debajo. FARO_RAIZ la cambia en el despliegue.
export const RAIZ = process.env.FARO_RAIZ ?? resolve(process.cwd(), '../..');
// Las claves (ANTHROPIC_API_KEY…) están en el .env de la raíz, como para pnpm chat. No pisa lo que ya venga del entorno.
if (existsSync(resolve(RAIZ, '.env'))) process.loadEnvFile(resolve(RAIZ, '.env'));

// En desarrollo Next recarga los módulos: el estado vive en globalThis para no perderlo en cada cambio.
const g = globalThis as typeof globalThis & { __faro?: Estado };
const estado: Estado = (g.__faro ??= { datos: DatosLocales.crear(RAIZ), conversaciones: new Map(), controles: new Map() });

// Fuentes de la entidad: FARO_ENTRADA cambia la carpeta (por defecto datos/entrada).
estado.fuentes ??= new CarpetaEntidad(resolve(RAIZ, process.env.FARO_ENTRADA ?? 'datos/entrada'), {
  formatos: new FormatosLocales(resolve(RAIZ, 'datos/formatos')),
  // Un formato que el código no entiende lo propone un modelo y el código lo comprueba. Con Claude simulado, no.
  ...(process.env.FARO_CLAUDE === 'simulado' ? {} : { proponer: (muestra: string, correccion?: string) => proponerConClaude()(muestra, correccion) }),
});
estado.novedades ??= [];
export const fuentes = () => estado.fuentes!;
export const novedades = () => estado.novedades!;

/** Sincroniza la carpeta de la entidad como mucho cada 3 segundos; las peticiones a la vez esperan a la misma. */
async function sincronizar(d: DatosLocales) {
  if (estado.sincronizando) return estado.sincronizando;
  if (Date.now() - (estado.ultimaVez ?? 0) < 3000) return;
  estado.sincronizando = (async () => {
    for (const n of await estado.fuentes!.sincronizar(d)) {
      registrarCliente(n.alias, n.nombre, `Datos de la entidad · ${n.fichero}`);
      estado.novedades!.push({ ...n, cuando: new Date().toISOString() });
    }
  })().finally(() => {
    estado.sincronizando = null;
    estado.ultimaVez = Date.now();
  });
  return estado.sincronizando;
}

/** Los datos, al día con lo que la entidad haya dejado en su carpeta. */
export async function datos() {
  const d = await estado.datos;
  await sincronizar(d).catch((e) => console.error('Fuentes de la entidad:', e));
  return d;
}
export const conversaciones = estado.conversaciones;
/** Los interruptores de un cliente, con la pausa general encima. */
export const controlesDe = (cliente: string): Controles => {
  const c = estado.controles.get(cliente) ?? {};
  return estado.pausaGeneral ? { ...c, pausado: true } : c;
};
/** Solo los del cliente, sin la pausa general (para la consola). */
export const controlesPropios = (cliente: string): Controles => estado.controles.get(cliente) ?? {};
export const pausaGeneral = () => !!estado.pausaGeneral;
/** Apunta que el cliente ha entrado ahora y devuelve cuándo entró la vez anterior (null la primera). */
export function visita(cliente: string): string | null {
  estado.visitas ??= new Map();
  const antes = estado.visitas.get(cliente) ?? null;
  estado.visitas.set(cliente, new Date().toISOString());
  return antes;
}
export const ponerPausaGeneral = (v: boolean) => void (estado.pausaGeneral = v);
export const ponerControles = (cliente: string, c: Controles) => void estado.controles.set(cliente, c);
