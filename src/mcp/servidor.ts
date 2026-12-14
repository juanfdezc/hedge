import { randomUUID } from 'node:crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema, type CallToolResult, GetPromptRequestSchema, ListPromptsRequestSchema, ListToolsRequestSchema, McpError, ErrorCode, type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { auditar, avisoAuditor, type Evidencias } from '../agente/auditor';
import { CON_EFECTOS } from '../agente/recibo';
import { nombrarCifras, ponerCifras } from '../agente/referencias';
import { catalogo, type Cifra, type Controles, type Datos, ejecutarHerramienta, HERRAMIENTAS, type ResultadoHerramienta, textoEvidencia } from '../herramientas';
import { VERSION_MOTOR } from '../motor';
import type { Apuntar } from './acta';
import { instruccionesFaro, promptFaro } from './instrucciones';

/**
 * Anotaciones de cada herramienta. Solo escriben las que tienen efectos (las mismas que un recibo no repite): las demás
 * se marcan de solo lectura para que el harness pueda llamarlas sin pedir permiso cada vez. Olvidar un objetivo borra algo.
 */
const anotaciones = (nombre: string) => ({ readOnlyHint: !CON_EFECTOS.has(nombre), destructiveHint: nombre === 'olvidar_objetivo', openWorldHint: false });

/** El auditor del chat, como herramienta: por MCP el bucle es del harness y la auditoría hay que pedirla. */
const COMPROBAR = {
  nombre: 'comprobar_cifras',
  descripcion:
    'Pone los números y comprueba un borrador antes de enviarlo al cliente. El borrador cita cada cifra por su referencia entre llaves ({resumen.principal.valor}, como viene en "cifras"); los euros, porcentajes y puntos del motor no se escriben a mano. Lo demás tiene que salir de la ley (tramos del IRPF del ahorro, retención del 19 %) o de lo que escribió el cliente. Si está bien, devuelve el "texto" con los números puestos: envía ese. Si no, dice qué corregir.',
  entrada: z.object({
    borrador: z.string().min(1).max(8000).describe('La respuesta que vas a enviar, con las cifras por referencia ({id})'),
    mensaje_cliente: z.string().max(4000).optional().describe('El último mensaje del cliente, literal: sus propios números también valen'),
  }),
};

export interface OpcionesMcp {
  /**
   * Los datos, o cómo pedirlos en cada llamada (con Postgres detrás, una puerta por petición: lo que la base deje ver a ese
   * cliente, al día).
   */
  datos: Datos | (() => Promise<Datos>);
  /**
   * Cliente de la sesión. Sale de cómo se arranca el servidor (stdio) o del token (HTTP),
   * nunca de la entrada de una herramienta: así el modelo no puede pedir datos de otro cliente.
   */
  cliente: string;
  /** Interruptores del gestor. Como función, se leen en cada petición: un cambio del gestor vale ya, sin reconectar. */
  /** Fijos, o una función que se pregunta en cada petición (los interruptores de la gestora valen al momento). */
  controles?: Controles | (() => Controles | Promise<Controles>);
  /** Fecha de hoy (AAAA-MM-DD) para la ficha del cliente. Por defecto, la del sistema. */
  hoy?: string;
  /** Para registrar cada llamada (en stdio, por stderr: stdout es del protocolo). */
  alLlamar?: (nombre: string, entrada: unknown, r: ResultadoHerramienta) => void;
  /** El acta de la sesión, para calificar al harness (decisión 64): qué pidió y qué le contestó Hedge, sin texto. */
  acta?: Apuntar;
}

const fuente = (c: Cifra) => c.evidencias.map(textoEvidencia).join(' · ');

/**
 * Servidor MCP de Faro: tools/list sale de `catalogo()` y tools/call va por `ejecutarHerramienta()`,
 * la misma puerta que usa el chat. Un harness externo hereda el guardián: tipo de servicio,
 * interruptores del gestor y solo las carteras del cliente de la sesión.
 */
export async function crearServidorMcp(op: OpcionesMcp): Promise<Server> {
  const datos = () => (typeof op.datos === 'function' ? op.datos() : Promise.resolve(op.datos));
  const ficha = await (await datos()).cliente(op.cliente);
  if (!ficha) throw new Error(`No existe el cliente "${op.cliente}".`);
  // Sin ninguna cartera asesorada, el auditor no deja pasar una recomendación personal (decisión 59).
  const sinAsesorar = !ficha.carteras.some((c) => c.servicio === 'asesorada');
  const leer = async (): Promise<Controles> => (typeof op.controles === 'function' ? await op.controles() : op.controles) ?? {};
  const controles = await leer();
  const hoy = op.hoy ?? new Date().toISOString().slice(0, 10);
  // Lo que las herramientas han devuelto en esta sesión: es contra lo que audita comprobar_cifras.
  const evidencias: Evidencias = { cifras: [], datos: [], usuario: [] };
  const sesion = randomUUID();
  const ahora = () => new Date().toISOString();
  // Se espera antes de contestar (en un servicio sin estado, lo que queda sin esperar se puede perder), pero el acta
  // nunca para una respuesta: si falla, se sigue.
  const apuntar = async (l: Parameters<Apuntar>[0]): Promise<void> => {
    try {
      await op.acta?.(l);
    } catch { /* el acta nunca para una respuesta */ }
  };

  const servidor = new Server(
    { name: 'faro', title: 'Hedge', version: VERSION_MOTOR },
    { capabilities: { tools: {}, prompts: {} }, instructions: instruccionesFaro(ficha, hoy, controles) },
  );
  servidor.oninitialized = () => {
    const h = servidor.getClientVersion();
    // Un aviso del SDK no espera a nadie: `apuntar` no falla nunca.
    void apuntar({ tipo: 'inicio', t: ahora(), sesion, cliente: op.cliente, harness: h?.name ?? '¿?', version: h?.version ?? '¿?' });
  };

  servidor.setRequestHandler(ListToolsRequestSchema, async () => {
    const controles = await leer();
    const herramientas = catalogo(ficha, controles);
    const lista = controles.pausado ? herramientas : [...herramientas, { nombre: COMPROBAR.nombre, descripcion: COMPROBAR.descripcion, esquema: z.toJSONSchema(COMPROBAR.entrada) as Record<string, unknown> }];
    return {
      tools: lista.map(
        (h): Tool => ({
          name: h.nombre,
          description: h.descripcion,
          inputSchema: sinMeta(h.esquema) as Tool['inputSchema'],
          annotations: anotaciones(h.nombre),
        }),
      ),
    };
  });

  servidor.setRequestHandler(CallToolRequestSchema, async (req): Promise<CallToolResult> => {
    const controles = await leer();
    if (req.params.name === COMPROBAR.nombre && !controles.pausado) return comprobar(req.params.arguments);
    // Una herramienta que no existe es un error del protocolo (-32602), como dice la especificación; una que existe
    // pero este cliente no puede usar es un error de la herramienta, con el porqué, para que el modelo lo explique.
    if (req.params.name !== COMPROBAR.nombre && !HERRAMIENTAS.some((h) => h.nombre === req.params.name)) {
      await apuntar({ tipo: 'llamada', t: ahora(), sesion, cliente: op.cliente, herramienta: req.params.name.slice(0, 80), ok: false, motivo: 'desconocida' });
      throw new McpError(ErrorCode.InvalidParams, `No existe la herramienta ${req.params.name.slice(0, 80)}.`);
    }
    const r = await ejecutarHerramienta(req.params.name, req.params.arguments ?? {}, { datos: await datos(), cliente: op.cliente, controles });
    op.alLlamar?.(req.params.name, req.params.arguments, r);
    await apuntar({ tipo: 'llamada', t: ahora(), sesion, cliente: op.cliente, herramienta: req.params.name, ok: r.ok, ...(r.ok ? { cifras: r.cifras.length } : { motivo: r.motivo }) });
    if (!r.ok) return { isError: true, content: [{ type: 'text', text: r.mensaje }] };
    const desde = evidencias.cifras.length;
    evidencias.cifras.push(...r.cifras);
    const nombres = nombrarCifras(evidencias, desde);
    evidencias.datos.push({ herramienta: r.herramienta, datos: r.datos });
    // Cada cifra va con su referencia (la que se escribe en el borrador) y su fuente.
    return resultado({
      datos: r.datos,
      cifras: r.cifras.map((c, i) => ({ ref: `{${nombres[i]}}`, etiqueta: c.etiqueta, valor: c.valor, unidad: c.unidad, fuente: fuente(c) })),
      avisos: r.avisos,
    });
  });

  async function comprobar(entrada: unknown): Promise<CallToolResult> {
    const e = COMPROBAR.entrada.safeParse(entrada ?? {});
    if (!e.success) await apuntar({ tipo: 'llamada', t: ahora(), sesion, cliente: op.cliente, herramienta: COMPROBAR.nombre, ok: false, motivo: 'entrada_invalida' });
    if (!e.success) return { isError: true, content: [{ type: 'text', text: e.error.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; ') }] };
    // El código pone los números de las referencias y audita como en el chat: lo escrito a mano en euros o porcentajes no vale.
    const puesto = ponerCifras(e.data.borrador, evidencias);
    const a = auditar(puesto.texto, { ...evidencias, usuario: e.data.mensaje_cliente ? [e.data.mensaje_cliente] : [] }, 'cliente', {
      puestas: puesto.puestas, desconocidas: puesto.desconocidas, estricto: true, sinAsesorar,
    });
    const citadas = a.numeros.map((n) => {
      const o = n.origen;
      const de = (() => {
        if (!o) return 'sin origen';
        if (o.tipo === 'cifra') {
          const c = o.nombre !== undefined ? evidencias.cifras[evidencias.refs![o.nombre]!]! : [...evidencias.cifras].reverse().find((x) => x.id === o.id)!;
          return `${c.etiqueta} (${fuente(c)})`;
        }
        return o.tipo === 'norma' ? o.texto : o.tipo === 'usuario' ? 'lo dijo el cliente' : o.tipo === 'gestor' ? 'lo dijo su gestor' : `datos de ${o.herramienta}`;
      })();
      return { texto: n.texto, origen: de };
    });
    const salida = a.ok
      ? { ok: true, mensaje: 'Todas las cifras tienen origen. Envía este texto tal cual: ya lleva los números.', texto: puesto.texto, cifras: citadas }
      : {
          ok: false,
          mensaje: `No envíes este borrador. ${avisoAuditor(a).replace(/AUDITOR DE (CIFRAS|ACCIONES|GRÁFICOS|ENLACES|AFIRMACIONES|RECOMENDACIONES): tu borrador no se ha enviado\. /g, '')}`,
          sin_origen: a.huerfanos.map((h) => h.texto),
          a_mano: a.aMano.map((x) => ({ texto: x.texto, escribe: x.nombre ? `{${x.nombre}}` : null })),
          referencias_que_no_existen: a.desconocidas,
          afirmaciones_falsas: a.afirmaciones.map((x) => ({ frase: x.frase, porque: x.porque })),
          recomendaciones: a.recomendaciones,
          cifras: citadas,
        };
    await apuntar({
      tipo: 'llamada', t: ahora(), sesion, cliente: op.cliente, herramienta: COMPROBAR.nombre, ok: a.ok,
      comprobar: {
        referencias: puesto.puestas.length, aMano: a.aMano.length, sinOrigen: a.huerfanos.length, desconocidas: a.desconocidas.length,
        afirmaciones: a.afirmaciones.length, acciones: a.acciones.length, recomendaciones: a.recomendaciones.length,
      },
    });
    op.alLlamar?.(COMPROBAR.nombre, { borrador: `${e.data.borrador.slice(0, 40)}…` }, { ok: true, herramienta: COMPROBAR.nombre, datos: salida, cifras: [], avisos: [] });
    return resultado(salida);
  }

  servidor.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: [
      {
        name: 'faro',
        title: 'Habla con Hedge',
        description: `Convierte la conversación en Hedge, el asistente de la cartera del cliente ${ficha.alias}, con todas sus reglas.`,
        arguments: [{ name: 'pregunta', description: 'La primera pregunta del cliente (opcional)', required: false }],
      },
    ],
  }));

  servidor.setRequestHandler(GetPromptRequestSchema, async (req) => {
    if (req.params.name !== 'faro') throw new McpError(ErrorCode.InvalidParams, `No existe el prompt ${req.params.name}.`);
    await apuntar({ tipo: 'prompt', t: ahora(), sesion, cliente: op.cliente, nombre: 'faro' });
    const pregunta = req.params.arguments?.pregunta?.trim();
    const texto = `${promptFaro(ficha, hoy, await leer())}${pregunta ? `\n\nPrimera pregunta del cliente: ${pregunta}` : '\n\nPreséntate en una frase y pregunta al cliente qué quiere saber de su cartera.'}`;
    return { description: `Hedge · ${ficha.alias}`, messages: [{ role: 'user', content: { type: 'text', text: texto } }] };
  });

  return servidor;
}

function resultado(salida: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(salida) }], structuredContent: salida };
}

/** El cliente MCP no necesita "$schema"; el resto del JSON Schema va tal cual. */
function sinMeta(esquema: Record<string, unknown>) {
  const { $schema: _, ...resto } = esquema;
  return resto;
}
