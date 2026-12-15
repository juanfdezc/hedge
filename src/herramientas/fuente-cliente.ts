import type { Movimiento } from '../motor';
import type { Cifra, Datos, Evidencia, FichaCliente } from './tipos';

/**
 * De dónde sale una cifra, dicho como se lo diría el gestor al cliente: «la compra del 18/11/2025 de Vanguard U.S. 500»
 * en lugar de «Movimientos.xlsx · fila 3». La versión técnica (fichero y filas) es para el gestor: `textoEvidencia`.
 */
export class FuentesCliente {
  private constructor(
    /** fichero → fila → movimiento, de todas las carteras del cliente. */
    private filas: Map<string, Map<number, Movimiento>>,
    /** Ficheros de los informes del banco (comité, calendario), para no confundirlos con el informe de su cartera. */
    private informesBanco: Set<string>,
    /** La tabla de fichas de producto (KID) de la entidad. */
    private fichas: string | null = null,
  ) {}

  static async crear(datos: Datos, ficha: FichaCliente): Promise<FuentesCliente> {
    const filas = new Map<string, Map<number, Movimiento>>();
    for (const k of ficha.carteras) {
      const m = await datos.movimientos(k.id);
      if (m) filas.set(m.fichero, new Map(m.movimientos.map((x) => [x.fila, x])));
    }
    const informes = new Set([(await datos.comite())?.fichero, (await datos.calendario())?.fichero].filter((f): f is string => !!f));
    const fichas = (await datos.fichasProducto?.())?.fichero ?? null;
    return new FuentesCliente(filas, informes, fichas);
  }

  /** Una línea por evidencia, sin repetir. */
  explicar(c: Cifra): string[] {
    return [...new Set(c.evidencias.map((e) => this.una(e)))];
  }

  private una(e: Evidencia): string {
    switch (e.tipo) {
      case 'excel': {
        if (e.fichero === this.fichas) return 'La ficha oficial del producto (el KID que publica su gestora y tiene tu banco).';
        const t = this.movimientos(e.fichero, e.filas);
        return `Tu extracto del banco: ${t}${t.endsWith('…') ? '' : '.'}`;
      }
      case 'pdf': if (/^subido-[a-f0-9]{12}\.pdf$/.test(e.fichero)) return `El documento que subiste (la ficha de un fondo o la propuesta de tu banco), página ${e.pagina}.`;
        // La copia que hizo su asistente (decisión 95): Hedge no vio el original.
        if (/^Copia de tu asistente - .+\.pdf$/.test(e.fichero)) {
          return `Lo copió tu asistente de «${e.fichero.replace(/^Copia de tu asistente - /, '').replace(/\.pdf$/, '')}»: Hedge no vio el original, solo comprobó que las posiciones suman el total que dice.`;
        }
        return this.informesBanco.has(e.fichero) || /^\d{2}_/.test(e.fichero)
        ? `Informe del banco «${nombreInforme(e.fichero)}».`
        : 'El informe de tu cartera que manda el banco.';
      case 'norma': return `Lo que dice la ley: ${e.texto}.`;
      case 'supuesto': return `Estimación de Hedge: ${e.texto.replace(/\.$/, '')}.`;
      case 'entidad': return `Lo que nos ha pasado tu banco: ${e.texto.replace(/\.$/, '')}.`;
      case 'publico': return `${e.organismo === 'INE' ? 'El Instituto Nacional de Estadística (INE)' : e.organismo === 'BCE' ? 'El Banco Central Europeo (BCE)' : e.organismo}: ${e.texto}.`;
      case 'apuntado': return `${e.quien === 'cliente' ? 'Lo apuntaste tú' : e.quien === 'gestora' ? 'Lo apuntó tu gestora' : 'Lo apuntó tu banco'}: ${e.texto.replace(/\.$/, '')}.`;
    }
  }

  private movimientos(fichero: string, filas: number[]): string {
    const idx = this.filas.get(fichero);
    const ms = filas.map((f) => idx?.get(f)).filter((m): m is Movimiento => !!m).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.fila - b.fila);
    if (!ms.length) return filas.length === 1 ? 'un movimiento' : `${filas.length} movimientos`;
    if (ms.length <= 3) return ms.map(describir).join(', ').replace(/, ([^,]*)$/, ' y $1');
    return `${ms.length} movimientos, del ${fechaEs(ms[0]!.fecha)} al ${fechaEs(ms.at(-1)!.fecha)}`;
  }
}

const fechaEs = (iso: string) => iso.split('-').reverse().join('/');

const QUE: Record<string, string> = {
  Compra: 'la compra', Venta: 'la venta', Ingreso: 'la aportación', Retirada: 'la retirada',
  'Traspaso entrada': 'el traspaso de entrada', 'Traspaso salida': 'el traspaso de salida',
  Dividendo: 'el dividendo', Cupón: 'el cupón', Interés: 'el interés', Comisión: 'la comisión',
  Desdoblamiento: 'el desdoblamiento', 'Posición inicial': 'la posición inicial',
};

/** «la compra del 18/11/2025 de Vanguard U.S. 500 Stock Index Fund…». */
function describir(m: Movimiento): string {
  const que = QUE[m.tipo] ?? m.tipo.toLowerCase();
  const de = m.isin && m.producto ? ` de ${corto(m.producto)}` : '';
  return `${que} del ${fechaEs(m.fecha)}${de}`;
}

/** Un nombre de producto largo, cortado por una palabra entera. */
function corto(nombre: string, max = 36): string {
  if (nombre.length <= max + 4) return nombre;
  let out = '';
  for (const w of nombre.split(/\s+/)) {
    if (`${out} ${w}`.trim().length > max) break;
    out = `${out} ${w}`.trim();
  }
  return `${out || nombre.slice(0, max)}…`;
}

/** «04_Orvenza_Comite_Inversiones_18nov2026.pdf» → «Orvenza Comite Inversiones 18nov2026». */
function nombreInforme(fichero: string): string {
  return fichero.replace(/\.pdf$/i, '').replace(/^\d{2}_/, '').replace(/_/g, ' ');
}
