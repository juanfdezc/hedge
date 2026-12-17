import ExcelJS from 'exceljs';
import { CLASE, fecha, perfil as nombrePerfil, SERVICIO } from '../formato';
import { CERO, D, r2, VERSION_MOTOR } from '../motor';
import { type Cifra, type Contexto, ejecutarHerramienta, FuentesCliente, soloDeLaEntidad, textoEvidencia } from '../herramientas';
import { CLASES } from '../herramientas/tipos';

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

const VERDE_OSC = '0B5D3E';
const VERDE_SUAVE = 'EFF7F3';
const VERDE_BORDE = 'D2E5DC';
const TEXTO_OSC = '10201A';
const TEXTO_GRIS = '52635C';
const ROJO = 'B3261E';

const FMT_EUR = '#,##0.00 "€";-#,##0.00 "€";0.00 "€"';
const FMT_PCT = '0.0%';
const FMT_PCT2 = '0.00%';
const FMT_PART = '#,##0.######';
const FMT_PRECIO = '#,##0.0000 "€"';

/** Evita que Excel o Google Sheets interpreten un texto del banco como fórmula (OWASP CSV/Excel injection). */
export function textoSeguroExcel(s: string): string {
  return /^[\s]*[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

const num = (v: unknown): number | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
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

const fechaTxt = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? fecha(v.slice(0, 10)) : '—');

type Obj = Record<string, any>;

function estiloBanner(ws: ExcelJS.Worksheet, cols: number, titulo: string, subtitulo: string) {
  ws.addRow([textoSeguroExcel(titulo)]);
  ws.mergeCells(1, 1, 1, cols);
  const r1 = ws.getRow(1);
  r1.height = 30;
  r1.getCell(1).font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  r1.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${VERDE_OSC}` } };
  r1.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  ws.addRow([textoSeguroExcel(subtitulo)]);
  ws.mergeCells(2, 1, 2, cols);
  const r2 = ws.getRow(2);
  r2.height = 20;
  r2.getCell(1).font = { name: 'Calibri', size: 10, italic: true, color: { argb: `FF${TEXTO_GRIS}` } };
  r2.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${VERDE_SUAVE}` } };
  r2.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  ws.addRow([]);
}

function estiloSeccion(ws: ExcelJS.Worksheet, cols: number, titulo: string) {
  const fila = ws.addRow([textoSeguroExcel(titulo)]);
  ws.mergeCells(fila.number, 1, fila.number, cols);
  fila.height = 22;
  fila.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: `FF${VERDE_OSC}` } };
  fila.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
  fila.getCell(1).border = { bottom: { style: 'thin', color: { argb: `FF${VERDE_BORDE}` } } };
}

function estiloCabecera(fila: ExcelJS.Row, derechas: Set<number>) {
  fila.height = 22;
  fila.eachCell((cell, col) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${VERDE_OSC}` } };
    cell.alignment = { vertical: 'middle', horizontal: derechas.has(col) ? 'right' : 'left' };
  });
}

function estiloFilaDatos(fila: ExcelJS.Row, indice: number, formatos: Record<number, string>, colorearSigno: Set<number> = new Set()) {
  fila.height = 19;
  const par = indice % 2 === 1;
  fila.eachCell((cell, col) => {
    const fmt = formatos[col];
    const esNum = typeof cell.value === 'number';
    let color = TEXTO_OSC;
    if (esNum && colorearSigno.has(col)) {
      color = (cell.value as number) < 0 ? ROJO : (cell.value as number) > 0 ? VERDE_OSC : TEXTO_OSC;
    }
    cell.font = { name: 'Calibri', size: 10, color: { argb: `FF${color}` } };
    if (par) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${VERDE_SUAVE}` } };
    cell.alignment = { vertical: 'middle', horizontal: fmt || esNum ? 'right' : 'left' };
    if (fmt && esNum) cell.numFmt = fmt;
    cell.border = { bottom: { style: 'hair', color: { argb: `FF${VERDE_BORDE}` } } };
  });
}

function estiloTotal(fila: ExcelJS.Row, formatos: Record<number, string>) {
  fila.height = 21;
  fila.eachCell((cell, col) => {
    const fmt = formatos[col];
    const esNum = typeof cell.value === 'number';
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: `FF${TEXTO_OSC}` } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${VERDE_SUAVE}` } };
    cell.alignment = { vertical: 'middle', horizontal: fmt || esNum ? 'right' : 'left' };
    if (fmt && esNum) cell.numFmt = fmt;
    cell.border = {
      top: { style: 'thin', color: { argb: `FF${VERDE_OSC}` } },
      bottom: { style: 'double', color: { argb: `FF${VERDE_OSC}` } },
    };
  });
}

function anchos(ws: ExcelJS.Worksheet, lista: number[]) {
  lista.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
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

  const carteras = (resumen.carteras as Obj[]).filter((k) => !k.sinDatos);
  if (!carteras.length) throw new Error('No hay carteras con datos para exportar.');
  const varias = carteras.length > 1;
  const fechaDatos = carteras.map((k) => k.fechaDatos as string | undefined).filter((f): f is string => !!f).sort().at(-1) ?? hoy;

  // Consultamos las demás herramientas por la única puerta (el guardián).
  const rentPorCartera = new Map<string, Obj>();
  const posPorCartera = new Map<string, Obj>();
  const fiscPorCartera = new Map<string, Obj>();
  const movsPorCartera = new Map<string, { fichero: string; filas: Awaited<ReturnType<typeof ctx.datos.movimientos>> }>();
  const costes = await usar('costes_cartera');

  for (const k of carteras) {
    const id = k.id as string;
    const rent = await usar('rentabilidad', { cartera: id });
    if (rent) rentPorCartera.set(id, rent);
    const pos = await usar('posiciones', { cartera: id });
    if (pos) posPorCartera.set(id, pos);
    const fisc = await usar('fiscalidad', { cartera: id });
    if (fisc) fiscPorCartera.set(id, fisc);
    const movGuard = await usar('movimientos', { cartera: id });
    if (movGuard) {
      const todos = await ctx.datos.movimientos(id);
      if (todos?.movimientos.length) movsPorCartera.set(id, { fichero: todos.fichero, filas: todos });
    }
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Hedge';
  wb.created = new Date(`${hoy}T12:00:00Z`);
  wb.modified = wb.created;

  // ── 1. RESUMEN ───────────────────────────────────────────────────────────────
  const wsRes = wb.addWorksheet('Resumen', { views: [{ state: 'frozen', ySplit: 5 }] });
  const colsRes = 10;
  const perfilTxt = nombrePerfil(ficha.perfil);
  estiloBanner(
    wsRes,
    colsRes,
    `Hedge · Cartera de ${nombreCliente}`,
    `Datos a ${fecha(fechaDatos)} · Perfil ${perfilTxt} · Calculado por el motor determinista (${VERSION_MOTOR}), sin IA`,
  );

  estiloSeccion(wsRes, colsRes, varias ? 'Tus carteras' : 'Resumen de la cartera');
  const cabRes = wsRes.addRow([
    'Cartera', 'Servicio', 'Datos a', 'Valor', 'Aportado neto', 'Resultado', 'Sobre aportado', 'TIR anual', 'TWR anual', 'Efectivo',
  ]);
  estiloCabecera(cabRes, new Set([4, 5, 6, 7, 8, 9, 10]));

  const fmtRes: Record<number, string> = {
    4: FMT_EUR, 5: FMT_EUR, 6: FMT_EUR, 7: FMT_PCT, 8: FMT_PCT, 9: FMT_PCT, 10: FMT_EUR,
  };
  carteras.forEach((k, idx) => {
    const rent = rentPorCartera.get(k.id as string);
    const srv = SERVICIO[k.servicio as keyof typeof SERVICIO] ?? String(k.servicio);
    const srvTxt = k.servicioSupuesto ? `${srv} (supuesto)` : srv;
    const fila = wsRes.addRow([
      txt(k.nombre),
      srvTxt,
      fechaTxt(k.fechaDatos),
      num(k.valor),
      num(k.aportadoNeto) ?? '—',
      num(k.resultado) ?? '—',
      pctNum(k.sobreAportado) ?? '—',
      pctNum(rent?.tirAnual ?? rent?.rentabilidadAnioPct) ?? '—',
      pctNum(rent?.productos?.anual) ?? '—',
      num(k.efectivo) ?? '—',
    ]);
    estiloFilaDatos(fila, idx, fmtRes, new Set([6, 7, 8, 9]));
  });
  if (varias && resumen.valorTotal) {
    const tot = wsRes.addRow(['Total', '', '', num(resumen.valorTotal), '', '', '', '', '', '']);
    estiloTotal(tot, { 4: FMT_EUR });
  }

  // Costes anuales si hay fichas KID.
  const costesCarteras = (costes?.carteras as Obj[] | undefined)?.filter((c) => c.total) ?? [];
  if (costesCarteras.length) {
    wsRes.addRow([]);
    estiloSeccion(wsRes, colsRes, 'Costes anuales estimados de los productos (según ficha KID)');
    const cabC = wsRes.addRow(['Cartera', 'Coste anual', 'Sobre lo invertido con ficha', 'Nota']);
    estiloCabecera(cabC, new Set([2, 3]));
    costesCarteras.forEach((c, idx) => {
      const fila = wsRes.addRow([
        txt(c.nombre),
        num(c.total),
        pctNum(c.sobreLoInvertido),
        'Ya descontados del precio del producto; no incluye comisiones del servicio bancario.',
      ]);
      estiloFilaDatos(fila, idx, { 2: FMT_EUR, 3: FMT_PCT2 });
    });
  }

  // Reparto por clase de activo.
  const conClases = carteras.filter((k) => k.importePorClase && k.porClase);
  if (conClases.length) {
    wsRes.addRow([]);
    estiloSeccion(wsRes, colsRes, 'Reparto por clase de activo');
    const cabCl = wsRes.addRow(varias ? ['Cartera', 'Clase de activo', 'Importe', 'Peso'] : ['Clase de activo', 'Importe', 'Peso']);
    estiloCabecera(cabCl, varias ? new Set([3, 4]) : new Set([2, 3]));
    let rowIdx = 0;
    for (const k of conClases) {
      for (const cl of CLASES) {
        const imp = num(k.importePorClase[cl]);
        const peso = pctNum(k.porClase[cl]);
        if (imp === null || (imp === 0 && (peso === 0 || peso === null))) continue;
        const fila = wsRes.addRow(
          varias
            ? [txt(k.nombre), CLASE[cl], imp, peso]
            : [CLASE[cl], imp, peso],
        );
        estiloFilaDatos(fila, rowIdx++, varias ? { 3: FMT_EUR, 4: FMT_PCT } : { 2: FMT_EUR, 3: FMT_PCT });
      }
    }
  }

  // Notas en lenguaje claro.
  wsRes.addRow([]);
  estiloSeccion(wsRes, colsRes, 'Notas y fuentes');
  const fuentesCliente = await FuentesCliente.crear(ctx.datos, ficha);
  const notaOrigen = para === 'gestora'
    ? 'Consulta la pestaña «Fuentes» para ver el fichero, las filas, las páginas y los artículos de ley de cada cifra.'
    : [...new Set(cifrasTodas.slice(0, 8).flatMap((c) => fuentesCliente.explicar(c)))].slice(0, 4).join(' · ') || 'Datos del extracto o informe de cartera de tu banco.';
  const notas = [
    notaOrigen,
    'Documento informativo generado por Hedge. No constituye asesoramiento ni ejecución de órdenes.',
    ...[...avisosTodos].filter((a) => /\(supuesto\)|Valorado al precio|descontados de su precio|sin detalle de movimientos/.test(a)).slice(0, 4),
  ];
  for (const n of notas) {
    const f = wsRes.addRow([textoSeguroExcel(n)]);
    wsRes.mergeCells(f.number, 1, f.number, colsRes);
    f.getCell(1).font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: `FF${TEXTO_GRIS}` } };
  }
  anchos(wsRes, [28, 22, 13, 16, 16, 15, 15, 13, 13, 14]);

  // ── 2. POSICIONES ────────────────────────────────────────────────────────────
  const todasPos: { cartera: string; p: Obj; esInforme: boolean }[] = [];
  for (const k of carteras) {
    const pos = posPorCartera.get(k.id as string);
    if (!pos?.posiciones?.length) continue;
    const esInforme = pos.fuente === 'informe de cartera del banco';
    for (const p of pos.posiciones as Obj[]) todasPos.push({ cartera: k.nombre as string, p, esInforme });
  }
  if (todasPos.length) {
    const wsPos = wb.addWorksheet('Posiciones', { views: [{ state: 'frozen', ySplit: 4 }] });
    const cols = varias
      ? ['Cartera', 'Producto', 'ISIN', 'Clase / Grupo', 'Tipo', 'Participaciones', 'Precio', 'Coste FIFO', 'Valor', 'Plusvalía latente', 'Rentabilidad', 'Peso', 'Fecha']
      : ['Producto', 'ISIN', 'Clase / Grupo', 'Tipo', 'Participaciones', 'Precio', 'Coste FIFO', 'Valor', 'Plusvalía latente', 'Rentabilidad', 'Peso', 'Fecha'];
    const off = varias ? 1 : 0;
    estiloBanner(wsPos, cols.length, `Posiciones · ${nombreCliente}`, `Datos a ${fecha(fechaDatos)} · ${todasPos.length} productos`);
    const cab = wsPos.addRow(cols);
    estiloCabecera(cab, new Set([6 + off, 7 + off, 8 + off, 9 + off, 10 + off, 11 + off, 12 + off]));

    const fmtPos: Record<number, string> = {
      [5 + off]: FMT_PART,
      [6 + off]: FMT_PRECIO,
      [7 + off]: FMT_EUR,
      [8 + off]: FMT_EUR,
      [9 + off]: FMT_EUR,
      [10 + off]: FMT_PCT,
      [11 + off]: FMT_PCT,
    };

    let sumaValor = CERO;
    let sumaCoste = CERO;
    let sumaLatente = CERO;
    let hayCoste = false;
    todasPos.forEach(({ cartera: nomK, p, esInforme }, idx) => {
      const claseTxt = p.clase && p.clase in CLASE ? CLASE[p.clase as keyof typeof CLASE] : txt(p.grupo);
      const valorN = num(p.valor);
      const costeN = num(p.coste);
      const latN = num(p.latente);
      if (valorN !== null) sumaValor = sumaValor.add(D(p.valor));
      if (costeN !== null) {
        sumaCoste = sumaCoste.add(D(p.coste));
        hayCoste = true;
      }
      if (latN !== null) sumaLatente = sumaLatente.add(D(p.latente));
      const base = [
        txt(esInforme ? p.producto : p.nombre),
        txt(p.isin),
        claseTxt,
        esInforme ? txt(p.divisa, 'EUR') : txt(p.tipo),
        num(p.participaciones) ?? '—',
        num(p.precio) ?? '—',
        costeN ?? '—',
        valorN ?? '—',
        latN ?? '—',
        pctNum(esInforme ? p.rentabilidadAnioPct : p.rentabilidad) ?? '—',
        pctNum(p.peso) ?? '—',
        fechaTxt(esInforme ? p.fechaValor : p.fechaPrecio),
      ];
      const fila = wsPos.addRow(varias ? [txt(nomK), ...base] : base);
      estiloFilaDatos(fila, idx, fmtPos, new Set([9 + off, 10 + off]));
    });
    const totBase: (string | number)[] = [
      'Total posiciones', '', '', '', '', '',
      hayCoste ? r2(sumaCoste).toNumber() : '',
      r2(sumaValor).toNumber(),
      hayCoste ? r2(sumaLatente).toNumber() : '',
      '', '', '',
    ];
    const tot = wsPos.addRow(varias ? ['', ...totBase] : totBase);
    estiloTotal(tot, { [7 + off]: FMT_EUR, [8 + off]: FMT_EUR, [9 + off]: FMT_EUR });
    wsPos.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + todasPos.length, column: cols.length } };
    anchos(wsPos, varias ? [24, 38, 15, 18, 12, 15, 14, 15, 15, 17, 13, 10, 12] : [38, 15, 18, 12, 15, 14, 15, 15, 17, 13, 10, 12]);
  }

  // ── 3. MOVIMIENTOS ───────────────────────────────────────────────────────────
  if (movsPorCartera.size) {
    const wsMov = wb.addWorksheet('Movimientos', { views: [{ state: 'frozen', ySplit: 4 }] });
    const cols: string[] = [
      ...(varias ? ['Cartera'] : []),
      'Fecha', 'Tipo', 'Producto', 'ISIN', 'Participaciones', 'Precio', 'Importe', 'Comisión', 'Retención',
      ...(para === 'gestora' ? ['Fila extracto'] : []),
    ];
    const off = varias ? 1 : 0;
    let totalFilas = 0;
    for (const m of movsPorCartera.values()) totalFilas += m.filas?.movimientos.length ?? 0;
    estiloBanner(wsMov, cols.length, `Movimientos · ${nombreCliente}`, `${totalFilas} movimientos del extracto del banco`);
    const cab = wsMov.addRow(cols);
    estiloCabecera(cab, new Set([5 + off, 6 + off, 7 + off, 8 + off, 9 + off, ...(para === 'gestora' ? [10 + off] : [])]));

    const fmtMov: Record<number, string> = {
      [5 + off]: FMT_PART,
      [6 + off]: FMT_PRECIO,
      [7 + off]: FMT_EUR,
      [8 + off]: FMT_EUR,
      [9 + off]: FMT_EUR,
    };
    let idx = 0;
    for (const k of carteras) {
      const mData = movsPorCartera.get(k.id as string);
      if (!mData?.filas) continue;
      for (const m of mData.filas.movimientos) {
        const fila = wsMov.addRow([
          ...(varias ? [txt(k.nombre)] : []),
          fechaTxt(m.fecha),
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
        estiloFilaDatos(fila, idx++, fmtMov);
      }
    }
    wsMov.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + totalFilas, column: cols.length } };
    anchos(wsMov, [
      ...(varias ? [24] : []),
      12, 18, 36, 15, 15, 14, 15, 13, 13,
      ...(para === 'gestora' ? [13] : []),
    ]);
  }

  // ── 4. FISCALIDAD ────────────────────────────────────────────────────────────
  if (fiscPorCartera.size) {
    const wsFis = wb.addWorksheet('Fiscalidad', { views: [{ state: 'frozen', ySplit: 5 }] });
    const colsFis = 8;
    estiloBanner(
      wsFis,
      colsFis,
      `Fiscalidad (IRPF del ahorro) · ${nombreCliente}`,
      'FIFO (LIRPF 37.2) · Traspasos sin tributar (94.1.a) · Regla de recompra (33.5.f/g) · Escala del ahorro (66 y 76)',
    );
    estiloSeccion(wsFis, colsFis, 'Resumen fiscal por cartera');
    const cabF = wsFis.addRow(['Cartera', 'Año', 'Saldo G/P', 'Rendimientos netos', 'Base del ahorro', 'Cuota estimada', 'Retenciones', 'Pérdidas diferidas']);
    estiloCabecera(cabF, new Set([2, 3, 4, 5, 6, 7, 8]));
    let fIdx = 0;
    const ventasTodas: { cartera: string; v: Obj }[] = [];
    const traspasosTodos: { cartera: string; t: Obj }[] = [];
    for (const k of carteras) {
      const f = fiscPorCartera.get(k.id as string);
      if (!f) continue;
      const fila = wsFis.addRow([
        txt(k.nombre),
        f.anio,
        num(f.saldo) ?? 0,
        num(f.rendimientoNeto) ?? 0,
        num(f.base) ?? 0,
        num(f.cuota) ?? 0,
        num(f.retenciones) ?? 0,
        num(f.perdidasPendientes) ?? 0,
      ]);
      estiloFilaDatos(fila, fIdx++, { 3: FMT_EUR, 4: FMT_EUR, 5: FMT_EUR, 6: FMT_EUR, 7: FMT_EUR, 8: FMT_EUR }, new Set([3, 4]));
      for (const v of (f.ventas as Obj[] | undefined) ?? []) ventasTodas.push({ cartera: k.nombre as string, v });
      for (const t of (f.traspasos as Obj[] | undefined) ?? []) traspasosTodos.push({ cartera: k.nombre as string, t });
    }

    if (ventasTodas.length) {
      wsFis.addRow([]);
      estiloSeccion(wsFis, colsFis, 'Ventas realizadas (FIFO)');
      const cabV = wsFis.addRow(['Cartera', 'Fecha', 'Producto', 'ISIN', 'Resultado FIFO', 'Computable', 'Diferido recompra', 'Retención']);
      estiloCabecera(cabV, new Set([5, 6, 7, 8]));
      ventasTodas.forEach(({ cartera: nomK, v }, idx) => {
        const fila = wsFis.addRow([
          txt(nomK),
          fechaTxt(v.fecha),
          txt(v.producto),
          txt(v.isin),
          num(v.resultado) ?? 0,
          num(v.computable) ?? 0,
          num(v.noComputable) ?? 0,
          num(v.retencion) ?? 0,
        ]);
        estiloFilaDatos(fila, idx, { 5: FMT_EUR, 6: FMT_EUR, 7: FMT_EUR, 8: FMT_EUR }, new Set([5, 6]));
      });
    }

    if (traspasosTodos.length) {
      wsFis.addRow([]);
      estiloSeccion(wsFis, colsFis, 'Traspasos entre fondos (sin tributar, LIRPF art. 94.1.a)');
      const cabT = wsFis.addRow(['Cartera', 'Fecha', 'Fondo origen', 'Fondo destino', 'Importe traspasado', 'Ganancia aplazada']);
      estiloCabecera(cabT, new Set([5, 6]));
      traspasosTodos.forEach(({ cartera: nomK, t }, idx) => {
        const fila = wsFis.addRow([
          txt(nomK),
          fechaTxt(t.fecha),
          txt(t.origen),
          txt(t.destino),
          num(t.valor) ?? 0,
          num(t.gananciaAplazada) ?? 0,
        ]);
        estiloFilaDatos(fila, idx, { 5: FMT_EUR, 6: FMT_EUR }, new Set([6]));
      });
    }
    anchos(wsFis, [24, 12, 32, 24, 17, 17, 17, 17]);
  }

  // ── 5. FUENTES (SOLO GESTORA) ────────────────────────────────────────────────
  if (para === 'gestora' && cifrasTodas.length) {
    const wsFue = wb.addWorksheet('Fuentes', { views: [{ state: 'frozen', ySplit: 4 }] });
    estiloBanner(wsFue, 4, `Trazabilidad técnica · ${nombreCliente}`, 'Fichero, filas, página y norma de cada cifra (uso interno de la gestora)');
    const cab = wsFue.addRow(['Cifra', 'Valor', 'Fuente técnica', 'Cálculo']);
    estiloCabecera(cab, new Set([2]));
    const vistas = new Set<string>();
    let idx = 0;
    for (const c of cifrasTodas) {
      const fuente = [...new Set(c.evidencias.map(textoEvidencia))].join(' · ');
      const clave = `${c.etiqueta}|${c.valor}|${fuente}`;
      if (vistas.has(clave)) continue;
      vistas.add(clave);
      const valTxt = c.unidad === 'EUR' ? `${c.valor} €` : c.unidad === '%' ? `${c.valor} %` : c.valor;
      const fila = wsFue.addRow([txt(c.etiqueta), valTxt, txt(fuente), txt(c.calculo, '')]);
      estiloFilaDatos(fila, idx++, {});
    }
    anchos(wsFue, [44, 16, 48, 38]);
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
