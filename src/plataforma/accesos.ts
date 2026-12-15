import { randomBytes } from 'node:crypto';
import { cortar } from '../almacen/texto';
import { huellaDeToken } from '../mcp/http';

/**
 * Los accesos de una persona al MCP (decisión 90): un token por asistente que conecta, creado por ella desde la web,
 * que se enseña una vez y se puede retirar. Solo se guarda su huella.
 */
export interface AccesoCreado {
  id: string;
  /** El token, que solo se ve ahora. */
  token: string;
  /** Hasta cuándo vale (ISO). */
  caduca: string | null;
}

export interface AccesoVisto {
  id: string;
  nota: string | null;
  creado: string;
  caduca: string | null;
  usado: string | null;
}

export interface AccesosMcp {
  /** Si se pueden crear aquí (en Postgres; en ficheros, el MCP de la web va con los tokens de FARO_MCP_TOKENS). */
  readonly disponible: boolean;
  crear(op?: { nota?: string; dias?: number }): Promise<{ ok: true; acceso: AccesoCreado } | { ok: false; motivo: string }>;
  /**
   * Apunta como acceso suyo un permiso que no es un token de Hedge (OAuth, decisión D4): la huella la da quien lo
   * comprueba (`huellaOauth`). Vale lo mismo que un token: caduca con su espacio y se retira desde /conectar.
   */
  vincular(huella: string, op?: { nota?: string; dias?: number }): Promise<{ ok: true; id: string; caduca: string | null } | { ok: false; motivo: string }>;
  /** Los suyos que siguen vivos o caducados, sin retirar (nunca el token). */
  mios(): Promise<AccesoVisto[]>;
  retirar(id: string): Promise<boolean>;
}

/** Un token nuevo: «hedge_» y 32 bytes al azar. El prefijo dice qué es si aparece donde no debe. */
export const tokenNuevo = () => `hedge_${randomBytes(32).toString('base64url')}`;
export { huellaDeToken };

/** En ficheros no hay accesos por persona: el MCP de la web usa FARO_MCP_TOKENS. */
export const sinAccesos: AccesosMcp = {
  disponible: false,
  crear: async () => ({ ok: false, motivo: 'Los accesos por persona necesitan la base de datos (FARO_DATOS=postgres). Mientras, el MCP de la web usa los tokens de FARO_MCP_TOKENS.' }),
  vincular: async () => ({ ok: false, motivo: 'Los accesos por persona necesitan la base de datos (FARO_DATOS=postgres).' }),
  mios: async () => [],
  retirar: async () => false,
};

/**
 * Antes de apuntar un permiso de OAuth: retira los de esa persona con la misma nota (el mismo asistente), vivos o
 * caducados. Un asistente que se vuelve a conectar registra otro cliente y trae otro permiso; el de antes ya no sirve.
 * Devuelve cuántos ha retirado.
 */
export async function sustituirPermisos(accesos: AccesosMcp, nota: string): Promise<number> {
  let n = 0;
  // La nota se guarda recortada a 80: se compara igual.
  const igual = cortar(nota, 80);
  for (const a of await accesos.mios()) if (a.nota === igual && (await accesos.retirar(a.id))) n++;
  return n;
}
