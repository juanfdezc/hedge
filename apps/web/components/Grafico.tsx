'use client';

import { eur, pct } from 'faro/formato';

/** Lo que el chat sabe de una cifra citada: su valor y, al tocarla, su fuente. */
export interface CifraDelGrafico { id: string; etiqueta: string; valor: string; unidad: string }
interface Serie { nombre: string; cifras: (string | null)[] }
export interface DefGrafico { tipo: 'barras' | 'linea' | 'puntos'; titulo: string; unidad: 'EUR' | '%'; etiquetas: string[]; series: Serie[]; nota?: string }

const COLORES = ['var(--acento)', 'var(--cian)', 'var(--gris-claro)'];
const texto = (v: string, u: string) => (u === 'EUR' ? eur(v) : pct(v));
/** Para los ejes: «28.910 €» sin céntimos. */
const corto = (n: number, u: string) => (u === 'EUR' ? `${eur(Math.round(n).toFixed(2)).replace(/,00 €$/, ' €')}` : `${Math.round(n)} %`);

/**
 * Un gráfico de una respuesta de Faro. No trae números: trae ids de cifras del motor, y aquí se buscan entre las cifras
 * del turno. Cada barra o punto abre la fuente de su cifra. Si falta alguna cifra (la respuesta aún llega), espera.
 */
export function Grafico<C extends CifraDelGrafico>({ def, cifras, alCitar, foco = null }: {
  def: DefGrafico; cifras: C[]; alCitar: (c: C) => void;
  /** Puntos: el texto de la cita que el cliente ha tocado; se encienden las clases que nombra. */
  foco?: string | null;
}) {
  const porId = new Map(cifras.map((c) => [c.id, c]));
  const faltan = def.series.some((s) => s.cifras.some((id) => id && !porId.has(id)));
  if (faltan) return <div className="grafico-chat cargando">Preparando el gráfico…</div>;
  const valor = (id: string | null) => (id ? porId.get(id)! : null);
  return (
    <figure className="grafico-chat" aria-label={def.titulo}>
      <figcaption>
        <b>{def.titulo}</b>
        {def.series.length > 1 && def.tipo !== 'puntos' && (
          <span className="leyenda">
            {def.series.map((s, i) => <span key={s.nombre}><i style={{ background: COLORES[i] }} />{s.nombre}</span>)}
          </span>
        )}
      </figcaption>
      {def.tipo === 'puntos' ? <Puntos def={def} valor={valor} alCitar={alCitar} foco={foco} />
        : def.tipo === 'barras' ? <Barras def={def} valor={valor} alCitar={alCitar} /> : <Linea def={def} valor={valor} alCitar={alCitar} />}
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
                className="punto-g" role="button" tabIndex={0}
                aria-label={`${def.etiquetas[p.j]} · ${s.nombre}: ${texto(p.c.valor, def.unidad)}`}
                onClick={() => alCitar(p.c)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alCitar(p.c); } }}
              >
                <title>{`${def.etiquetas[p.j]} · ${s.nombre}: ${texto(p.c.valor, def.unidad)}`}</title>
              </circle>
            ))}
            {pts.length > 0 && (() => {
              // La etiqueta del último valor se aparta de su propia línea: si llega desde su lado, se va un poco más lejos.
              const fin = y(Number(pts.at(-1)!.c.valor));
              const antes = pts.length > 1 ? y(Number(pts.at(-2)!.c.valor)) : fin;
              const dy = i === 0 ? Math.min(-10, antes - fin - 10) : Math.max(18, antes - fin + 22);
              return (
                <text x={x(pts.at(-1)!.j) - 8} y={Math.min(H - AB - 4, Math.max(14, fin + dy))} textAnchor="end" className="ultimo" fill={i === 0 ? 'var(--tinta)' : 'var(--gris)'}>
                  {texto(pts.at(-1)!.c.valor, def.unidad)}
                </text>
              );
            })()}
          </g>
        );
      })}
    </svg>
  );
}

/** El color de cada clase de activo, el mismo en todo Faro. */
const COLOR_CLASE: Record<string, string> = {
  'renta variable': 'var(--acento)', 'renta fija': 'var(--cian)', liquidez: 'var(--gris-claro)', alternativos: '#cf7571', oro: '#d4a017',
};
const colorClase = (e: string, i: number) => COLOR_CLASE[e.toLowerCase()] ?? COLORES[i % COLORES.length]!;

/**
 * Cien puntos, uno por cada centésima parte de la cartera. Se reparten por el mayor resto, para que sumen cien aunque los
 * pesos vengan redondeados. Con una cita tocada (`foco`), se encienden solo las clases que nombra («Afecta a tu renta fija…»).
 */
function Puntos<C extends CifraDelGrafico>({ def, valor, alCitar, foco }: { def: DefGrafico; valor: (id: string | null) => C | null; alCitar: (c: C) => void; foco: string | null }) {
  const clases = def.etiquetas.map((e, i) => ({ e, i, c: valor(def.series[0]!.cifras[i] ?? null) })).filter((x): x is { e: string; i: number; c: C } => !!x.c);
  const pesos = clases.map((x) => Math.max(0, Number(x.c.valor)));
  const total = pesos.reduce((a, b) => a + b, 0) || 1;
  const exactos = pesos.map((p) => (p / total) * 100);
  const n = exactos.map(Math.floor);
  const orden = exactos.map((v, k) => ({ k, resto: v - Math.floor(v) })).sort((a, b) => b.resto - a.resto);
  for (let f = 100 - n.reduce((a, b) => a + b, 0), j = 0; f > 0; f--, j++) n[orden[j % orden.length]!.k]! += 1;
  // La cita habla de «tu renta fija y tu renta variable»: se buscan los nombres después de «afecta a tu».
  const tramo = foco ? foco.toLowerCase().split('afecta a tu').slice(1).join(' ') : '';
  const encendida = (e: string) => !foco || tramo.includes(e.toLowerCase());
  const encendidos = clases.reduce((a, x, k) => a + (foco && encendida(x.e) ? n[k]! : 0), 0);
  const puntos = clases.flatMap((x, k) => Array.from({ length: n[k]! }, () => x));
  return (
    <div className="puntos">
      <div className="rejilla" aria-hidden="true">
        {puntos.map((x, j) => (
          <i key={j} style={{ background: colorClase(x.e, x.i), opacity: encendida(x.e) ? 1 : 0.16, animationDelay: `${j * 6}ms` }} />
        ))}
      </div>
      <div className="lado">
        <p className="lectura" aria-live="polite">
          {!foco ? 'Toca una cita para ver qué parte de tu cartera puede mover.'
            : encendidos ? <><b>{encendidos}</b> de cada 100 € de tu cartera están en lo que puede mover esta cita.</>
            : 'Esta cita no toca directamente nada de tu cartera.'}
        </p>
        <div className="clases">
          {clases.map((x) => (
            <button key={x.e} onClick={() => alCitar(x.c)} title={x.c.etiqueta} style={{ opacity: encendida(x.e) ? 1 : 0.45 }}>
              <i style={{ background: colorClase(x.e, x.i) }} />{x.e}<span>{texto(x.c.valor, def.unidad)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
