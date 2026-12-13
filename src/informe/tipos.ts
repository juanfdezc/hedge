/**
 * El informe de la cartera, ya decidido: qué dice y con qué cifras, sin saber nada de cómo se pinta. Lo arma
 * `prepararInforme` con las herramientas (sin modelo) y lo pinta `informePdf`. Cada cifra visible apunta a su nota del
 * anexo (el número no se pinta: la cifra es el enlace), y la nota dice de dónde sale y cómo se calcula.
 */

/** Una cifra tal como se ve, con el número de su nota. */
export interface Valor {
  texto: string;
  nota: number;
  /** Para colorear ganancias y pérdidas. */
  tono?: 'positivo' | 'negativo';
}

export type Celda = string | Valor;

export interface Columna {
  titulo: string;
  /** Parte del ancho de la tabla (se reparte en proporción). */
  ancho: number;
  derecha?: boolean;
}

export type Bloque =
  /** Una fila de cifras grandes («tarjetas»). */
  | { tipo: 'cifras'; items: { etiqueta: string; valor: Valor; detalle?: string }[] }
  /** Un párrafo; las cifras van dentro con su nota. */
  | { tipo: 'texto'; partes: Celda[] }
  | { tipo: 'tabla'; columnas: Columna[]; filas: Celda[][]; total?: Celda[]; pie?: Celda[] }
  /**
   * Evolución del valor y de lo aportado. Los números solo sirven para dibujar: salen de cifras del motor y las
   * etiquetas que se leen son `Valor` con su nota.
   */
  | { tipo: 'linea'; puntos: { fecha: string; valor: number; aportado: number }[]; desde?: string; hasta?: string; etiquetaInicio: Valor; etiquetaFin: Valor; nota: number }
  /** Pesos por clase frente a la cartera modelo (si se puede comparar). */
  | { tipo: 'barras'; items: { etiqueta: string; peso: number; texto: Valor; modelo?: number; textoModelo?: Valor }[] }
  /** Citas del calendario del banco, en lenguaje claro y sin cifras. */
  | { tipo: 'citas'; items: { cuando: string; que: string; texto: string }[]; nota: number }
  | { tipo: 'avisos'; textos: string[] };

export interface Seccion {
  titulo: string;
  /** Una línea bajo el título (la cartera, el periodo). */
  subtitulo?: string;
  bloques: Bloque[];
}

/** Una nota del anexo: qué es, cuánto, de dónde sale y cómo se calcula. */
export interface Nota {
  n: number;
  que: string;
  valor?: string;
  /** En palabras, como se lo diría el gestor al cliente. */
  fuentes: string[];
  /** Fichero, filas y páginas: solo en el informe de la gestora. */
  tecnica?: string[];
  calculo?: string;
}

export interface Informe {
  para: 'cliente' | 'gestora';
  titulo: string;
  /** «4.º trimestre de 2026», o «Situación de tus carteras» si no hay movimientos. */
  periodo: string;
  /** «Del 01/10/2026 al 30/10/2026 (último día con datos)». */
  detallePeriodo: string;
  trimestre: string | null;
  cliente: { alias: string; nombre: string; perfil: string; gestora: string | null; carteras: string[] };
  /** Valor de todo lo que tiene, para la portada. */
  valor: Valor;
  /** Lo ganado desde el principio, si se sabe. */
  resultado: Valor | null;
  fechaDatos: string;
  generado: string;
  secciones: Seccion[];
  notas: Nota[];
  versiones: { motor: string; informe: string };
}
