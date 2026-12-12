import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { Mascota } from '@/components/Mascota';
import { PruebaLectura, type UltimoInforme } from '@/components/PruebaLectura';
import { datos, fuentes, RAIZ } from '@/lib/servidor';
import { leerSesion, usuario } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

const ESTADO = {
  cargado: { texto: 'Al día', fondo: 'var(--cian-claro)', color: 'var(--cian-osc)' },
  pendiente: { texto: 'Falta la ficha del cliente', fondo: 'var(--naranja-claro)', color: 'var(--naranja)' },
  error: { texto: 'No se ha podido usar', fondo: '#FDECEE', color: 'var(--rojo)' },
} as const;

/** Cómo ha entendido Faro el formato, en palabras. */
const VIA: Record<string, string> = {
  diccionario: 'Hedge ha reconocido las columnas por sí solo.',
  'formato guardado': 'El formato de este banco ya se conocía.',
  modelo: 'Formato nuevo: un modelo propuso qué es cada columna y el código lo comprobó con el fichero entero.',
  'informe PDF': 'Todos los totales del informe cuadran.',
};

/** El último informe de los evals (pnpm evals), si está. */
function ultimoInforme(): UltimoInforme | null {
  const f = resolve(RAIZ, 'evals/resultados/informe.json');
  if (!existsSync(f)) return null;
  const { resumen: r } = JSON.parse(readFileSync(f, 'utf8'));
  return { cuando: r.cuando, clientes: r.clientes, ...r.ingesta, barreras: r.barreras };
}

/**
 * Fuentes de la entidad: lo que le pasa a Faro y cómo ha entrado. Solo lectura. Ni el gestor ni Faro dan de alta a nadie:
 * la entidad deja sus extractos y su ficha de clientes en la carpeta de entrada y Faro los sincroniza solo.
 */
export default async function Fuentes() {
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') redirect('/entrar');
  const u = usuario(s.usuario)!;
  await datos();
  const f = fuentes();
  const ficheros = f.ficheros();

  return (
    <div className="pagina">
      <Cabecera titulo="Fuentes de la entidad" nombre={u.nombre} iniciales={u.iniciales} gestor>
        <a href="/gestor" style={{ fontSize: 14, color: 'var(--acento)', fontWeight: 600, textDecoration: 'none' }}>← Consola</a>
      </Cabecera>
      <div style={{ maxWidth: 1100, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <section className="tarjeta" style={{ display: 'flex', gap: 18, alignItems: 'center', padding: '26px 30px' }}>
          <Mascota />
          <div>
            <h1 style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em' }}>De dónde salen los datos de tus clientes</h1>
            <p style={{ marginTop: 6, fontSize: 15, color: 'var(--gris)', lineHeight: 1.5, maxWidth: 720 }}>
              La entidad le pasa a Hedge los extractos de cada cliente, de cualquier banco (Excel, CSV o PDF), y su ficha. Hedge comprueba cada
              fichero entero antes de usarlo: si algo no cuadra, no lo usa y lo dice aquí. Cuando llega un extracto nuevo de un cliente, su
              cartera se pone al día sola y se confirma lo que hubiera pedido.
            </p>
            <p style={{ marginTop: 8, fontSize: 13, color: 'var(--gris)' }}>
              Última revisión a las {f.ultimaSincronizacion ? new Date(f.ultimaSincronizacion).toLocaleTimeString('es-ES', { timeStyle: 'short' }) : '—'}. Se revisa sola cada pocos segundos.
            </p>
          </div>
        </section>

        <PruebaLectura ultimo={ultimoInforme()} />

        {f.errorFichas && <div className="tarjeta" style={{ background: '#FDECEE', color: 'var(--rojo)', fontSize: 14 }}>{f.errorFichas}</div>}
        {!ficheros.length && <div className="tarjeta" style={{ color: 'var(--gris)', fontSize: 14 }}>La carpeta está vacía. Cuando la entidad deje un extracto, aparecerá aquí.</div>}

        {ficheros.map((x) => {
          const e = ESTADO[x.estado];
          const i = x.informe;
          const que = i.contenido === 'informe PDF' ? 'posiciones del informe' : i.contenido === 'posiciones' ? 'posiciones' : 'movimientos';
          const conSaldo = !!i.formato?.columnas.saldo;
          return (
            <article key={x.fichero} className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 10 }}>
                <b style={{ fontSize: 17 }}>{i.nombre ?? 'Cliente sin identificar'}</b>
                <span className="mono" style={{ fontSize: 12, color: 'var(--gris)' }}>{x.fichero}</span>
                <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 600, padding: '5px 12px', borderRadius: 12, background: e.fondo, color: e.color }}>{e.texto}</span>
              </div>
              {x.motivo && <p style={{ fontSize: 14, color: e.color }}>{x.motivo}</p>}
              {x.estado !== 'error' && i.filas > 0 && (
                <p style={{ fontSize: 14, lineHeight: 1.5 }}>
                  {i.filas} {que} leídos y comprobados{conSaldo ? ', con el saldo del banco cuadrado fila a fila' : ''}. <span style={{ color: 'var(--gris)' }}>{i.via ? VIA[i.via] ?? '' : ''}</span>
                </p>
              )}
              {i.carteras.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
                  {i.carteras.map((k) => <span key={k.id} style={{ padding: '4px 10px', borderRadius: 10, background: 'var(--fondo)' }}>{k.nombre} · {k.servicio.replace('_', ' ')}{k.servicioSupuesto ? ' (supuesto)' : ''}</span>)}
                </div>
              )}
              {[...i.errores, ...i.avisos].length > 0 && (
                <details>
                  <summary style={{ cursor: 'pointer', fontSize: 13, color: i.errores.length ? 'var(--rojo)' : 'var(--gris)' }}>
                    {i.errores.length ? `${i.errores.length} ${i.errores.length === 1 ? 'problema' : 'problemas'}` : ''}{i.errores.length && i.avisos.length ? ' y ' : ''}
                    {i.avisos.length ? `${i.avisos.length} ${i.avisos.length === 1 ? 'cosa que conviene saber' : 'cosas que conviene saber'}` : ''}
                  </summary>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
                    {i.errores.map((t, n) => <li key={`e${n}`} style={{ color: 'var(--rojo)' }}>{t}</li>)}
                    {i.avisos.map((t, n) => <li key={`a${n}`} style={{ color: 'var(--gris)' }}>{t}</li>)}
                  </ul>
                </details>
              )}
              <details>
                <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--gris-claro)' }}>Detalles técnicos</summary>
                <p className="mono" style={{ marginTop: 6, fontSize: 11, color: 'var(--gris)', lineHeight: 1.6 }}>
                  {i.formato ? `${i.formato.tabla} · hoja ${i.formato.hoja} · cabecera en la fila ${i.formato.filaCabecera} · fechas ${i.formato.fechas} · decimales «${i.formato.decimales}» · ${Object.entries(i.formato.columnas).map(([c, n]) => `${c}=${n}`).join(' · ')} · ` : ''}
                  leído a las {new Date(x.leido).toLocaleTimeString('es-ES')} · huella {x.huella.slice(0, 12)}
                </p>
              </details>
            </article>
          );
        })}

        <p style={{ fontSize: 13, color: 'var(--gris)', textAlign: 'center' }}>
          Además, el material del reto (Lucía M., Pablo R. y el cliente B). En producción, la carpeta sería un conector con la banca de la
          entidad (su API, un SFTP o su MCP); la lectura y las comprobaciones son las mismas.
        </p>
      </div>
    </div>
  );
}
