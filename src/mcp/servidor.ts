import { iconosDelServidor } from './icono';
import { randomUUID } from 'node:crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema, type CallToolResult, GetPromptRequestSchema, ListPromptsRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema, McpError, ErrorCode, type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { auditar, avisoAuditor, type Evidencias } from '../agente/auditor';
import { CON_EFECTOS } from '../agente/recibo';
import { ponerCifras } from '../agente/referencias';
import { catalogo, type Cifra, type Controles, type Datos, ejecutarHerramienta, type FichaCliente, FuentesCliente, HERRAMIENTAS, type ResultadoHerramienta, soloDeLaEntidad, textoEvidencia } from '../herramientas';
import { catalogoGestor, ejecutarHerramientaGestor, HERRAMIENTAS_GESTOR } from '../herramientas/gestor';
import { VERSION_MOTOR } from '../motor';
import type { Apuntar } from './acta';
import { instruccionesFaro, instruccionesGestora, promptFaro, promptGestora } from './instrucciones';
import { admitePantallas, MIME_PANTALLA, PANTALLAS, pantallaDeHerramienta } from './pantallas';
import { type EstadoMcp, estadoEnMemoria } from './sesiones';
import { COPIAR_POSICIONES, INSTRUCCION_SUBIDA, SUBIR_DOCUMENTO, type SubidaMcp } from './subida';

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
    sesiones: z.array(z.string().min(1).max(120)).max(10).optional().describe('Solo si tu cliente abre una sesión MCP nueva en cada herramienta (como ChatGPT): pasa aquí el campo "sesion" que devolvió cada herramienta consultada en este turno'),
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
  cliente?: string;
  /**
   * O una gestora (decisión 90): sus herramientas, sobre sus clientes y solo ellos (los de `clientes`). Sale del token, como
   * el cliente.
   */
  gestora?: { alias: string; clientes: string[] };
  /** Interruptores del gestor. Como función, se leen en cada petición: un cambio del gestor vale ya, sin reconectar. */
  /** Fijos, o una función que se pregunta en cada petición (los interruptores de la gestora valen al momento). */
  controles?: Controles | (() => Controles | Promise<Controles>);
  /** Fecha de hoy (AAAA-MM-DD) para la ficha del cliente. Por defecto, la del sistema. */
  hoy?: string;
  /** Para registrar cada llamada (en stdio, por stderr: stdout es del protocolo). */
  alLlamar?: (nombre: string, entrada: unknown, r: ResultadoHerramienta) => void;
  /** El acta de la sesión, para calificar al harness (decisión 64): qué pidió y qué le contestó Hedge, sin texto. */
  acta?: Apuntar;
  /**
   * Lo que han devuelto las herramientas en la sesión, contra lo que audita comprobar_cifras. Por HTTP, guardado fuera del
   * proceso (sesiones.ts); si no se da, en la memoria del servidor (stdio).
   */
  estado?: EstadoMcp;
  /** El id de la sesión para el acta (por HTTP, el de la cabecera). Si no se da, uno nuevo. */
  sesion?: string;
  /** Si el saludo ya lo apuntó quien abrió la sesión (por HTTP): entonces el servidor no lo apunta otra vez. */
  sinInicio?: boolean;
  /** ¿El asistente admite pantallas (MCP Apps)? Sin estado, lo dice la sesión; si no se da, lo dice su saludo. */
  pantallas?: boolean;
  /**
   * Cómo trae el cliente un documento nuevo sin salir del asistente (decisión 95): un enlace de un solo uso, o la copia de
   * su asistente. Solo para un cliente y en un espacio de visitante; sin ella, `subir_documento` y `copiar_posiciones` no existen.
   */
  subir?: SubidaMcp;
}

/** Lo que cambia entre el Hedge de un cliente y el de una gestora; lo demás (auditar, citar, el acta) es igual. */
interface Puerta {
  quien: string;
  voz: 'cliente' | 'gestor';
  sinAsesorar: boolean;
  existe(nombre: string): boolean;
  lista(controles: Controles): { nombre: string; descripcion: string; esquema: Record<string, unknown> }[];
  ejecutar(nombre: string, entrada: unknown, controles: Controles, ev: () => Promise<Evidencias>): Promise<ResultadoHerramienta>;
  instrucciones(controles: Controles): string;
  prompt(controles: Controles): string;
  descripcionPrompt: string;
  presentarse: string;
  /**
   * La fuente de una cifra como la ve quien habla. El cliente, en palabras («Tu extracto del banco: la compra del…»), sin
   * ficheros ni filas, como en la web (fuente-cliente.ts); la gestora, con su fichero, sus filas o su página.
   */
  fuente(c: Cifra): string;
}

async function puertaDe(op: OpcionesMcp, datos: () => Promise<Datos>, hoy: string): Promise<Puerta> {
  if (op.gestora) {
    const g = op.gestora;
    const d = await datos();
    const fichas = (await Promise.all(g.clientes.map((c) => d.cliente(c)))).filter((f): f is FichaCliente => f !== null).map(soloDeLaEntidad);
    const clientes = fichas.map((f) => f.alias);
    return {
      quien: g.alias,
      voz: 'gestor',
      // La gestora es la profesional: la barrera de recomendación es del cliente no asesorado (decisión 59).
      sinAsesorar: false,
      existe: (n) => HERRAMIENTAS_GESTOR.some((h) => h.nombre === n),
      lista: () => catalogoGestor(),
      ejecutar: async (nombre, entrada, _c, ev) => {
        const evidencias = await ev();
        return ejecutarHerramientaGestor(nombre, entrada, {
          datos: await datos(), gestor: g.alias, clientes, hoy,
          comprobar: (texto) => auditar(texto, evidencias, 'gestor').huerfanos.map((h) => h.texto),
        });
      },
      instrucciones: () => instruccionesGestora(g.alias, fichas, hoy),
      prompt: () => promptGestora(g.alias, fichas, hoy),
      descripcionPrompt: `Convierte la conversación en Hedge, el asistente de la gestora ${g.alias} con sus clientes, con todas sus reglas.`,
      presentarse: 'Preséntate en una frase y pregunta a la gestora qué quiere saber de sus clientes.',
      fuente: (c) => c.evidencias.map(textoEvidencia).join(' · '),
    };
  }
  if (!op.cliente) throw new Error('Falta el cliente o la gestora de la sesión.');
  const cliente = op.cliente;
  const ficha = await (await datos()).cliente(cliente);
  if (!ficha) throw new Error(`No existe el cliente "${cliente}".`);
  const enPalabras = await FuentesCliente.crear(await datos(), ficha);
  return {
    quien: cliente,
    voz: 'cliente',
    // Sin ninguna cartera asesorada, el auditor no deja pasar una recomendación personal (decisión 59).
    sinAsesorar: !ficha.carteras.some((c) => c.servicio === 'asesorada'),
    existe: (n) => HERRAMIENTAS.some((h) => h.nombre === n),
    lista: (controles) => catalogo(ficha, controles),
    ejecutar: async (nombre, entrada, controles) => ejecutarHerramienta(nombre, entrada, { datos: await datos(), cliente, controles, hoy }),
    instrucciones: (controles) => instruccionesFaro(ficha, hoy, controles),
    prompt: (controles) => promptFaro(ficha, hoy, controles),
    descripcionPrompt: `Convierte la conversación en Hedge, el asistente de la cartera del cliente ${ficha.alias}, con todas sus reglas.`,
    presentarse: 'Preséntate en una frase y pregunta al cliente qué quiere saber de su cartera.',
    fuente: (c) => enPalabras.explicar(c).join(' · '),
  };
}

/**
 * Servidor MCP de Faro: tools/list sale de `catalogo()` y tools/call va por `ejecutarHerramienta()`,
 * la misma puerta que usa el chat. Un harness externo hereda el guardián: tipo de servicio,
 * interruptores del gestor y solo las carteras del cliente de la sesión.
 */
export async function crearServidorMcp(op: OpcionesMcp): Promise<Server> {
  const datos = () => (typeof op.datos === 'function' ? op.datos() : Promise.resolve(op.datos));
  const hoy = op.hoy ?? new Date().toISOString().slice(0, 10);
  const puerta = await puertaDe(op, datos, hoy);
  const quien = puerta.quien;
  const fuente = (c: Cifra) => puerta.fuente(c);
  const leer = async (): Promise<Controles> => (typeof op.controles === 'function' ? await op.controles() : op.controles) ?? {};
  const controles = await leer();
  // Lo que las herramientas han devuelto en esta sesión: es contra lo que audita comprobar_cifras.
  const estado = op.estado ?? estadoEnMemoria();
  const sesion = op.sesion ?? randomUUID();
  const ahora = () => new Date().toISOString();
  // Se espera antes de contestar (en un servicio sin estado, lo que queda sin esperar se puede perder), pero el acta
  // nunca para una respuesta: si falla, se sigue.
  const apuntar = async (l: Parameters<Apuntar>[0]): Promise<void> => {
    try {
      await op.acta?.(l);
    } catch { /* el acta nunca para una respuesta */ }
  };

  // Traer un documento nuevo: solo el cliente, y solo si quien arma el servidor sabe dónde dejarlo.
  const subir = puerta.voz === 'cliente' ? op.subir : undefined;
  const deSubida = subir ? [SUBIR_DOCUMENTO, COPIAR_POSICIONES] : [];
  const servidor = new Server(
    { name: 'faro', title: 'Hedge', version: VERSION_MOTOR, icons: iconosDelServidor(), websiteUrl: process.env.FARO_URL_PUBLICA?.trim() || undefined },
    { capabilities: { tools: {}, prompts: {}, resources: {} }, instructions: `${puerta.instrucciones(controles)}${subir ? `\n${INSTRUCCION_SUBIDA}` : ''}` },
  );
  // Las pantallas (MCP Apps): solo si el asistente dijo al saludar que las admite. Sin estado, lo apunta la sesión (`pantallas`).
  const conPantallas = () => op.pantallas ?? admitePantallas(servidor.getClientCapabilities());
  if (!op.sinInicio) {
    servidor.oninitialized = () => {
      const h = servidor.getClientVersion();
      // Un aviso del SDK no espera a nadie: `apuntar` no falla nunca.
      void apuntar({ tipo: 'inicio', t: ahora(), sesion, cliente: quien, harness: h?.name ?? '¿?', version: h?.version ?? '¿?' });
    };
  }

  servidor.setRequestHandler(ListToolsRequestSchema, async () => {
    const controles = await leer();
    const herramientas = puerta.lista(controles);
    const extra = [COMPROBAR, ...deSubida].map((h) => ({ nombre: h.nombre, descripcion: h.descripcion, esquema: z.toJSONSchema(h.entrada) as Record<string, unknown> }));
    const lista = controles.pausado ? herramientas : [...herramientas, ...extra];
    return {
      tools: lista.map(
        (h): Tool => ({
          name: h.nombre,
          description: h.descripcion,
          inputSchema: sinMeta(h.esquema) as Tool['inputSchema'],
          annotations: anotaciones(h.nombre),
          ...(conPantallas() && pantallaDeHerramienta(h.nombre) ? { _meta: { ui: { resourceUri: pantallaDeHerramienta(h.nombre)!.uri } } } : {}),
        }),
      ),
    };
  });

  servidor.setRequestHandler(CallToolRequestSchema, async (req): Promise<CallToolResult> => {
    const controles = await leer();
    if (req.params.name === COMPROBAR.nombre && !controles.pausado) return comprobar(req.params.arguments);
    if (subir && !controles.pausado && (req.params.name === SUBIR_DOCUMENTO.nombre || req.params.name === COPIAR_POSICIONES.nombre)) return traer(subir, req.params.name, req.params.arguments);
    // Una herramienta que no existe es un error del protocolo (-32602), como dice la especificación; una que existe
    // pero este cliente no puede usar es un error de la herramienta, con el porqué, para que el modelo lo explique.
    if (req.params.name !== COMPROBAR.nombre && !puerta.existe(req.params.name)) {
      await apuntar({ tipo: 'llamada', t: ahora(), sesion, cliente: quien, herramienta: req.params.name.slice(0, 80), ok: false, motivo: 'desconocida' });
      throw new McpError(ErrorCode.InvalidParams, `No existe la herramienta ${req.params.name.slice(0, 80)}.`);
    }
    const r = await puerta.ejecutar(req.params.name, req.params.arguments ?? {}, controles, () => estado.leer());
    op.alLlamar?.(req.params.name, req.params.arguments, r);
    await apuntar({ tipo: 'llamada', t: ahora(), sesion, cliente: quien, herramienta: req.params.name, ok: r.ok, ...(r.ok ? { cifras: r.cifras.length } : { motivo: r.motivo }) });
    if (!r.ok) return { isError: true, content: [{ type: 'text', text: r.mensaje }] };
    const nombres = await estado.apuntar(r.herramienta, r.datos, r.cifras);
    // Cada cifra va con su referencia (la que se escribe en el borrador) y su fuente.
    return resultado({
      datos: r.datos,
      cifras: r.cifras.map((c, i) => ({ ref: `{${nombres[i]}}`, etiqueta: c.etiqueta, valor: c.valor, unidad: c.unidad, fuente: fuente(c) })),
      avisos: r.avisos,
      // Junto a las cifras, no solo en las instrucciones del principio: un modelo pequeño lee lo último que ha recibido.
      // Hedge no ve lo que el asistente envía al final: esto es lo más cerca que puede decírselo (decisión 99).
      // `sesion` permite a clientes sin sesión persistente entre herramientas (p. ej. ChatGPT) pasarla a comprobar_cifras.
      ...(r.cifras.length ? { sesion, antes_de_responder: ANTES_DE_RESPONDER } : {}),
    });
  });

  /** Un documento nuevo del cliente: el enlace para subirlo, cómo van los suyos o la copia de su asistente. */
  async function traer(s: SubidaMcp, nombre: string, entrada: unknown): Promise<CallToolResult> {
    const fallo = async (motivo: string, texto: string) => {
      await apuntar({ tipo: 'llamada', t: ahora(), sesion, cliente: quien, herramienta: nombre, ok: false, motivo });
      return { isError: true, content: [{ type: 'text' as const, text: texto }] };
    };
    const esquema = nombre === SUBIR_DOCUMENTO.nombre ? SUBIR_DOCUMENTO.entrada : COPIAR_POSICIONES.entrada;
    const e = esquema.safeParse(entrada ?? {});
    if (!e.success) return fallo('entrada_invalida', e.error.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; '));
    const tuyos = async () => (await s.estado()).map((x) => ({ ...x, que_hacer: QUE_HACER[x.estado] }));
    let salida: Record<string, unknown>;
    if (nombre === COPIAR_POSICIONES.nombre) {
      const r = await s.copiar(e.data as z.infer<typeof COPIAR_POSICIONES.entrada>);
      if (!r.ok) return fallo('no_cuadra', `No se ha guardado nada. ${r.motivos.join(' ')}`);
      salida = { ok: true, mensaje: `Guardado como «${r.fichero}». Hedge lo está leyendo: en unos segundos, llama otra vez con subir_documento y ver_estado, o pide resumen_cartera. Dile al cliente que estas cifras las copiaste tú del documento.`, documentos: await tuyos() };
    } else if ((e.data as { ver_estado?: boolean }).ver_estado) {
      salida = { documentos: await tuyos() };
    } else {
      const r = await s.enlace();
      if (!r.ok) return fallo('sin_enlace', r.motivo);
      salida = {
        enlace: r.enlace, caduca: r.caduca,
        mensaje: 'Dale este enlace al cliente: lo abre en su navegador y sube el fichero (Excel, CSV o PDF, hasta 8 MB). Vale una vez y caduca a la hora indicada. Sus datos en Hedge pasarán a ser los de ese documento. Cuando diga que lo ha subido, llama con ver_estado.',
        documentos: await tuyos(),
      };
    }
    await apuntar({ tipo: 'llamada', t: ahora(), sesion, cliente: quien, herramienta: nombre, ok: true });
    return resultado(salida);
  }

  async function comprobar(entrada: unknown): Promise<CallToolResult> {
    const e = COMPROBAR.entrada.safeParse(entrada ?? {});
    if (!e.success) await apuntar({ tipo: 'llamada', t: ahora(), sesion, cliente: quien, herramienta: COMPROBAR.nombre, ok: false, motivo: 'entrada_invalida' });
    if (!e.success) return { isError: true, content: [{ type: 'text', text: e.error.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; ') }] };
    // El código pone los números de las referencias y audita como en el chat: lo escrito a mano en euros o porcentajes no vale.
    const evidencias = await estado.leer(e.data.sesiones);
    const puesto = ponerCifras(e.data.borrador, evidencias);
    const a = auditar(puesto.texto, { ...evidencias, usuario: e.data.mensaje_cliente ? [e.data.mensaje_cliente] : [] }, puerta.voz, {
      puestas: puesto.puestas, desconocidas: puesto.desconocidas, estricto: true, sinAsesorar: puerta.sinAsesorar,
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
    const pistaSesion = !a.ok && !evidencias.cifras.length && puesto.desconocidas.length
      ? ' Esta sesión aún no tiene cifras consultadas: si tu asistente abre una sesión nueva en cada herramienta, vuelve a llamar a comprobar_cifras pasando en "sesiones" el campo "sesion" que devolvió cada herramienta.'
      : '';
    const salida = a.ok
      ? { ok: true, mensaje: 'Todas las cifras tienen origen. Envía este texto tal cual: ya lleva los números. No le añadas nada: si quieres decir algo más con una cifra (también un porcentaje o una proporción calculada por ti), pásalo otra vez por comprobar_cifras.', texto: puesto.texto, cifras: citadas }
      : {
          ok: false,
          mensaje: `No envíes este borrador. ${avisoAuditor(a, puerta.voz).replace(/AUDITOR DE (CIFRAS|ACCIONES|GRÁFICOS|ENLACES|AFIRMACIONES|RECOMENDACIONES): tu borrador no se ha enviado\. /g, '')}${pistaSesion}`,
          sin_origen: a.huerfanos.map((h) => h.texto),
          a_mano: a.aMano.map((x) => ({ texto: x.texto, escribe: x.nombre ? `{${x.nombre}}` : null })),
          referencias_que_no_existen: a.desconocidas,
          afirmaciones_falsas: a.afirmaciones.map((x) => ({ frase: x.frase, porque: x.porque })),
          recomendaciones: a.recomendaciones,
          cifras: citadas,
        };
    await apuntar({
      tipo: 'llamada', t: ahora(), sesion, cliente: quien, herramienta: COMPROBAR.nombre, ok: a.ok,
      comprobar: {
        referencias: puesto.puestas.length, aMano: a.aMano.length, sinOrigen: a.huerfanos.length, desconocidas: a.desconocidas.length,
        afirmaciones: a.afirmaciones.length, acciones: a.acciones.length, recomendaciones: a.recomendaciones.length,
      },
    });
    op.alLlamar?.(
      COMPROBAR.nombre,
      { borrador: `${e.data.borrador.slice(0, 40)}…` },
      a.ok
        ? { ok: true, herramienta: COMPROBAR.nombre, datos: salida, cifras: [], avisos: [] }
        : { ok: false, herramienta: COMPROBAR.nombre, motivo: 'entrada_invalida', mensaje: salida.mensaje },
    );
    return resultado(salida);
  }

  // Una pantalla solo la ve quien tiene su herramienta: la del cliente, el cliente; la de la gestora, la gestora.
  const pantallasMias = async () => {
    const mias = new Set(puerta.lista(await leer()).map((h) => h.nombre));
    return PANTALLAS.filter((p) => p.herramientas.some((h) => mias.has(h)));
  };
  servidor.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: conPantallas() ? (await pantallasMias()).map((p) => ({ uri: p.uri, name: p.nombre, description: p.descripcion, mimeType: MIME_PANTALLA })) : [],
  }));
  servidor.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    const p = (await pantallasMias()).find((x) => x.uri === req.params.uri);
    // -32002: recurso que no existe (especificación de MCP, «Resources»).
    if (!p) throw new McpError(-32002, `No existe el recurso ${req.params.uri.slice(0, 80)}.`);
    return { contents: [{ uri: p.uri, mimeType: MIME_PANTALLA, text: p.html[puerta.voz], _meta: { ui: { prefersBorder: true } } }] };
  });

  servidor.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: [
      {
        name: 'faro',
        title: 'Habla con Hedge',
        description: puerta.descripcionPrompt,
        arguments: [{ name: 'pregunta', description: 'La primera pregunta del cliente (opcional)', required: false }],
      },
    ],
  }));

  servidor.setRequestHandler(GetPromptRequestSchema, async (req) => {
    if (req.params.name !== 'faro') throw new McpError(ErrorCode.InvalidParams, `No existe el prompt ${req.params.name}.`);
    await apuntar({ tipo: 'prompt', t: ahora(), sesion, cliente: quien, nombre: 'faro' });
    const pregunta = req.params.arguments?.pregunta?.trim();
    const texto = `${puerta.prompt(await leer())}${pregunta ? `\n\nPrimera pregunta ${puerta.voz === 'gestor' ? 'de la gestora' : 'del cliente'}: ${pregunta}` : `\n\n${puerta.presentarse}`}`;
    return { description: `Hedge · ${quien}`, messages: [{ role: 'user', content: { type: 'text', text: texto } }] };
  });

  return servidor;
}

const QUE_HACER: Record<string, string> = {
  esperando: 'En cola: Hedge lo leerá en unos segundos.',
  leyendo: 'Hedge lo está leyendo.',
  listo: 'Ya está: pide resumen_cartera y lo demás como siempre.',
  no_entra: 'No se ha usado: dile al cliente por qué (errores) y que suba otro.',
};

/** Lo que acompaña a cada resultado con cifras. */
export const ANTES_DE_RESPONDER =
  'Antes de responder: escribe cada cifra por su ref (también los días), pasa el borrador por comprobar_cifras ' +
  '(si tu cliente abre una sesión nueva en cada herramienta, incluye sesiones: [sesion]) y envía el "texto" que te devuelve. ' +
  'Nunca envíes un texto con «{…}» ni números copiados de "valor".';

function resultado(salida: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(salida) }], structuredContent: salida };
}

/** El cliente MCP no necesita "$schema"; el resto del JSON Schema va tal cual. */
function sinMeta(esquema: Record<string, unknown>) {
  const { $schema: _, ...resto } = esquema;
  return resto;
}
