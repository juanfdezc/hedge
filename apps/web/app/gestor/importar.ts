'use server';

import { resolve } from 'node:path';
import { importarCliente, type InformeImportacion } from 'faro/herramientas';
import { FormatosLocales, proponerConClaude } from 'faro/ingesta';
import { revalidatePath } from 'next/cache';
import { datosPanel } from '@/lib/faro';
import { datos, RAIZ } from '@/lib/servidor';
import { leerSesion, registrarCliente } from '@/lib/sesion';
import type { Resumen } from '@/lib/tipos';

export interface EstadoImportacion {
  informe: InformeImportacion | null;
  /** Lo que dice resumen_cartera del cliente recién dado de alta: las cifras salen de la herramienta, no de la web. */
  resumen: Resumen | null;
  error?: string;
}

const MAX_BYTES = 15 * 1024 * 1024;
const SERVICIOS = ['asesorada', 'no_asesorada', 'discrecional'] as const;

/**
 * El gestor sube el extracto o el informe de un cliente nuevo. Se lee con la ingesta de siempre: diccionario,
 * formato ya guardado o, si no se entiende, un modelo que propone el mapeo y el código comprueba contra el fichero entero.
 */
export async function importar(_previo: EstadoImportacion, formData: FormData): Promise<EstadoImportacion> {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') return { informe: null, resumen: null, error: 'Solo el gestor puede subir ficheros.' };
  const f = formData.get('fichero');
  if (!(f instanceof File) || !f.size) return { informe: null, resumen: null, error: 'Elige un fichero.' };
  if (f.size > MAX_BYTES) return { informe: null, resumen: null, error: 'El fichero pasa de 15 MB.' };
  const texto = (k: string) => String(formData.get(k) ?? '').trim() || undefined;
  const servicio = SERVICIOS.find((x) => x === texto('servicio'));
  const conModelo = process.env.FARO_CLAUDE !== 'simulado';
  const informe = await importarCliente(await datos(), new Uint8Array(await f.arrayBuffer()), f.name.slice(0, 200), {
    ...(texto('nombre') ? { nombre: texto('nombre')!.slice(0, 80) } : {}),
    ...(texto('perfil') ? { perfil: texto('perfil') } : {}),
    ...(servicio ? { servicio } : {}),
    formatos: new FormatosLocales(resolve(RAIZ, 'datos/formatos')),
    // El cliente de Claude se crea al usarlo: sin credenciales, la ingesta lo dice en un aviso en vez de fallar.
    ...(conModelo ? { proponer: (muestra: string, correccion?: string) => proponerConClaude()(muestra, correccion) } : {}),
  });
  if (!informe.ok || !informe.alias) return { informe, resumen: null };
  const n = informe.carteras.length;
  registrarCliente(informe.alias, informe.nombre ?? informe.alias, `${n === 1 ? 'Una cartera' : `${n} carteras`} · ${informe.fichero}`);
  revalidatePath('/gestor');
  revalidatePath('/entrar');
  return { informe, resumen: await datosPanel<Resumen>(informe.alias, 'resumen_cartera') };
}
