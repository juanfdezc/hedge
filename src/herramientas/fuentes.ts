import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { z } from 'zod';
import { conservarRevisado, leerCalendarioPdf } from '../ingesta/calendario-pdf';
import { sha256 } from '../ingesta/comun';
import type { AlmacenFormatos, ProponerMapeo } from '../ingesta/mapeo-asistido';
import type { Movimiento } from '../motor';
import { confirmarConExtracto, movimientosNuevos } from './confirmar';
import type { PuertaIngesta } from './datos-locales';
import { importarCliente, type InformeImportacion } from './importar';

/**
 * Fuentes de la entidad. Faro no se conecta a los bancos ni da de alta a nadie: es la entidad quien le pasa sus datos.
 * En el reto, la fuente es una carpeta donde la entidad deja lo que exporta su banca (extractos en Excel o CSV,
 * informes en PDF) y una ficha de clientes, que en un banco sería su CRM: nombre, perfil de riesgo y tipo de servicio.
 * Faro la sincroniza sola: cada fichero nuevo o cambiado se lee, se comprueba entero y, si cuadra, se carga.
 * Con un fichero de un cliente que ya existe, sus datos se ponen al día.
 */

const FichaSchema = z.object({
  fichero: z.string().min(1),
  alias: z.string().regex(/^[a-z0-9-]+$/).optional(),
  nombre: z.string().min(1).max(80).optional(),
  perfil: z.string().optional(),
  servicio: z.enum(['asesorada', 'no_asesorada', 'discrecional']).optional(),
});
const FichasSchema = z.object({ clientes: z.array(FichaSchema) });
export type FichaEntidad = z.infer<typeof FichaSchema>;

export const FICHAS = 'fichas.json';
const EXTENSIONES = new Set(['.xlsx', '.csv', '.txt', '.pdf', '.xls']);

export interface EstadoFichero {
  fichero: string;
  huella: string;
  /** Cuándo se leyó por última vez (ISO). */
  leido: string;
  estado: 'cargado' | 'pendiente' | 'error';
  /** Lo que falta en la ficha del cliente para poder cargarlo, o por qué no se ha podido leer. */
  motivo: string | null;
  informe: InformeImportacion;
  /** La ficha con la que se leyó, para volver a leerlo si la entidad la cambia. */
  ficha: string | null;
  /** Es un informe del banco con su calendario de eventos (decisión 80), no los datos de un cliente. */
  calendario?: { citas: number; publicado: string; pagina: number; enUso: boolean; conservadas: number };
}

export interface Novedad {
  alias: string;
  nombre: string;
  fichero: string;
  /** El cliente no estaba: la entidad lo ha añadido. Si no, son datos al día de uno que ya estaba. */
  nuevo: boolean;
  /** Si ya estaba: los movimientos que trae este fichero y no estaban antes. */
  movimientos: Movimiento[];
  /** Propuestas que este extracto confirma (ya trae sus operaciones). */
  confirmados: string[];
  /** Las carteras que trae el fichero (sus movimientos nuevos son de estas). */
  carteras: string[];
}

/** Lo que se sabe de la carpeta: cada fichero visto y cómo entró. Se guarda para enseñarlo y para no releer lo ya leído. */
export interface EstadoCarpeta {
  ficheros: EstadoFichero[];
  errorFichas: string | null;
  ultimaSincronizacion: string | null;
}

export interface OpcionesFuentes {
  formatos?: AlmacenFormatos;
  proponer?: ProponerMapeo;
}

export class CarpetaEntidad {
  private readonly estados = new Map<string, EstadoFichero>();
  private fichas: FichaEntidad[] = [];
  private huellaFichas = '';
  errorFichas: string | null = null;
  ultimaSincronizacion: string | null = null;

  constructor(readonly dir: string, private readonly op: OpcionesFuentes = {}) {}

  ficheros(): EstadoFichero[] {
    return [...this.estados.values()].sort((a, b) => a.fichero.localeCompare(b.fichero));
  }

  /** Lo que se sabe de la carpeta, para guardarlo (la web lo enseña sin leerla; el trabajador sigue donde lo dejó). */
  foto(): EstadoCarpeta {
    return JSON.parse(JSON.stringify({ ficheros: this.ficheros(), errorFichas: this.errorFichas, ultimaSincronizacion: this.ultimaSincronizacion })) as EstadoCarpeta;
  }

  /** Sigue donde lo dejó otro proceso: lo ya leído (con la misma huella y la misma ficha) no se vuelve a leer. */
  restaurar(f: EstadoCarpeta): void {
    for (const e of f.ficheros) if (!this.estados.has(e.fichero)) this.estados.set(e.fichero, e);
    this.ultimaSincronizacion ??= f.ultimaSincronizacion;
  }

  /** Lee lo nuevo o cambiado de la carpeta. Devuelve los clientes que han entrado o se han puesto al día. */
  async sincronizar(datos: PuertaIngesta): Promise<Novedad[]> {
    this.ultimaSincronizacion = new Date().toISOString();
    const nombres = await readdir(this.dir).catch(() => [] as string[]);
    await this.leerFichas(nombres.includes(FICHAS));
    const novedades: Novedad[] = [];
    const presentes = new Set<string>();
    for (const nombre of nombres.sort()) {
      if (nombre.startsWith('.') || nombre === FICHAS || !EXTENSIONES.has(extname(nombre).toLowerCase())) continue;
      const ruta = join(this.dir, nombre);
      if (!(await stat(ruta)).isFile()) continue;
      presentes.add(nombre);
      const contenido = new Uint8Array(await readFile(ruta));
      const huella = sha256(contenido);
      const ficha = this.fichas.find((f) => f.fichero === nombre);
      const textoFicha = ficha ? JSON.stringify(ficha) : null;
      const previo = this.estados.get(nombre);
      // Un fichero ya leído solo se vuelve a leer si cambia él o su ficha.
      if (previo && previo.huella === huella && previo.ficha === textoFicha) continue;
      // Un PDF con el calendario de eventos del banco no es de ningún cliente: pone al día «Lo que viene» (decisión 80).
      if (extname(nombre).toLowerCase() === '.pdf' && !ficha) {
        const leido = await leerCalendarioPdf(contenido, { fichero: nombre });
        if (leido.calendario) {
          // Lo repasado a mano del calendario en uso se conserva donde el banco no ha cambiado ni una palabra.
          const antes = await datos.calendario();
          const original = antes && antes.fichero !== nombre && !antes.leido ? await datos.documento(antes.fichero) : null;
          const antesLeido = original ? (await leerCalendarioPdf(original.bytes, { fichero: antes!.fichero })).calendario : null;
          const { calendario: c, conservadas } = conservarRevisado(leido.calendario, antes, antesLeido);
          const enUso = await datos.ponerInformeBanco(nombre, contenido, c);
          this.estados.set(nombre, {
            fichero: nombre, huella, leido: new Date().toISOString(), ficha: null, estado: 'cargado', motivo: null,
            calendario: { citas: c.eventos.length, publicado: c.publicado, pagina: c.pagina, enUso, conservadas },
            informe: {
              ok: true, fichero: nombre, alias: null, nombre: 'Informe del banco', contenido: null, via: null, formato: null, filas: 0, carteras: [], falta: [], reemplaza: false, errores: [],
              avisos: [...leido.avisos, ...(enUso ? [] : ['Hay un calendario más reciente en uso: este se guarda para buscar en él, pero «Lo que viene» no cambia.'])],
            },
          });
          continue;
        }
      }
      const informe = await importarCliente(datos, contenido, nombre, {
        ...(ficha?.alias ? { alias: ficha.alias } : {}),
        ...(ficha?.nombre ? { nombre: ficha.nombre } : {}),
        ...(ficha?.perfil ? { perfil: ficha.perfil } : {}),
        ...(ficha?.servicio ? { servicio: ficha.servicio } : {}),
        ...this.op,
      });
      const estado: EstadoFichero = {
        fichero: nombre, huella, leido: new Date().toISOString(), informe, ficha: textoFicha,
        estado: informe.ok ? 'cargado' : informe.falta.length && !informe.errores.length ? 'pendiente' : 'error',
        motivo: informe.ok ? null : informe.falta.length && !informe.errores.length
          ? `Falta ${informe.falta.map((f) => (f === 'perfil' ? 'el perfil de riesgo' : 'el nombre')).join(' y ')} en la ficha del cliente (${FICHAS}).`
          : informe.errores[0] ?? 'No se ha podido leer.',
      };
      this.estados.set(nombre, estado);
      if (informe.ok && informe.alias) {
        const ahora: Movimiento[] = [];
        for (const k of informe.carteras) ahora.push(...((await datos.movimientos(k.id))?.movimientos ?? []));
        const movimientos = informe.reemplaza ? movimientosNuevos(informe.previos ?? [], ahora) : [];
        const confirmados = await confirmarConExtracto(datos, informe.alias, nombre, movimientos);
        novedades.push({ alias: informe.alias, nombre: informe.nombre ?? informe.alias, fichero: nombre, nuevo: !informe.reemplaza, movimientos, confirmados, carteras: informe.carteras.map((k) => k.id) });
      }
    }
    // Un fichero que la entidad ha retirado deja de listarse; el cliente sigue con lo último que se cargó.
    for (const f of this.estados.keys()) if (!presentes.has(f)) this.estados.delete(f);
    return novedades;
  }

  private async leerFichas(hay: boolean): Promise<void> {
    const texto = hay ? await readFile(join(this.dir, FICHAS), 'utf8') : '';
    const huella = sha256(new TextEncoder().encode(texto));
    if (huella === this.huellaFichas) return;
    this.huellaFichas = huella;
    if (!hay) {
      this.fichas = [];
      this.errorFichas = null;
      return;
    }
    try {
      const r = FichasSchema.safeParse(JSON.parse(texto));
      this.fichas = r.success ? r.data.clientes : [];
      this.errorFichas = r.success ? null : `${FICHAS}: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`;
    } catch (e) {
      this.fichas = [];
      this.errorFichas = `${FICHAS} no es un JSON válido: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
}
