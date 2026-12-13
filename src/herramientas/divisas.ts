/** En qué monedas invierte cada producto del catálogo (datos/ref/divisas-productos.json; decisión 67). */
export interface DivisaProducto {
  /** indice: lo dice la definición del índice que sigue; pais: pesos por país del índice; cotizacion: el activo cotiza en esa moneda. */
  base: 'indice' | 'pais' | 'cotizacion';
  organismo: string;
  fecha: string;
  texto: string;
  url: string;
  /** Divisa (o «Otras») → peso en %. */
  pesos: Record<string, string>;
  nota?: string;
}

export interface DivisasProductos {
  fuente: string;
  productos: Record<string, DivisaProducto>;
}

export const NOMBRE_DIVISA: Record<string, string> = {
  EUR: 'euro', USD: 'dólar estadounidense', GBP: 'libra esterlina', CHF: 'franco suizo', JPY: 'yen', SEK: 'corona sueca', DKK: 'corona danesa',
  NOK: 'corona noruega', CAD: 'dólar canadiense', AUD: 'dólar australiano', HKD: 'dólar de Hong Kong', CNY: 'yuan', Otras: 'otras monedas', Varias: 'varias monedas, también el euro',
};

/** «Dólar USA», «US Dollar», «$»… → código ISO. Lo que no reconoce, tal cual. */
export function codigoDivisa(s: string): string {
  const x = s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  if (/^[a-z]{3}$/.test(x)) return x.toUpperCase();
  const tabla: [RegExp, string][] = [
    [/euro|€/, 'EUR'], [/(dolar|dollar).*(canad)|canad/, 'CAD'], [/(dolar|dollar).*(austral)|austral/, 'AUD'], [/hong ?kong/, 'HKD'],
    [/dolar|dollar|usd|\$/, 'USD'], [/libra|sterling|pound|gbp/, 'GBP'], [/franco|franc|chf/, 'CHF'], [/yen|jpy/, 'JPY'],
    [/corona sueca|swedish|sek/, 'SEK'], [/corona danesa|danish|dkk/, 'DKK'], [/corona noruega|norwegian|nok/, 'NOK'], [/yuan|renminbi|cny/, 'CNY'],
    [/otra|other|resto/, 'Otras'],
  ];
  return tabla.find(([re]) => re.test(x))?.[1] ?? s.trim();
}
