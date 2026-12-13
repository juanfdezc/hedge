import PDFDocument from 'pdfkit';

/**
 * Documentos de fondos inventados, para probar `leerDocumentoFondo` sin depender de los de una gestora de verdad: un KID de
 * PRIIPs en español y en inglés (con las frases del Reglamento Delegado 2017/653), un KIID de UCITS, una ficha comercial y
 * un PDF que no es de un fondo. Los fondos y los ISIN son inventados (el dígito de control cuadra). Los bytes son estables.
 */

export interface KidInventado {
  nombre: string;
  isin: string;
  gestora: string;
  riesgo: number;
  plazo: number;
  /** Porcentajes como se escriben en el documento ("1,25"). */
  corrientes: string;
  operacion: string;
  entrada: string | null;
  salida: string | null;
  rendimiento: string | null;
  fecha: string;
  objetivo: string;
  divisa?: string;
}

function pdf(paginas: string[][]): Promise<Uint8Array> {
  return new Promise((ok, mal) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { CreationDate: new Date('2026-01-01T00:00:00Z'), ModDate: new Date('2026-01-01T00:00:00Z'), Producer: 'faro', Creator: 'faro' } });
    const trozos: Buffer[] = [];
    doc.on('data', (b: Buffer) => trozos.push(b));
    doc.on('end', () => ok(new Uint8Array(Buffer.concat(trozos))));
    doc.on('error', mal);
    paginas.forEach((lineas, i) => {
      if (i) doc.addPage();
      for (const l of lineas) doc.font(l.startsWith('# ') ? 'Helvetica-Bold' : 'Helvetica').fontSize(l.startsWith('# ') ? 12 : 9).text(l.replace(/^# /, ''), { width: 495 });
    });
    doc.end();
  });
}

export function kidEspanol(k: KidInventado): Promise<Uint8Array> {
  return pdf([[
    '# Documento de datos fundamentales',
    'Finalidad: este documento le proporciona información fundamental sobre este producto de inversión. No se trata de material comercial.',
    '# Producto',
    `Nombre del producto: ${k.nombre}`,
    `Código ISIN: ${k.isin}`,
    `Productor del PRIIP: ${k.gestora}`,
    'Para más información llame al 900 000 000. La CNMV es responsable de la supervisión de la gestora en relación con este documento.',
    `Fecha de elaboración del documento de datos fundamentales: ${k.fecha}`,
    '# ¿Qué es este producto?',
    'Tipo: fondo de inversión armonizado (UCITS).',
    `Plazo: el fondo no tiene fecha de vencimiento.${k.divisa ? ` Divisa del fondo: ${k.divisa}.` : ''}`,
    `Objetivos: ${k.objetivo}`,
    'Inversor minorista al que va dirigido: inversores con conocimientos básicos que puedan soportar pérdidas.',
    '# ¿Qué riesgos corro y qué podría obtener a cambio?',
    'Indicador de riesgo',
    '1 2 3 4 5 6 7',
    `El indicador de riesgo presupone que usted mantendrá el producto durante ${k.plazo} años.`,
    `Hemos clasificado este producto en la clase de riesgo ${k.riesgo} en una escala de 7.`,
  ], [
    '# ¿Cuáles son los costes?',
    'Composición de los costes',
    'Costes únicos de entrada o salida',
    `Costes de entrada ${k.entrada ? `${k.entrada} % del importe que pagará usted al realizar esta inversión.` : 'No cobramos comisión de entrada.'}`,
    `Costes de salida ${k.salida ? `${k.salida} % de su inversión antes de que se le pague.` : 'No cobramos comisión de salida por este producto.'}`,
    'Costes corrientes detraídos cada año',
    `Comisiones de gestión y otros costes administrativos o de funcionamiento ${k.corrientes} % del valor de su inversión al año. Se trata de una estimación basada en los costes reales del último año.`,
    `Costes de operación ${k.operacion} % del valor de su inversión al año.`,
    'Costes accesorios detraídos en condiciones específicas',
    `Comisiones de rendimiento ${k.rendimiento ? `${k.rendimiento} % de la rentabilidad por encima de su índice de referencia.` : 'No hay comisión de rendimiento para este producto.'}`,
    '# ¿Cuánto tiempo debo mantener la inversión y puedo retirar el dinero de manera anticipada?',
    `Período de mantenimiento recomendado: ${k.plazo} años`,
  ]]);
}

export function kidIngles(k: KidInventado): Promise<Uint8Array> {
  return pdf([[
    '# Key Information Document',
    'Purpose: this document provides you with key information about this investment product. It is not marketing material.',
    '# Product',
    `Product name: ${k.nombre}`,
    `ISIN: ${k.isin}`,
    `Manufacturer: ${k.gestora}`,
    `Date of production: ${k.fecha}`,
    '# What is this product?',
    `Objectives: ${k.objetivo}`,
    'Intended retail investor: investors who can bear capital losses.',
    '# What are the risks and what could I get in return?',
    `The risk indicator assumes you keep the product for ${k.plazo} years.`,
    `We have classified this product as ${k.riesgo} out of 7, which is a medium risk class.`,
    '# What are the costs?',
    `Entry costs ${k.entrada ? `${k.entrada.replace(',', '.')}% of the amount you pay in when entering this investment.` : 'We do not charge an entry fee.'}`,
    `Exit costs ${k.salida ? `${k.salida.replace(',', '.')}% of your investment before it is paid out to you.` : 'We do not charge an exit fee for this product.'}`,
    `Management fees and other administrative or operating costs ${k.corrientes.replace(',', '.')}% of the value of your investment per year.`,
    `Transaction costs ${k.operacion.replace(',', '.')}% of the value of your investment per year.`,
    `Performance fees ${k.rendimiento ? `${k.rendimiento.replace(',', '.')}% of the outperformance.` : 'There is no performance fee for this product.'}`,
    `Recommended holding period: ${k.plazo} years`,
  ]]);
}

export function kiid(k: KidInventado): Promise<Uint8Array> {
  return pdf([[
    '# Datos fundamentales para el inversor',
    `${k.nombre} (ISIN ${k.isin}), gestionado por ${k.gestora}.`,
    '# Objetivos y política de inversión',
    k.objetivo,
    '# Perfil de riesgo y remuneración',
    `El fondo pertenece a la categoría ${k.riesgo} porque invierte en valores cuyo precio varía.`,
    `Recomendación: este fondo puede no ser adecuado para inversores que prevean retirar su dinero en un plazo inferior a ${k.plazo} años.`,
    '# Gastos',
    `Gastos de entrada ${k.entrada ?? '0,00'} %`,
    `Gastos de salida ${k.salida ?? '0,00'} %`,
    `Gastos corrientes ${k.corrientes} %`,
    `Comisión de rentabilidad ${k.rendimiento ? `${k.rendimiento} %` : 'ninguna'}`,
    `Los datos fundamentales para el inversor son exactos a ${k.fecha}.`,
  ]]);
}

export function fichaComercial(k: KidInventado): Promise<Uint8Array> {
  return pdf([[
    `# ${k.nombre}`,
    'Ficha mensual · noviembre de 2026',
    `ISIN ${k.isin} · Gestora: ${k.gestora}`,
    '# Filosofía de inversión',
    k.objetivo,
    `Comisión de gestión ${k.corrientes} %`,
    `Nivel de riesgo: ${k.riesgo} de 7`,
  ]]);
}

export function noEsUnFondo(): Promise<Uint8Array> {
  return pdf([['# Factura', 'Concepto: reparación de la caldera.', 'Total: 120,00 €']]);
}

/** Tres fondos inventados con estilos distintos, para los tests y los evals. */
export const FONDOS_INVENTADOS: Record<'valor' | 'calidad' | 'indice', KidInventado> = {
  valor: {
    nombre: 'Atalaya Valor Internacional FI', isin: 'ES0000000010', gestora: 'Atalaya Gestión SGIIC', riesgo: 5, plazo: 5,
    corrientes: '1,75', operacion: '0,12', entrada: null, salida: null, rendimiento: null, fecha: '30/09/2026', divisa: 'EUR',
    objetivo: 'El fondo invierte en renta variable internacional siguiendo una filosofía de inversión en valor: compra acciones de compañías que cotizan por debajo de su valor intrínseco, con un margen de seguridad.',
  },
  calidad: {
    nombre: 'Northwind Global Quality Fund I EUR Acc', isin: 'LU0000000017', gestora: 'Northwind Asset Management S.A.', riesgo: 4, plazo: 5,
    corrientes: '0,95', operacion: '0,04', entrada: '3,00', salida: null, rendimiento: null, fecha: '15/07/2026',
    objetivo: 'The fund aims to achieve long-term growth of capital by investing in equities of high quality companies with sustainable competitive advantages and high returns on capital.',
  },
  indice: {
    nombre: 'Faro Índice Europa FI', isin: 'ES0000000028', gestora: 'Gestora Índice SGIIC', riesgo: 4, plazo: 5,
    corrientes: '0,20', operacion: '0,02', entrada: null, salida: null, rendimiento: null, fecha: '01/03/2026',
    objetivo: 'El fondo tiene como objetivo replicar la rentabilidad del índice MSCI Europe mediante réplica física, invirtiendo en las acciones que lo componen. Gestión pasiva.',
  },
};
