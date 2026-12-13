/**
 * Por dónde llegan las pruebas de conformidad al servidor MCP de Hedge (decisión 64): en el mismo proceso, por stdio
 * (`pnpm mcp`, como Claude Desktop o Claude Code) o por HTTP (un servidor local o cualquier URL desplegada con sus tokens).
 * Las comprobaciones son las mismas por las tres vías: solo cambia el transporte.
 */
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { Datos } from '../../src/herramientas';
import { type Apuntar, crearServidorMcp } from '../../src/mcp';
import { type Acceso, crearManejadorMcp } from '../../src/mcp/http';
import { servirEnNode } from '../../src/mcp/nodo';

export type NombreVia = 'memoria' | 'stdio' | 'http';

export interface Via {
  nombre: NombreVia;
  /** Dónde está el servidor, en palabras: «en este proceso», «pnpm mcp», la URL. */
  donde: string;
  /** Los clientes que se pueden abrir por esta vía. */
  clientes: string[];
  /** El cliente con una sesión pausada por su gestor, si lo hay. */
  pausado?: string;
  /** Un transporte nuevo, sin arrancar, para ese cliente. */
  transporte(cliente: string, op?: { pausado?: boolean }): Promise<Transport>;
  /** Solo HTTP: para las comprobaciones de cabeceras, tokens y sesiones. */
  http?: { url: string; token(cliente: string): string; tokenPausado?: string };
  /** Lo que el transporte no ha entendido (por stdio, una línea de stdout que no es MCP). */
  errores: string[];
  /** Lo que el servidor ha escrito por stderr (por stdio). */
  registros: string[];
  cerrar(): Promise<void>;
}

/** En el mismo proceso, sin red: la vía de los tests. */
export async function viaMemoria(datos: Datos, clientes: string[], op: { hoy?: string; acta?: Apuntar } = {}): Promise<Via> {
  const servidores: Server[] = [];
  return {
    nombre: 'memoria', donde: 'en este proceso', clientes, pausado: clientes[0], errores: [], registros: [],
    async transporte(cliente, o) {
      const s = await crearServidorMcp({ datos, cliente, controles: o?.pausado ? { pausado: true } : {}, ...(op.hoy ? { hoy: op.hoy } : {}), ...(op.acta ? { acta: op.acta } : {}) });
      servidores.push(s);
      const [a, b] = InMemoryTransport.createLinkedPair();
      await s.connect(a);
      return b;
    },
    async cerrar() {
      await Promise.all(servidores.map((s) => s.close().catch(() => {})));
    },
  };
}

/** Por stdio, lanzando `pnpm --silent mcp` como lo lanza un harness de escritorio. */
export function viaStdio(raiz: string, clientes: string[]): Via {
  const via: Via = {
    nombre: 'stdio', donde: 'pnpm --silent mcp', clientes, pausado: clientes[0], errores: [], registros: [],
    async transporte(cliente, o) {
      const t = new StdioClientTransport({
        command: 'pnpm', args: ['--silent', '--dir', raiz, 'mcp', '--cliente', cliente, ...(o?.pausado ? ['--pausado'] : [])], stderr: 'pipe',
      });
      t.stderr?.on('data', (b: Buffer) => via.registros.push(...b.toString('utf8').split('\n').filter(Boolean)));
      // Una línea de stdout que no es JSON-RPC llega como error del transporte: es lo que la especificación prohíbe.
      const anterior = t.onerror;
      t.onerror = (e) => {
        via.errores.push(e.message);
        anterior?.(e);
      };
      return t;
    },
    async cerrar() {},
  };
  return via;
}

/** Por HTTP contra cualquier URL: `tokens` dice qué token abre cada cliente. */
export function viaHttp(url: string, tokens: Record<string, string>, pausado?: { cliente: string; token: string }): Via {
  return {
    nombre: 'http', donde: url, clientes: Object.keys(tokens), ...(pausado ? { pausado: pausado.cliente } : {}), errores: [], registros: [],
    async transporte(cliente, o) {
      const token = o?.pausado ? pausado?.token : tokens[cliente];
      if (!token) throw new Error(`No hay token para ${cliente}${o?.pausado ? ' (pausado)' : ''}.`);
      return new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${token}` } } });
    },
    http: { url, token: (c) => tokens[c]!, ...(pausado ? { tokenPausado: pausado.token } : {}) },
    async cerrar() {},
  };
}

/** Un servidor HTTP local en un puerto libre, con un token por cliente y otro pausado para el primero. */
export async function viaHttpLocal(datos: Datos, clientes: string[], op: { hoy?: string; acta?: Apuntar } = {}): Promise<Via> {
  const token = () => randomBytes(24).toString('hex');
  const porCliente = Object.fromEntries(clientes.map((c) => [c, token()]));
  const pausado = { cliente: clientes[0]!, token: token() };
  const accesos: Record<string, Acceso> = Object.fromEntries(clientes.map((c) => [porCliente[c]!, { cliente: c }]));
  accesos[pausado.token] = { cliente: pausado.cliente, controles: { pausado: true } };
  const servidor = servirEnNode(crearManejadorMcp({ datos, tokens: accesos, ...(op.hoy ? { hoy: op.hoy } : {}), ...(op.acta ? { acta: op.acta } : {}) }));
  await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/mcp`;
  const via = viaHttp(url, porCliente, pausado);
  return {
    ...via, donde: `${url} (local)`,
    async cerrar() {
      servidor.closeAllConnections();
      await new Promise<void>((r) => servidor.close(() => r()));
    },
  };
}
