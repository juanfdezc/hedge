import { eur, pct } from 'faro/formato';

/** Una cifra guardada (valor y unidad) como se lee en el texto: «28.910,04 €», «20,8 %», «3,1 puntos». */
export const formaCifra = (c: { valor: string; unidad: string }) =>
  c.unidad === 'EUR' ? eur(c.valor) : c.unidad === '%' ? pct(c.valor) : c.unidad === 'pp' ? `${c.valor.replace('.', ',')} puntos` : `${c.valor.replace('.', ',')}${c.unidad && c.unidad !== 'nivel' ? ` ${c.unidad}` : ''}`;
