/**
 * Leer un fichero que alguien ha subido, en otro proceso (docs/plataforma.md §9, decisión 89). El lector es el de
 * siempre (`importarCliente`), pero corre aparte: con poca memoria, un tiempo máximo, sin claves en su entorno y sin
 * conexión a la base. Lo único que devuelve es lo leído, en JSON; quien lo escribe en la base es el trabajador.
 *
 * Así, un fichero hecho para romper el lector (un zip que explota al abrirlo, un PDF que no acaba nunca) se lleva por
 * delante ese proceso y nada más.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Catalogo } from './productos';
import type { FormatoGuardado } from './mapeo-asistido';
import type { Servicio } from './preparar';
import type { AltaCliente } from '../herramientas/datos-locales';
import type { InformeImportacion } from '../herramientas/importar';

export interface PeticionLectura {
  fichero: string;
  /** El contenido, en base64. */
  contenido: string;
  /** El alias que tendrá: lo decide quien lo pide (en un espacio, no puede chocar con otro). */
  alias: string;
  nombre: string;
  perfil: string;
  servicio: Servicio;
  /** El catálogo del espacio, para reconocer los productos. */
  catalogo: Catalogo;
  /** Los formatos que el espacio ya entiende. */
  formatos: FormatoGuardado[];
}

export interface Lectura {
  informe: InformeImportacion;
  /** Lo que hay que dar de alta, si se ha leído entero y cuadra. */
  alta: { cliente: AltaCliente; productos: Catalogo; fichero: string } | null;
}

/** Lee en este proceso. Es lo que hace el proceso aparte; también sirve para los tests. */
export async function leerAqui(p: PeticionLectura): Promise<Lectura> {
  const { importarCliente } = await import('../herramientas/importar');
  const { FormatosEnMemoria } = await import('./mapeo-asistido');
  const formatos = new FormatosEnMemoria();
  for (const f of p.formatos) await formatos.guardar(f);
  let alta: Lectura['alta'] = null;
  let guardado: string | null = null;
  // Una puerta que no escribe nada: apunta lo que se daría de alta. El lector solo usa estas cinco cosas.
  const puerta = {
    productos: async () => p.catalogo,
    cliente: async () => null,
    movimientos: async () => null,
    guardarDocumento: async (fichero: string) => {
      guardado = fichero;
    },
    agregarCliente: async (cliente: AltaCliente, productos: Catalogo = {}) => {
      alta = { cliente, productos, fichero: guardado ?? p.fichero };
    },
  };
  const informe = await importarCliente(puerta as never, new Uint8Array(Buffer.from(p.contenido, 'base64')), p.fichero, {
    alias: p.alias, nombre: p.nombre, perfil: p.perfil, servicio: p.servicio, formatos,
  });
  delete informe.previos;
  return { informe, alta: informe.ok ? alta : null };
}

export interface OpcionesAislado {
  /** Cuánto puede tardar, en milisegundos (por defecto, 45 s). */
  tiempo?: number;
  /** Cuánta memoria puede usar, en MB (por defecto, 384). */
  memoria?: number;
}

export type FalloLectura = { fallo: 'tiempo' | 'memoria' | 'proceso'; mensaje: string };

// Se calcula al usarlo (solo el trabajador lo usa; la web, que empaqueta este módulo, nunca).
const aqui = () => dirname(fileURLToPath(import.meta.url));
const MAX_SALIDA = 64 * 1024 * 1024;

/** Lee en otro proceso. Si tarda demasiado, se queda sin memoria o se cae, lo dice, en palabras. */
export function leerAislado(p: PeticionLectura, op: OpcionesAislado = {}): Promise<Lectura | FalloLectura> {
  const tiempo = op.tiempo ?? 45_000;
  return new Promise((resolver) => {
    // Sin el entorno de quien lo lanza: ni claves ni direcciones de la base. Solo lo que node necesita para arrancar.
    const entorno: NodeJS.ProcessEnv = { PATH: process.env.PATH ?? '', NODE_ENV: process.env.NODE_ENV ?? 'production', TZ: 'Europe/Madrid' };
    const hijo = spawn(process.execPath, ['--import', 'tsx', `--max-old-space-size=${op.memoria ?? 384}`, join(aqui(), 'aislado-proceso.ts')], {
      env: entorno, stdio: ['pipe', 'pipe', 'pipe'], cwd: join(aqui(), '../..'),
    });
    const salida: Buffer[] = [];
    let tam = 0;
    let errores = '';
    let acabado = false;
    const acabar = (r: Lectura | FalloLectura) => {
      if (acabado) return;
      acabado = true;
      clearTimeout(reloj);
      hijo.kill('SIGKILL');
      resolver(r);
    };
    const reloj = setTimeout(() => acabar({ fallo: 'tiempo', mensaje: `Leerlo ha tardado más de ${Math.round(tiempo / 1000)} segundos: se ha parado.` }), tiempo);
    hijo.stdout.on('data', (d: Buffer) => {
      tam += d.length;
      if (tam > MAX_SALIDA) return acabar({ fallo: 'proceso', mensaje: 'La lectura ha devuelto demasiado: se ha parado.' });
      salida.push(d);
    });
    hijo.stderr.on('data', (d: Buffer) => {
      errores = (errores + d.toString()).slice(-4000);
    });
    hijo.on('error', (e) => acabar({ fallo: 'proceso', mensaje: e.message }));
    hijo.on('close', (codigo, senal) => {
      if (acabado) return;
      if (codigo === 0) {
        try {
          return acabar(JSON.parse(Buffer.concat(salida).toString('utf8')) as Lectura);
        } catch {
          return acabar({ fallo: 'proceso', mensaje: 'La lectura no ha devuelto nada que se entienda.' });
        }
      }
      const sinMemoria = /heap out of memory|Allocation failed|ERR_WORKER_OUT_OF_MEMORY/i.test(errores) || senal === 'SIGABRT' || codigo === 134;
      acabar(sinMemoria
        ? { fallo: 'memoria', mensaje: 'Leerlo necesitaba más memoria de la que se le deja a un fichero: se ha parado.' }
        : { fallo: 'proceso', mensaje: `La lectura se ha parado (${senal ?? `código ${codigo}`}).` });
    });
    hijo.stdin.on('error', () => {});
    hijo.stdin.end(JSON.stringify(p));
  });
}

export const esFallo = (r: Lectura | FalloLectura): r is FalloLectura => 'fallo' in r;
