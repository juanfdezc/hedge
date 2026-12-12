import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { Mascota } from '@/components/Mascota';
import { datos, fuentes } from '@/lib/servidor';
import { leerSesion, usuario } from '@/lib/sesion';

export const dynamic = 'force-dynamic';

const ESTADO = {
  cargado: { texto: 'CARGADO', fondo: 'var(--cian-claro)', color: 'var(--cian-osc)' },
  pendiente: { texto: 'FALTA LA FICHA', fondo: 'var(--naranja-claro)', color: 'var(--naranja)' },
  error: { texto: 'NO SE ENTIENDE', fondo: '#FDECEE', color: 'var(--rojo)' },
} as const;

const VIA: Record<string, string> = {
  diccionario: 'Columnas reconocidas por el diccionario',
  'formato guardado': 'Formato de este banco ya conocido',
  modelo: 'Formato nuevo: un modelo propuso el mapeo y el código lo comprobó',
  'informe PDF': 'Informe PDF cuadrado con sus totales',
};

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
        <a href="/gestor" style={{ fontSize: 14, color: 'var(--violeta)', fontWeight: 600, textDecoration: 'none' }}>← Consola</a>
      </Cabecera>
      <div style={{ maxWidth: 1100, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <section className="tarjeta" style={{ display: 'flex', gap: 18, alignItems: 'center', padding: '26px 30px' }}>
          <Mascota />
          <div>
            <h1 style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em' }}>Lo que la entidad le pasa a Faro</h1>
            <p style={{ marginTop: 6, fontSize: 15, color: 'var(--gris)', lineHeight: 1.5, maxWidth: 720 }}>
              Faro no se conecta a los bancos ni da de alta a nadie. Lee lo que la entidad deja en su carpeta: extractos e informes de cualquier banco
              (Excel, CSV o PDF) y la ficha de cada cliente, como en su CRM. Cada fichero se comprueba entero antes de usarlo.
              Si llega otro del mismo cliente, sus datos se ponen al día.
            </p>
            <p className="mono" style={{ marginTop: 10, fontSize: 12, color: 'var(--gris)' }}>
              {f.dir.replace(/^.*\/(datos\/)/, '$1')} · mirada a las {f.ultimaSincronizacion ? new Date(f.ultimaSincronizacion).toLocaleTimeString('es-ES') : '—'} · se mira sola cada pocos segundos
            </p>
          </div>
        </section>

        {f.errorFichas && <div className="tarjeta" style={{ background: '#FDECEE', color: 'var(--rojo)', fontSize: 14 }}>{f.errorFichas}</div>}
        {!ficheros.length && <div className="tarjeta" style={{ color: 'var(--gris)', fontSize: 14 }}>La carpeta está vacía. Cuando la entidad deje un extracto, aparecerá aquí.</div>}

        {ficheros.map((x) => {
          const e = ESTADO[x.estado];
          const i = x.informe;
          return (
            <article key={x.fichero} className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                <b className="mono" style={{ fontSize: 14 }}>{x.fichero}</b>
                {i.nombre && <span style={{ fontSize: 14, color: 'var(--gris)' }}>· {i.nombre}</span>}
                <span className="mono" style={{ marginLeft: 'auto', fontSize: 11, padding: '6px 12px', borderRadius: 12, background: e.fondo, color: e.color }}>{e.texto}</span>
              </div>
              {x.motivo && <p style={{ fontSize: 14, color: e.color }}>{x.motivo}</p>}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
                {i.via && <span style={{ padding: '4px 10px', borderRadius: 10, background: 'var(--violeta-claro)', color: 'var(--violeta-osc)' }}>{VIA[i.via] ?? i.via}</span>}
                {i.contenido && <span style={{ padding: '4px 10px', borderRadius: 10, background: 'var(--fondo)' }}>{i.contenido} · {i.filas} {i.contenido === 'informe PDF' ? 'posiciones' : 'filas'}</span>}
                {i.carteras.map((k) => <span key={k.id} style={{ padding: '4px 10px', borderRadius: 10, background: 'var(--fondo)' }}>{k.nombre} · {k.servicio.replace('_', ' ')}{k.servicioSupuesto ? ' (supuesto)' : ''}</span>)}
              </div>
              {i.formato && (
                <p className="mono" style={{ fontSize: 11, color: 'var(--gris)', lineHeight: 1.6 }}>
                  {i.formato.tabla} · hoja {i.formato.hoja} · cabecera en la fila {i.formato.filaCabecera} · fechas {i.formato.fechas} · decimales «{i.formato.decimales}» · {Object.entries(i.formato.columnas).map(([c, n]) => `${c}=${n}`).join(' · ')}
                </p>
              )}
              {[...i.errores, ...i.avisos].length > 0 && (
                <details>
                  <summary style={{ cursor: 'pointer', fontSize: 13, color: 'var(--gris)' }}>{i.errores.length} errores · {i.avisos.length} avisos</summary>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
                    {i.errores.map((t, n) => <li key={`e${n}`} style={{ color: 'var(--rojo)' }}>{t}</li>)}
                    {i.avisos.map((t, n) => <li key={`a${n}`} style={{ color: 'var(--gris)' }}>{t}</li>)}
                  </ul>
                </details>
              )}
              <span className="mono" style={{ fontSize: 11, color: 'var(--gris)' }}>leído a las {new Date(x.leido).toLocaleTimeString('es-ES')} · huella {x.huella.slice(0, 12)}</span>
            </article>
          );
        })}

        <p style={{ fontSize: 13, color: 'var(--gris)', textAlign: 'center' }}>
          Además: el material del reto (Lucía M., Pablo R. y el cliente B) está en <span className="mono">datos/clientes.json</span>. En producción, cada fuente sería un conector
          con la banca de la entidad (su API, un SFTP o su MCP); el lector y las comprobaciones son los mismos.
        </p>
      </div>
    </div>
  );
}
