import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Las tipografías del informe en PDF, las mismas que la web: Hind Madurai para el texto y Geist Mono para lo técnico.
 * Son libres (SIL Open Font License; las licencias están junto a los ficheros, en `datos/fuentes/`). Se incrustan en el
 * PDF, así que se ve igual en cualquier lector. Si la carpeta no está, el informe sale con las fuentes estándar del PDF.
 */
export interface FuentesInforme {
  texto: Uint8Array;
  fuerte: Uint8Array;
  mono: Uint8Array;
}

export const CARPETA_FUENTES = 'datos/fuentes';
const FICHEROS = { texto: 'HindMadurai-Regular.ttf', fuerte: 'HindMadurai-SemiBold.ttf', mono: 'GeistMono-Regular.ttf' } as const;
const leidas = new Map<string, Promise<FuentesInforme | undefined>>();

export function fuentesInforme(raiz = process.cwd()): Promise<FuentesInforme | undefined> {
  let p = leidas.get(raiz);
  if (!p) {
    p = (async () => {
      const rutas = Object.values(FICHEROS).map((f) => join(raiz, CARPETA_FUENTES, f));
      if (!rutas.every((r) => existsSync(r))) return undefined;
      const [texto, fuerte, mono] = await Promise.all(rutas.map(async (r) => new Uint8Array(await readFile(r))));
      return { texto: texto!, fuerte: fuerte!, mono: mono! };
    })().catch((err) => {
      leidas.delete(raiz);
      throw err;
    });
    leidas.set(raiz, p);
  }
  return p;
}
