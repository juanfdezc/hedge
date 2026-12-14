/**
 * El texto que llega de fuera (lo que escribe alguien, lo que trae un PDF) y que Hedge va a guardar.
 * Postgres no guarda dos cosas que JavaScript sí lleva en un texto: el carácter nulo y medio emoji (una mitad de un par
 * suelta, que sale al cortar un texto por la mitad de un emoji). Con esto no llegan a la puerta.
 */

/** El texto sin caracteres nulos y sin mitades sueltas de un par (se cambian por «�»). */
export function textoLimpio(s: string): string {
  return NO_GUARDABLE.test(s) ? s.replace(SUELTA, '\ufffd').replaceAll('\u0000', '') : s;
}
/** Una mitad de un par sin su otra mitad. */
const SUELTA = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const NO_GUARDABLE = /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** Los primeros `n` caracteres, sin partir un emoji por la mitad. */
export function cortar(s: string, n: number): string {
  if (s.length <= n) return s;
  const c = s.charCodeAt(n - 1);
  return s.slice(0, c >= 0xd800 && c <= 0xdbff ? n - 1 : n);
}

/** Lo mismo, por dentro de un valor JSON: cada texto, limpio (también las claves). Lo que ya está limpio vuelve tal cual. */
export function limpiarTextos<T>(x: T): T {
  if (typeof x === 'string') return textoLimpio(x) as T;
  if (Array.isArray(x)) {
    let cambia = false;
    const out = x.map((v) => {
      const l = limpiarTextos(v);
      cambia ||= l !== v;
      return l;
    });
    return cambia ? (out as T) : x;
  }
  if (x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype) {
    let cambia = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x)) {
      const [lk, lv] = [textoLimpio(k), limpiarTextos(v)];
      cambia ||= lk !== k || lv !== v;
      out[lk] = lv;
    }
    return cambia ? (out as T) : x;
  }
  return x;
}
