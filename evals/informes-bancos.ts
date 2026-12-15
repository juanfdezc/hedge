import Decimal from 'decimal.js';
import PDFDocument from 'pdfkit';
import { azar, type Azar, isinCon } from './generador';

/**
 * Informes de cartera en PDF de bancos inventados, para probar que Hedge lee el de cualquier banco y no solo el de
 * Orvenza (decisión 94). Cada banco tiene su maqueta: columnas, idioma, formato de los números, grupos, subtotales, una
 * tabla que sigue en la página siguiente o dos carteras con su total. Las posiciones salen de una semilla y se guardan
 * como «verdad», para comparar lo leído al céntimo. Los bancos, los productos y los ISIN son inventados (el dígito de
 * control cuadra). Los bytes son estables.
 *
 * Y los rotos: una fila que no suma su total, unos títulos por un precio que no dan su valor y un informe sin totales.
 * Ninguno se puede dar por bueno: el lector tiene que decir qué tabla, en qué página y por qué.
 */

export type ClaseVerdad = 'renta_variable' | 'renta_fija' | 'liquidez';

export interface PosicionVerdad {
  nombre: string;
  isin: string | null;
  clase: ClaseVerdad;
  /** Como texto con sus decimales; null en una cuenta. */
  titulos: string | null;
  precio: string | null;
  divisa: string;
  /** En la divisa del producto. */
  valorDivisa: string;
  /** En euros. */
  valor: string;
}

export interface CarteraVerdad {
  nombre: string;
  servicio: 'asesorada' | 'no_asesorada' | 'discrecional' | null;
  posiciones: PosicionVerdad[];
  valor: string;
}

export interface InformeVerdad {
  fecha: string;
  carteras: CarteraVerdad[];
  total: string;
}

export type Banco = 'mirlo' | 'northgate' | 'lumiere' | 'sierra' | 'zorzal';
/** Los bancos cuyas columnas el lector reconoce por su nombre. */
export const BANCOS: Banco[] = ['mirlo', 'northgate', 'lumiere', 'sierra'];
/** Un banco con las columnas en alemán, palabras que el lector no conoce: las tiene que reconocer por sus cifras. */
export const BANCO_DESCONOCIDO: Banco = 'zorzal';
export type Rotura = 'suma' | 'titulos' | 'sin_total';
export const ROTURAS: Rotura[] = ['suma', 'titulos', 'sin_total'];

/** Un tipo de cambio fijo del día del informe: un euro son 1,0850 dólares. */
export const USD_POR_EUR = new Decimal('1.0850');

const FONDOS_RV = ['Atalaya Renta Variable Global FI', 'Mirador Acciones Europa FI', 'Horizonte Tecnología Global FI', 'Brezo Small Caps Europa FI', 'Cumbre Dividendo Sostenible FI'];
const FONDOS_RF = ['Sierra Bonos Euro Corto Plazo FI', 'Albufera Renta Fija Flexible FI', 'Duna Deuda Pública Euro FI', 'Caliza Crédito Corporativo Grado de Inversión FI'];
const ACCIONES = ['Acciones Mirador Energía', 'Acciones Ribera Telecom', 'Acciones Vela Navegación', 'Acciones Peña Infraestructuras'];
const ACCIONES_USD = ['Northwind Robotics Inc.', 'Bluepeak Software Corp.'];
const CUENTAS = ['Cuenta corriente', 'Cuenta de efectivo'];

const d2 = (x: Decimal) => x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

function isinInventado(a: Azar, pais: string): string {
  let cuerpo = pais;
  for (let i = 0; i < 9; i++) cuerpo += String(a.entero(0, 9));
  return isinCon(cuerpo);
}

function posicion(a: Azar, nombre: string, clase: ClaseVerdad, divisa = 'EUR', pais = 'ES'): PosicionVerdad {
  if (clase === 'liquidez') {
    const v = d2(new Decimal(a.entre(500, 9000)));
    return { nombre, isin: null, clase, titulos: null, precio: null, divisa: 'EUR', valorDivisa: v.toFixed(2), valor: v.toFixed(2) };
  }
  const esAccion = /^Acciones|Inc\.|Corp\./.test(nombre);
  const titulos = esAccion ? new Decimal(a.entero(10, 300)) : new Decimal(a.entre(15, 800)).toDecimalPlaces(3);
  const precio = new Decimal(a.entre(6, 180)).toDecimalPlaces(esAccion ? 2 : 4);
  const valorDivisa = d2(titulos.mul(precio));
  const valor = divisa === 'EUR' ? valorDivisa : d2(valorDivisa.div(USD_POR_EUR));
  return {
    nombre, isin: isinInventado(a, pais), clase, titulos: titulos.toFixed(esAccion ? 0 : 3), precio: precio.toFixed(esAccion ? 2 : 4), divisa,
    valorDivisa: valorDivisa.toFixed(2), valor: valor.toFixed(2),
  };
}

function cartera(a: Azar, nombre: string, servicio: CarteraVerdad['servicio'], n: { rv: number; rf: number; acciones: number; usd: number }): CarteraVerdad {
  const posiciones = [
    ...a.mezclar(ACCIONES).slice(0, n.acciones).map((x) => posicion(a, x, 'renta_variable')),
    ...a.mezclar(ACCIONES_USD).slice(0, n.usd).map((x) => posicion(a, x, 'renta_variable', 'USD', 'US')),
    ...a.mezclar(FONDOS_RV).slice(0, n.rv).map((x) => posicion(a, x, 'renta_variable', 'EUR', a.uno(['ES', 'LU', 'IE']))),
    ...a.mezclar(FONDOS_RF).slice(0, n.rf).map((x) => posicion(a, x, 'renta_fija', 'EUR', a.uno(['ES', 'LU', 'FR']))),
    posicion(a, a.uno(CUENTAS), 'liquidez'),
  ];
  const valor = posiciones.reduce((s, p) => s.add(p.valor), new Decimal(0));
  return { nombre, servicio, posiciones, valor: valor.toFixed(2) };
}

/** La cartera de un cliente inventado, para un banco. Sierra trae dos carteras; Northgate, muchas posiciones (dos páginas). */
export function informeInventado(semilla: number, banco: Banco): InformeVerdad {
  const a = azar(semilla * 7919 + [...BANCOS, BANCO_DESCONOCIDO].indexOf(banco));
  const carteras = banco === 'sierra'
    ? [cartera(a, 'Cartera asesorada', 'asesorada', { rv: 2, rf: 2, acciones: 1, usd: 0 }), cartera(a, 'Cartera de gestión discrecional', 'discrecional', { rv: 3, rf: 2, acciones: 0, usd: 0 })]
    : banco === 'northgate'
      ? [cartera(a, 'Cartera', null, { rv: 5, rf: 4, acciones: 4, usd: 2 })]
      : [cartera(a, 'Cartera', null, { rv: a.entero(1, 3), rf: a.entero(1, 3), acciones: a.entero(0, 2), usd: banco === 'mirlo' ? 1 : 0 })];
  const total = carteras.reduce((s, k) => s.add(k.valor), new Decimal(0));
  return { fecha: '2026-11-30', carteras, total: total.toFixed(2) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cómo escribe los números cada banco.

type Estilo = 'es' | 'en' | 'fr';
function numero(valor: string, decimales: number, estilo: Estilo): string {
  const [ent, dec] = new Decimal(valor).abs().toFixed(decimales).split('.');
  const miles = estilo === 'es' ? '.' : estilo === 'en' ? ',' : ' ';
  const entero = ent!.replace(/\B(?=(\d{3})+(?!\d))/g, miles);
  const signo = new Decimal(valor).isNeg() ? '-' : '';
  return signo + (dec ? `${entero}${estilo === 'en' ? '.' : ','}${dec}` : entero);
}
const decimalesDe = (s: string | null) => (s?.split('.')[1]?.length ?? 0);

interface Columna {
  titulo: string | [string, string];
  ancho: number;
  derecha?: boolean;
  celda: (p: PosicionVerdad, k: CarteraVerdad) => string;
}

interface Maqueta {
  estilo: Estilo;
  cabecera: string[];
  columnas: Columna[];
  grupos: 'titulos' | 'columna' | 'ninguno';
  nombreGrupo: Record<ClaseVerdad, string>;
  /** «Total Renta variable», «Subtotal Equities»… */
  totalGrupo: (g: string) => string;
  totalCartera: (k: CarteraVerdad, varias: boolean) => string;
  totalInforme: string | null;
  /** Cuántas filas caben en una página antes de seguir en la siguiente. */
  filasPorPagina: number;
  pie: (n: number) => string;
}

function maqueta(banco: Banco): Maqueta {
  const peso = (est: Estilo) => (p: PosicionVerdad, k: CarteraVerdad) => numero(new Decimal(p.valor).div(k.valor).mul(100).toFixed(2), 2, est);
  switch (banco) {
    case 'mirlo':
      return {
        estilo: 'es', cabecera: ['# Banco Mirlo', 'Informe de posición de su cartera', 'Titular: cliente de prueba · Contrato 0049-0012-77', 'Fecha de valoración: 30/11/2026'],
        columnas: [
          { titulo: 'Valor', ancho: 150, celda: (p) => p.nombre },
          { titulo: 'ISIN', ancho: 80, celda: (p) => p.isin ?? '' },
          { titulo: 'Títulos', ancho: 50, derecha: true, celda: (p) => (p.titulos ? numero(p.titulos, decimalesDe(p.titulos), 'es') : '') },
          { titulo: 'Cotización', ancho: 55, derecha: true, celda: (p) => (p.precio ? numero(p.precio, decimalesDe(p.precio), 'es') : '') },
          { titulo: 'Div.', ancho: 28, celda: (p) => p.divisa },
          { titulo: ['Valoración', '(EUR)'], ancho: 70, derecha: true, celda: (p) => numero(p.valor, 2, 'es') },
          { titulo: '% Cartera', ancho: 45, derecha: true, celda: peso('es') },
        ],
        grupos: 'titulos', nombreGrupo: { renta_variable: 'Renta variable', renta_fija: 'Renta fija', liquidez: 'Liquidez' },
        totalGrupo: (g) => `Total ${g}`, totalCartera: () => 'Total cartera', totalInforme: null, filasPorPagina: 40, pie: (n) => `Banco Mirlo · Página ${n}`,
      };
    case 'northgate':
      return {
        estilo: 'en', cabecera: ['# Northgate Private Bank', 'Portfolio statement', 'Valuation date: 30 November 2026', 'All values in EUR unless stated otherwise.'],
        columnas: [
          { titulo: 'Security', ancho: 140, celda: (p) => p.nombre.replace(/^Acciones /, '') },
          { titulo: 'ISIN', ancho: 78, celda: (p) => p.isin ?? '' },
          { titulo: 'Quantity', ancho: 52, derecha: true, celda: (p) => (p.titulos ? numero(p.titulos, decimalesDe(p.titulos), 'en') : '') },
          { titulo: 'Price', ancho: 52, derecha: true, celda: (p) => (p.precio ? numero(p.precio, decimalesDe(p.precio), 'en') : '') },
          { titulo: 'Ccy', ancho: 26, celda: (p) => p.divisa },
          { titulo: ['Market value', '(local)'], ancho: 62, derecha: true, celda: (p) => numero(p.valorDivisa, 2, 'en') },
          { titulo: ['Market value', '(EUR)'], ancho: 62, derecha: true, celda: (p) => numero(p.valor, 2, 'en') },
          { titulo: 'Weight %', ancho: 40, derecha: true, celda: peso('en') },
        ],
        grupos: 'titulos', nombreGrupo: { renta_variable: 'Equities', renta_fija: 'Fixed income', liquidez: 'Cash' },
        totalGrupo: (g) => `Subtotal ${g}`, totalCartera: () => 'Total portfolio', totalInforme: null, filasPorPagina: 11, pie: (n) => `Northgate Private Bank · Page ${n}`,
      };
    case 'lumiere':
      return {
        estilo: 'fr', cabecera: ['# Banque Lumière', 'Relevé de portefeuille', 'Situation au 30/11/2026'],
        columnas: [
          { titulo: 'Désignation', ancho: 150, celda: (p) => p.nombre },
          { titulo: 'Code ISIN', ancho: 80, celda: (p) => p.isin ?? '' },
          { titulo: "Classe d'actif", ancho: 62, celda: (p) => ({ renta_variable: 'Actions', renta_fija: 'Obligations', liquidez: 'Liquidités' })[p.clase] },
          { titulo: 'Quantité', ancho: 50, derecha: true, celda: (p) => (p.titulos ? numero(p.titulos, decimalesDe(p.titulos), 'fr') : '') },
          { titulo: 'Cours', ancho: 50, derecha: true, celda: (p) => (p.precio ? numero(p.precio, decimalesDe(p.precio), 'fr') : '') },
          { titulo: ['Valorisation', 'EUR'], ancho: 68, derecha: true, celda: (p) => numero(p.valor, 2, 'fr') },
          { titulo: 'Poids', ancho: 40, derecha: true, celda: peso('fr') },
        ],
        grupos: 'columna', nombreGrupo: { renta_variable: 'Actions', renta_fija: 'Obligations', liquidez: 'Liquidités' },
        totalGrupo: (g) => `Total ${g}`, totalCartera: () => 'Total du portefeuille', totalInforme: null, filasPorPagina: 40, pie: (n) => `Banque Lumière — page ${n}`,
      };
    case 'zorzal':
      return {
        estilo: 'es', cabecera: ['# Privatbank Zorzal', 'Depotauszug', 'Stand: 30.11.2026'],
        columnas: [
          { titulo: 'Bezeichnung', ancho: 150, celda: (p) => p.nombre },
          { titulo: 'Kennnummer', ancho: 80, celda: (p) => p.isin ?? '' },
          { titulo: 'Stück', ancho: 55, derecha: true, celda: (p) => (p.titulos ? numero(p.titulos, decimalesDe(p.titulos), 'es') : '') },
          { titulo: 'Kurs', ancho: 55, derecha: true, celda: (p) => (p.precio ? numero(p.precio, decimalesDe(p.precio), 'es') : '') },
          { titulo: 'Kurswert', ancho: 75, derecha: true, celda: (p) => numero(p.valor, 2, 'es') },
          { titulo: 'Anteil', ancho: 45, derecha: true, celda: peso('es') },
        ],
        grupos: 'titulos', nombreGrupo: { renta_variable: 'Aktien und Fonds', renta_fija: 'Renten', liquidez: 'Konten' },
        totalGrupo: (g) => `Summe ${g}`, totalCartera: () => 'Gesamtsumme', totalInforme: null, filasPorPagina: 40, pie: (n) => `Privatbank Zorzal · Seite ${n}`,
      };
    case 'sierra':
      return {
        estilo: 'es', cabecera: ['# Caja Sierra', 'Posición global de sus inversiones', 'Datos a 30 de noviembre de 2026'],
        columnas: [
          { titulo: 'Producto', ancho: 120, celda: (p) => p.nombre },
          { titulo: 'Participaciones', ancho: 70, derecha: true, celda: (p) => (p.titulos ? numero(p.titulos, decimalesDe(p.titulos), 'es') : '') },
          { titulo: ['Valor', 'liquidativo'], ancho: 60, derecha: true, celda: (p) => (p.precio ? numero(p.precio, decimalesDe(p.precio), 'es') : '') },
          { titulo: 'Importe', ancho: 75, derecha: true, celda: (p) => numero(p.valor, 2, 'es') },
          { titulo: 'Peso', ancho: 45, derecha: true, celda: peso('es') },
        ],
        grupos: 'ninguno', nombreGrupo: { renta_variable: '', renta_fija: '', liquidez: '' },
        totalGrupo: () => '', totalCartera: (k) => `Total ${k.nombre}`, totalInforme: 'Patrimonio total', filasPorPagina: 40, pie: (n) => `Caja Sierra · ${n}`,
      };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// El PDF.

const ORDEN: ClaseVerdad[] = ['renta_variable', 'renta_fija', 'liquidez'];

/** El informe de un banco en PDF. Con `rotura`, uno que no se puede dar por bueno. */
export function informeBancoPdf(verdad: InformeVerdad, banco: Banco, rotura?: Rotura): Promise<Uint8Array> {
  const m = maqueta(banco);
  return new Promise((ok, mal) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 40, left: 40, right: 40, bottom: 10 }, info: { CreationDate: new Date('2026-12-01T00:00:00Z'), ModDate: new Date('2026-12-01T00:00:00Z'), Producer: 'faro', Creator: 'faro' } });
    const bytes: Buffer[] = [];
    doc.on('data', (b: Buffer) => bytes.push(b));
    doc.on('end', () => ok(new Uint8Array(Buffer.concat(bytes))));
    doc.on('error', mal);

    const izquierda = 40;
    let y = 40;
    let pagina = 1;
    let filasEnPagina = 0;
    const xs: number[] = [];
    m.columnas.reduce((x, c) => (xs.push(x), x + c.ancho + 6), izquierda);
    const anchoTabla = xs.at(-1)! + m.columnas.at(-1)!.ancho - izquierda;
    const fmt = (v: string) => numero(v, 2, m.estilo);
    let rotas = false;

    const texto = (t: string, x: number, ancho: number, derecha = false, negrita = false) => {
      doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
      doc.text(t, x, y, { width: ancho, align: derecha ? 'right' : 'left', lineBreak: true });
      return doc.heightOfString(t, { width: ancho });
    };
    const pie = () => {
      doc.font('Helvetica').fontSize(7).text(m.pie(pagina), izquierda, 812, { width: anchoTabla, lineBreak: false });
    };
    const cabeceraTabla = () => {
      let alto = 0;
      m.columnas.forEach((c, i) => {
        const t = Array.isArray(c.titulo) ? c.titulo.join('\n') : c.titulo;
        alto = Math.max(alto, texto(t, xs[i]!, c.ancho, c.derecha, true));
      });
      y += alto + 4;
      doc.moveTo(izquierda, y - 2).lineTo(izquierda + anchoTabla, y - 2).lineWidth(0.5).stroke();
    };
    const nuevaPagina = () => {
      pie();
      doc.addPage();
      pagina++;
      y = 40;
      filasEnPagina = 0;
      cabeceraTabla();
    };
    const fila = (celdas: string[], negrita = false) => {
      if (filasEnPagina >= m.filasPorPagina) nuevaPagina();
      let alto = 0;
      m.columnas.forEach((c, i) => (alto = Math.max(alto, texto(celdas[i] ?? '', xs[i]!, c.ancho, c.derecha && i > 0, negrita))));
      y += alto + 3;
      filasEnPagina++;
    };
    const totalEn = (etiqueta: string, valor: string) => {
      if (rotura === 'sin_total') return;
      const celdas = m.columnas.map(() => '');
      celdas[0] = etiqueta;
      // El total va en la columna del valor en euros; en Northgate, también en la de la divisa no tiene sentido: solo en euros.
      const i = m.columnas.findIndex((c) => /EUR|Valoraci|Valorisation|Importe|Kurswert/.test(Array.isArray(c.titulo) ? c.titulo.join(' ') : c.titulo));
      celdas[i] = fmt(valor);
      fila(celdas, true);
    };

    for (const l of m.cabecera) {
      doc.font(l.startsWith('# ') ? 'Helvetica-Bold' : 'Helvetica').fontSize(l.startsWith('# ') ? 14 : 9).text(l.replace(/^# /, ''), izquierda, y, { width: 500 });
      y = doc.y + 4;
    }
    y += 8;

    for (const k of verdad.carteras) {
      const varias = verdad.carteras.length > 1;
      if (varias) {
        doc.font('Helvetica-Bold').fontSize(11).text(k.nombre, izquierda, y, { width: 500 });
        y = doc.y + 6;
      }
      cabeceraTabla();
      const filasDe = (ps: PosicionVerdad[]) => {
        for (const p of ps) {
          const celdas = m.columnas.map((c) => c.celda(p, k));
          if (!rotas && rotura === 'suma' && p.clase === 'renta_variable') {
            // Una fila con 100,00 € de más: su grupo ya no suma su total.
            const i = m.columnas.findIndex((c) => /Valoraci|EUR|Valorisation|Importe|Kurswert/.test(Array.isArray(c.titulo) ? c.titulo.join(' ') : c.titulo));
            celdas[i] = fmt(new Decimal(p.valor).add(100).toFixed(2));
            rotas = true;
          }
          if (!rotas && rotura === 'titulos' && p.titulos && p.divisa === 'EUR') {
            // Un precio que no es el suyo: los títulos por el precio ya no dan su valor.
            const i = m.columnas.findIndex((c) => /Cotizaci|Price|Cours|liquidativo|Kurs$/.test(Array.isArray(c.titulo) ? c.titulo.join(' ') : c.titulo));
            celdas[i] = numero(new Decimal(p.precio!).mul('1.1').toFixed(decimalesDe(p.precio)), decimalesDe(p.precio), m.estilo);
            rotas = true;
          }
          fila(celdas);
        }
      };
      if (m.grupos === 'titulos') {
        for (const c of ORDEN) {
          const ps = k.posiciones.filter((p) => p.clase === c);
          if (!ps.length) continue;
          if (filasEnPagina >= m.filasPorPagina - 1) nuevaPagina();
          doc.font('Helvetica-Bold').fontSize(9).text(m.nombreGrupo[c], izquierda, y, { width: 200 });
          y += 13;
          filasDe(ps);
          totalEn(m.totalGrupo(m.nombreGrupo[c]), ps.reduce((s, p) => s.add(p.valor), new Decimal(0)).toFixed(2));
          y += 4;
        }
      } else {
        filasDe(ORDEN.flatMap((c) => k.posiciones.filter((p) => p.clase === c)));
      }
      totalEn(m.totalCartera(k, varias), k.valor);
      y += 14;
    }
    if (m.totalInforme) totalEn(m.totalInforme, verdad.total);
    y += 10;
    doc.font('Helvetica').fontSize(7).text('Este documento es informativo. Las valoraciones son a precios de cierre de la fecha indicada.', izquierda, y, { width: 500 });
    pie();
    doc.end();
  });
}

/** Un nombre de fichero como lo pondría cada banco. */
export const ficheroDe = (banco: Banco, semilla: number, rotura?: Rotura) =>
  `${{ mirlo: 'Banco Mirlo posicion', northgate: 'Northgate statement', lumiere: 'Lumiere releve', sierra: 'Caja Sierra posicion global', zorzal: 'Zorzal Depotauszug' }[banco]} ${semilla}${rotura ? ` (${rotura})` : ''}.pdf`;
