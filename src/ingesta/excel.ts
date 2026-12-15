import Decimal from 'decimal.js';
import type { Movimiento, TipoMovimiento } from '../motor';
import { CERO, CON_UNIDADES, D, emparejarTraspasos, r2, RENDIMIENTOS, TIPO_RETENCION } from '../motor';
import { type Incidencia, isinValido, normalizar } from './comun';
import { identificar } from './identificar';
import {
  buscarMapeo, type Campo, mapeoDeFila, normalizarCabecera, type Decimales, detectarDecimales, detectarOrdenFecha, isinEnTexto, leerFecha, leerNumero, type Mapeo,
  type OrdenFecha, textoDe, tipoDe,
} from './formato';
import { type Celda, ErrorLectura, type Hoja, leerTabla, type FormatoTabla, type Valor } from './tabla';

/** Una fila del fichero tal cual: columna -> valor (fechas en ISO; una fórmula sin valor guardado, como "=..."). */
export interface FilaBruta {
  hoja: string;
  fila: number;
  datos: Record<string, string | number | boolean | null>;
}

export interface DatosCuenta {
  titular?: string;
  entidad?: string;
  perfil?: string;
  servicio?: string;
  apertura?: string;
}

/** Cómo se ha entendido el fichero: va al informe de importación y permite reconocer el formato la próxima vez. */
export interface FormatoLeido {
  tabla: FormatoTabla;
  hoja: string;
  filaCabecera: number;
  /** campo → nombre de la columna en el fichero. */
  columnas: Partial<Record<Campo, string>>;
  sinReconocer: string[];
  huella: string;
  fechas: OrdenFecha;
  decimales: Decimales;
  /** Movimientos con su historia, o una foto de las posiciones a una fecha. */
  contenido: 'movimientos' | 'posiciones';
  /** Los importes vienen con signo (o en columnas de cargo y abono). */
  conSigno: boolean;
  notas: string[];
}

export interface Extracto {
  hojaMovimientos: string;
  filas: FilaBruta[];
  cuenta: DatosCuenta;
  movimientos: Movimiento[];
  formato: FormatoLeido | null;
  errores: Incidencia[];
  avisos: Incidencia[];
}

/** Una diferencia de hasta un céntimo se trata como redondeo y solo genera aviso. */
const TOLERANCIA = D('0.01');
/** Movimientos de efectivo: nunca llevan ISIN. */
const SIN_ISIN = new Set<TipoMovimiento>(['Ingreso', 'Retirada']);
/** Pueden ser de la cuenta (intereses del efectivo, custodia) o de un producto concreto. */
const ISIN_OPCIONAL = new Set<TipoMovimiento>(['Interés', 'Comisión']);
/** Signo que tiene que traer el importe si el fichero usa signos. Los traspasos se quedan fuera: cada banco los firma a su manera. */
const ENTRA = new Set<TipoMovimiento>(['Venta', 'Ingreso', 'Dividendo', 'Cupón', 'Interés']);
const SALE = new Set<TipoMovimiento>(['Compra', 'Retirada', 'Comisión']);
const articulo = (t: TipoMovimiento) => (['Venta', 'Compra', 'Retirada', 'Comisión'].includes(t) ? 'una' : 'un');
const EUROS = new Set(['eur', 'euro', 'euros', '€', '']);

const isoDe = (d: Date) => (Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10));
const texto = (v: Valor) => (v === null ? '' : v instanceof Date ? isoDe(v) : String(v).trim());
const bruto = (c: Celda): string | number | boolean | null =>
  c.sinResultado ? `=${c.formula ?? ''}` : c.valor instanceof Date ? isoDe(c.valor) : c.valor;

/** Hojas de datos de la cuenta (o filas sueltas encima de la cabecera): "Titular | Lucía M.", "Perfil | Moderado"… */
function leerCuenta(hoja: Hoja, filas: FilaBruta[], hasta = Infinity): DatosCuenta {
  const cuenta: DatosCuenta = {};
  for (const [f, celdas] of hoja.filas) {
    if (f >= hasta) break;
    const [a, b] = [...celdas.entries()].sort((x, y) => x[0] - y[0]).map(([, c]) => c);
    if (!a) continue;
    filas.push({ hoja: hoja.nombre, fila: f, datos: { campo: bruto(a), valor: b ? bruto(b) : null } });
    if (!b) continue;
    const k = normalizar(texto(a.valor));
    const v = texto(b.valor);
    if (/titular|^cliente|account holder|holder/.test(k)) cuenta.titular ??= v;
    else if (/entidad|banco|bank|broker/.test(k)) cuenta.entidad ??= v;
    else if (/perfil|risk profile/.test(k)) cuenta.perfil ??= v;
    else if (/servicio|service/.test(k)) cuenta.servicio ??= v;
    else if (/apertura|opening/.test(k)) cuenta.apertura ??= leerFecha(b.valor) ?? v;
  }
  return cuenta;
}

const tieneImporte = (m: Mapeo) => ['importe', 'cargo', 'abono', 'importe_eur'].some((c) => m.columnas[c as Campo] !== undefined);
const valido = (m: Mapeo) => m.columnas.fecha !== undefined && tieneImporte(m) && (m.columnas.producto !== undefined || m.columnas.isin !== undefined);
/** Una foto de la cartera: producto, participaciones y valor (o precio), sin tipo de movimiento. */
const esPosiciones = (m: Mapeo) =>
  m.columnas.tipo === undefined && m.columnas.participaciones !== undefined && (m.columnas.producto !== undefined || m.columnas.isin !== undefined)
  && (m.columnas.valor !== undefined || (m.columnas.precio !== undefined && !tieneImporte(m)));
const sirve = (m: Mapeo) => valido(m) || esPosiciones(m);

/** Lee un Excel de movimientos (nombre que se mantiene por compatibilidad). Acepta cualquier formato que entienda `leerExtracto`. */
export const leerExcel = (contenido: Uint8Array, op?: OpcionesLectura) => leerExtracto(contenido, op);

/**
 * Lee un extracto de movimientos de cualquier banco (Excel o CSV): guarda cada fila tal cual (bronze) y la convierte
 * en movimientos tipados (silver), comprobando importes, saldo de efectivo, participaciones y traspasos.
 * Todo con reglas: el mismo fichero da siempre el mismo resultado.
 */
export interface OpcionesLectura {
  /** Productos que Faro ya conoce (ISIN → nombre): sirven para identificar los que llegan sin ISIN. */
  catalogo?: Record<string, { nombre: string }>;
  /** Cómo leer el fichero cuando el diccionario no basta: un formato guardado o propuesto por un modelo (ver mapeo-asistido.ts). */
  forzado?: FormatoForzado;
}

export interface FormatoForzado {
  hoja: string;
  filaCabecera: number;
  /** campo → nombre de la columna tal cual en el fichero. */
  columnas: Partial<Record<Campo, string>>;
  /** Texto del tipo de movimiento (normalizado) → tipo de Faro, o "Ignorar" para filas informativas. */
  tipos?: Record<string, TipoMovimiento | 'Ignorar'>;
  fechas?: OrdenFecha;
}

export async function leerExtracto(contenido: Uint8Array, op: OpcionesLectura = {}): Promise<Extracto> {
  const { forzado } = op;
  const errores: Incidencia[] = [];
  const avisos: Incidencia[] = [];
  const filas: FilaBruta[] = [];
  const vacio = (): Extracto => ({ hojaMovimientos: '', filas, cuenta: {}, movimientos: [], formato: null, errores, avisos });

  let tabla;
  try {
    tabla = await leerTabla(contenido);
  } catch (e) {
    errores.push({ mensaje: e instanceof ErrorLectura ? e.message : `No se puede leer el fichero: ${(e as Error).message}` });
    return vacio();
  }

  // La hoja de movimientos: la que tiene la cabecera más reconocible con fecha, importe y producto.
  let hoja: Hoja | undefined;
  let mapeo: Mapeo | null = null;
  // Un formato dado (guardado o propuesto por un modelo) manda sobre el diccionario.
  const hojaForzada = forzado ? tabla.hojas.find((h) => h.nombre === forzado.hoja) ?? (tabla.hojas.length === 1 ? tabla.hojas[0] : undefined) : undefined;
  if (forzado && !hojaForzada) {
    errores.push({ mensaje: `El formato indica la hoja «${forzado.hoja}», que no está en el fichero.` });
    return vacio();
  }
  for (const h of hojaForzada ? [hojaForzada] : tabla.hojas) {
    const m = forzado ? mapeoDeFila(h, forzado.filaCabecera, forzado.columnas) : buscarMapeo(h);
    if (!m) continue;
    if (sirve(m) && (!mapeo || !sirve(mapeo) || Object.keys(m.columnas).length > Object.keys(mapeo.columnas).length)) {
      hoja = h;
      mapeo = m;
    } else if (!mapeo) mapeo = m;
  }
  if (!hoja || !mapeo || !sirve(mapeo)) {
    const vistas = mapeo ? [...mapeo.nombres.values()].join(', ') : '';
    errores.push({
      mensaje: `No encuentro una tabla de movimientos (fecha, importe y producto) ni de posiciones (producto, participaciones y valor).${vistas ? ` Columnas vistas: ${vistas}.` : ''}`,
    });
    return vacio();
  }

  let cuenta: DatosCuenta = leerCuenta(hoja, filas, mapeo.fila);
  for (const h of tabla.hojas) if (h !== hoja) cuenta = { ...leerCuenta(h, filas), ...cuenta };

  const H = hoja.nombre;
  const col = mapeo.columnas;
  const datosDe = (campo: Campo) => [...hoja.filas].filter(([f]) => f > mapeo!.fila).map(([, c]) => c.get(col[campo] ?? -1)?.valor ?? null);

  // Convenciones de todo el fichero, decididas mirando columnas enteras.
  const detectado = detectarOrdenFecha(datosDe('fecha'), mapeo.idioma);
  const orden = forzado?.fechas ?? detectado.orden;
  const seguro = forzado?.fechas !== undefined || detectado.seguro;
  const tiposForzados = new Map(Object.entries(forzado?.tipos ?? {}).map(([k, v]) => [normalizarCabecera(k), v]));
  if (!seguro) avisos.push({ hoja: H, mensaje: 'Las fechas pueden ser día/mes o mes/día y ninguna lo aclara: se leen como día/mes.' });
  const numericos: Campo[] = ['participaciones', 'precio', 'importe', 'cargo', 'abono', 'importe_eur', 'tipo_cambio', 'comision', 'retencion', 'saldo', 'valor', 'coste', 'coste_unitario'];
  const porDefecto: Decimales = detectarDecimales(numericos.flatMap(datosDe)) ?? (mapeo.idioma === 'en' ? '.' : ',');
  const decimales = new Map(numericos.map((c) => [c, detectarDecimales(datosDe(c)) ?? porDefecto]));
  const num = (c: Campo, v: Valor) => leerNumero(v, decimales.get(c) ?? porDefecto);
  const nombreCol = (c: number | undefined) => (c === undefined ? undefined : mapeo!.nombres.get(c));
  const formatoLeido = (conSigno: boolean): FormatoLeido => ({
    tabla: tabla.formato, hoja: H, filaCabecera: mapeo!.fila,
    columnas: Object.fromEntries(Object.entries(col).map(([k, c]) => [k, nombreCol(c)])) as Partial<Record<Campo, string>>,
    sinReconocer: mapeo!.sinReconocer, huella: mapeo!.huella, fechas: orden, decimales: porDefecto, conSigno, notas: tabla.notas,
    ...(esPosiciones(mapeo!) ? { contenido: 'posiciones' as const } : { contenido: 'movimientos' as const }),
  });

  if (esPosiciones(mapeo)) {
    // ── Extracto de posiciones: una foto a una fecha. Cada posición entra como "Posición inicial" con su coste. ──
    const fechas: string[] = [];
    for (const [f, celdas] of hoja.filas) {
      if (f >= mapeo.fila) break;
      for (const c of celdas.values()) {
        const t = texto(c.valor);
        const d = leerFecha(c.valor, orden) ?? leerFecha(/(\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2})/.exec(t)?.[1] ?? '', orden);
        if (d) fechas.push(d);
      }
    }
    for (const v of datosDe('fecha')) {
      const d = leerFecha(v, orden);
      if (d) fechas.push(d);
    }
    const fecha = fechas.sort().at(-1);
    if (!fecha) {
      errores.push({ hoja: H, mensaje: 'Es un extracto de posiciones pero no encuentro la fecha de valoración (encima de la tabla o en una columna Fecha).' });
      return { ...vacio(), hojaMovimientos: H, cuenta, formato: formatoLeido(false) };
    }
    const movs: Movimiento[] = [];
    const sinIsin: { indice: number; nombre: string; ticker: string | null; fila: number }[] = [];
    let sinCoste = 0;
    for (const [f, celdas] of hoja.filas) {
      if (f <= mapeo.fila) continue;
      const datos: FilaBruta['datos'] = {};
      for (const [c, nombre] of mapeo.nombres) datos[nombre] = celdas.has(c) ? bruto(celdas.get(c)!) : null;
      filas.push({ hoja: H, fila: f, datos });
      const celda = (campo: Campo): Celda => celdas.get(col[campo] ?? -1) ?? { valor: null, sinResultado: false };
      const producto = texto(celda('producto').valor);
      const isinTexto = texto(celda('isin').valor).toUpperCase().replace(/\s/g, '');
      const ticker = texto(celda('ticker').valor) || null;
      const unidades = num('participaciones', celda('participaciones').valor)?.abs() ?? null;
      let valor = num('importe_eur', celda('importe_eur').valor)?.abs() ?? num('valor', celda('valor').valor)?.abs() ?? null;
      let precio = num('precio', celda('precio').valor)?.abs() ?? null;
      const err = (mensaje: string) => errores.push({ hoja: H, fila: f, mensaje });
      if (/\b(total|suma|subtotal)\b/i.test(normalizar([producto, isinTexto].join(' '))) && !isinTexto) continue;
      // Efectivo: una línea sin producto identificable ni participaciones.
      if (!unidades && !isinTexto && /efectivo|liquidez|cash|saldo|cuenta/i.test(normalizar(producto))) {
        if (valor?.gt(0)) movs.push({ fila: f, fecha, tipo: 'Ingreso', isin: null, producto: `Efectivo según el extracto (${producto})`, participaciones: null, precio: null, importe: r2(valor).toFixed(2), comision: '0.00', retencion: '0.00' });
        continue;
      }
      if (!producto && !isinTexto && !ticker) continue;
      if (!unidades || unidades.isZero()) {
        avisos.push({ hoja: H, fila: f, mensaje: `«${producto || isinTexto}» sin participaciones: no se usa` });
        continue;
      }
      const divisa = normalizar(texto(celda('divisa').valor));
      if (!EUROS.has(divisa) && col.importe_eur === undefined) {
        err(`posición en ${divisa.toUpperCase()} sin su valor en euros`);
        continue;
      }
      if (!EUROS.has(divisa) && valor) precio = null;
      if (!precio && valor) precio = valor.div(unidades).toDecimalPlaces(6);
      if (!valor && precio) valor = r2(unidades.mul(precio));
      if (!precio || !valor) {
        err('falta el precio o el valor de la posición');
        continue;
      }
      const calculado = r2(unidades.mul(precio));
      if (calculado.sub(valor).abs().gt(Decimal.max(1, valor.mul('0.005')))) {
        avisos.push({ hoja: H, fila: f, mensaje: `participaciones × precio = ${calculado.toFixed(2)} no cuadra con el valor ${valor.toFixed(2)}: se usa el valor` });
        precio = valor.div(unidades).toDecimalPlaces(6);
      }
      const costeTotal = num('coste', celda('coste').valor)?.abs() ?? num('coste_unitario', celda('coste_unitario').valor)?.abs().mul(unidades) ?? null;
      if (!costeTotal) sinCoste++;
      let isin: string | null = null;
      const candidato = isinTexto || isinEnTexto(producto);
      if (candidato) {
        if (isinValido(candidato)) isin = candidato;
        else err(`ISIN no válido: ${candidato}`);
      } else sinIsin.push({ indice: movs.length, nombre: producto || ticker!, ticker, fila: f });
      movs.push({
        fila: f, fecha, tipo: 'Posición inicial', isin, producto: producto || ticker || candidato || '',
        participaciones: unidades.toString(), precio: precio.toString(), importe: r2(costeTotal ?? valor).toFixed(2), comision: '0.00', retencion: '0.00',
      });
    }
    identificarSinIsin(H, movs, sinIsin, op.catalogo ?? {}, new Map(), avisos);
    avisos.push({ hoja: H, mensaje: `Extracto de posiciones a ${fecha.split('-').reverse().join('/')}: sin movimientos, Hedge valora la cartera pero no puede calcular la TIR ni las ganancias ya realizadas.` });
    if (sinCoste) avisos.push({ hoja: H, mensaje: `${sinCoste} posiciones sin coste de adquisición: Hedge toma su valor actual como coste (supuesto), así que su plusvalía latente sale 0.` });
    else avisos.push({ hoja: H, mensaje: 'La fecha de compra de cada posición no se conoce: Hedge usa la del extracto (supuesto, afecta solo a la regla de recompra).' });
    return { hojaMovimientos: H, filas, cuenta, movimientos: movs, errores, avisos, formato: formatoLeido(false) };
  }
  const conSigno = col.cargo !== undefined || col.abono !== undefined || datosDe('importe').some((v) => num('importe', v)?.isNeg());
  const sinTipo = col.tipo === undefined;
  const importeEsNeto = /\b(neto|net)\b/.test(normalizar(mapeo.nombres.get(col.importe ?? -1) ?? ''));
  if (sinTipo) avisos.push({ hoja: H, mensaje: 'El fichero no dice el tipo de cada movimiento: se deduce del signo del importe y de si hay producto.' });

  const movimientos: Movimiento[] = [];
  const saldos = new Map<number, Decimal>();
  let sinResultado = 0;
  let netos = 0;
  let convertidos = 0;
  /** Movimientos de un producto sin ISIN: se identifican al final, cuando ya se conocen todas las filas. */
  const sinIsin: { indice: number; nombre: string; ticker: string | null; fila: number }[] = [];
  const tickers = new Map<string, string>();

  for (const [f, celdas] of hoja.filas) {
    if (f <= mapeo.fila) continue;
    const datos: FilaBruta['datos'] = {};
    for (const [c, nombre] of mapeo.nombres) datos[nombre] = celdas.has(c) ? bruto(celdas.get(c)!) : null;
    filas.push({ hoja: H, fila: f, datos });

    const celda = (campo: Campo): Celda => celdas.get(col[campo] ?? -1) ?? { valor: null, sinResultado: false };
    const err = (mensaje: string) => errores.push({ hoja: H, fila: f, mensaje });
    const aviso = (mensaje: string) => avisos.push({ hoja: H, fila: f, mensaje });

    const fechaTexto = texto(celda('fecha').valor);
    const tipoTexto = textoDe(celdas.get(col.tipo ?? -1));
    // Pies de tabla ("Total", "Saldo final"): sin fecha válida y sin tipo reconocible.
    if (!leerFecha(celda('fecha').valor, orden) && !tipoDe(tipoTexto) && (/total|saldo|suma|balance/i.test([...celdas.values()].map((c) => texto(c.valor)).join(' ')) || !fechaTexto)) {
      aviso('fila sin fecha ni tipo (¿un total o una nota?): no se usa');
      continue;
    }
    const fecha = leerFecha(celda('fecha').valor, orden);
    if (!fecha) err(`fecha no válida: "${fechaTexto}"`);

    // Importe: una columna (con o sin signo) o dos (cargo y abono).
    let importeLeido: Decimal | null = num('importe', celda('importe').valor);
    if (importeLeido === null && (col.cargo !== undefined || col.abono !== undefined)) {
      const cargo = num('cargo', celda('cargo').valor);
      const abono = num('abono', celda('abono').valor);
      if (cargo && !cargo.isZero()) importeLeido = cargo.abs().neg();
      else if (abono) importeLeido = abono.abs();
    }
    const importeEnDivisa = importeLeido;
    const eurLeido = num('importe_eur', celda('importe_eur').valor);
    if (importeLeido === null && eurLeido) importeLeido = eurLeido;

    const isinTexto = texto(celda('isin').valor).toUpperCase().replace(/\s/g, '');
    const producto = texto(celda('producto').valor);
    const isinDelNombre = !isinTexto ? isinEnTexto(producto) : null;
    const conProducto = !!(isinTexto || isinDelNombre || (producto && num('participaciones', celda('participaciones').valor)));

    const tipoForzado = tiposForzados.get(normalizarCabecera(tipoTexto));
    if (tipoForzado === 'Ignorar') {
      aviso(`«${tipoTexto}» es una fila informativa: no se usa`);
      continue;
    }
    let tipo: TipoMovimiento | null = sinTipo ? null : (tipoForzado ?? tipoDe(tipoTexto));
    if (sinTipo && importeLeido) {
      tipo = conProducto ? (importeLeido.isNeg() ? 'Compra' : 'Venta') : importeLeido.isNeg() ? 'Retirada' : 'Ingreso';
    }
    if (!tipo) err(sinTipo ? 'no se puede deducir el tipo: falta el importe' : `tipo de movimiento desconocido: "${tipoTexto}"`);
    if (!fecha || !tipo) continue;
    // "Transfer in/out" sin producto es dinero, no valores.
    if (tipo.startsWith('Traspaso') && !conProducto) tipo = tipo === 'Traspaso entrada' ? 'Ingreso' : 'Retirada';
    let concepto = producto;
    // Intereses en negativo: intereses deudores, un gasto que la ley no deja restar.
    if (tipo === 'Interés' && importeLeido?.isNeg()) {
      tipo = 'Comisión';
      concepto = `Intereses deudores${producto ? ` (${producto})` : ''}`;
    }

    // Con signo: comprueba que el signo cuadra con el tipo y se queda con el valor absoluto.
    if (conSigno && importeLeido && !importeLeido.isZero()) {
      const sale = importeLeido.isNeg();
      if (SALE.has(tipo) && !sale) err(`${articulo(tipo)} ${tipo.toLowerCase()} con importe positivo: el signo no cuadra con el tipo`);
      if (ENTRA.has(tipo) && sale) err(`${articulo(tipo)} ${tipo.toLowerCase()} con importe negativo: el signo no cuadra con el tipo`);
    } else if (importeLeido?.isNeg()) err('el importe es negativo: el tipo de movimiento ya dice el signo');
    let importe: Decimal | null = importeLeido ? r2(importeLeido.abs()) : null;

    let isin: string | null = null;
    const candidato = isinTexto || isinDelNombre;
    if (SIN_ISIN.has(tipo)) {
      if (isinTexto) aviso(`${articulo(tipo)} ${tipo.toLowerCase()} no lleva ISIN; se ignora "${isinTexto}"`);
    } else if (candidato) {
      if (!isinValido(candidato)) err(`ISIN no válido: ${candidato}`);
      else isin = candidato;
    }
    const ticker = texto(celda('ticker').valor) || null;
    const pendienteIsin = !isin && !candidato && !SIN_ISIN.has(tipo) && !ISIN_OPCIONAL.has(tipo);
    if (pendienteIsin && !concepto && !ticker) err(`falta el ISIN y el nombre del producto`);
    if (isin && ticker) tickers.set(isin, ticker);
    const nombre = (isinDelNombre ? concepto.replace(new RegExp(`\\s*[([]?${isinDelNombre}[)\\]]?\\s*`), ' ').trim() : concepto) || (isin ? '' : tipoTexto || tipo);
    if (!nombre) err('falta el nombre del producto');

    let participaciones = num('participaciones', celda('participaciones').valor)?.abs() ?? null;
    let precio = num('precio', celda('precio').valor)?.abs() ?? null;
    let comision = r2(num('comision', celda('comision').valor)?.abs() ?? CERO);
    let retencion = r2(num('retencion', celda('retencion').valor)?.abs() ?? CERO);
    // Una comisión puede venir solo en la columna de comisiones.
    if (tipo === 'Comisión' && !importe && comision.gt(0)) [importe, comision] = [comision, CERO];
    if (tipo === 'Desdoblamiento') importe ??= CERO;

    // Divisa: Faro calcula en euros. Con el contravalor en euros o el tipo de cambio, se convierte; sin ellos, no se puede.
    const divisa = normalizar(texto(celda('divisa').valor));
    if (!EUROS.has(divisa)) {
      const soloEur = importeEnDivisa === null && eurLeido !== null;
      let factor: Decimal | null = null;
      if (eurLeido && importeEnDivisa && !importeEnDivisa.isZero()) factor = eurLeido.abs().div(importeEnDivisa.abs());
      else {
        const tc = num('tipo_cambio', celda('tipo_cambio').valor);
        // Convenio del BCE: unidades de divisa por euro (1 EUR = 1,08 USD).
        if (tc && tc.gt(0)) factor = D(1).div(tc);
      }
      const necesitaConvertir = !soloEur || !!precio || comision.gt(0) || retencion.gt(0);
      if (necesitaConvertir && !factor) {
        err(`importe en ${divisa.toUpperCase()} sin contravalor en euros ni tipo de cambio: Hedge necesita uno de los dos`);
        continue;
      }
      if (factor) {
        if (importe && !soloEur) importe = r2(importe.mul(factor));
        if (precio) precio = precio.mul(factor).toDecimalPlaces(6);
        comision = r2(comision.mul(factor));
        retencion = r2(retencion.mul(factor));
        convertidos++;
      }
    }

    const conUnidades = CON_UNIDADES.has(tipo);
    if (conUnidades || tipo === 'Desdoblamiento') {
      if (!participaciones || participaciones.lte(0)) err(`faltan las participaciones${tipo === 'Desdoblamiento' ? ' nuevas' : ''} o no son positivas`);
    }
    if (conUnidades && (!precio || precio.lte(0))) err('falta el precio o no es positivo');

    const cImporte = col.importe !== undefined ? celda('importe') : col.importe_eur !== undefined ? celda('importe_eur') : { valor: null, sinResultado: false };
    if (conUnidades && participaciones?.gt(0) && precio?.gt(0) && EUROS.has(divisa)) {
      const calculado = r2(participaciones.mul(precio));
      if (!importe) {
        importe = calculado;
        if (cImporte.sinResultado) sinResultado++;
        else aviso(`sin importe: se calcula como participaciones × precio = ${calculado.toFixed(2)}`);
      } else if (!importe.eq(calculado)) {
        const dif = importe.sub(calculado).abs();
        const gastos = comision.add(tipo === 'Venta' ? retencion : CERO);
        const msg = `el importe ${importe.toFixed(2)} no cuadra con participaciones × precio = ${calculado.toFixed(2)}`;
        if (dif.lte(TOLERANCIA)) aviso(`${msg} (redondeo de un céntimo; se usa el del fichero)`);
        else if (!gastos.isZero() && dif.sub(gastos).abs().lte(TOLERANCIA)) {
          // Importe neto: ya descuenta (o suma) la comisión. El bruto es participaciones × precio.
          importe = calculado;
          netos++;
        } else err(msg);
      }
    }
    if (!importe) {
      err('falta el importe');
      continue;
    }
    // Dividendos, cupones e intereses: Faro guarda el bruto. Si el fichero da el neto (lo dice la columna, o la
    // retención es el 19 % del neto más la retención), se suma lo descontado.
    if (RENDIMIENTOS.has(tipo) && retencion.add(comision).gt(0)) {
      const bruto = importe.add(retencion).add(comision);
      const pareceNeto = !r2(importe.mul(TIPO_RETENCION)).sub(retencion).abs().lte(TOLERANCIA)
        && r2(bruto.mul(TIPO_RETENCION)).sub(retencion).abs().lte(TOLERANCIA);
      if (importeEsNeto || pareceNeto) {
        importe = bruto;
        netos++;
      }
    }

    if (retencion.gt(0) && tipo !== 'Venta' && !RENDIMIENTOS.has(tipo)) aviso(`retención en un movimiento de tipo ${tipo}`);
    const saldo = num('saldo', celda('saldo').valor);
    if (saldo) saldos.set(f, saldo);

    if (pendienteIsin && (concepto || ticker)) sinIsin.push({ indice: movimientos.length, nombre: concepto || ticker!, ticker, fila: f });
    movimientos.push({
      fila: f, fecha, tipo, isin, producto: nombre || ticker || '',
      participaciones: participaciones?.toString() ?? null,
      precio: precio?.toString() ?? null,
      importe: importe.toFixed(2), comision: comision.toFixed(2), retencion: retencion.toFixed(2),
    });
  }
  if (sinResultado > 0) {
    avisos.push({ hoja: H, mensaje: `${sinResultado} importes son fórmulas sin valor guardado: Hedge los calcula como REDONDEAR(participaciones × precio; 2).` });
  }
  if (netos > 0) avisos.push({ hoja: H, mensaje: `${netos} importes vienen netos de comisión o de retención: Hedge guarda el bruto.` });
  if (convertidos > 0) avisos.push({ hoja: H, mensaje: `${convertidos} movimientos en otra divisa convertidos a euros con el contravalor o el tipo de cambio del propio fichero.` });
  identificarSinIsin(H, movimientos, sinIsin, op.catalogo ?? {}, tickers, avisos);
  if (precioYUnidadesCambiados(movimientos)) {
    // Mismo importe (el producto conmuta), pero cartera y fiscalidad saldrían mal: con un formato dado, se rechaza.
    const mensaje = 'el precio de cada producto varía más que sus participaciones: parece que las columnas de precio y participaciones están cambiadas';
    (forzado ? errores : avisos).push({ hoja: H, mensaje });
  }
  comprobarSecuencia(H, movimientos, saldos, errores, avisos);

  return { hojaMovimientos: H, filas, cuenta, movimientos, errores, avisos, formato: formatoLeido(conSigno) };
}

/**
 * En un mismo producto el precio se mueve poco en un año y las participaciones de cada operación mucho.
 * Si en la mayoría de productos pasa al revés, las dos columnas están cambiadas.
 */
function precioYUnidadesCambiados(movs: Movimiento[]): boolean {
  const porIsin = new Map<string, Movimiento[]>();
  for (const m of movs) if (m.isin && m.precio && m.participaciones && CON_UNIDADES.has(m.tipo)) (porIsin.get(m.isin) ?? porIsin.set(m.isin, []).get(m.isin)!).push(m);
  const rango = (xs: Decimal[]) => Decimal.max(...xs).div(Decimal.min(...xs));
  let evaluados = 0;
  let alReves = 0;
  for (const ms of porIsin.values()) {
    if (ms.length < 3) continue;
    const precios = ms.map((m) => D(m.precio!)).filter((x) => x.gt(0));
    const unidades = ms.map((m) => D(m.participaciones!)).filter((x) => x.gt(0));
    if (precios.length < 3 || unidades.length < 3) continue;
    evaluados++;
    if (rango(precios).gt(rango(unidades))) alReves++;
  }
  return evaluados >= 2 && alReves * 2 > evaluados;
}

/** Pone ISIN a los movimientos que no lo traían (ver identificar.ts) y dice cómo se ha identificado cada producto. */
function identificarSinIsin(
  H: string, movs: Movimiento[], pendientes: { indice: number; nombre: string; ticker: string | null; fila: number }[],
  catalogo: Record<string, { nombre: string }>, tickers: Map<string, string>, avisos: Incidencia[],
) {
  if (!pendientes.length) return;
  const delFichero = movs.filter((m) => m.isin).map((m) => ({ isin: m.isin!, nombre: m.producto, ticker: tickers.get(m.isin!) ?? null }));
  const lista = Object.entries(catalogo).map(([isin, c]) => ({ isin, nombre: c.nombre }));
  const vistos = new Map<string, { id: ReturnType<typeof identificar>; filas: number[]; nombre: string }>();
  for (const p of pendientes) {
    const clave = (p.ticker ?? '') + '|' + normalizar(p.nombre);
    let v = vistos.get(clave);
    if (!v) vistos.set(clave, (v = { id: identificar(p.nombre, p.ticker, delFichero, lista), filas: [], nombre: p.nombre }));
    v.filas.push(p.fila);
    movs[p.indice]!.isin = v.id.isin;
  }
  for (const { id, filas, nombre } of vistos.values()) {
    const donde = filas.length > 1 ? `${filas.length} filas, de la ${filas[0]} a la ${filas.at(-1)}` : `fila ${filas[0]}`;
    const exacto = id.nombre !== undefined && normalizar(id.nombre) === normalizar(nombre);
    const mensaje =
      id.como === 'fichero' ? `«${nombre}» llega sin ISIN: es ${id.isin}, el mismo producto que otras filas del fichero (${donde}).`
      : id.como === 'catalogo' ? `«${nombre}» llega sin ISIN: por el nombre es ${id.isin} (${id.nombre}) del catálogo (${donde}).${exacto ? '' : ' Confírmalo.'}`
      : id.como === 'ambiguo' ? `«${nombre}» llega sin ISIN y encaja con varios productos (${id.candidatos!.join(', ')}): Hedge no elige; lo trata como un producto aparte, ${id.isin}, hasta que el gestor lo confirme (${donde}).`
      : `«${nombre}» llega sin ISIN y no está en el catálogo: Hedge le da el identificador ${id.isin} y lo clasifica por el nombre (supuesto, ${donde}).`;
    avisos.push({ hoja: H, fila: filas[0], mensaje });
  }
}

function comprobarSecuencia(H: string, movs: Movimiento[], saldos: Map<number, Decimal>, errores: Incidencia[], avisos: Incidencia[]) {
  const ordenados = [...movs].sort((a, b) => (a.fecha === b.fecha ? a.fila - b.fila : a.fecha < b.fecha ? -1 : 1));
  if (ordenados.some((m, i) => m !== movs[i])) avisos.push({ hoja: H, mensaje: 'Los movimientos no están en orden de fecha: Hedge los ordena antes de calcular.' });

  // Dos filas idénticas (fecha, tipo, producto, participaciones, precio e importe) suelen ser una exportación duplicada.
  // Pueden ser dos operaciones iguales el mismo día, así que no se quita ninguna: se avisa para que alguien lo mire.
  const vistas = new Map<string, number>();
  for (const m of movs) {
    const clave = [m.fecha, m.tipo, m.isin, m.participaciones, m.precio, m.importe, m.comision, m.retencion].join('|');
    const antes = vistas.get(clave);
    if (antes !== undefined) avisos.push({ hoja: H, fila: m.fila, mensaje: `idéntica a la fila ${antes} (misma fecha, tipo, producto e importe): si no son dos operaciones distintas, el extracto está duplicado` });
    else vistas.set(clave, m.fila);
  }

  let efectivo = CERO;
  let saldoRoto = false;
  let negativo = false;
  const unidades = new Map<string, Decimal>();
  // Mismo emparejamiento que el motor: una salida o entrada sin pareja va o viene de otra entidad.
  const pares = emparejarTraspasos(ordenados);
  const salidaDe = new Map([...pares].map(([s, e]) => [e, ordenados.find((m) => m.fila === s)!]));
  const externos: number[] = [];
  for (const m of ordenados) {
    const imp = D(m.importe);
    const com = D(m.comision);
    const ret = D(m.retencion);
    const q = m.participaciones ? D(m.participaciones) : CERO;
    const tengo = m.isin ? (unidades.get(m.isin) ?? CERO) : CERO;
    switch (m.tipo) {
      case 'Ingreso': efectivo = efectivo.add(imp); break;
      case 'Retirada': efectivo = efectivo.sub(imp); break;
      case 'Compra': efectivo = efectivo.sub(imp.add(com)); unidades.set(m.isin!, tengo.add(q)); break;
      case 'Venta':
      case 'Traspaso salida':
        if (q.gt(tengo.add('1e-6'))) {
          errores.push({ hoja: H, fila: m.fila, mensaje: `${m.tipo.toLowerCase()} de ${q} participaciones de ${m.isin}, pero solo hay ${tengo}` });
        }
        unidades.set(m.isin!, tengo.sub(q));
        if (m.tipo === 'Venta') efectivo = efectivo.add(imp.sub(com).sub(ret));
        else if (!pares.has(m.fila)) externos.push(m.fila);
        break;
      case 'Traspaso entrada': {
        const salida = salidaDe.get(m.fila);
        if (!salida) externos.push(m.fila);
        else {
          const dif = D(salida.importe).sub(imp).abs();
          if (dif.gt(TOLERANCIA)) errores.push({ hoja: H, fila: m.fila, mensaje: `la entrada (${m.importe}) no cuadra con la salida de la fila ${salida.fila} (${salida.importe})` });
          if (salida.isin === m.isin) avisos.push({ hoja: H, fila: m.fila, mensaje: 'traspaso al mismo fondo' });
        }
        unidades.set(m.isin!, tengo.add(q));
        break;
      }
      case 'Dividendo':
      case 'Cupón':
      case 'Interés':
        efectivo = efectivo.add(imp.sub(ret).sub(com));
        if (m.isin && m.tipo !== 'Interés' && tengo.lte(0)) avisos.push({ hoja: H, fila: m.fila, mensaje: `${m.tipo.toLowerCase()} de ${m.isin} sin participaciones en cartera en esa fecha` });
        break;
      case 'Comisión':
        efectivo = efectivo.sub(imp);
        break;
      case 'Desdoblamiento':
        if (tengo.lte(0)) errores.push({ hoja: H, fila: m.fila, mensaje: `desdoblamiento de ${m.isin} sin participaciones en cartera` });
        else unidades.set(m.isin!, tengo.add(q));
        break;
    }
    if (efectivo.lt(0) && !negativo) {
      negativo = true;
      avisos.push({ hoja: H, fila: m.fila, mensaje: `el efectivo queda en negativo (${r2(efectivo).toFixed(2)} €)` });
    }
    const s = saldos.get(m.fila);
    if (s && !saldoRoto) {
      const dif = r2(s).sub(r2(efectivo)).abs();
      if (dif.gt(TOLERANCIA)) {
        saldoRoto = true;
        errores.push({ hoja: H, fila: m.fila, mensaje: `el saldo del fichero (${r2(s).toFixed(2)}) no cuadra con el calculado (${r2(efectivo).toFixed(2)})` });
      } else if (!dif.isZero()) {
        avisos.push({ hoja: H, fila: m.fila, mensaje: `el saldo difiere un céntimo del calculado (${r2(efectivo).toFixed(2)})` });
      }
    }
  }
  for (const f of externos) {
    const m = ordenados.find((x) => x.fila === f)!;
    avisos.push({
      hoja: H, fila: f,
      mensaje: m.tipo === 'Traspaso entrada'
        ? 'traspaso desde otra entidad: no tributa, pero el fichero no trae su coste fiscal de origen; Hedge usa el valor traspasado como coste (supuesto, confírmalo con el gestor)'
        : 'traspaso hacia otra entidad: no tributa y sale de esta cartera',
    });
  }
}
