import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import type { Cajon } from '../almacen';
import { TIPOS_MOVIMIENTO, type TipoMovimiento } from '../motor';
import { type Extracto, type FormatoForzado, leerExtracto, type OpcionesLectura } from './excel';
import { type Campo, COLUMNAS, huellaDeFila, type OrdenFecha } from './formato';
import { leerTabla, type Tabla } from './tabla';

/**
 * Cuando el diccionario no entiende un fichero (otro idioma, columnas con nombres raros, conceptos propios del banco),
 * un modelo propone cómo leerlo. La propuesta no se cree: el código vuelve a leer el fichero con ella y solo la acepta
 * si todas las filas se leen sin errores y cuadran (importes, participaciones, traspasos y saldo, si lo hay).
 * Aceptada, se guarda por la huella de la cabecera: la próxima vez ese banco se lee sin modelo, de forma determinista.
 * El modelo no ve ni escribe cifras de la cartera: solo dice qué columna es cada cosa.
 */

export interface FormatoGuardado extends FormatoForzado {
  huella: string;
  origen: 'modelo' | 'gestor';
  modelo?: string;
  /** Lo que explicó el modelo al proponerlo, para que el gestor lo revise. */
  explicacion?: string;
  creado: string;
}

export interface AlmacenFormatos {
  buscar(huella: string): Promise<FormatoGuardado | null>;
  guardar(f: FormatoGuardado): Promise<void>;
}

/** Formatos en `datos/formatos/` (uno por fichero JSON). En producción, la misma interfaz sobre ref.formatos. */
export class FormatosLocales implements AlmacenFormatos {
  constructor(private readonly dir: string) {}
  private ruta(huella: string) {
    return join(this.dir, `${createHash('sha256').update(huella).digest('hex').slice(0, 16)}.json`);
  }
  async buscar(huella: string) {
    const r = this.ruta(huella);
    return existsSync(r) ? (JSON.parse(readFileSync(r, 'utf8')) as FormatoGuardado) : null;
  }
  async guardar(f: FormatoGuardado) {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.ruta(f.huella), `${JSON.stringify(f, null, 2)}\n`);
  }
}

/** Sobre un cajón (src/almacen), con la huella de la cabecera como clave: en Postgres, `ref.formatos`. */
export class FormatosEnCajon implements AlmacenFormatos {
  constructor(private readonly cajon: Cajon<FormatoGuardado>) {}
  buscar(huella: string) {
    return this.cajon.leer(claveFormato(huella));
  }
  async guardar(f: FormatoGuardado) {
    await this.cajon.cambiar(claveFormato(f.huella), () => f);
  }
}
/** Una cabecera puede ser muy larga: la clave es su resumen, como el nombre del fichero en `FormatosLocales`. */
const claveFormato = (huella: string) => createHash('sha256').update(huella).digest('hex').slice(0, 32);

export class FormatosEnMemoria implements AlmacenFormatos {
  readonly formatos = new Map<string, FormatoGuardado>();
  async buscar(huella: string) {
    return this.formatos.get(huella) ?? null;
  }
  async guardar(f: FormatoGuardado) {
    this.formatos.set(f.huella, f);
  }
}

// ── Lo que se le pide al modelo ────────────────────────────────────────

const CAMPOS = Object.keys(COLUMNAS) as Campo[];
const DESCRIPCION: Record<Campo, string> = {
  fecha: 'fecha de la operación', tipo: 'tipo u operación (compra, venta, dividendo…)', isin: 'código ISIN', ticker: 'ticker o símbolo',
  producto: 'nombre del producto', participaciones: 'número de participaciones o títulos', precio: 'precio por participación',
  divisa: 'divisa', importe: 'importe de la operación (una columna, con o sin signo)', cargo: 'columna de cargos (sale dinero)',
  abono: 'columna de abonos (entra dinero)', importe_eur: 'contravalor en euros', tipo_cambio: 'tipo de cambio',
  comision: 'comisión o gastos', retencion: 'retención fiscal', saldo: 'saldo de efectivo tras la operación',
  valor: 'valor de mercado de la posición (solo extractos de posiciones)', coste: 'coste total de adquisición de la posición',
  coste_unitario: 'coste o precio medio por participación',
};

export const PropuestaMapeo = z.object({
  hoja: z.string().describe('Nombre exacto de la hoja con la tabla (en un CSV, "CSV")'),
  filaCabecera: z.number().int().describe('Número de la fila con los nombres de las columnas'),
  columnas: z.object(Object.fromEntries(CAMPOS.map((c) => [c, z.string().nullable().describe(DESCRIPCION[c])])) as Record<Campo, z.ZodNullable<z.ZodString>>)
    .describe('Para cada campo, el nombre de la columna copiado tal cual de la fila de cabecera, o null si no hay'),
  tipos: z.array(z.object({
    texto: z.string().describe('Texto tal cual de la columna de tipo'),
    tipo: z.enum(['Ignorar', ...TIPOS_MOVIMIENTO] as unknown as [string, ...string[]]),
  })).describe('Cada texto distinto de la columna de tipo, con su tipo de Hedge. "Ignorar" para filas que no mueven dinero ni valores'),
  fechas: z.enum(['dmy', 'mdy']).nullable().describe('Orden de las fechas escritas como texto, si se puede saber'),
  explicacion: z.string().describe('Una o dos frases para el gestor: qué banco o formato parece y qué dudas hay'),
});
export type PropuestaMapeo = z.infer<typeof PropuestaMapeo>;

/** Quien propone el mapeo: Claude en producción, un guion en los tests. */
export type ProponerMapeo = (muestra: string, correccion?: string) => Promise<{ propuesta: PropuestaMapeo; modelo: string }>;

const INSTRUCCIONES = `Eres el importador de Hedge, un agente de banca privada en España. Te paso el principio de un extracto de un banco.
Di qué columna corresponde a cada campo de Hedge y qué tipo de Hedge es cada concepto del banco. No calcules nada.
Tipos de Hedge: Ingreso y Retirada (efectivo que entra o sale de la cuenta), Compra, Venta, Traspaso salida y Traspaso entrada
(fondos entre gestoras, sin tributar), Dividendo, Cupón, Interés, Comisión (cobrada aparte), Desdoblamiento (participaciones
nuevas sin pagar) y Posición inicial (no la uses en movimientos). "Ignorar" solo para filas que no mueven dinero ni valores.
Copia los nombres de columna exactamente como aparecen. Si un dato no está, usa null.`;

/** Lo que ve el modelo: las primeras filas de cada hoja y los valores distintos de cada columna de texto. */
export function muestraDe(tabla: Tabla, filas = 30): string {
  const corto = (v: unknown) => String(v instanceof Date ? v.toISOString().slice(0, 10) : v).slice(0, 60);
  return tabla.hojas.map((h) => {
    const lineas = [...h.filas].slice(0, filas).map(([f, c]) => `fila ${f}: ${[...c.values()].map((x) => corto(x.valor)).join(' | ')}`);
    const distintos = new Map<number, Set<string>>();
    for (const [, c] of [...h.filas].slice(0, 2000)) {
      for (const [col, x] of c) if (typeof x.valor === 'string') (distintos.get(col) ?? distintos.set(col, new Set()).get(col)!).add(corto(x.valor));
    }
    const textos = [...distintos].filter(([, v]) => v.size > 1 && v.size <= 40).map(([col, v]) => `columna ${col}: ${[...v].join(' · ')}`);
    return `### Hoja «${h.nombre}» (${h.filas.size} filas)\n${lineas.join('\n')}\n\nValores distintos de las columnas de texto:\n${textos.join('\n')}`;
  }).join('\n\n');
}

/** Claude por la API. Necesita ANTHROPIC_API_KEY o `ant auth login`; cada formato nuevo cuesta una llamada (o dos si hay que corregir). */
export function proponerConClaude(cliente = new Anthropic(), modelo = process.env.FARO_MODELO_MAPEO ?? 'claude-opus-5-5'): ProponerMapeo {
  return async (muestra, correccion) => {
    const r = await cliente.beta.messages.parse({
      model: modelo,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(PropuestaMapeo) },
      system: INSTRUCCIONES,
      messages: [{ role: 'user', content: correccion ? `${muestra}\n\nTu propuesta anterior no cuadró al leer el fichero:\n${correccion}\nCorrígela.` : muestra }],
    });
    if (r.stop_reason === 'refusal' || !r.parsed_output) throw new Error('El modelo no ha devuelto una propuesta de mapeo válida.');
    return { propuesta: r.parsed_output, modelo: r.model };
  };
}

// ── Leer con ayuda ─────────────────────────────────────────────────────

export interface Lectura {
  extracto: Extracto;
  /** Cómo se ha entendido el fichero. */
  via: 'diccionario' | 'formato guardado' | 'modelo';
  formato?: FormatoGuardado;
}

const aForzado = (p: PropuestaMapeo): FormatoForzado => ({
  hoja: p.hoja, filaCabecera: p.filaCabecera,
  columnas: Object.fromEntries(Object.entries(p.columnas).filter(([, v]) => v)) as Partial<Record<Campo, string>>,
  tipos: Object.fromEntries(p.tipos.map((t) => [t.texto, t.tipo as TipoMovimiento | 'Ignorar'])),
  ...(p.fechas ? { fechas: p.fechas as OrdenFecha } : {}),
});

/**
 * Lee un extracto en este orden: formato guardado (si la cabecera ya se conoce) → diccionario → modelo.
 * Lo que propone el modelo se valida leyendo el fichero entero con el motor y, si cuadra, se guarda.
 */
export async function leerConAyuda(
  contenido: Uint8Array,
  op: OpcionesLectura & { formatos?: AlmacenFormatos; proponer?: ProponerMapeo } = {},
): Promise<Lectura> {
  const { formatos, proponer, ...lectura } = op;
  let tabla: Tabla | null = null;
  try {
    tabla = await leerTabla(contenido);
  } catch {
    // leerExtracto dará el error claro.
  }
  if (tabla && formatos) {
    for (const h of tabla.hojas) {
      for (const [f, celdas] of [...h.filas].slice(0, 40)) {
        const guardado = await formatos.buscar(huellaDeFila(celdas));
        if (!guardado) continue;
        const ex = await leerExtracto(contenido, { ...lectura, forzado: { ...guardado, hoja: h.nombre, filaCabecera: f } });
        if (!ex.errores.length) return { extracto: ex, via: 'formato guardado', formato: guardado };
      }
    }
  }
  const ex = await leerExtracto(contenido, lectura);
  if (!ex.errores.length || !tabla) return { extracto: ex, via: 'diccionario' };
  // Errores que un mapeo distinto puede arreglar: no encontrar la tabla o no entender los conceptos.
  const arreglable = ex.errores.some((e) => /No encuentro una tabla|tipo de movimiento desconocido|no se puede deducir el tipo|falta el ISIN y el nombre/.test(e.mensaje));
  if (!arreglable) return { extracto: ex, via: 'diccionario' };
  if (!proponer) {
    ex.avisos.push({ mensaje: 'Formato no reconocido. Con un modelo configurado (ANTHROPIC_API_KEY), Hedge propondría cómo leerlo y lo comprobaría.' });
    return { extracto: ex, via: 'diccionario' };
  }

  const muestra = muestraDe(tabla);
  let correccion: string | undefined;
  let ultimo: Extracto = ex;
  for (let intento = 0; intento < 2; intento++) {
    let propuesta: PropuestaMapeo;
    let modelo: string;
    try {
      ({ propuesta, modelo } = await proponer(muestra, correccion));
    } catch (e) {
      ultimo.avisos.push({ mensaje: `No se pudo consultar al modelo para leer el formato: ${(e as Error).message}` });
      return { extracto: ultimo, via: 'diccionario' };
    }
    const forzado = aForzado(propuesta);
    const intentoEx = await leerExtracto(contenido, { ...lectura, forzado });
    const huella = tabla.hojas.find((h) => h.nombre === forzado.hoja)?.filas.get(forzado.filaCabecera);
    if (!intentoEx.errores.length && intentoEx.movimientos.length && huella) {
      const formato: FormatoGuardado = {
        ...forzado, huella: huellaDeFila(huella), origen: 'modelo', modelo, explicacion: propuesta.explicacion, creado: new Date().toISOString(),
      };
      await formatos?.guardar(formato);
      intentoEx.avisos.unshift({
        mensaje: `Formato nuevo: un modelo (${modelo}) propuso cómo leer las columnas y el código lo ha comprobado con las ${intentoEx.movimientos.length} filas. ${formatos ? 'Queda guardado: la próxima vez se lee sin modelo.' : ''} Conviene que el gestor revise el mapeo. ${propuesta.explicacion}`.replace(/\s+/g, ' ').trim(),
      });
      return { extracto: intentoEx, via: 'modelo', formato };
    }
    ultimo = intentoEx;
    correccion = intentoEx.errores.slice(0, 15).map((e) => `${e.fila ? `fila ${e.fila}: ` : ''}${e.mensaje}`).join('\n') || 'No salió ningún movimiento.';
  }
  ultimo.avisos.push({ mensaje: 'Un modelo intentó leer este formato, pero su propuesta no cuadró con el fichero: no se importa nada hasta revisarlo.' });
  return { extracto: ultimo, via: 'diccionario' };
}
