/**
 * El icono del conector: el seto de Hedge, el mismo que `apps/web/app/icon.svg` (un test lo comprueba). Va en la
 * presentación del servidor (`serverInfo.icons`, especificación 2025-11-25): como data URI, que no depende de la red, y,
 * si se conoce la dirección pública de la web, también por su URL, para los asistentes que solo aceptan https.
 */
export const ICONO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3fd39a"/><stop offset="1" stop-color="#0b8457"/></linearGradient></defs><path fill="url(#g)" d="M10 46c-5 0-8-4-7-9 1-4 4-6 7-6-1-6 4-11 10-10 2-6 9-9 15-6 4-4 12-3 15 3 6 0 10 5 9 11 3 2 4 6 2 10-1 4-5 7-9 7H10z"/><rect x="8" y="46" width="48" height="10" rx="4" fill="#0a6b47"/><circle cx="25" cy="33" r="6" fill="#fff"/><circle cx="41" cy="33" r="6" fill="#fff"/><circle cx="26.5" cy="34" r="3" fill="#06140e"/><circle cx="42.5" cy="34" r="3" fill="#06140e"/></svg>';

export function iconosDelServidor(publica = process.env.FARO_URL_PUBLICA): { src: string; mimeType: string; sizes: string[] }[] {
  const enLinea = { src: `data:image/svg+xml;base64,${Buffer.from(ICONO_SVG).toString('base64')}`, mimeType: 'image/svg+xml', sizes: ['any'] };
  const base = publica?.trim().replace(/\/+$/, '');
  return base && /^https:\/\//.test(base) ? [{ src: `${base}/icon.svg`, mimeType: 'image/svg+xml', sizes: ['any'] }, enLinea] : [enLinea];
}
