import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, type CallToolResult, ListToolsRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { catalogo, type Controles, type Datos, ejecutarHerramienta, type ResultadoHerramienta, textoEvidencia } from '../herramientas';
import { VERSION_MOTOR } from '../motor';

/** Herramientas que no escriben nada: el harness puede llamarlas sin pedir permiso. */
const SOLO_LECTURA = new Set(['resumen_cartera', 'posiciones', 'movimientos', 'rentabilidad', 'fiscalidad', 'comparar_con_modelo', 'simular_operacion']);

export interface OpcionesMcp {
  datos: Datos;
  /**
   * Cliente de la sesión. Sale de cómo se arranca el servidor (stdio) o del token (HTTP),
   * nunca de la entrada de una herramienta: así el modelo no puede pedir datos de otro cliente.
   */
  cliente: string;
  controles?: Controles;
  /** Para registrar cada llamada (en stdio, por stderr: stdout es del protocolo). */
  alLlamar?: (nombre: string, entrada: unknown, r: ResultadoHerramienta) => void;
}

/**
 * Servidor MCP de Faro: tools/list sale de `catalogo()` y tools/call va por `ejecutarHerramienta()`,
 * la misma puerta que usa el chat. Un harness externo hereda el guardián: tipo de servicio,
 * interruptores del gestor y solo las carteras del cliente de la sesión.
 */
export async function crearServidorMcp(op: OpcionesMcp): Promise<Server> {
  const ficha = await op.datos.cliente(op.cliente);
  if (!ficha) throw new Error(`No existe el cliente "${op.cliente}".`);
  const ctx = { datos: op.datos, cliente: op.cliente, controles: op.controles ?? {} };

  const servidor = new Server({ name: 'faro', title: 'Faro', version: VERSION_MOTOR }, { capabilities: { tools: {} } });

  servidor.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: catalogo(ficha, ctx.controles).map(
      (h): Tool => ({
        name: h.nombre,
        description: h.descripcion,
        inputSchema: sinMeta(h.esquema) as Tool['inputSchema'],
        annotations: { readOnlyHint: SOLO_LECTURA.has(h.nombre), destructiveHint: false, openWorldHint: false },
      }),
    ),
  }));

  servidor.setRequestHandler(CallToolRequestSchema, async (req): Promise<CallToolResult> => {
    const r = await ejecutarHerramienta(req.params.name, req.params.arguments ?? {}, ctx);
    op.alLlamar?.(req.params.name, req.params.arguments, r);
    if (!r.ok) return { isError: true, content: [{ type: 'text', text: r.mensaje }] };
    // A diferencia del chat, aquí no hay auditor detrás: cada cifra va con su fuente para que el harness la cite.
    const salida = {
      datos: r.datos,
      cifras: r.cifras.map((c) => ({ id: c.id, etiqueta: c.etiqueta, valor: c.valor, unidad: c.unidad, fuente: c.evidencias.map(textoEvidencia).join(' · ') })),
      avisos: r.avisos,
    };
    return { content: [{ type: 'text', text: JSON.stringify(salida) }], structuredContent: salida };
  });

  return servidor;
}

/** El cliente MCP no necesita "$schema"; el resto del JSON Schema va tal cual. */
function sinMeta(esquema: Record<string, unknown>) {
  const { $schema: _, ...resto } = esquema;
  return resto;
}
