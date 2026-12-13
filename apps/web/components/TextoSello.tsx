import type { ReactNode } from 'react';

/**
 * El texto de una respuesta para la página del sello: párrafos, negritas, listas y tablas, sin nada que se pueda tocar.
 * Los gráficos y los enlaces del chat no se enseñan: fuera del chat no tienen con qué abrirse.
 */
function enLinea(t: string, clave: string): ReactNode[] {
  const limpio = t.replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]*\)/g, '$1');
  return limpio.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((trozo, i) => (trozo.startsWith('**') ? <b key={`${clave}-${i}`}>{trozo.slice(2, -2)}</b> : <span key={`${clave}-${i}`}>{trozo}</span>));
}

const celdas = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function TextoSello({ texto }: { texto: string }) {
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
              {antes.length > 0 && <p>{enLinea(antes.join(' '), `a${i}`)}</p>}
              <div className="sello-tabla">
                <table>
                  <thead><tr>{celdas(lineas[tabla]!).map((c, k) => <th key={k} data-derecha={derecha[k]}>{enLinea(c, `h${i}-${k}`)}</th>)}</tr></thead>
                  <tbody>{filas.map((f, n) => <tr key={n}>{celdas(f).map((c, k) => <td key={k} data-derecha={derecha[k]}>{enLinea(c, `c${i}-${n}-${k}`)}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </div>
          );
        }
        if (lineas.some((l) => /^[-•] /.test(l.trim()))) {
          const cabeza = lineas.filter((l) => !/^[-•] /.test(l.trim()));
          return (
            <div key={i}>
              {cabeza.length > 0 && <p>{enLinea(cabeza.join(' '), `l${i}`)}</p>}
              <ul>{lineas.filter((l) => /^[-•] /.test(l.trim())).map((l, n) => <li key={n}>{enLinea(l.trim().slice(2), `i${i}-${n}`)}</li>)}</ul>
            </div>
          );
        }
        return <p key={i}>{enLinea(lineas.join(' '), `p${i}`)}</p>;
      })}
    </div>
  );
}
