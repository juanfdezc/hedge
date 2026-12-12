'use client';

import { eur, pct } from 'faro/formato';

/** Lo que el chat sabe de una cifra citada: su valor y, al tocarla, su fuente. */
export interface CifraDelGrafico { id: string; etiqueta: string; valor: string; unidad: string }
interface Serie { nombre: string; cifras: (string | null)[] }
export interface DefGrafico { tipo: 'barras' | 'linea'; titulo: string; unidad: 'EUR' | '%'; etiquetas: string[]; series: Serie[]; nota?: string }

const COLORES = ['var(--violeta)', 'var(--cian)', 'var(--gris-claro)'];
const texto = (v: string, u: string) => (u === 'EUR' ? eur(v) : pct(v));
/** Para los ejes: «28.910 €» sin céntimos. */
const corto = (n: number, u: string) => (u === 'EUR' ? `${eur(Math.round(n).toFixed(2)).replace(/,00 €$/, ' €')}` : `${Math.round(n)} %`);

/**
 * Un gráfico de una respuesta de Faro. No trae números: trae ids de cifras del motor, y aquí se buscan entre las cifras
 * del turno. Cada barra o punto abre la fuente de su cifra. Si falta alguna cifra (la respuesta aún llega), espera.
 */
export function Grafico<C extends CifraDelGrafico>({ def, cifras, alCitar }: { def: DefGrafico; cifras: C[]; alCitar: (c: C) => void }) {
  const porId = new Map(cifras.map((c) => [c.id, c]));
  const faltan = def.series.some((s) => s.cifras.some((id) => id && !porId.has(id)));
  if (faltan) return <div className="grafico-chat cargando">Preparando el gráfico…</div>;
  const valor = (id: string | null) => (id ? porId.get(id)! : null);
  return (
    <figure className="grafico-chat" aria-label={def.titulo}>
      <figcaption>
        <b>{def.titulo}</b>
        {def.series.length > 1 && (
          <span className="leyenda">
            {def.series.map((s, i) => <span key={s.nombre}><i style={{ background: COLORES[i] }} />{s.nombre}</span>)}
          </span>
        )}
      </figcaption>
      {def.tipo === 'barras' ? <Barras def={def} valor={valor} alCitar={alCitar} /> : <Linea def={def} valor={valor} alCitar={alCitar} />}
      {def.nota && <p className="nota">{def.nota}</p>}
    </figure>
  );
}

function Barras<C extends CifraDelGrafico>({ def, valor, alCitar }: { def: DefGrafico; valor: (id: string | null) => C | null; alCitar: (c: C) => void }) {
  const max = Math.max(...def.series.flatMap((s) => s.cifras.map((id) => Math.abs(Number(valor(id)?.valor ?? 0)))), 1e-9);
  return (
    <div className="barras">
      {def.etiquetas.map((e, j) => (
        <div key={e} className="fila">
          <span className="cat">{e}</span>
          <div className="grupo">
            {def.series.map((s, i) => {
              const c = valor(s.cifras[j] ?? null);
              const n = c ? Math.abs(Number(c.valor)) : 0;
              return (
                <div key={s.nombre} className="pista">
                  {c ? (
                    <button
                      className="barra-g" title={`${s.nombre} · ${c.etiqueta}`} onClick={() => alCitar(c)}
                      style={{ width: `max(${(n / max) * 100}%, 3px)`, background: COLORES[i], animationDelay: `${(j * def.series.length + i) * 60}ms` }}
                    />
                  ) : <span className="sin">—</span>}
                  {c && <span className="valor">{texto(c.valor, def.unidad)}</span>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function Linea<C extends CifraDelGrafico>({ def, valor, alCitar }: { def: DefGrafico; valor: (id: string | null) => C | null; alCitar: (c: C) => void }) {
  const W = 640, H = 220, IZ = 64, DE = 16, AR = 14, AB = 30;
  const todos = def.series.flatMap((s) => s.cifras.map((id) => valor(id)).filter((c): c is C => !!c).map((c) => Number(c.valor)));
  // Un poco de aire por arriba y por abajo, y el eje en números redondos.
  const rango = Math.max(...todos) - Math.min(...todos) || Math.abs(todos[0] ?? 1) || 1;
  let paso = Math.pow(10, Math.floor(Math.log10(rango)));
  if (rango / paso < 2) paso /= 5;
  else if (rango / paso < 4) paso /= 2;
  const min = Math.floor(Math.min(...todos) / paso) * paso;
  const max = Math.ceil(Math.max(...todos) / paso) * paso;
  const n = def.etiquetas.length;
  const x = (j: number) => IZ + (n === 1 ? 0 : (j * (W - IZ - DE)) / (n - 1));
  const y = (v: number) => AR + (1 - (v - min) / (max - min || 1)) * (H - AR - AB);
  const marcas = [min, (min + max) / 2, max];
  const cada = Math.ceil(n / 6);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="linea" role="img">
      {marcas.map((m) => (
        <g key={m}>
          <line x1={IZ} x2={W - DE} y1={y(m)} y2={y(m)} stroke="var(--linea)" />
          <text x={IZ - 8} y={y(m) + 4} textAnchor="end" className="eje">{corto(m, def.unidad)}</text>
        </g>
      ))}
      {def.etiquetas.map((e, j) => ((j % cada === 0 && n - 1 - j >= cada) || j === n - 1) && (
        <text key={e} x={x(j)} y={H - 8} textAnchor={j === 0 ? 'start' : j === n - 1 ? 'end' : 'middle'} className="eje">{e}</text>
      ))}
      {def.series.map((s, i) => {
        const pts = s.cifras.map((id, j) => ({ j, c: valor(id) })).filter((p): p is { j: number; c: C } => !!p.c);
        const d = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.j).toFixed(1)},${y(Number(p.c.valor)).toFixed(1)}`).join(' ');
        return (
          <g key={s.nombre}>
            {i === 0 && pts.length > 1 && (
              <path className="area" d={`${d} L${x(pts.at(-1)!.j)},${H - AB} L${x(pts[0]!.j)},${H - AB} Z`} fill={COLORES[i]} />
            )}
            <path className="trazo" d={d} fill="none" stroke={COLORES[i]} strokeWidth={i === 0 ? 3 : 2} strokeDasharray={i === 0 ? undefined : '6 5'} pathLength={i === 0 ? 1 : undefined} />
            {pts.map((p) => (
              <circle
                key={p.j} cx={x(p.j)} cy={y(Number(p.c.valor))} r={p.j === n - 1 ? 5 : 3.5} fill="#fff" stroke={COLORES[i]} strokeWidth={2}
                className="punto-g" onClick={() => alCitar(p.c)}
              >
                <title>{`${def.etiquetas[p.j]} · ${s.nombre}: ${texto(p.c.valor, def.unidad)}`}</title>
              </circle>
            ))}
            {pts.length > 0 && (
              <text x={x(pts.at(-1)!.j) - 8} y={y(Number(pts.at(-1)!.c.valor)) + (i === 0 ? -10 : 18)} textAnchor="end" className="ultimo" fill={i === 0 ? 'var(--tinta)' : 'var(--gris)'}>
                {texto(pts.at(-1)!.c.valor, def.unidad)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
