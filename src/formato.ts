/** Formato español a partir de los textos del motor ("28910.04"). Sin pasar por number: el dinero no pierde céntimos. */
function partir(v: string) {
  const neg = v.startsWith('-');
  const [ent = '0', dec = ''] = (neg ? v.slice(1) : v).split('.');
  return { neg, ent: ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.'), dec };
}

/** 28910.04 → { entero: "28.910", resto: ",04 €" }, para pintar los céntimos en gris. */
export function eurPartes(v: string, signo = false) {
  const { neg, ent, dec } = partir(v);
  return { entero: `${neg ? '−' : signo ? '+' : ''}${ent}`, resto: `,${(dec + '00').slice(0, 2)} €` };
}

export const eur = (v: string, signo = false) => {
  const p = eurPartes(v, signo);
  return `${p.entero}${p.resto}`;
};

/** "79.0" → "79,0 %". */
export const pct = (v: string) => {
  const { neg, ent, dec } = partir(v);
  return `${neg ? '−' : ''}${ent}${dec ? `,${dec}` : ''} %`;
};

/** Un nivel de mercado tal cual, sin unidad: "7340.53" → "7.340,53", "159" → "159". */
export const nivel = (v: string) => {
  const { neg, ent, dec } = partir(v);
  return `${neg ? '−' : ''}${ent}${dec ? `,${dec}` : ''}`;
};

/** "2026-10-30" → "30/10/2026". */
export const fecha = (iso: string) => iso.split('-').reverse().join('/');

export const SERVICIO = { asesorada: 'Asesorada', no_asesorada: 'No asesorada', discrecional: 'Discrecional' } as const;
export const CLASE = { liquidez: 'Liquidez', renta_fija: 'Renta fija', renta_variable: 'Renta variable', alternativos: 'Alternativos', oro: 'Oro' } as const;

/** El perfil tal como lo escribe el banco ("dinamico") y como se lee ("Dinámico"). */
export function perfil(p: string): string {
  const t = ({ conservador: 'Conservador', moderado: 'Moderado', dinamico: 'Dinámico', agresivo: 'Agresivo', decidido: 'Decidido' } as Record<string, string>)[p.toLowerCase()];
  return t ?? p[0]!.toUpperCase() + p.slice(1);
}
