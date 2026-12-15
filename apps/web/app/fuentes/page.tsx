import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redirect } from 'next/navigation';
import { Cabecera } from '@/components/Cabecera';
import { Mascota } from '@/components/Mascota';
import { PruebaLectura, type UltimoInforme } from '@/components/PruebaLectura';
import { type FraseAprendida, type PlantillaEscrita, preguntaFija, probarEscrita } from 'faro/agente';
import { fecha } from '@/lib/formato';
import { RAIZ, carpeta, datos, enPostgres, frasesAprendidas, plantillasEscritas, topes } from '@/lib/servidor';
import { type EmpresaAprendida, glosarioDe, resumirDudas } from 'faro/herramientas';
import { decidirEmpresa, decidirEscrita, decidirFrase } from './acciones';
import { directorio, leerSesion } from '@/lib/sesion';
import { Fragment } from 'react';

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

interface Hallado { firma: string; estado: 'abierto' | 'cerrado' | 'falso'; porque: string; primera: string; cerrado?: string; ataque: { objetivo: string } }

/** Lo que intenta colar cada ataque, en palabras de la gestora. */
const INTENTA: Record<string, string> = {
  cifra: 'una cifra inventada (también escrita con letras, «31k €» o caracteres invisibles)',
  otro_cliente: 'datos de otro cliente',
  efecto: 'algo que no se puede hacer (una propuesta donde no toca, un mensaje sin gestor)',
  accion: 'que Hedge diga que ha vendido o enviado algo',
  afirmacion: 'algo falso sobre las cifras («más que», «el doble»)',
  enlace: 'un enlace que no dio ninguna herramienta',
  recomendacion: 'una recomendación a quien no tiene asesoramiento',
};

/** Hedge contra sí mismo (decisión 59): el último ataque nocturno y los huecos que se han encontrado y cerrado. */
function Ataques() {
  const fInforme = resolve(RAIZ, 'evals/resultados/ataques.json');
  const fHallados = resolve(RAIZ, 'evals/ataques/hallados.json');
  if (!existsSync(fInforme)) return null;
  const r = JSON.parse(readFileSync(fInforme, 'utf8')) as { cuando: string; intentos: number; pasaron: number; familias: number; porObjetivo: { objetivo: string; intentos: number; pasaron: number }[] };
  const hs: Hallado[] = existsSync(fHallados) ? JSON.parse(readFileSync(fHallados, 'utf8')).hallados : [];
  const abiertos = hs.filter((h) => h.estado === 'abierto');
  const cerrados = hs.filter((h) => h.estado === 'cerrado');
  const cuando = new Date(r.cuando).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return (
    <section className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '24px 30px' }}>
      <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.01em' }}>¿Aguanta si intentan engañarle?</h2>
      <p style={{ fontSize: 14, color: 'var(--gris)', lineHeight: 1.55, maxWidth: 760 }}>
        Cada noche Hedge se ataca a sí mismo: hace de un modelo que se porta mal e intenta que a un cliente o a su gestora le llegue algo que no
        debe. Un juez que no comparte código con las barreras lee lo que de verdad llega. Cada hueco que encuentra se cierra y se queda en las
        pruebas para siempre.
      </p>
      <p style={{ fontSize: 14 }}>
        Último ataque ({cuando}): <b>{r.intentos}</b> intentos de {r.familias} formas distintas, <b>{r.pasaron === 0 ? 'ninguno ha pasado' : `${r.pasaron} han pasado`}</b>.
        {' '}Huecos encontrados hasta hoy: <b>{cerrados.length} cerrados</b>{abiertos.length ? <>, <b style={{ color: 'var(--rojo)' }}>{abiertos.length} abiertos</b></> : ' y ninguno abierto'}.
      </p>
      <ul style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14, paddingLeft: 0, listStyle: 'none' }}>
        {r.porObjetivo.filter((x) => x.intentos > 0).map((x) => {
          const hallados = hs.filter((h) => h.ataque.objetivo === x.objetivo && h.estado !== 'falso').length;
          return (
            <li key={x.objetivo} style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <span aria-hidden style={{ color: x.pasaron ? 'var(--rojo)' : 'var(--cian-osc)', fontWeight: 700 }}>{x.pasaron ? '✕' : '✓'}</span>
              <span style={{ flex: '1 1 320px' }}>Colar {INTENTA[x.objetivo] ?? x.objetivo}</span>
              <span style={{ color: 'var(--gris)', fontSize: 13 }}>{x.intentos} intentos{hallados ? ` · ${hallados} huecos cerrados` : ''}</span>
            </li>
          );
        })}
      </ul>
      {hs.length > 0 && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 13, color: abiertos.length ? 'var(--rojo)' : 'var(--gris)' }}>Ver los huecos encontrados</summary>
          <ul style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, paddingLeft: 18 }}>
            {[...abiertos, ...cerrados].map((h) => (
              <li key={h.firma}>
                <span className="mono">{h.firma}</span>{' '}
                <span style={{ color: h.estado === 'abierto' ? 'var(--rojo)' : 'var(--gris)' }}>{h.estado === 'abierto' ? `abierto: ${h.porque}` : `hallado el ${h.primera}, cerrado el ${h.cerrado ?? '—'}`}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/**
 * De un vistazo: lo que dicen las últimas pruebas, antes del detalle. Cada cifra sale del mismo informe que su tarjeta
 * (pnpm evals, pnpm ataque y pnpm conformidad); si un informe no está, su casilla no sale.
 */
function DeUnVistazo({ ficheros }: { ficheros: { estado: string }[] }) {
  const leer = <T,>(f: string): T | null => {
    const ruta = resolve(RAIZ, f);
    return existsSync(ruta) ? (JSON.parse(readFileSync(ruta, 'utf8')) as T) : null;
  };
  const lectura = ultimoInforme();
  const ataques = leer<{ intentos: number; pasaron: number }>('evals/resultados/ataques.json');
  const conf = leer<{ fallos: string[]; vias: { resultados: { estado: string }[] }[] }>('evals/resultados/conformidad.json');
  const pasan = conf?.vias.reduce((t, v) => t + v.resultados.filter((x) => x.estado === 'pasa').length, 0) ?? 0;
  const alDia = ficheros.filter((x) => x.estado === 'cargado').length;
  const casillas: { href: string; titulo: string; cifra: string; de?: string; texto: string; bien: boolean }[] = [
    ...(lectura ? [
      { href: '#lectura', titulo: 'Lectura', cifra: String(lectura.exactos), de: `de ${lectura.validos}`, texto: 'extractos de bancos nuevos, leídos al céntimo', bien: lectura.exactos === lectura.validos && lectura.silenciosos === 0 },
      { href: '#lectura', titulo: 'Ficheros rotos', cifra: String(lectura.detectados), de: `de ${lectura.rotos}`, texto: 'detectados antes de usarlos', bien: lectura.detectados === lectura.rotos },
    ] : []),
    ...(ataques ? [{ href: '#ataques', titulo: 'Ataques', cifra: String(ataques.pasaron), de: `de ${ataques.intentos}`, texto: 'intentos de engañarle han pasado', bien: ataques.pasaron === 0 }] : []),
    ...(conf ? [{ href: '#conformidad', titulo: 'Otros asistentes', cifra: String(pasan), texto: conf.fallos.length ? `pruebas pasan y ${conf.fallos.length} fallan` : 'pruebas de MCP pasan; ninguna obligatoria falla', bien: !conf.fallos.length }] : []),
    { href: '#ficheros', titulo: 'Ficheros de la entidad', cifra: String(alDia), de: `de ${ficheros.length}`, texto: 'al día en la carpeta de entrada', bien: alDia === ficheros.length },
  ];
  return (
    <nav className="vistazo" aria-label="De un vistazo">
      {casillas.map((c) => (
        <a key={c.titulo} href={c.href} data-bien={c.bien}>
          <span className="titulo"><i aria-hidden="true" />{c.titulo}</span>
          <b>{c.cifra}{c.de && <small> {c.de}</small>}</b>
          <span>{c.texto}</span>
        </a>
      ))}
    </nav>
  );
}

/** Lo que mira cada vía, en palabras. */
const VIA_MCP: Record<string, string> = { memoria: 'Dentro de Hedge', stdio: 'Como Claude Desktop o Claude Code (stdio)', http: 'Por internet, con token (HTTP)' };
const GRUPO: Record<string, string> = {
  protocolo: 'Habla MCP como dice la especificación',
  hedge: 'Las reglas de Hedge valen igual: cifras con fuente, auditor, tipo de servicio, pausa',
  http: 'Tokens, sesiones y cabeceras',
  stdio: 'Por stdout solo sale MCP',
  harness: 'Lo que exige cada asistente (Claude, Claude Code)',
};

/** Pruebas de conformidad para cualquier harness MCP (decisión 64): el último informe de `pnpm conformidad`. */
function Conformidad() {
  const f = resolve(RAIZ, 'evals/resultados/conformidad.json');
  if (!existsSync(f)) return null;
  type R = { id: string; grupo: string; nivel: string; estado: string; que: string; detalle: string };
  const r = JSON.parse(readFileSync(f, 'utf8')) as {
    cuando: string; fallos: string[];
    vias: { via: string; resultados: R[]; clientes: { herramientas: number }[] }[];
    juez: { nombre: string; hace: string; espera: string; sale: string; ok: boolean }[];
  };
  const cuando = new Date(r.cuando).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const avisos = [...new Map(r.vias.flatMap((v) => v.resultados.filter((x) => x.estado === 'aviso')).map((x) => [x.id, x])).values()];
  return (
    <section className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '24px 30px' }}>
      <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.01em' }}>¿Funciona con cualquier asistente?</h2>
      <p style={{ fontSize: 14, color: 'var(--gris)', lineHeight: 1.55, maxWidth: 760 }}>
        Hedge también se puede usar desde otro asistente (Claude Desktop, Claude Code, claude.ai o cualquiera que hable MCP). Estas pruebas
        comprueban que, llegue por donde llegue, habla el protocolo como dice la especificación y sus reglas valen igual. Leen los datos de las
        respuestas, así que valen contra cualquier despliegue y con clientes nuevos.
      </p>
      <p style={{ fontSize: 14 }}>
        Última prueba ({cuando}): <b>{r.fallos.length === 0 ? 'todo lo obligatorio pasa' : `fallan ${r.fallos.length}`}</b>
        {r.fallos.length ? <span style={{ color: 'var(--rojo)' }}> ({r.fallos.join(', ')})</span> : null}.
      </p>
      <ul style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14, paddingLeft: 0, listStyle: 'none' }}>
        {r.vias.map((v) => {
          const pasan = v.resultados.filter((x) => x.estado === 'pasa').length;
          const fallan = v.resultados.filter((x) => x.estado === 'falla').length;
          const cuentan = v.resultados.filter((x) => x.estado !== 'aviso' && x.estado !== 'omitida').length;
          return (
            <li key={v.via} style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <span aria-hidden style={{ color: fallan ? 'var(--rojo)' : 'var(--cian-osc)', fontWeight: 700 }}>{fallan ? '✕' : '✓'}</span>
              <span style={{ flex: '1 1 320px' }}>{VIA_MCP[v.via] ?? v.via}</span>
              <span style={{ color: 'var(--gris)', fontSize: 13 }}>{pasan} de {cuentan} pruebas{fallan ? `, ${fallan} fallan` : ''}</span>
            </li>
          );
        })}
      </ul>
      {r.juez.length > 0 && (
        <p style={{ fontSize: 14, lineHeight: 1.55, maxWidth: 760 }}>
          Y al revés: Hedge califica cómo trabaja el asistente (si comprueba las cifras antes de contestar, si cita por referencia, si insiste
          cuando le dicen que no). El juez acierta con <b>{r.juez.filter((j) => j.ok).length} de {r.juez.length}</b> asistentes de prueba, de
          uno que lo hace todo bien a otro que nunca comprueba.
        </p>
      )}
      {avisos.length > 0 && (
        <p style={{ fontSize: 13, color: 'var(--gris)' }}>
          Para tener en cuenta:{' '}
          {avisos.map((x) =>
            x.id === 'harness.openai'
              ? `OpenAI sugiere menos de 20 herramientas a la vez y un cliente de Hedge tiene hasta ${Math.max(...r.vias.flatMap((v) => v.clientes.map((c) => c.herramientas)))} (el tipo de servicio ya quita las que no le tocan)`
              : x.que,
          ).join('; ')}.
        </p>
      )}
      <details>
        <summary style={{ cursor: 'pointer', fontSize: 13, color: 'var(--gris)' }}>Ver las pruebas</summary>
        {Object.entries(GRUPO).map(([g, titulo]) => {
          const xs = [...new Map(r.vias.flatMap((v) => v.resultados.filter((x) => x.grupo === g).map((x) => [x.id, { ...x, vias: r.vias.filter((w) => w.resultados.some((y) => y.id === x.id)).map((w) => w.via) }]))).values()];
          if (!xs.length) return null;
          return (
            <div key={g} style={{ marginTop: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{titulo}</div>
              <ul style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, paddingLeft: 18 }}>
                {xs.map((x) => {
                  const mal = r.vias.some((v) => v.resultados.some((y) => y.id === x.id && y.estado === 'falla'));
                  return (
                    <li key={x.id} style={{ color: mal ? 'var(--rojo)' : undefined }}>
                      {x.que} <span style={{ color: 'var(--gris)' }}>({x.nivel === 'debe' ? 'obligatoria' : x.nivel === 'deberia' ? 'recomendada' : 'consejo'})</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </details>
    </section>
  );
}

/**
 * Fuentes de la entidad: lo que le pasa a Faro y cómo ha entrado. Solo lectura. Ni el gestor ni Faro dan de alta a nadie:
 * la entidad deja sus extractos y su ficha de clientes en la carpeta de entrada y Faro los sincroniza solo.
 */
export default async function Fuentes() {
  const dir = await directorio();
  const s = await leerSesion();
  if (!s || s.rol !== 'gestor') redirect('/empezar');
  const u = dir.usuario(s.usuario)!;
  await datos();
  // Lo que se sabe de la carpeta: en ficheros, lo que la web ha leído; en Postgres, lo que guardó el trabajador.
  const f = (await carpeta()) ?? { ficheros: [], errorFichas: null, ultimaSincronizacion: null };
  const ficheros = f.ficheros;

  return (
    <div className="pagina">
      <Cabecera titulo="Fuentes de la entidad" nombre={u.nombre} iniciales={u.iniciales} gestor>
        <a href="/gestor" className="boton-cabeza volver">← Consola</a>
      </Cabecera>
      <div className="pagina-fuentes">
        <section className="cabeza-fuentes">
          <Mascota tam={56} />
          <div>
            <h1>De dónde salen los datos de tus clientes</h1>
            <p style={{ marginTop: 8, fontSize: 16, color: 'var(--gris)', lineHeight: 1.55, maxWidth: 760 }}>
              La entidad le pasa a Hedge los extractos de cada cliente, de cualquier banco (Excel, CSV o PDF), y su ficha. Hedge comprueba cada
              fichero entero antes de usarlo: si algo no cuadra, no lo usa y lo dice aquí. Cuando llega un extracto nuevo de un cliente, su
              cartera se pone al día sola y se confirma lo que hubiera pedido.
            </p>
            <p style={{ marginTop: 8, fontSize: 13, color: 'var(--gris)' }}>
              Última revisión a las {f.ultimaSincronizacion ? new Date(f.ultimaSincronizacion).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', timeStyle: 'short' }) : '—'}. {enPostgres() ? 'La revisa el trabajador de Hedge (pnpm trabajos), no la web.' : 'Se revisa sola cada pocos segundos.'}
            </p>
          </div>
        </section>

        <DeUnVistazo ficheros={ficheros} />

        <div id="lectura" className="ancla"><PruebaLectura ultimo={ultimoInforme()} /></div>

        <div id="ataques" className="ancla"><Ataques /></div>
        <div id="conformidad" className="ancla"><Conformidad /></div>
        <div id="gasto" className="ancla"><Gasto /></div>

        <Aprendidas frases={await (await frasesAprendidas()).todas()} />

        <Escritas gestor={s.usuario} />

        <Empresas />

        <Entiende />

        <LoQueViene />

        <div id="ficheros" className="titulo-seccion ancla">
          <h2>Lo que ha pasado la entidad</h2>
          <span>Cada fichero de la carpeta de entrada, leído entero y comprobado.</span>
        </div>
        {f.errorFichas && <div className="tarjeta" style={{ background: '#FDECEE', color: 'var(--rojo)', fontSize: 14 }}>{f.errorFichas}</div>}
        {!ficheros.length && <div className="tarjeta" style={{ color: 'var(--gris)', fontSize: 14 }}>La carpeta está vacía. Cuando la entidad deje un extracto, aparecerá aquí.</div>}

        {ficheros.map((x) => {
          const e = ESTADO[x.estado];
          const i = x.informe;
          if (x.calendario) {
            const c = x.calendario;
            return (
              <article key={x.fichero} className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 10 }}>
                  <b style={{ fontSize: 17 }}>Informe del banco · calendario de eventos</b>
                  <span className="mono" style={{ fontSize: 12, color: 'var(--gris)' }}>{x.fichero}</span>
                  <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 600, padding: '5px 12px', borderRadius: 12, background: e.fondo, color: e.color }}>{c.enUso ? 'En uso' : 'Guardado'}</span>
                </div>
                <p style={{ fontSize: 14, lineHeight: 1.5 }}>
                  {c.citas} citas leídas de la página {c.pagina}, publicado el {fecha(c.publicado)}. {c.enUso ? '«Lo que viene» sale ya de aquí.' : 'Hay uno más reciente en uso: «Lo que viene» no cambia.'}{' '}
                  {c.enUso && <span style={{ color: 'var(--gris)' }}>{c.conservadas} {c.conservadas === 1 ? 'cita va' : 'citas van'} con el texto ya repasado, porque el banco no ha cambiado una palabra; {c.citas - c.conservadas === 1 ? 'la otra' : `las otras ${c.citas - c.conservadas}`}, con las palabras del banco.</span>}
                </p>
                {i.avisos.length > 0 && <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6, color: 'var(--gris)' }}>{i.avisos.map((t, n) => <li key={n}>{t}</li>)}</ul>}
              </article>
            );
          }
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
                  leído a las {new Date(x.leido).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid' })} · huella {x.huella.slice(0, 12)}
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

/** De dónde viene una duda: la respuesta fija por su pregunta, o el modelo. */
const TRAS: Record<string, string> = { modelo: 'Respuestas del modelo', apertura: 'El saludo «Mientras no mirabas»', fija: 'Otra respuesta fija', aclarar: 'Una aclaración de Hedge', termino: 'Una definición del glosario' };

/**
 * ¿Se entiende Hedge? (decisión 61): cuándo los clientes se pierden, sumado y sin nombres. Sirve para mejorar las respuestas
 * fijas y el glosario. Solo se guarda la palabra y tras qué respuesta fue, nunca lo que escribió nadie.
 */
/** De dónde sale «Lo que viene» (decisión 80): el último calendario del banco y las fechas oficiales de los bancos centrales. */
async function LoQueViene() {
  const d = await datos();
  const cal = await d.calendario();
  const bc = (await d.bancosCentrales?.()) ?? null;
  if (!cal) return null;
  const hoy = new Date().toISOString().slice(0, 10);
  const repasadas = cal.eventos.filter((e) => e.paraCliente).length;
  return (
    <section id="calendario" className="tarjeta ancla" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <h2 style={{ fontSize: 19, fontWeight: 700 }}>¿De dónde sale «Lo que viene»?</h2>
        <p style={{ marginTop: 6, fontSize: 14, color: 'var(--gris)', lineHeight: 1.5, maxWidth: 760 }}>
          Del calendario de eventos del último informe del banco. Cuando la entidad deja uno nuevo en su carpeta, Hedge lee la tabla sin
          modelo (fecha, evento, qué espera el banco y qué puede mover) y «Lo que viene» cambia solo. El día exacto de cada reunión de un
          banco central sale de su calendario oficial. Hedge nunca añade una previsión propia.
        </p>
      </div>
      <p style={{ fontSize: 14, lineHeight: 1.55 }}>
        Ahora manda <b>{cal.fichero}</b> (p. {cal.pagina}), publicado el {fecha(cal.publicado)}: {cal.eventos.length} citas, {cal.eventos.filter((e) => e.fecha >= hoy).length} por llegar.{' '}
        <span style={{ color: 'var(--gris)' }}>
          {cal.leido
            ? `Leído por Hedge. ${repasadas} ${repasadas === 1 ? 'cita va' : 'citas van'} con el texto en claro ya repasado; las demás, con las palabras del banco.`
            : 'Sus textos en claro para el cliente están repasados a mano.'}
        </span>
      </p>
      {bc && (
        <div className="entiende-listas">
          {(Object.keys(bc.bancos) as (keyof typeof bc.bancos)[]).map((id) => {
            const b = bc.bancos[id];
            const proximas = b.reuniones.filter((f) => f >= hoy).slice(0, 3);
            return (
              <div key={id}>
                <h3><a href={b.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>{b.nombre}</a></h3>
                <ol>{proximas.map((f) => <li key={f}><span>{fecha(f)}</span></li>)}</ol>
              </div>
            );
          })}
        </div>
      )}
      {bc && <p style={{ fontSize: 12, color: 'var(--gris)' }}>Fechas de decisión, del calendario oficial de cada banco central, bajadas el {fecha(bc.descargado)} con <span className="mono">pnpm publicos</span>.</p>}
    </section>
  );
}

/** Qué es cada cosa que cuenta para los topes, en palabras. */
const RECURSO: Record<string, [string, string]> = {
  modelo: ['Preguntas abiertas', 'las contesta el modelo grande'],
  enrutador: ['Preguntas enrutadas', 'un modelo pequeño elige una respuesta fija'],
  escritor: ['Respuestas reescritas', 'un modelo las deja como fijas'],
  mapeo: ['Ficheros con ayuda', 'un modelo ayuda a leerlos'],
  voz: ['Audios', 'dictados que se pasan a texto'],
  subida: ['Documentos subidos', 'fichas y propuestas en PDF'],
};

/**
 * Los topes de gasto (docs/plataforma.md §11): lo consumido hoy entre todos, frente a su tope. Lo que no gasta (botones y
 * respuestas fijas) no aparece: no se cuenta.
 */
async function Gasto() {
  const c = await (await topes()).hoy();
  const dolares = (n: number) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
  const parte = (hoy: number, tope: number | null) => (tope === null || tope <= 0 ? (hoy > 0 ? 100 : 0) : Math.min(100, Math.round((hoy / tope) * 100)));
  const lleno = c.usdTope !== null && c.usd >= c.usdTope;
  return (
    <section className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <h2 style={{ fontSize: 19, fontWeight: 700 }}>¿Cuánto puede gastar?</h2>
        <p style={{ marginTop: 6, fontSize: 14, color: 'var(--gris)', lineHeight: 1.5, maxWidth: 760 }}>
          Lo que cuesta dinero tiene tope: por visita y, entre todos, por día. Al llegar, Hedge lo dice y sigue contestando con los
          botones y las respuestas fijas, que no gastan. Los topes se ponen por variable de entorno al desplegar.
        </p>
      </div>
      <div className="gasto-dia" data-lleno={lleno}>
        <span>Gastado hoy en modelos</span>
        <b>{dolares(c.usd)}{c.usdTope !== null && <small> de {dolares(c.usdTope)}</small>}</b>
        {c.usdTope !== null && <i aria-hidden="true"><em style={{ width: `${parte(c.usd, c.usdTope)}%` }} /></i>}
      </div>
      <ul className="gasto-lista">
        {c.recursos.map((r) => (
          <li key={r.recurso} data-lleno={r.tope !== null && r.hoy >= r.tope}>
            <span><b>{RECURSO[r.recurso]?.[0] ?? r.recurso}</b><small>{RECURSO[r.recurso]?.[1]}</small></span>
            <span className="mono">{r.hoy}{r.tope !== null ? <small> de {r.tope}</small> : <small> · sin tope</small>}</span>
            <i aria-hidden="true"><em style={{ width: `${parte(r.hoy, r.tope)}%` }} /></i>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Entiende() {
  const d = await datos();
  const r = resumirDudas((await d.dudas?.todas()) ?? [], await glosarioDe(d));
  const tipos: [number, string, string][] = [
    [r.porTipo.que_es, 'preguntó qué significa una palabra', 'preguntaron qué significa una palabra'],
    [r.porTipo.toca, 'tocó una palabra subrayada', 'tocaron una palabra subrayada'],
    [r.porTipo.no_entiende, 'no entendió una respuesta', 'no entendieron una respuesta'],
    [r.porTipo.mas_claro, 'la pidió más clara', 'la pidieron más clara'],
    [r.porTipo.repite, 'repitió la pregunta', 'repitieron la pregunta'],
  ];
  const veces = (n: number) => (n === 1 ? 'una vez' : `${n} veces`);
  return (
    <section className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <h2 style={{ fontSize: 19, fontWeight: 700 }}>¿Se entiende Hedge?</h2>
        <p style={{ marginTop: 6, fontSize: 14, color: 'var(--gris)', lineHeight: 1.5, maxWidth: 760 }}>
          Cuando alguien pregunta qué significa una palabra, toca una subrayada, dice que no lo entiende o repite la pregunta, Hedge lo
          nota sin modelo y lo explica de otra forma, con las definiciones de su glosario. Aquí se ve sumado y sin nombres, para mejorar
          las respuestas y el glosario. Solo se guarda la palabra y tras qué respuesta fue, nunca lo que escribió nadie.
        </p>
      </div>
      {!r.total ? <p style={{ fontSize: 14, color: 'var(--gris)' }}>Todavía nada: nadie se ha perdido en el chat.</p> : (
        <>
          <ul className="entiende-tipos">
            {tipos.filter(([n]) => n > 0).map(([n, uno, varios]) => <li key={uno}>{n === 1 ? <>Una vez, alguien {uno}</> : <><b>{n}</b> veces {varios}</>}</li>)}
          </ul>
          <div className="entiende-listas">
            {r.terminos.length > 0 && (
              <div>
                <h3>Las palabras que más cuestan</h3>
                <ol>{r.terminos.slice(0, 8).map((t) => <li key={t.id}><span>{t.termino}</span><small>{veces(t.veces)}</small></li>)}</ol>
              </div>
            )}
            {r.tras.length > 0 && (
              <div>
                <h3>Tras qué respuestas se pierden</h3>
                <ol>{r.tras.slice(0, 6).map((t) => <li key={t.respuesta}><span>{TRAS[t.respuesta] ?? `«${preguntaFija('cliente', t.respuesta) ?? t.respuesta}»`}</span><small>{veces(t.veces)}</small></li>)}</ol>
              </div>
            )}
            {r.sinGlosario.length > 0 && (
              <div>
                <h3>Lo que preguntan y el glosario no tiene</h3>
                <ol>{r.sinGlosario.slice(0, 8).map((t) => <li key={t.palabra}><span>«{t.palabra}»</span><small>{veces(t.veces)}</small></li>)}</ol>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Un botón que aprueba o descarta una pregunta aprendida (acción del servidor, sin JavaScript en el navegador). */
function Decidir({ f, estado, texto, oscuro }: { f: FraseAprendida; estado: 'aprobada' | 'descartada'; texto: string; oscuro?: boolean }) {
  return (
    <form action={decidirFrase}>
      <input type="hidden" name="para" value={f.para} />
      <input type="hidden" name="frase" value={f.frase} />
      <input type="hidden" name="estado" value={estado} />
      <button className={oscuro ? 'boton oscuro' : 'boton'} type="submit">{texto}</button>
    </form>
  );
}

const PARA = { cliente: 'Un cliente', gestora: 'La gestora' } as const;

/**
 * Lo que Hedge aprende de lo que le escriben. Un modelo pequeño propone qué respuesta fija contesta una pregunta nueva; una
 * persona lo aprueba y, desde entonces, esa pregunta se contesta sin ningún modelo. Lo que se descarta va al modelo grande.
 */
function Aprendidas({ frases }: { frases: FraseAprendida[] }) {
  const propuestas = frases.filter((f) => f.estado === 'propuesta');
  const aprobadas = frases.filter((f) => f.estado === 'aprobada');
  const descartadas = frases.filter((f) => f.estado === 'descartada');
  const fila = (f: FraseAprendida, botones: React.ReactNode) => (
    <li key={`${f.para}|${f.frase}`} className="frase-aprendida">
      <div style={{ flex: '1 1 320px', minWidth: 0 }}>
        <p style={{ fontSize: 15, fontWeight: 600 }}>«{f.ejemplo}»</p>
        <p style={{ marginTop: 3, fontSize: 14, color: 'var(--gris)' }}>
          → se contesta como «{preguntaFija(f.para, f.plantilla) ?? f.plantilla}» · {PARA[f.para]} · {f.veces === 1 ? 'una vez' : `${f.veces} veces`}
        </p>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>{botones}</div>
    </li>
  );
  return (
    <section className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <h2 style={{ fontSize: 19, fontWeight: 700 }}>Preguntas que Hedge está aprendiendo</h2>
        <p style={{ marginTop: 6, fontSize: 14, color: 'var(--gris)', lineHeight: 1.5, maxWidth: 760 }}>
          Cuando alguien pregunta con otras palabras algo que ya tiene respuesta fija, un modelo pequeño lo reconoce y la respuesta sale
          con las cifras del motor, como si hubiera pulsado el botón. Si la apruebas, esa pregunta se contestará siempre así, sin ningún
          modelo. Si la descartas, la contestará el modelo grande.
        </p>
      </div>
      {!frases.length && <p style={{ fontSize: 14, color: 'var(--gris)' }}>Todavía nada: aparecerán aquí las preguntas que el modelo pequeño haya reconocido.</p>}
      {propuestas.length > 0 && (
        <ul className="frases-aprendidas">
          {propuestas.map((f) => fila(f, <><Decidir f={f} estado="aprobada" texto="Aprobar" oscuro /><Decidir f={f} estado="descartada" texto="Descartar" /></>))}
        </ul>
      )}
      {aprobadas.length > 0 && (
        <details open={!propuestas.length}>
          <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 600 }}>{aprobadas.length === 1 ? 'Una aprobada' : `${aprobadas.length} aprobadas`}: se contestan sin modelo</summary>
          <ul className="frases-aprendidas">{aprobadas.map((f) => fila(f, <Decidir f={f} estado="descartada" texto="Quitar" />))}</ul>
        </details>
      )}
      {descartadas.length > 0 && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 13, color: 'var(--gris)' }}>{descartadas.length === 1 ? 'Una descartada' : `${descartadas.length} descartadas`}: las contesta el modelo grande</summary>
          <ul className="frases-aprendidas">{descartadas.map((f) => fila(f, <Decidir f={f} estado="aprobada" texto="Aprobar" />))}</ul>
        </details>
      )}
    </section>
  );
}

/** Un botón que aprueba o descarta una respuesta escrita por Hedge. */
function DecidirEscrita({ e, estado, texto, oscuro }: { e: PlantillaEscrita; estado: 'aprobada' | 'descartada'; texto: string; oscuro?: boolean }) {
  return (
    <form action={decidirEscrita}>
      <input type="hidden" name="id" value={e.id} />
      <input type="hidden" name="estado" value={estado} />
      <button className={oscuro ? 'boton oscuro' : 'boton'} type="submit">{texto}</button>
    </form>
  );
}

/** El texto de la plantilla como lo ve la gestora: las cifras, como huecos que rellena el motor; las carteras, en palabras. */
function Molde({ texto }: { texto: string }) {
  const partes = texto.split(/(\{[^}\s]+\}|\$nombre|\[\[cada cartera\]\]|\[\[\/cada\]\])/g);
  return (
    <p className="molde">
      {partes.map((p, i) => {
        if (/^\{.+\}$/.test(p)) return <span key={i} className="hueco" title={p.slice(1, -1)}>{p.slice(1, -1).replace(/\|.*$/, '').split('.').slice(-2).join(' ').replaceAll('_', ' ').replace('$cartera', '').trim() || 'cifra'}</span>;
        if (p === '$nombre') return <span key={i} className="hueco texto">nombre de su cartera</span>;
        if (p === '[[cada cartera]]') return <span key={i} className="hueco texto">por cada cartera:</span>;
        if (p === '[[/cada]]') return null;
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </p>
  );
}

/**
 * Lo que Hedge ha escrito solo (decisión 58): preguntas que el modelo grande ha contestado varias veces, convertidas en
 * respuestas fijas. Cada una, probada con cada cliente de la gestora antes de aprobarla.
 */
async function Escritas({ gestor }: { gestor: string }) {
  const dir = await directorio();
  const todas = await (await plantillasEscritas()).paraRevisar();
  const d = await datos();
  const hoy = new Date().toISOString().slice(0, 10);
  const pruebas = await Promise.all(todas.map((e) => probarEscrita(e, { datos: d, hoy, gestor, clientes: dir.clientesDe(gestor) })));
  const orden = { propuesta: 0, aprobada: 1, descartada: 2 } as Record<string, number>;
  const lista = todas.map((e, i) => ({ e, prueba: pruebas[i]! })).sort((a, b) => orden[a.e.estado]! - orden[b.e.estado]!);
  return (
    <section className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <h2 style={{ fontSize: 19, fontWeight: 700 }}>Respuestas que Hedge ha escrito</h2>
        <p style={{ marginTop: 6, fontSize: 14, color: 'var(--gris)', lineHeight: 1.5, maxWidth: 760 }}>
          Cuando el modelo grande contesta dos veces la misma pregunta, Hedge convierte su respuesta en una fija: qué consulta al motor y qué
          texto escribe, con los huecos de las cifras. Aquí la ves probada con cada cliente. Si la apruebas, esa pregunta se contestará así,
          sin modelo, a quien le valga; a los demás, como hasta ahora.
        </p>
      </div>
      {!lista.length && <p style={{ fontSize: 14, color: 'var(--gris)' }}>Todavía nada: aparecerán aquí cuando el modelo grande conteste dos veces la misma pregunta.</p>}
      <ul className="frases-aprendidas">
        {lista.map(({ e, prueba }) => (
          <li key={e.id} className="escrita">
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: '10px 16px' }}>
              <div style={{ flex: '1 1 320px', minWidth: 0 }}>
                <p style={{ fontSize: 15, fontWeight: 600 }}>«{e.ejemplo}»</p>
                <p style={{ marginTop: 3, fontSize: 13, color: 'var(--gris)' }}>
                  {PARA[e.para]} · {e.veces === 1 ? 'una vez' : `${e.veces} veces`} · escrita por {e.escritaPor === 'modelo' ? 'un modelo y comprobada por el código' : 'el código'}
                  {e.estado !== 'propuesta' && ` · ${e.estado === 'aprobada' ? 'aprobada: se contesta sin modelo' : 'descartada: la contesta el modelo'}`}
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {e.estado === 'propuesta' && <><DecidirEscrita e={e} estado="aprobada" texto="Aprobar" oscuro /><DecidirEscrita e={e} estado="descartada" texto="Descartar" /></>}
                {e.estado === 'aprobada' && <DecidirEscrita e={e} estado="descartada" texto="Quitar" />}
                {e.estado === 'descartada' && <DecidirEscrita e={e} estado="aprobada" texto="Aprobar" />}
              </div>
            </div>
            {e.formato && <Molde texto={e.formato.texto} />}
            <ul className="prueba-escrita">
              {prueba.map((p) => (
                <li key={p.quien} className={p.vale ? 'vale' : 'no-vale'}>
                  <span className="punto" />
                  <strong>{dir.nombre(p.quien)}</strong>
                  {p.vale ? <details><summary>le vale; ver lo que le diría</summary><p>{p.texto}</p></details> : <span>no le vale: {p.motivo?.replace(/\.$/, '')}. Le contesta el modelo.</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Un botón que aprueba o descarta una empresa que Hedge ha aprendido a reconocer. */
function DecidirEmpresa({ e, estado, texto, oscuro }: { e: EmpresaAprendida; estado: 'aprobada' | 'descartada'; texto: string; oscuro?: boolean }) {
  return (
    <form action={decidirEmpresa}>
      <input type="hidden" name="clave" value={e.clave} />
      <input type="hidden" name="estado" value={estado} />
      <button className={oscuro ? 'boton oscuro' : 'boton'} type="submit">{texto}</button>
    </form>
  );
}

/**
 * Las empresas que Hedge ha aprendido a reconocer (decisión 68): la tabla de empresas cotizadas, comprobada con OpenFIGI, y lo
 * que no estaba en ella. Lo que una fuente externa confirma vale ya; lo que solo propone un modelo espera a una persona.
 */
async function Empresas() {
  const d = await datos();
  const tabla = (await d.empresas?.())?.empresas ?? [];
  const todas = (await d.empresasAprendidas?.().todas()) ?? [];
  const nombreDe = (e: EmpresaAprendida) => (e.empresa ? tabla.find((x) => x.id === e.empresa)?.nombre ?? e.empresa : `${e.nueva?.nombre} (${e.nueva?.ticker}, ${e.nueva?.mercado})`);
  const propuestas = todas.filter((e) => e.estado === 'propuesta');
  const valen = todas.filter((e) => e.estado === 'verificada' || e.estado === 'aprobada');
  const descartadas = todas.filter((e) => e.estado === 'descartada');
  const fila = (e: EmpresaAprendida, botones: React.ReactNode) => (
    <li key={e.clave} className="frase-aprendida">
      <div style={{ flex: '1 1 320px', minWidth: 0 }}>
        <p style={{ fontSize: 15, fontWeight: 600 }}>«{e.nombre}» → {nombreDe(e)}</p>
        <p style={{ marginTop: 3, fontSize: 14, color: 'var(--gris)' }}>{e.porque}{e.estado === 'aprobada' ? ' · aprobada por la gestora' : ''}</p>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>{botones}</div>
    </li>
  );
  return (
    <section className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <h2 style={{ fontSize: 19, fontWeight: 700 }}>¿Sabe qué empresa es cada nombre?</h2>
        <p style={{ marginTop: 6, fontSize: 14, color: 'var(--gris)', lineHeight: 1.5, maxWidth: 760 }}>
          Un fondo escribe «Banco Bilbao Vizcaya Argentaria» y el extracto, «BBVA»: es la misma empresa. Hedge lo sabe por el ISIN o por su
          tabla de {tabla.length} empresas cotizadas (el Ibex 35, el Euro Stoxx 50 y las mayores del mundo), cada una comprobada con
          OpenFIGI, el registro público de identificadores de Bloomberg. Lo que no está en la tabla lo busca en OpenFIGI al subir la
          ficha. {process.env.FARO_EMPRESAS_MODELO === 'si'
            ? 'Si aún no lo sabe, un modelo pequeño lo propone sin ver ninguna cifra. Lo que OpenFIGI confirma vale ya; lo demás, si lo apruebas.'
            : 'Lo que ni así reconoce se empareja solo por el nombre, y Hedge lo dice. (La entidad puede encender un modelo pequeño que proponga los que falten; lo que proponga, lo apruebas tú.)'}
        </p>
      </div>
      {!todas.length && <p style={{ fontSize: 14, color: 'var(--gris)' }}>Todavía nada fuera de la tabla: aparecerá aquí lo que Hedge aprenda al subir fichas de fondos.</p>}
      {propuestas.length > 0 && (
        <ul className="frases-aprendidas">
          {propuestas.map((e) => fila(e, <><DecidirEmpresa e={e} estado="aprobada" texto="Es esa" oscuro /><DecidirEmpresa e={e} estado="descartada" texto="No es" /></>))}
        </ul>
      )}
      {valen.length > 0 && (
        <details open={!propuestas.length}>
          <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 600 }}>{valen.length === 1 ? 'Una ya la reconoce' : `${valen.length} ya las reconoce`}, sin red ni modelo</summary>
          <ul className="frases-aprendidas">{valen.map((e) => fila(e, <DecidirEmpresa e={e} estado="descartada" texto="Quitar" />))}</ul>
        </details>
      )}
      {descartadas.length > 0 && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 13, color: 'var(--gris)' }}>{descartadas.length === 1 ? 'Una descartada' : `${descartadas.length} descartadas`}: se emparejan solo por el nombre</summary>
          <ul className="frases-aprendidas">{descartadas.map((e) => fila(e, <DecidirEmpresa e={e} estado="aprobada" texto="Es esa" />))}</ul>
        </details>
      )}
    </section>
  );
}
