import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Conversacion } from 'faro/agente';
import { type Controles, DatosLocales } from 'faro/herramientas';

/**
 * Estado del servidor de la demo, en memoria. Los datos salen de datos/ (los mismos que en Supabase);
 * las conversaciones, propuestas e interruptores se pierden al reiniciar hasta que exista DatosSupabase.
 */
interface Estado {
  datos: Promise<DatosLocales>;
  conversaciones: Map<string, Conversacion>;
  /** Interruptores del gestor por cliente. */
  controles: Map<string, Controles>;
}

// La raíz del repo: apps/web está dos niveles por debajo. FARO_RAIZ la cambia en el despliegue.
export const RAIZ = process.env.FARO_RAIZ ?? resolve(process.cwd(), '../..');
// Las claves (ANTHROPIC_API_KEY…) están en el .env de la raíz, como para pnpm chat. No pisa lo que ya venga del entorno.
if (existsSync(resolve(RAIZ, '.env'))) process.loadEnvFile(resolve(RAIZ, '.env'));

// En desarrollo Next recarga los módulos: el estado vive en globalThis para no perderlo en cada cambio.
const g = globalThis as typeof globalThis & { __faro?: Estado };
const estado: Estado = (g.__faro ??= { datos: DatosLocales.crear(RAIZ), conversaciones: new Map(), controles: new Map() });

export const datos = () => estado.datos;
export const conversaciones = estado.conversaciones;
export const controlesDe = (cliente: string): Controles => estado.controles.get(cliente) ?? {};
export const ponerControles = (cliente: string, c: Controles) => void estado.controles.set(cliente, c);
