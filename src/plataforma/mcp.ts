import type { Acceso } from '../mcp/http';
import type { Plataforma } from './hedge';
import { type OpcionesSubidaMcp, subidaMcpDe } from './subida-mcp';

/**
 * De un token del MCP (su huella) al acceso con el que contesta el servidor (decisión 90): el cliente o la gestora que lo
 * creó, en su espacio, con sus datos, sus interruptores y sus sesiones. Todo se pide en cada petición, a la base: un
 * acceso retirado deja de valer al momento y nada queda en el proceso. Cumplimiento no tiene MCP.
 */
/**
 * Con `subida`, un cliente de un espacio de visitante puede traer un documento nuevo desde su asistente (decisión 95).
 */
export async function accesoMcpDe(p: Plataforma, huella: string, op: { subida?: OpcionesSubidaMcp } = {}): Promise<Acceso | null> {
  const q = await p.accesoMcp(huella);
  if (!q) return null;
  const h = p.para(q);
  const yo = await h.personas.persona(q.persona);
  const comun = { datos: async () => h.datos, sesiones: h.sesionesMcp };
  if (yo?.rol === 'cliente') {
    return { ...comun, cliente: q.persona, controles: () => h.controles.de(q.persona), ...(op.subida ? { subir: subidaMcpDe(p, q, op.subida) } : {}) };
  }
  if (yo?.rol === 'gestor') {
    return { ...comun, gestora: { alias: q.persona, clientes: async () => (await h.personas.directorio()).clientesDe(q.persona) } };
  }
  return null;
}
