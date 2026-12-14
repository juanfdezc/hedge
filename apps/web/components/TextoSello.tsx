import type { ReactNode } from 'react';

/** Cómo se pinta un trozo de texto corrido (para que una página haga tocables sus cifras) y qué va detrás de un bloque. */
export interface PintarSello {
  trozo?: (texto: string, clave: string, bloque: number) => ReactNode;
  tras?: (bloque: number) => ReactNode;
}

/**
 * El texto de una respuesta fuera del chat: párrafos, negritas, listas y tablas. Los gráficos y los enlaces del chat no se
 * enseñan: fuera del chat no tienen con qué abrirse. Sin `pintar` no hay nada que se pueda tocar.
 */
function enLinea(t: string, clave: string, bloque: number, pintar?: PintarSello): ReactNode[] {
  const limpio = t.replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]*\)/g, '$1');
  const trozo = (x: string, k: string) => (pintar?.trozo ? pintar.trozo(x, k, bloque) : x);
  return limpio.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((x, i) => (x.startsWith('**') ? <b key={`${clave}-${i}`}>{trozo(x.slice(2, -2), `${clave}-${i}`)}</b> : <span key={`${clave}-${i}`}>{trozo(x, `${clave}-${i}`)}</span>));
}

const celdas = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function TextoSello({ texto, pintar }: { texto: string; pintar?: PintarSello }) {
  const bloques = texto.replace(/```grafico\n[^\n]*\n```/g, '').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className="sello-texto">
      {bloques.map((b, i) => {
        const lineas = b.split('\n');
        const tabla = lineas.findIndex((l, k) => l.trim().startsWith('|') && /^\|[\s:|-]+\|$/.test(lineas[k + 1]?.trim() ?? ''));
        if (tabla >= 0) {
          const antes = lineas.slice(0, tabla);
          const filas = lineas.slice(tabla + 2).filter((l) => l.trim().startsWith('|'));
          const derecha = celdas(lineas[tabla + 1]!).map((c) => c.endsWith(':'));
          return (
            <div key={i}>
              {antes.length > 0 && <p>{enLinea(antes.join(' '), `a${i}`, i, pintar)}</p>}
              <div className="sello-tabla">
                <table>
                  <thead><tr>{celdas(lineas[tabla]!).map((c, k) => <th key={k} data-derecha={derecha[k]}>{enLinea(c, `h${i}-${k}`, i, pintar)}</th>)}</tr></thead>
                  <tbody>{filas.map((f, n) => <tr key={n}>{celdas(f).map((c, k) => <td key={k} data-derecha={derecha[k]}>{enLinea(c, `c${i}-${n}-${k}`, i, pintar)}</td>)}</tr>)}</tbody>
                </table>
              </div>
              {pintar?.tras?.(i)}
            </div>
          );
        }
        if (lineas.some((l) => /^[-•] /.test(l.trim()))) {
          const cabeza = lineas.filter((l) => !/^[-•] /.test(l.trim()));
          return (
            <div key={i}>
              {cabeza.length > 0 && <p>{enLinea(cabeza.join(' '), `l${i}`, i, pintar)}</p>}
              <ul>{lineas.filter((l) => /^[-•] /.test(l.trim())).map((l, n) => <li key={n}>{enLinea(l.trim().slice(2), `i${i}-${n}`, i, pintar)}</li>)}</ul>
              {pintar?.tras?.(i)}
            </div>
          );
        }
        return pintar?.tras ? <div key={i}><p>{enLinea(lineas.join(' '), `p${i}`, i, pintar)}</p>{pintar.tras(i)}</div> : <p key={i}>{enLinea(lineas.join(' '), `p${i}`, i, pintar)}</p>;
      })}
    </div>
  );
}
