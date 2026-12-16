'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { hedge } from '@/lib/servidor';
import { leerSesion } from '@/lib/sesion';

export type Creado = { token: string; caduca: string | null; url: string; gestora: boolean } | { error: string } | null;

/** La dirección del MCP de esta web, como la ve quien la visita. */
export async function direccionMcp(): Promise<string> {
  const publica = process.env.FARO_URL_PUBLICA?.trim().replace(/\/+$/, '');
  if (publica) return `${publica}/api/mcp`;
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https');
  return `${proto}://${host}/api/mcp`;
}

/** Crea un acceso para quien ha entrado (un cliente o una gestora). El token se devuelve una vez y no se guarda. */
export async function crearAcceso(_antes: Creado, f: FormData): Promise<Creado> {
  const s = await leerSesion();
  if (!s || (s.rol !== 'cliente' && s.rol !== 'gestor')) return { error: 'Entra como un cliente o como la gestora.' };
  const nota = String(f.get('nota') ?? '').trim().slice(0, 80);
  const dias = Math.min(90, Math.max(1, Number(f.get('dias') ?? 30) || 30));
  const r = await (await hedge()).accesos.crear({ ...(nota ? { nota } : {}), dias });
  if (!r.ok) return { error: r.motivo };
  revalidatePath('/conectar');
  return { token: r.acceso.token, caduca: r.acceso.caduca, url: await direccionMcp(), gestora: s.rol === 'gestor' };
}

export async function retirarAcceso(f: FormData): Promise<void> {
  const s = await leerSesion();
  if (!s || (s.rol !== 'cliente' && s.rol !== 'gestor')) return;
  await (await hedge()).accesos.retirar(String(f.get('id') ?? ''));
  revalidatePath('/conectar');
}
