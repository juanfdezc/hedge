import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { PayloadExtracto, PayloadPdf } from './preparar';
import type { Catalogo } from './productos';

/** Cliente con la clave de servicio. Solo para el servidor y la línea de comandos, nunca para el navegador. */
export function clienteSupabase(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !clave) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en .env (mira .env.example), o usa --prueba.');
  return createClient(url, clave, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function leerCatalogo(sb: SupabaseClient): Promise<Catalogo> {
  const { data, error } = await sb.rpc('faro_catalogo_productos');
  if (error) throw new Error(`No puedo leer el catálogo de productos: ${error.message}`);
  return data as Catalogo;
}

/** Nombre apto para Storage: sin tildes ni caracteres raros. */
const nombreSeguro = (n: string) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_');

/** Sube el original a Storage (privado) en <sha256>/<nombre>. Si ya estaba, no pasa nada. */
export async function subirOriginal(sb: SupabaseClient, sha: string, nombre: string, contenido: Uint8Array, tipo: string): Promise<string> {
  const ruta = `${sha}/${nombreSeguro(nombre)}`;
  const { error } = await sb.storage.from('ficheros').upload(ruta, contenido, { contentType: tipo, upsert: false });
  if (error && !/exist|duplicate/i.test(error.message)) throw new Error(`No se pudo subir el original: ${error.message}`);
  return ruta;
}

export async function importarExtracto(sb: SupabaseClient, p: PayloadExtracto): Promise<Record<string, unknown>> {
  const { data, error } = await sb.rpc('faro_importar_extracto', { p });
  if (error) throw new Error(`Supabase rechazó el extracto: ${error.message}`);
  return data as Record<string, unknown>;
}

export async function importarPdf(sb: SupabaseClient, p: PayloadPdf): Promise<Record<string, unknown>> {
  const { data, error } = await sb.rpc('faro_importar_pdf', { p });
  if (error) throw new Error(`Supabase rechazó el PDF: ${error.message}`);
  return data as Record<string, unknown>;
}
