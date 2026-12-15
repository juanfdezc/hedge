import { createHash } from 'node:crypto';

/** Un problema encontrado al leer un fichero. Los errores bloquean la importación; los avisos no. */
export interface Incidencia {
  hoja?: string;
  fila?: number;
  mensaje: string;
}

/** Minúsculas, sin tildes y sin espacios sobrantes: para comparar cabeceras y tipos. */
export const normalizar = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export const sha256 = (datos: Uint8Array) => createHash('sha256').update(datos).digest('hex');

/** ISIN: 2 letras de país, 9 alfanuméricos y un dígito de control (algoritmo de Luhn, ISO 6166). */
export function isinValido(isin: string): boolean {
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) return false;
  const digitos = [...isin].map((c) => (c >= 'A' ? String(c.charCodeAt(0) - 55) : c)).join('');
  let suma = 0;
  for (let i = 0; i < digitos.length; i++) {
    let n = Number(digitos[digitos.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    suma += n;
  }
  return suma % 10 === 0;
}

/** Alias legible a partir de un nombre: "Lucía M. (cliente ficticia)" -> "lucia-m". */
export const aliasDe = (nombre: string) =>
  normalizar(nombre.replace(/\(.*?\)/g, '')).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const PERFILES = ['conservador', 'moderado', 'equilibrado', 'dinamico', 'agresivo'] as const;
export type Perfil = (typeof PERFILES)[number];

/** Lee un perfil de riesgo en texto libre ("Moderado", "Perfil dinámico"...). */
export function perfilDe(texto: string | undefined): Perfil | undefined {
  if (!texto) return undefined;
  const t = normalizar(texto);
  return PERFILES.find((p) => t.includes(p));
}

/** Lee el tipo de servicio en texto libre ("Gestión discrecional", "No asesorada"...). */
export function servicioDe(texto: string | undefined): 'asesorada' | 'no_asesorada' | 'discrecional' | undefined {
  if (!texto) return undefined;
  const t = normalizar(texto);
  if (/no asesorad|ejecucion|solo ejecucion|sin asesoramiento/.test(t)) return 'no_asesorada';
  if (/discrecional|gestion de carteras|mandato/.test(t)) return 'discrecional';
  if (/asesorad|asesoramiento/.test(t)) return 'asesorada';
  return undefined;
}

/**
 * La versión de los lectores de ficheros (extractos, informes en PDF, fichas). Lo que un lector saca de un fichero se
 * guarda con ella (silver.derivados): si cambia lo que un lector entiende, súbela y lo guardado se vuelve a leer.
 */
export const VERSION_LECTORES = '2026-12-15.1';
