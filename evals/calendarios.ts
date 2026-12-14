import PDFDocument from 'pdfkit';

/**
 * Calendarios de eventos de un banco, inventados, para probar que Hedge los lee solo (decisión 80). Cada uno con otra
 * maqueta: columnas en otro sitio, otros títulos de cabecera, celdas de varias líneas. Los bytes son estables.
 */

export type FilaCalendario = [cuando: string, evento: string, esperamos: string, impacto: string] | string;

export interface MaquetaCalendario {
  banco: string;
  /** «14 de diciembre de 2026»: la fecha de publicación, en la primera página. */
  fecha: string;
  cabecera?: [string, string, string, string];
  /** Dónde empieza cada columna (puntos). */
  columnas?: [number, number, number, number];
  /** En qué página va la tabla (1 o 2). */
  pagina?: 1 | 2;
  fuente?: number;
}

export function calendarioBanco(filas: FilaCalendario[], m: MaquetaCalendario): Promise<Uint8Array> {
  return new Promise((ok, mal) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { CreationDate: new Date('2026-01-01T00:00:00Z'), ModDate: new Date('2026-01-01T00:00:00Z'), Producer: 'faro', Creator: 'faro' } });
    const trozos: Buffer[] = [];
    doc.on('data', (b: Buffer) => trozos.push(b));
    doc.on('end', () => ok(new Uint8Array(Buffer.concat(trozos))));
    doc.on('error', mal);
    const x = m.columnas ?? [50, 126, 292, 444];
    const fin = 545;
    const ancho = (i: number) => (x[i + 1] ?? fin) - x[i]! - 10;
    const pt = m.fuente ?? 9;
    doc.font('Helvetica-Bold').fontSize(16).text(`${m.banco} · Calendario de eventos y riesgos`, 50, 60);
    doc.font('Helvetica').fontSize(10).text(`Estrategia de inversión · ${m.fecha}`, 50, 84);
    doc.fontSize(9).text('Documento de ejemplo, inventado para probar Hedge. Las previsiones son del comité de inversiones del banco y pueden cambiar.', 50, 104, { width: 495 });
    if ((m.pagina ?? 1) === 2) {
      doc.text('Las citas que pueden mover las carteras en los próximos meses, y qué espera el comité de cada una, en la página siguiente.', 50, 140, { width: 495 });
      doc.addPage();
    }
    let y = (m.pagina ?? 1) === 2 ? 70 : 150;
    doc.font('Helvetica-Bold').fontSize(11).text('Calendario de los próximos meses', 50, y - 26);
    doc.font('Helvetica-Bold').fontSize(pt);
    (m.cabecera ?? ['Fecha', 'Evento', 'Qué esperamos', 'Impacto en carteras']).forEach((t, i) => doc.text(t, x[i]!, y, { width: ancho(i), lineBreak: false }));
    y += pt + 12;
    for (const f of filas) {
      if (typeof f === 'string') {
        doc.font('Helvetica-Bold').fontSize(pt - 1).text(f.toUpperCase(), x[0]!, y, { lineBreak: false });
        y += pt + 12;
        continue;
      }
      doc.font('Helvetica').fontSize(pt);
      const alto = Math.max(...f.map((t, i) => doc.heightOfString(t, { width: ancho(i) })));
      f.forEach((t, i) => doc.font(i === 0 ? 'Helvetica-Bold' : 'Helvetica').text(t, x[i]!, y, { width: ancho(i) }));
      y += alto + 13;
    }
    doc.font('Helvetica').fontSize(8).text('Fuente: comité de inversiones. Fechas sujetas a cambios.', 50, y + 6, { width: 495 });
    doc.end();
  });
}

/**
 * El calendario siguiente de Orvenza (inventado), publicado tras la reunión de la Fed de diciembre. Cuatro citas van
 * escritas igual que en el informe del reto; el BCE cambia de previsión y hay dos reuniones nuevas, de enero y febrero.
 */
export const CALENDARIO_DICIEMBRE: FilaCalendario[] = [
  'Diciembre de 2026',
  ['Mediados de dic.', 'Banco de Inglaterra y Banco de Japón', 'BoE espera; BoJ podría subir', 'Yen: riesgo de movimiento brusco'],
  ['16 dic.', 'Comité de Inversiones de Orvenza', 'Revisión de la matriz tras la Fed', 'Posibles ajustes de duración y EE. UU.'],
  ['17 dic.', 'Reunión del BCE y nuevas proyecciones', 'Subida al 2,75 %; ya la vemos como la última del ciclo', 'Positivo para la duración: preparamos el tramo 2'],
  ['Antes de fin de año', 'Votación del presupuesto francés de 2027', 'Aprobación con dificultad, ahorro de 54.000 millones', 'Prima de riesgo francesa; contagio a periferia'],
  'Primer trimestre de 2027',
  ['27 ene.', 'Reunión de la Fed', 'Pausa en el 4,00-4,25 % tras la subida de diciembre', 'Apoya los plazos cortos en dólares'],
  ['Inicio de feb.', 'Lagarde deja la presidencia del BCE', 'Sucesor continuista', 'Bajo, salvo sorpresa en el nombramiento'],
  ['4 feb.', 'Reunión del BCE', 'Sin cambios; primera reunión con la nueva presidencia', 'Bajo, salvo sorpresa en el mensaje'],
  ['Marzo', 'Reuniones de la Fed y del BCE', 'Últimas subidas del ciclo: Fed 4,25-4,50 %, BCE 3,00 %', 'Tramo 3 de duración si se confirma el techo'],
  ['Todo el trimestre', 'Negociaciones EE. UU. e Irán; tráfico en Ormuz', 'Acuerdo parcial; el estrecho sigue abierto', 'Brent: riesgo en los dos sentidos'],
];
export const MAQUETA_DICIEMBRE: MaquetaCalendario = { banco: 'Orvenza', fecha: '14 de diciembre de 2026', pagina: 2 };
export const FICHERO_DICIEMBRE = 'Orvenza Calendario de eventos (diciembre 2026).pdf';

/** Otro banco, otra maqueta: otros títulos, columnas más estrechas, fechas con barra y con el año, tabla en la primera página. */
export const CALENDARIO_OTRO_BANCO: FilaCalendario[] = [
  ['12/01/2027', 'IPC de diciembre en EE. UU.', 'Inflación subyacente estable', 'Bonos del Tesoro a corto plazo'],
  ['27 de enero de 2027', 'Reunión de la Reserva Federal', 'Sin cambios en los tipos', 'Dólar y bolsas de EE. UU.'],
  ['Finales de febrero', 'Resultados de las grandes tecnológicas', 'Beneficios al alza, guías prudentes', 'Renta variable de EE. UU.'],
  ['18 mar.', 'Reunión del Banco de Inglaterra', 'Primera bajada del año', 'Deuda británica y libra'],
];
export const MAQUETA_OTRO_BANCO: MaquetaCalendario = {
  banco: 'Banco Atalaya', fecha: '05/01/2027', cabecera: ['Cuándo', 'Cita', 'Previsión de la casa', 'Efecto en las carteras'], columnas: [50, 150, 300, 430], pagina: 1, fuente: 8,
};
