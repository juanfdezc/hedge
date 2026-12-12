import { D, type Estado, procesarMovimientos, r2, resumenFiscal, TIPO_RETENCION, valorar, VERSION_MOTOR } from '../motor';
import { aliasDe, type Incidencia, type Perfil, perfilDe, servicioDe, sha256 } from './comun';
import type { Extracto, FilaBruta } from './excel';
import { esSintetico } from './identificar';
import type { PaginaPdf } from './pdf';
import { type Catalogo, clasificarProducto, type FichaProducto } from './productos';

export type Servicio = 'asesorada' | 'no_asesorada' | 'discrecional';
export type CategoriaPdf = 'informe_cliente' | 'estrategia';

export interface OpcionesExtracto {
  nombreFichero: string;
  origen?: string;
  rutaStorage?: string | null;
  alias?: string;
  nombre?: string;
  entidad?: string;
  perfil?: string;
  gestor?: string;
  cartera?: string;
  servicio?: Servicio;
}

/** Lo que recibe public.faro_importar_extracto. */
export interface PayloadExtracto {
  fichero: { nombre: string; tipo: 'xlsx' | 'csv'; sha256: string; bytes: number; origen: string; ruta_storage: string | null };
  cliente: { alias: string; nombre: string; entidad: string; perfil_riesgo: Perfil; gestor: string | null };
  cartera: { nombre: string; servicio: Servicio; servicio_supuesto: boolean };
  productos: (FichaProducto & { isin: string })[];
  filas: FilaBruta[];
  movimientos: Extracto['movimientos'];
  version_motor: string;
  instantaneas: { tipo: 'valoracion' | 'lotes' | 'fiscal'; datos: unknown }[];
}

export interface ResumenExtracto {
  cliente: string;
  alias: string;
  perfil: string;
  cartera: string;
  servicio: string;
  movimientos: number;
  desde: string;
  hasta: string;
  aportadoNeto: string;
  efectivo: string;
  invertido: string;
  total: string;
  ganancia: string;
  posiciones: number;
  productosNuevos: string[];
}

export interface Preparado<P, R> {
  payload: P | null;
  resumen: R | null;
  errores: Incidencia[];
  avisos: Incidencia[];
}

/** Decimal y Map a JSON plano (los Decimal se guardan como texto para no perder precisión). */
const plano = (v: unknown): unknown =>
  JSON.parse(JSON.stringify(v, (_k, x) => (x instanceof Map ? Object.fromEntries(x) : x)));

const primerNombre = (nombre: string) => nombre.replace(/\(.*?\)/g, '').trim().split(/\s+/)[0] ?? nombre;

/**
 * Convierte un Excel ya leído en la carga para Supabase: resuelve el cliente y los productos,
 * pasa los movimientos por el motor y prepara las instantáneas de gold. No escribe nada.
 */
export function prepararExtracto(contenido: Uint8Array, ex: Extracto, catalogo: Catalogo, op: OpcionesExtracto): Preparado<PayloadExtracto, ResumenExtracto> {
  const errores = [...ex.errores];
  const avisos = [...ex.avisos];
  const nada = { payload: null, resumen: null, errores, avisos };
  if (ex.movimientos.length === 0) {
    if (errores.length === 0) errores.push({ mensaje: 'El fichero no tiene movimientos.' });
    return nada;
  }

  // Cliente y cartera: lo que diga la línea de comandos manda sobre la hoja Cuenta.
  const nombre = op.nombre ?? ex.cuenta.titular;
  if (!nombre) errores.push({ mensaje: 'No sé de quién es la cartera: falta el titular en la hoja Cuenta (usa --nombre).' });
  const perfil = perfilDe(op.perfil ?? ex.cuenta.perfil);
  if (!perfil) errores.push({ mensaje: `Falta el perfil de riesgo o no lo reconozco ("${op.perfil ?? ex.cuenta.perfil ?? ''}"): usa --perfil conservador|moderado|equilibrado|dinamico|agresivo.` });
  const entidad = op.entidad ?? ex.cuenta.entidad ?? 'Sin entidad';
  if (!op.entidad && !ex.cuenta.entidad) avisos.push({ mensaje: 'El fichero no dice la entidad: se guarda como "Sin entidad".' });
  const servicioDado = op.servicio ?? servicioDe(ex.cuenta.servicio);
  if (ex.cuenta.servicio && !servicioDe(ex.cuenta.servicio)) avisos.push({ mensaje: `No reconozco el servicio "${ex.cuenta.servicio}".` });
  const servicio = servicioDado ?? 'asesorada';
  if (!servicioDado) avisos.push({ mensaje: 'El fichero no dice el tipo de servicio: se supone asesorada y queda marcado para que el gestor lo confirme.' });

  // Productos: el catálogo manda; lo que no esté se deduce del nombre y queda marcado.
  const fichas: Record<string, FichaProducto> = {};
  const nuevos: (FichaProducto & { isin: string })[] = [];
  for (const m of ex.movimientos) {
    if (!m.isin || fichas[m.isin]) continue;
    const conocida = catalogo[m.isin];
    if (conocida) {
      fichas[m.isin] = conocida;
      if (conocida.clasificacion_supuesta) avisos.push({ mensaje: `${m.isin} sigue con la ficha sin confirmar.` });
      continue;
    }
    const conComision = ex.movimientos.some((x) => x.isin === m.isin && D(x.comision).gt(0));
    const ficha = clasificarProducto(m.producto, conComision);
    fichas[m.isin] = ficha;
    nuevos.push({ isin: m.isin, ...ficha });
    avisos.push({
      mensaje: `${esSintetico(m.isin) ? `${ficha.nombre} (sin ISIN, identificador de Hedge ${m.isin})` : `${m.isin} (${ficha.nombre})`} no está en el catálogo: se trata como ${ficha.tipo === 'fondo' ? 'fondo no cotizado' : `${ficha.tipo.toUpperCase()} cotizado`} de ${ficha.clase.replace('_', ' ')}. Es un supuesto: confírmalo, porque decide el plazo de la regla de recompra (2 meses o 1 año).`,
    });
  }
  for (const m of ex.movimientos) {
    if (m.tipo === 'Traspaso salida' && m.isin && fichas[m.isin]?.tipo !== 'fondo') {
      errores.push({ fila: m.fila, mensaje: `${m.isin} cotiza (${fichas[m.isin]?.tipo.toUpperCase()}): solo los fondos se traspasan sin tributar (LIRPF art. 94.1.a).` });
    }
  }
  if (errores.length > 0 || !nombre || !perfil) return nada;

  let st: Estado;
  try {
    st = procesarMovimientos(ex.movimientos, fichas);
  } catch (e) {
    errores.push({ mensaje: `El motor no puede procesar los movimientos: ${(e as Error).message}` });
    return nada;
  }

  // Retención: 19 % de la ganancia al reembolsar fondos; los ETF y ETC no tienen.
  for (const v of st.ventas) {
    const ficha = fichas[v.isin]!;
    const esperada = ficha.tipo === 'fondo' && v.resultado.gt(0) ? r2(v.resultado.mul(TIPO_RETENCION)) : D(0);
    if (!r2(v.retencion).eq(esperada)) {
      avisos.push({ fila: v.fila, mensaje: `retención de ${r2(v.retencion).toFixed(2)} €; con la ganancia FIFO de ${r2(v.resultado).toFixed(2)} € serían ${esperada.toFixed(2)} €` });
    }
  }

  const valoracion = valorar(st, fichas);
  const anios = [...new Set(st.ventas.map((v) => Number(v.fecha.slice(0, 4))))].sort();
  const fechas = ex.movimientos.map((m) => m.fecha).sort();
  const cartera = op.cartera ?? `Cartera de ${primerNombre(nombre)}`;
  const alias = op.alias ?? aliasDe(nombre);

  const payload: PayloadExtracto = {
    fichero: { nombre: op.nombreFichero, tipo: ex.formato?.tabla ?? 'xlsx', sha256: sha256(contenido), bytes: contenido.byteLength, origen: op.origen ?? 'importador', ruta_storage: op.rutaStorage ?? null },
    cliente: { alias, nombre, entidad, perfil_riesgo: perfil, gestor: op.gestor ?? null },
    cartera: { nombre: cartera, servicio, servicio_supuesto: !servicioDado },
    productos: nuevos,
    filas: ex.filas,
    movimientos: ex.movimientos,
    version_motor: VERSION_MOTOR,
    instantaneas: [
      { tipo: 'valoracion', datos: plano({ ...valoracion, nota: 'Precio de la última operación de cada producto: el extracto no trae cotizaciones actuales.' }) },
      { tipo: 'lotes', datos: plano({ lotes: st.lotes, traspasos: st.traspasos }) },
      { tipo: 'fiscal', datos: plano({ ejercicios: anios.map((a) => resumenFiscal(st, a)), ventas: st.ventas }) },
    ],
  };
  const resumen: ResumenExtracto = {
    cliente: nombre, alias, perfil, cartera, servicio: servicio + (servicioDado ? '' : ' (supuesto)'),
    movimientos: ex.movimientos.length, desde: fechas[0]!, hasta: fechas.at(-1)!,
    aportadoNeto: r2(valoracion.aportadoNeto).toFixed(2), efectivo: r2(valoracion.efectivo).toFixed(2),
    invertido: r2(valoracion.invertido).toFixed(2), total: r2(valoracion.total).toFixed(2), ganancia: r2(valoracion.ganancia).toFixed(2),
    posiciones: valoracion.posiciones.length, productosNuevos: nuevos.map((p) => p.isin),
  };
  return { payload, resumen, errores, avisos };
}

/** Lo que recibe public.faro_importar_pdf. */
export interface PayloadPdf {
  fichero: { nombre: string; categoria: CategoriaPdf; sha256: string; bytes: number; origen: string; ruta_storage: string | null };
  paginas: PaginaPdf[];
}

export function prepararPdf(contenido: Uint8Array, paginas: PaginaPdf[], op: { nombreFichero: string; categoria: CategoriaPdf; origen?: string; rutaStorage?: string | null }): PayloadPdf {
  return {
    fichero: { nombre: op.nombreFichero, categoria: op.categoria, sha256: sha256(contenido), bytes: contenido.byteLength, origen: op.origen ?? 'importador', ruta_storage: op.rutaStorage ?? null },
    // Postgres no admite el carácter nulo en text.
    paginas: paginas.map((p) => ({ pagina: p.pagina, texto: p.texto.replace(/\u0000/g, '') })),
  };
}
