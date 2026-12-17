import ExcelJS from 'exceljs';
import { CLASE, fecha, pct, perfil as nombrePerfil, SERVICIO } from '../formato';
import { CERO, D, r2, VERSION_MOTOR } from '../motor';
import { type Cifra, type Contexto, ejecutarHerramienta, FuentesCliente, soloDeLaEntidad, textoEvidencia } from '../herramientas';
import { CLASES } from '../herramientas/tipos';
import { MARCA_PNG } from './marca-png';

export interface OpcionesExcel {
  /** cliente: fuentes en palabras (sin ficheros ni filas); gestora: además pestaña técnica con fichero, filas y páginas. */
  para?: 'cliente' | 'gestora';
  /** Nombre legible del cliente para el título y el nombre del fichero. */
  nombre?: string;
}

export interface ResultadoExcel {
  buffer: Uint8Array;
  nombreFichero: string;
  fechaDatos: string;
  hojas: string[];
}

// Los colores de la web (apps/web/app/globals.css, tema verde).
const NOCHE = '06140E';
const NOCHE_TEXTO = 'B9CDC3';
const MENTA = '3FD39A';
const ACENTO = '0B8457';
const ACENTO_OSC = '0A6B47';
const ACENTO_CLARO = 'E3F6EC';
const TARJETA = 'F1F8F4';
const CEBRA = 'F7FAF8';
const BORDE = 'DCE9E2';
const TINTA = '0E1020';
const GRIS = '575C7A';
const GRIS_CLARO = 'B4B2C6';
const ROJO = 'D6374B';
const BLANCO = 'FFFFFF';

/** El color de cada clase de activo, como en «Tu cartera». */
const COLOR_CLASE: Record<string, string> = {
  renta_variable: ACENTO,
  renta_fija: '5FBF95',
  liquidez: 'C9A45C',
  alternativos: '6A4FF0',
  oro: 'E0A423',
};

const FMT_EUR = '#,##0.00 "€"';
const FMT_EUR_SIGNO = '+#,##0.00 "€";-#,##0.00 "€";0.00 "€"';
/** Un cero no dice nada en una comisión o una retención: se pinta como una raya. */
const FMT_EUR_RAYA = '#,##0.00 "€";-#,##0.00 "€";"–"';
const FMT_PCT = '0.0%';
const FMT_PCT_SIGNO = '+0.0%;-0.0%;0.0%';
const FMT_PCT2 = '0.00%';
const FMT_PART = '#,##0.######';
const FMT_PRECIO = '#,##0.0000 "€"';
const FMT_FECHA = 'dd/mm/yyyy';

/** La columna A es un margen: el contenido empieza en la B. */
const MARGEN = 1;
const ANCHO_MARGEN = 2.6;
/** Filas de la cabecera de cada hoja (la banda oscura, la línea de color y un respiro). */
const FILAS_CABECERA = 6;

/** Evita que Excel o Google Sheets interpreten un texto del banco como fórmula (OWASP CSV/Excel injection). */
export function textoSeguroExcel(s: string): string {
  return /^[\s]*[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

const num = (v: unknown): number | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  if (typeof v === 'string' && !v.trim()) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const pctNum = (v: unknown): number | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  try {
    return D(v).div(100).toNumber();
  } catch {
    return null;
  }
};

const txt = (v: unknown, vacio = '—'): string => {
  if (typeof v !== 'string' || !v.trim()) return vacio;
  return textoSeguroExcel(v.trim());
};

/** Una fecha de verdad (se ordena y se filtra bien en Excel), a medianoche UTC para que no cambie de día. */
const fechaCelda = (v: unknown): Date | string => {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(v) : null;
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : '—';
};

type Obj = Record<string, any>;
type Valor = string | number | Date | null;

const argb = (hex: string) => ({ argb: `FF${hex}` });
const relleno = (hex: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: argb(hex) });
const letra = (o: { tam?: number; negrita?: boolean; cursiva?: boolean; color?: string } = {}): Partial<ExcelJS.Font> => ({
  name: 'Calibri', size: o.tam ?? 10, bold: !!o.negrita, italic: !!o.cursiva, color: argb(o.color ?? TINTA),
});
const colorSigno = (n: number) => (n < 0 ? ROJO : n > 0 ? ACENTO_OSC : TINTA);

interface Col {
  t: string;
  /** Columnas de la hoja que ocupa (en el resumen, todas miden lo mismo y una columna de la tabla ocupa varias). */
  span?: number;
  fmt?: string;
  /** A la derecha: por defecto, las que llevan formato de número. */
  der?: boolean;
  /** Verde si sube y rojo si baja. */
  signo?: boolean;
  /** Texto largo: se parte en líneas. */
  ajustar?: boolean;
  gris?: boolean;
}

interface EstiloCelda { color?: string; negrita?: boolean; tam?: number }

interface OpcionesTabla {
  total?: Valor[];
  /** Un retoque por celda (el color de una barra, por ejemplo). */
  estilo?: (fila: number, col: number, v: Valor) => EstiloCelda | undefined;
  /** La cabecera llevará los botones de filtro de Excel: se deja sitio a la derecha para que no tapen el título. */
  conFiltro?: boolean;
}

/** Escribe una celda con su estilo y, si ocupa varias columnas, las une (el estilo va antes: al unir se copia). */
function celda(ws: ExcelJS.Worksheet, fila: number, col: number, span: number, v: Valor, estilo: Partial<ExcelJS.Style>) {
  const c = ws.getCell(fila, col);
  c.value = v;
  c.style = estilo;
  if (span > 1) ws.mergeCells(fila, col, fila, col + span - 1);
}

/** Una tabla: cabecera, filas y, si hay, total. Devuelve la fila siguiente a la última escrita. */
function tabla(ws: ExcelJS.Worksheet, inicio: number, cols: Col[], filas: Valor[][], o: OpcionesTabla = {}): number {
  const der = (k: Col) => k.der ?? !!k.fmt;
  let f = inicio;

  ws.getRow(f).height = o.conFiltro ? 32 : 28;
  let col = MARGEN + 1;
  for (const k of cols) {
    celda(ws, f, col, k.span ?? 1, k.t, {
      font: letra({ tam: 9.5, negrita: true, color: BLANCO }),
      fill: relleno(ACENTO_OSC),
      alignment: { vertical: 'middle', horizontal: der(k) ? 'right' : 'left', wrapText: true, indent: der(k) ? (o.conFiltro ? 3 : 0) : 1 },
      border: { bottom: { style: 'thin', color: argb(NOCHE) } },
    });
    col += k.span ?? 1;
  }
  f++;

  filas.forEach((valores, i) => {
    let lineas = 1;
    col = MARGEN + 1;
    cols.forEach((k, j) => {
      const v = valores[j] ?? null;
      const esNum = typeof v === 'number';
      const vacio = v === '—' || v === null || v === '';
      const propio = o.estilo?.(i, j, v);
      const color = propio?.color ?? (vacio ? GRIS_CLARO : k.signo && esNum ? colorSigno(v) : k.gris ? GRIS : TINTA);
      // Excel no ajusta solo el alto de una fila con alto fijo: se calcula con lo que cabe en la columna.
      if (k.ajustar && typeof v === 'string') lineas = Math.max(lineas, Math.ceil(v.length / ((ws.getColumn(col).width ?? 20) * 1.12)));
      celda(ws, f, col, k.span ?? 1, v, {
        font: letra({ tam: propio?.tam ?? 10, negrita: propio?.negrita, color }),
        ...(i % 2 === 1 ? { fill: relleno(CEBRA) } : {}),
        alignment: { vertical: 'middle', horizontal: der(k) ? 'right' : 'left', wrapText: !!k.ajustar, indent: der(k) ? 0 : 1 },
        border: { bottom: { style: 'hair', color: argb(BORDE) } },
        // Unas participaciones enteras no llevan coma al final.
        ...(k.fmt && (esNum || v instanceof Date) ? { numFmt: k.fmt === FMT_PART && Number.isInteger(v) ? '#,##0' : k.fmt } : {}),
      });
      col += k.span ?? 1;
    });
    ws.getRow(f).height = Math.max(20, lineas * 13 + 7);
    f++;
  });

  if (o.total) {
    ws.getRow(f).height = 23;
    col = MARGEN + 1;
    cols.forEach((k, j) => {
      const v = o.total![j] ?? null;
      celda(ws, f, col, k.span ?? 1, v, {
        font: letra({ negrita: true, color: k.signo && typeof v === 'number' ? colorSigno(v) : TINTA }),
        fill: relleno(ACENTO_CLARO),
        alignment: { vertical: 'middle', horizontal: der(k) ? 'right' : 'left', indent: der(k) ? 0 : 1 },
        border: { top: { style: 'thin', color: argb(ACENTO) }, bottom: { style: 'thin', color: argb(ACENTO) } },
        ...(k.fmt && typeof v === 'number' ? { numFmt: k.fmt } : {}),
      });
      col += k.span ?? 1;
    });
    f++;
  }
  return f;
}

/** El título de un bloque, con una línea fina debajo. Deja una fila de aire antes. */
function seccion(ws: ExcelJS.Worksheet, fila: number, cols: number, titulo: string): number {
  ws.getRow(fila).height = 14;
  ws.getRow(fila + 1).height = 24;
  celda(ws, fila + 1, MARGEN + 1, cols, textoSeguroExcel(titulo), {
    font: letra({ tam: 12, negrita: true, color: ACENTO_OSC }),
    alignment: { vertical: 'middle', horizontal: 'left' },
    border: { bottom: { style: 'thin', color: argb(MENTA) } },
  });
  ws.getRow(fila + 2).height = 6;
  return fila + 3;
}

interface Tarjeta { rotulo: string; valor: number | string; fmt?: string; nota?: string; color?: string }

/** Las cifras clave, en grande: cada tarjeta ocupa `span` columnas y tres filas. */
function tarjetas(ws: ExcelJS.Worksheet, fila: number, lista: Tarjeta[], span: number): number {
  ws.getRow(fila).height = 21;
  ws.getRow(fila + 1).height = 35;
  ws.getRow(fila + 2).height = 22;
  lista.forEach((t, i) => {
    const col = MARGEN + 1 + i * span;
    // El borde blanco de la derecha separa una tarjeta de la siguiente; la raya de arriba es su acento.
    const lados = { right: { style: 'thick', color: argb(BLANCO) } } as const;
    celda(ws, fila, col, span, t.rotulo.toUpperCase(), {
      font: letra({ tam: 8.5, negrita: true, color: GRIS }), fill: relleno(TARJETA),
      border: { ...lados, top: { style: 'medium', color: argb(MENTA) } },
      alignment: { vertical: 'bottom', horizontal: 'left', indent: 1 },
    });
    celda(ws, fila + 1, col, span, t.valor, {
      font: letra({ tam: 20, negrita: true, color: t.color ?? TINTA }), fill: relleno(TARJETA), border: lados,
      alignment: { vertical: 'middle', horizontal: 'left', indent: 1 },
      ...(t.fmt && typeof t.valor === 'number' ? { numFmt: t.fmt } : {}),
    });
    celda(ws, fila + 2, col, span, t.nota ?? '', {
      font: letra({ tam: 9, color: GRIS }), fill: relleno(TARJETA), border: lados,
      alignment: { vertical: 'top', horizontal: 'left', indent: 1 },
    });
  });
  return fila + 3;
}

interface OpcionesHoja {
  /** Ancho de cada columna de contenido (desde la B). */
  anchos: number[];
  pestana: string;
  titulo: string;
  subtitulo: string;
  /** Texto corto a la derecha de la banda (la fecha de los datos). */
  derecha: string;
  /** Hasta qué fila se queda fija al bajar. */
  fijas: number;
  pie: string;
}

/** Una hoja con la banda de Hedge arriba, sin cuadrícula y lista para imprimir en horizontal. */
function hoja(wb: ExcelJS.Workbook, marca: number, nombre: string, o: OpcionesHoja): ExcelJS.Worksheet {
  const cols = o.anchos.length;
  const ultima = MARGEN + cols;
  const ws = wb.addWorksheet(nombre, {
    properties: { tabColor: argb(o.pestana), defaultRowHeight: 18 },
    views: [{ showGridLines: false, state: 'frozen', ySplit: o.fijas, zoomScale: 100 }],
    pageSetup: {
      paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 },
    },
    headerFooter: { oddFooter: `&L&8&K575C7A${o.pie.replace(/&/g, '&&')}&R&8&K575C7APágina &P de &N` },
  });
  ws.getColumn(1).width = ANCHO_MARGEN;
  o.anchos.forEach((w, i) => {
    ws.getColumn(MARGEN + 1 + i).width = w;
  });
  ws.getColumn(ultima + 1).width = ANCHO_MARGEN;

  [8, 30, 20, 10, 3, 10].forEach((h, i) => {
    ws.getRow(i + 1).height = h;
  });
  for (let f = 1; f <= 5; f++) {
    for (let c = 1; c <= ultima + 1; c++) ws.getCell(f, c).fill = relleno(f === 5 ? MENTA : NOCHE);
  }
  // La marca va sobre la banda, a la izquierda; el título y el subtítulo, sangrados para dejarle sitio.
  const aLaDerecha = cols >= 6 ? 3 : 1;
  celda(ws, 2, MARGEN + 1, cols - aLaDerecha, textoSeguroExcel(o.titulo), {
    font: letra({ tam: 18, negrita: true, color: BLANCO }), fill: relleno(NOCHE),
    alignment: { vertical: 'bottom', horizontal: 'left', indent: 6 },
  });
  celda(ws, 2, ultima - aLaDerecha + 1, aLaDerecha, textoSeguroExcel(o.derecha), {
    font: letra({ tam: 10, negrita: true, color: MENTA }), fill: relleno(NOCHE),
    alignment: { vertical: 'bottom', horizontal: 'right' },
  });
  celda(ws, 3, MARGEN + 1, cols, textoSeguroExcel(o.subtitulo), {
    font: letra({ tam: 9.5, color: NOCHE_TEXTO }), fill: relleno(NOCHE),
    alignment: { vertical: 'middle', horizontal: 'left', indent: 6 },
  });
  const px = 9525; // un píxel, en las unidades de un dibujo de Excel
  ws.addImage(marca, {
    tl: { nativeCol: MARGEN, nativeColOff: 6 * px, nativeRow: 1, nativeRowOff: 9 * px } as unknown as ExcelJS.Anchor,
    ext: { width: 44, height: 44 },
    editAs: 'absolute',
  });
  return ws;
}

/** Una nota a todo lo ancho, con el alto que pide su texto (Excel no ajusta solo las celdas unidas). */
function nota(ws: ExcelJS.Worksheet, fila: number, cols: number, texto: string, caben: number) {
  celda(ws, fila, MARGEN + 1, cols, textoSeguroExcel(texto), {
    font: letra({ tam: 9.5, color: GRIS }),
    alignment: { vertical: 'top', horizontal: 'left', wrapText: true },
  });
  ws.getRow(fila).height = Math.max(1, Math.ceil(texto.length / caben)) * 13 + 4;
}

/** La letra de una columna (1 → A, 27 → AA). */
function letraDe(n: number): string {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/**
 * Genera el libro Excel (.xlsx) completo de un cliente sin modelo: cada cifra pasa por el guardián
 * (`ejecutarHerramienta`), respetando tipo de servicio, interruptores de la gestora y aislamiento de
 * entidades externas. El de cliente omite ficheros/filas/páginas (decisión 91); el de la gestora
 * añade la pestaña técnica «Fuentes».
 */
export async function carteraExcel(ctx: Contexto, o: OpcionesExcel = {}): Promise<ResultadoExcel> {
  const entera = await ctx.datos.cliente(ctx.cliente);
  if (!entera) throw new Error('No hay datos de este cliente.');
  const para = o.para ?? 'cliente';
  // La gestora solo descarga lo de su entidad: nunca lo que el cliente tiene en otro banco (decisión 77).
  if (para === 'gestora') ctx = { ...ctx, soloDeLaEntidad: true };
  const ficha = ctx.soloDeLaEntidad ? soloDeLaEntidad(entera) : entera;
  const nombreCliente = o.nombre ?? ctx.cliente;
  const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);

  const cifrasTodas: Cifra[] = [];
  const avisosTodos = new Set<string>();
  const usar = async (nombre: string, entrada: Record<string, unknown> = {}): Promise<Obj | null> => {
    const r = await ejecutarHerramienta(nombre, entrada, ctx);
    if (!r.ok) return null;
    cifrasTodas.push(...r.cifras);
    for (const a of r.avisos) avisosTodos.add(a);
    return r.datos as Obj;
  };

  const resumen = await usar('resumen_cartera');
  if (!resumen) throw new Error('No se puede preparar el Excel: Hedge no tiene datos de este cliente o está en pausa.');
  const cifrasResumen = [...cifrasTodas];

  const carteras = (resumen.carteras as Obj[]).filter((k) => !k.sinDatos);
  if (!carteras.length) throw new Error('No hay carteras con datos para exportar.');
  const varias = carteras.length > 1;
  const fechaDatos = carteras.map((k) => k.fechaDatos as string | undefined).filter((f): f is string => !!f).sort().at(-1) ?? hoy;

  // Consultamos las demás herramientas por la única puerta (el guardián).
  const rentPorCartera = new Map<string, Obj>();
  const posPorCartera = new Map<string, Obj>();
  const fiscPorCartera = new Map<string, Obj>();
  const movsPorCartera = new Map<string, NonNullable<Awaited<ReturnType<typeof ctx.datos.movimientos>>>>();
  const costes = await usar('costes_cartera');

  for (const k of carteras) {
    const id = k.id as string;
    const rent = await usar('rentabilidad', { cartera: id });
    if (rent) rentPorCartera.set(id, rent);
    const pos = await usar('posiciones', { cartera: id });
    if (pos) posPorCartera.set(id, pos);
    const fisc = await usar('fiscalidad', { cartera: id });
    if (fisc) fiscPorCartera.set(id, fisc);
    // El guardián dice si puede ver sus movimientos; el extracto entero se lee solo si dice que sí.
    if (await usar('movimientos', { cartera: id })) {
      const todos = await ctx.datos.movimientos(id);
      if (todos?.movimientos.length) movsPorCartera.set(id, todos);
    }
  }

  /** La rentabilidad que enseña la web: la del periodo si lleva menos de un año, la anual si lleva más. */
  const rentabilidadDe = (k: Obj) => {
    const r = rentPorCartera.get(k.id as string);
    if (!r) return null;
    const anual = (num(r.dias) ?? 0) >= 365;
    return {
      anual,
      dias: num(r.dias),
      // Con solo el informe del banco no hay TIR: vale la rentabilidad del año que publica el banco.
      delBanco: r.tirAnual === undefined && r.tirPeriodo === undefined,
      dinero: (anual ? r.tirAnual : r.tirPeriodo) ?? r.rentabilidadAnioPct ?? k.rentabilidadAnioPct,
      productos: anual ? r.productos?.anual : r.productos?.periodo,
    };
  };

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Hedge';
  wb.company = 'Hedge';
  wb.title = `Cartera de ${nombreCliente}`;
  wb.subject = `Datos a ${fecha(fechaDatos)}`;
  wb.created = new Date(`${hoy}T12:00:00Z`);
  wb.modified = wb.created;
  const marca = wb.addImage({ buffer: Buffer.from(MARCA_PNG, 'base64') as unknown as ExcelJS.Buffer, extension: 'png' });
  const pie = `Hedge · Cartera de ${nombreCliente} · datos a ${fecha(fechaDatos)}`;
  const datosA = `DATOS A ${fecha(fechaDatos)}`;
  const servicioDe = (k: Obj) => {
    const srv = SERVICIO[k.servicio as keyof typeof SERVICIO] ?? String(k.servicio);
    return k.servicioSupuesto ? `${srv} (supuesto)` : srv;
  };

  // ── 1. RESUMEN ───────────────────────────────────────────────────────────────
  // Doce columnas iguales: las tarjetas ocupan tres cada una y cada tabla reparte las doce como le conviene.
  const COLS_RES = 12;
  const ANCHO_RES = 13.6;
  const wsRes = hoja(wb, marca, 'Resumen', {
    anchos: Array.from({ length: COLS_RES }, () => ANCHO_RES),
    pestana: MENTA,
    titulo: `Cartera de ${nombreCliente}`,
    subtitulo: `Perfil ${nombrePerfil(ficha.perfil)} · Cada cifra la calcula el motor de Hedge (${VERSION_MOTOR}), sin IA`,
    derecha: datosA,
    fijas: 5,
    pie,
  });
  let f = FILAS_CABECERA + 1;

  // Las cifras clave. Con varias carteras, el total y cada una; con una, lo que vale, lo puesto y lo ganado.
  const lista: Tarjeta[] = [];
  if (varias) {
    if (num(resumen.valorTotal) !== null) {
      lista.push({ rotulo: 'Valor total', valor: num(resumen.valorTotal)!, fmt: FMT_EUR, nota: `${carteras.length} carteras · datos a ${fecha(fechaDatos)}` });
    }
    for (const k of carteras.slice(0, 4 - lista.length)) {
      const r = rentabilidadDe(k);
      lista.push({
        rotulo: txt(k.nombre), valor: num(k.valor) ?? '—', fmt: FMT_EUR,
        nota: [servicioDe(k), typeof r?.dinero === 'string' ? `${pct(r.dinero)} ${r.delBanco ? 'en el año' : r.anual ? 'anual' : `en ${r.dias} días`}` : ''].filter(Boolean).join(' · '),
      });
    }
  } else {
    const k = carteras[0]!;
    const r = rentabilidadDe(k);
    lista.push({ rotulo: 'Tu cartera vale', valor: num(k.valor) ?? '—', fmt: FMT_EUR, nota: `${servicioDe(k)} · datos a ${fecha(fechaDatos)}` });
    if (num(k.aportadoNeto) !== null) {
      lista.push({ rotulo: 'Has aportado', valor: num(k.aportadoNeto)!, fmt: FMT_EUR, nota: 'Lo que has puesto, menos lo que has retirado' });
    }
    if (num(k.resultado) !== null) {
      const res = num(k.resultado)!;
      lista.push({
        rotulo: 'Resultado', valor: res, fmt: FMT_EUR_SIGNO, color: colorSigno(res),
        nota: typeof k.sobreAportado === 'string' ? `${pct(k.sobreAportado)} sobre lo aportado` : '',
      });
    }
    if (typeof r?.dinero === 'string' && pctNum(r.dinero) !== null) {
      const v = pctNum(r.dinero)!;
      lista.push({
        rotulo: r.delBanco ? 'Rentabilidad del año' : `Tu dinero (TIR${r.anual ? ' anual' : ''})`,
        valor: v, fmt: FMT_PCT_SIGNO, color: colorSigno(v),
        nota: r.delBanco
          ? 'La que publica tu banco en su informe'
          : [typeof r.productos === 'string' ? `Tus productos (TWR): ${pct(r.productos)}` : '', !r.anual && r.dias ? `en ${r.dias} días` : ''].filter(Boolean).join(' · '),
      });
    }
  }
  f = tarjetas(wsRes, f, lista, 3);

  f = seccion(wsRes, f, COLS_RES, varias ? 'Tus carteras' : 'Tu cartera');
  f = tabla(
    wsRes,
    f,
    [
      { t: 'Cartera', span: 2 }, { t: 'Servicio', span: 2 }, { t: 'Datos a', fmt: FMT_FECHA, der: false },
      { t: 'Valor', fmt: FMT_EUR }, { t: 'Aportado neto', fmt: FMT_EUR }, { t: 'Resultado', fmt: FMT_EUR_SIGNO, signo: true },
      { t: 'Sobre lo aportado', fmt: FMT_PCT_SIGNO, signo: true }, { t: 'Rentabilidad de tu dinero', fmt: FMT_PCT_SIGNO, signo: true },
      { t: 'De tus productos (TWR)', fmt: FMT_PCT_SIGNO, signo: true }, { t: 'Efectivo', fmt: FMT_EUR },
    ],
    carteras.map((k) => {
      const r = rentabilidadDe(k);
      return [
        txt(k.nombre), servicioDe(k), fechaCelda(k.fechaDatos), num(k.valor) ?? '—', num(k.aportadoNeto) ?? '—', num(k.resultado) ?? '—',
        pctNum(k.sobreAportado) ?? '—', pctNum(r?.dinero) ?? '—', pctNum(r?.productos) ?? '—', num(k.efectivo) ?? '—',
      ];
    }),
    varias && num(resumen.valorTotal) !== null ? { total: ['Total', '', '', num(resumen.valorTotal), '', '', '', '', '', ''] } : {},
  );

  // Reparto por clase de activo, con una barra del color de cada clase.
  const conClases = carteras.filter((k) => k.importePorClase && k.porClase);
  if (conClases.length) {
    f = seccion(wsRes, f, COLS_RES, 'Cómo está repartida');
    // Caracteres de la barra cuando el peso es el 100 %: lo que cabe en las columnas que le quedan.
    const largoBarra = varias ? 72 : 96;
    const filasClase: Valor[][] = [];
    const clasesDeFila: string[] = [];
    for (const k of conClases) {
      let primera = true;
      for (const cl of CLASES) {
        const imp = num(k.importePorClase[cl]);
        const peso = pctNum(k.porClase[cl]);
        if (imp === null || (imp === 0 && !peso)) continue;
        const barra = '█'.repeat(Math.max(1, Math.round(Math.max(0, peso ?? 0) * largoBarra)));
        filasClase.push(varias ? [primera ? txt(k.nombre) : '', CLASE[cl], imp, peso, barra] : [CLASE[cl], imp, peso, barra]);
        clasesDeFila.push(cl);
        primera = false;
      }
    }
    const colBarra = varias ? 4 : 3;
    f = tabla(
      wsRes,
      f,
      [
        ...(varias ? [{ t: 'Cartera', span: 2 }] : []),
        { t: 'Clase de activo', span: 2 }, { t: 'Importe', fmt: FMT_EUR }, { t: 'Peso', fmt: FMT_PCT },
        { t: '', span: varias ? 6 : 8 },
      ],
      filasClase,
      { estilo: (i, j) => (j === colBarra ? { color: COLOR_CLASE[clasesDeFila[i]!] ?? GRIS, tam: 9 } : j === colBarra - 3 ? { negrita: true } : undefined) },
    );
  }

  // Costes anuales si hay fichas KID.
  const costesCarteras = (costes?.carteras as Obj[] | undefined)?.filter((c) => c.total) ?? [];
  if (costesCarteras.length) {
    f = seccion(wsRes, f, COLS_RES, 'Lo que te cuestan tus productos al año (según su ficha KID)');
    f = tabla(
      wsRes,
      f,
      [
        { t: 'Cartera', span: 2 }, { t: 'Coste al año', fmt: FMT_EUR }, { t: 'Sobre lo invertido', fmt: FMT_PCT2 },
        { t: '', span: 8, gris: true },
      ],
      costesCarteras.map((c) => [txt(c.nombre), num(c.total), pctNum(c.sobreLoInvertido), 'Ya va descontado del precio de cada producto. No incluye lo que cobre el banco por su servicio.']),
    );
  }

  // Notas en lenguaje claro.
  f = seccion(wsRes, f, COLS_RES, 'Notas');
  const fuentesCliente = await FuentesCliente.crear(ctx.datos, ficha);
  const deDonde = [...new Set(cifrasResumen.filter((c) => /\.valor$/.test(c.id)).flatMap((c) => fuentesCliente.explicar(c).slice(0, 1)))];
  const notaOrigen = para === 'gestora'
    ? 'En la pestaña «Fuentes» están el fichero, las filas, las páginas y los artículos de ley de cada cifra.'
    : deDonde.slice(0, 4).join(' ') || 'Datos del extracto o del informe de cartera de tu banco.';
  const delBanco = carteras.some((k) => rentabilidadDe(k)?.delBanco);
  // Al cliente no se le enseñan ficheros, filas ni páginas (decisión 91): un aviso que los nombra se queda para la gestora.
  const tecnico = /\bp\. ?\d|\bfilas? \d|\.(xlsx|csv|pdf)\b/i;
  const notas = [
    notaOrigen,
    ...(delBanco ? ['En las carteras que llegan solo con el informe del banco, la rentabilidad es la del año que publica el banco.'] : []),
    ...[...avisosTodos]
      .filter((a) => /\(supuesto\)|Valorado al precio|descontados de su precio|sin detalle de movimientos/.test(a))
      .filter((a) => para === 'gestora' || !tecnico.test(a))
      .slice(0, 4),
    'Documento informativo generado por Hedge. No es asesoramiento ni una orden: Hedge nunca ejecuta operaciones.',
  ];
  for (const n of notas) nota(wsRes, f++, COLS_RES, n, Math.floor(COLS_RES * ANCHO_RES * 1.3));

  // ── 2. POSICIONES ────────────────────────────────────────────────────────────
  const todasPos: { cartera: string; p: Obj; esInforme: boolean }[] = [];
  for (const k of carteras) {
    const pos = posPorCartera.get(k.id as string);
    if (!pos?.posiciones?.length) continue;
    const esInforme = pos.fuente === 'informe de cartera del banco';
    for (const p of pos.posiciones as Obj[]) todasPos.push({ cartera: k.nombre as string, p, esInforme });
  }
  if (todasPos.length) {
    const soloInforme = todasPos.every((x) => x.esInforme);
    const algunInforme = todasPos.some((x) => x.esInforme);
    const cols: (Col & { ancho: number })[] = [
      ...(varias ? [{ t: 'Cartera', ancho: 24 }] : []),
      { t: 'Producto', ancho: 52 }, { t: 'ISIN', ancho: 16, gris: true }, { t: 'Clase', ancho: algunInforme ? 30 : 17 },
      { t: soloInforme ? 'Divisa' : algunInforme ? 'Tipo o divisa' : 'Tipo', ancho: 12, gris: true },
      { t: 'Participaciones', ancho: 16, fmt: FMT_PART }, { t: 'Precio', ancho: 14, fmt: FMT_PRECIO },
      { t: soloInforme ? 'Coste' : 'Coste (FIFO)', ancho: 15, fmt: FMT_EUR }, { t: 'Valor', ancho: 16, fmt: FMT_EUR },
      { t: 'Ganancia sin vender', ancho: 17, fmt: FMT_EUR_SIGNO, signo: true },
      { t: soloInforme ? 'Rentabilidad del año' : 'Rentabilidad', ancho: 15, fmt: FMT_PCT_SIGNO, signo: true },
      { t: 'Peso', ancho: 16, fmt: FMT_PCT }, { t: 'Precio del', ancho: 14, fmt: FMT_FECHA, der: true },
    ];
    const off = varias ? 1 : 0;
    let sumaValor = CERO;
    let sumaCoste = CERO;
    let sumaLatente = CERO;
    let hayCoste = false;
    const filasPos = todasPos.map(({ cartera: nomK, p, esInforme }) => {
      const valorN = num(p.valor);
      const costeN = num(p.coste);
      const latN = num(p.latente);
      if (valorN !== null) sumaValor = sumaValor.add(D(p.valor));
      if (costeN !== null) {
        sumaCoste = sumaCoste.add(D(p.coste));
        hayCoste = true;
      }
      if (latN !== null) sumaLatente = sumaLatente.add(D(p.latente));
      const base: Valor[] = [
        txt(esInforme ? p.producto : p.nombre),
        txt(p.isin),
        p.clase && p.clase in CLASE ? CLASE[p.clase as keyof typeof CLASE] : txt(p.grupo),
        esInforme ? txt(p.divisa, 'EUR') : txt(p.tipo),
        num(p.participaciones) ?? '—',
        num(p.precio) ?? '—',
        costeN ?? '—',
        valorN ?? '—',
        latN ?? '—',
        pctNum(esInforme ? p.rentabilidadAnioPct : p.rentabilidad) ?? '—',
        pctNum(p.peso) ?? '—',
        fechaCelda(esInforme ? p.fechaValor : p.fechaPrecio),
      ];
      return varias ? [txt(nomK), ...base] : base;
    });
    const totalPos: Valor[] = [
      `Total: ${todasPos.length} productos`,
      ...(varias ? [''] : []),
      '', '', '', '', '',
      hayCoste ? r2(sumaCoste).toNumber() : '', r2(sumaValor).toNumber(), hayCoste ? r2(sumaLatente).toNumber() : '', '', '', '',
    ];
    // Una columna en la que ningún producto tiene dato (el informe de un banco no trae ISIN ni coste) no se pinta.
    const conDato = cols.map((_k, j) => filasPos.some((fila) => fila[j] !== '—'));
    const quedan = <T,>(lista: T[]) => lista.filter((_x, j) => conDato[j]);
    const colsPos = quedan(cols);
    const wsPos = hoja(wb, marca, 'Posiciones', {
      anchos: colsPos.map((k) => k.ancho),
      pestana: ACENTO,
      titulo: `Posiciones · ${nombreCliente}`,
      subtitulo: `${todasPos.length} productos${varias ? ` en ${carteras.length} carteras` : ''} · Valorados al último precio conocido de cada uno`,
      derecha: datosA,
      fijas: FILAS_CABECERA + 1,
      pie,
    });
    const cab = FILAS_CABECERA + 1;
    tabla(wsPos, cab, colsPos, filasPos.map(quedan), { conFiltro: true, total: quedan(totalPos), estilo: (_i, j) => (j === off ? { negrita: true } : undefined) });
    wsPos.autoFilter = { from: { row: cab, column: MARGEN + 1 }, to: { row: cab + todasPos.length, column: MARGEN + colsPos.length } };
    wsPos.pageSetup.printTitlesRow = `${cab}:${cab}`;
    // En Excel, el peso lleva además una barra dentro de la celda (la mayor llena la celda); en otros programas se ve solo el número.
    const iPeso = colsPos.findIndex((k) => k.t === 'Peso');
    if (iPeso >= 0) {
      const colPeso = letraDe(MARGEN + 1 + iPeso);
      wsPos.addConditionalFormatting({
        ref: `${colPeso}${cab + 1}:${colPeso}${cab + todasPos.length}`,
        rules: [{
          type: 'dataBar', priority: 1, gradient: false, border: false, showValue: true, minLength: 0, maxLength: 100,
          cfvo: [{ type: 'num', value: 0 }, { type: 'max' }],
          color: argb('9BE3C3'),
        } as unknown as ExcelJS.ConditionalFormattingRule],
      });
    }
  }

  // ── 3. MOVIMIENTOS ───────────────────────────────────────────────────────────
  if (movsPorCartera.size) {
    const cols: (Col & { ancho: number })[] = [
      ...(varias ? [{ t: 'Cartera', ancho: 24 }] : []),
      { t: 'Fecha', ancho: 14, fmt: FMT_FECHA, der: false }, { t: 'Tipo', ancho: 19 }, { t: 'Producto', ancho: 52 }, { t: 'ISIN', ancho: 16, gris: true },
      { t: 'Participaciones', ancho: 16, fmt: FMT_PART }, { t: 'Precio', ancho: 14, fmt: FMT_PRECIO }, { t: 'Importe', ancho: 16, fmt: FMT_EUR },
      { t: 'Comisión', ancho: 14, fmt: FMT_EUR_RAYA }, { t: 'Retención', ancho: 14, fmt: FMT_EUR_RAYA },
      ...(para === 'gestora' ? [{ t: 'Fila del extracto', ancho: 13, fmt: '0', gris: true }] : []),
    ];
    let totalFilas = 0;
    for (const m of movsPorCartera.values()) totalFilas += m.movimientos.length;
    const wsMov = hoja(wb, marca, 'Movimientos', {
      anchos: cols.map((k) => k.ancho),
      pestana: '4C7BD9',
      titulo: `Movimientos · ${nombreCliente}`,
      subtitulo: `${totalFilas} movimientos del extracto de tu banco, tal como llegaron`,
      derecha: datosA,
      fijas: FILAS_CABECERA + 1,
      pie,
    });
    const off = varias ? 1 : 0;
    const filasMov: Valor[][] = [];
    for (const k of carteras) {
      const mData = movsPorCartera.get(k.id as string);
      if (!mData) continue;
      for (const m of mData.movimientos) {
        filasMov.push([
          ...(varias ? [txt(k.nombre)] : []),
          fechaCelda(m.fecha),
          txt(m.tipo),
          txt(m.producto),
          txt(m.isin),
          num(m.participaciones) ?? '—',
          num(m.precio) ?? '—',
          num(m.importe) ?? '—',
          num(m.comision) ?? 0,
          num(m.retencion) ?? 0,
          ...(para === 'gestora' ? [m.fila] : []),
        ]);
      }
    }
    const cab = FILAS_CABECERA + 1;
    tabla(wsMov, cab, cols, filasMov, { conFiltro: true, estilo: (_i, j) => (j === off + 1 ? { negrita: true } : undefined) });
    wsMov.autoFilter = { from: { row: cab, column: MARGEN + 1 }, to: { row: cab + totalFilas, column: MARGEN + cols.length } };
    wsMov.pageSetup.printTitlesRow = `${cab}:${cab}`;
  }

  // ── 4. FISCALIDAD ────────────────────────────────────────────────────────────
  if (fiscPorCartera.size) {
    const COLS_FIS = 8;
    const anchosFis = [24, 13, 48, 24, 17, 17, 17, 17];
    const wsFis = hoja(wb, marca, 'Fiscalidad', {
      anchos: anchosFis,
      pestana: 'E0A423',
      titulo: `Impuestos (IRPF del ahorro) · ${nombreCliente}`,
      subtitulo: 'FIFO (LIRPF 37.2) · Traspasos sin tributar (94.1.a) · Regla de recompra (33.5.f y g) · Escala del ahorro (66 y 76)',
      derecha: datosA,
      fijas: 5,
      pie,
    });
    let ff = FILAS_CABECERA;
    const filasFis: Valor[][] = [];
    const ventasTodas: { cartera: string; v: Obj }[] = [];
    const traspasosTodos: { cartera: string; t: Obj }[] = [];
    for (const k of carteras) {
      const fi = fiscPorCartera.get(k.id as string);
      if (!fi) continue;
      filasFis.push([
        txt(k.nombre), num(fi.anio) ?? '—', num(fi.saldo) ?? 0, num(fi.rendimientoNeto) ?? 0, num(fi.base) ?? 0,
        num(fi.cuota) ?? 0, num(fi.retenciones) ?? 0, num(fi.perdidasPendientes) ?? 0,
      ]);
      for (const v of (fi.ventas as Obj[] | undefined) ?? []) ventasTodas.push({ cartera: k.nombre as string, v });
      for (const t of (fi.traspasos as Obj[] | undefined) ?? []) traspasosTodos.push({ cartera: k.nombre as string, t });
    }
    ff = seccion(wsFis, ff, COLS_FIS, varias ? 'El año, cartera a cartera' : 'El año, de un vistazo');
    ff = tabla(
      wsFis,
      ff,
      [
        { t: 'Cartera' }, { t: 'Año', fmt: '0' }, { t: 'Ganancias y pérdidas de ventas', fmt: FMT_EUR_SIGNO, signo: true },
        { t: 'Rendimientos netos', fmt: FMT_EUR_SIGNO, signo: true }, { t: 'Base del ahorro', fmt: FMT_EUR }, { t: 'Cuota estimada', fmt: FMT_EUR },
        { t: 'Retenciones', fmt: FMT_EUR_RAYA }, { t: 'Pérdidas que aún no cuentan', fmt: FMT_EUR_RAYA },
      ],
      filasFis,
      { estilo: (_i, j) => (j === 5 ? { negrita: true } : undefined) },
    );
    if (varias) {
      ff++;
      nota(wsFis, ff++, COLS_FIS, 'La Renta se hace con todas tus carteras juntas: las pérdidas de una compensan las ganancias de otra. Pídele a Hedge «mi borrador de la Renta» para verlo así.', 160);
    }

    if (ventasTodas.length) {
      ff = seccion(wsFis, ff, COLS_FIS, 'Lo que has vendido (FIFO)');
      ff = tabla(
        wsFis,
        ff,
        [
          { t: 'Cartera' }, { t: 'Fecha', fmt: FMT_FECHA, der: false }, { t: 'Producto' }, { t: 'ISIN', gris: true },
          { t: 'Resultado', fmt: FMT_EUR_SIGNO, signo: true }, { t: 'Cuenta este año', fmt: FMT_EUR_SIGNO, signo: true },
          { t: 'Aplazado por recompra', fmt: FMT_EUR_RAYA }, { t: 'Retención', fmt: FMT_EUR_RAYA },
        ],
        ventasTodas.map(({ cartera: nomK, v }) => [
          txt(nomK), fechaCelda(v.fecha), txt(v.producto), txt(v.isin),
          num(v.resultado) ?? 0, num(v.computable) ?? 0, num(v.noComputable) ?? 0, num(v.retencion) ?? 0,
        ]),
      );
    }

    if (traspasosTodos.length) {
      ff = seccion(wsFis, ff, COLS_FIS, 'Traspasos entre fondos (no tributan, LIRPF art. 94.1.a)');
      ff = tabla(
        wsFis,
        ff,
        [
          { t: 'Cartera' }, { t: 'Fecha', fmt: FMT_FECHA, der: false }, { t: 'Fondo de origen' }, { t: 'Fondo de destino', span: 3 },
          { t: 'Importe traspasado', fmt: FMT_EUR }, { t: 'Ganancia que se aplaza', fmt: FMT_EUR_SIGNO, signo: true },
        ],
        traspasosTodos.map(({ cartera: nomK, t }) => [
          txt(nomK), fechaCelda(t.fecha), txt(t.origen), txt(t.destino), num(t.valor) ?? 0, num(t.gananciaAplazada) ?? 0,
        ]),
      );
    }
  }

  // ── 5. FUENTES (SOLO GESTORA) ────────────────────────────────────────────────
  if (para === 'gestora' && cifrasTodas.length) {
    const anchosFue = [46, 17, 62, 46];
    const wsFue = hoja(wb, marca, 'Fuentes', {
      anchos: anchosFue,
      pestana: GRIS,
      titulo: `De dónde sale cada cifra · ${nombreCliente}`,
      subtitulo: 'El fichero, las filas, la página y la norma de cada cifra. Solo para la gestora.',
      derecha: datosA,
      fijas: FILAS_CABECERA + 1,
      pie,
    });
    const vistas = new Set<string>();
    const filasFue: Valor[][] = [];
    const formatos: (string | undefined)[] = [];
    for (const c of cifrasTodas) {
      const fuente = [...new Set(c.evidencias.map(textoEvidencia))].join(' · ');
      const clave = `${c.etiqueta}|${c.valor}|${fuente}`;
      if (vistas.has(clave)) continue;
      vistas.add(clave);
      const enEuros = c.unidad === 'EUR';
      const enPct = c.unidad === '%';
      const valor: Valor = enEuros ? (num(c.valor) ?? c.valor) : enPct ? (pctNum(c.valor) ?? c.valor) : (num(c.valor) ?? c.valor);
      formatos.push(enEuros ? FMT_EUR : enPct ? '0.0#%' : undefined);
      filasFue.push([txt(c.etiqueta), valor, txt(fuente), txt(c.calculo, '')]);
    }
    const cab = FILAS_CABECERA + 1;
    tabla(
      wsFue,
      cab,
      [{ t: 'Cifra' }, { t: 'Valor', der: true }, { t: 'De dónde sale', ajustar: true, gris: true }, { t: 'Cómo se calcula', ajustar: true, gris: true }],
      filasFue,
      { conFiltro: true, estilo: (_i, j) => (j === 0 ? { negrita: true } : undefined) },
    );
    filasFue.forEach((_v, i) => {
      const fmt = formatos[i];
      const c = wsFue.getCell(cab + 1 + i, MARGEN + 2);
      if (fmt && typeof c.value === 'number') c.numFmt = fmt;
    });
    wsFue.autoFilter = { from: { row: cab, column: MARGEN + 1 }, to: { row: cab + filasFue.length, column: MARGEN + 4 } };
    wsFue.pageSetup.printTitlesRow = `${cab}:${cab}`;
  }

  const raw = await wb.xlsx.writeBuffer();
  const buffer = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer);
  return {
    buffer,
    nombreFichero: `Hedge - ${nombreCliente} - ${fechaDatos}.xlsx`,
    fechaDatos,
    hojas: wb.worksheets.map((w) => w.name),
  };
}
