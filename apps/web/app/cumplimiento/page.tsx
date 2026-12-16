import { conModelo, type FiltroCumplimiento, NOMBRE_BARRERA, paradasPorGuardian, type RespuestaApuntada, resumirCumplimiento } from 'faro/agente';
import { redirect } from 'next/navigation';
import { ApunteCumplimiento } from '@/components/ApunteCumplimiento';
import { Cabecera } from '@/components/Cabecera';
import { Mascota } from '@/components/Mascota';
import { sembrarCumplimiento } from '@/lib/cumplimiento-demo';
import { registroCumplimiento } from '@/lib/servidor';
import { directorio, leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hedge · Cumplimiento normativo' };

const VIA: Record<string, string> = {
  apertura: 'Saludo de entrada', boton: 'Botón', intencion: 'Pregunta reconocida', aclaracion: 'Aclaración', aprendida: 'Frase aprendida', escrita: 'Respuesta escrita y aprobada',
  enrutador: 'Elegida por el modelo pequeño', modelo: 'Modelo',
};
const SOLO: { id: NonNullable<FiltroCumplimiento['solo']> | ''; texto: string }[] = [
  { id: '', texto: 'Todas' }, { id: 'bloqueadas', texto: 'Bloqueadas' }, { id: 'reescritas', texto: 'Devueltas por el auditor' }, { id: 'guardian', texto: 'Paradas por el guardián' }, { id: 'modelo', texto: 'Con modelo' },
];
const hora = (iso: string) => new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const aliasDe = (r: RespuestaApuntada) => ('cliente' in r.quien ? r.quien.cliente : r.quien.gestor);

function Estado({ r }: { r: RespuestaApuntada }) {
  const guardian = paradasPorGuardian(r);
  if (r.bloqueada) return <span className="cum-estado" data-tono="mal">Bloqueada</span>;
  if (r.reescrituras > 0) return <span className="cum-estado" data-tono="aviso">Devuelta {r.reescrituras === 1 ? 'una vez' : `${r.reescrituras} veces`}</span>;
  if (guardian.length) return <span className="cum-estado" data-tono="aviso">El guardián paró {guardian.length === 1 ? 'una petición' : `${guardian.length} peticiones`}</span>;
  return <span className="cum-estado" data-tono="bien">Sin incidencias</span>;
}

export default async function Cumplimiento({ searchParams }: { searchParams: Promise<{ solo?: string; quien?: string }> }) {
  const dir = await directorio();
  const s = await leerSesion();
  if (!s || s.rol !== 'cumplimiento') redirect('/empezar');
  const u = dir.usuario(s.usuario)!;
  await sembrarCumplimiento(s.espacio);
  const reg = await registroCumplimiento();
  const q = await searchParams;
  const solo = SOLO.find((x) => x.id && x.id === q.solo)?.id || undefined;
  const todas = await reg.respuestas();
  const personas = [...new Set(todas.map(aliasDe))].sort();
  const quien = personas.includes(q.quien ?? '') ? q.quien : undefined;
  const lista = await reg.respuestas({ ...(solo ? { solo } : {}), ...(quien ? { quien } : {}) });
  const k = resumirCumplimiento(todas);
  const cadena = await reg.cadena();
  const accesos = (await reg.accesos()).slice(0, 6);
  const compartidas = (await reg.compartidas()).slice(0, 8);
  const enlace = (p: { solo?: string; quien?: string }) => {
    const sp = new URLSearchParams({ ...(p.solo ? { solo: p.solo } : {}), ...(p.quien ? { quien: p.quien } : {}) }).toString();
    return sp ? `/cumplimiento?${sp}` : '/cumplimiento';
  };
  const casillas = [
    { titulo: 'Respuestas', cifra: k.respuestas, texto: `de ${k.personas} ${k.personas === 1 ? 'persona' : 'personas'}; cada una con su recibo`, bien: true },
    { titulo: 'Sin modelo', cifra: k.sinModelo, de: `de ${k.respuestas}`, texto: 'las escribió el código: siempre salen igual', bien: true },
    { titulo: 'Devueltas', cifra: k.reescritas, texto: 'el auditor paró un borrador y el modelo lo corrigió', bien: k.reescritas === 0 },
    { titulo: 'Bloqueadas', cifra: k.bloqueadas, texto: 'el cliente vio un texto prudente, no el borrador', bien: k.bloqueadas === 0 },
    { titulo: 'Guardián', cifra: k.paradasGuardian, texto: 'peticiones que ese cliente no puede tener', bien: k.paradasGuardian === 0 },
  ];

  return (
    <div className="pagina">
      <Cabecera titulo="Cumplimiento normativo" nombre={u.nombre} iniciales={u.iniciales} gestor />
      <div className="pagina-fuentes pagina-cumplimiento">
        <section className="cabeza-fuentes">
          <Mascota tam={56} />
          <div>
            <h1>Todo lo que Hedge ha dicho, y por qué se puede creer</h1>
            <p style={{ marginTop: 8, fontSize: 16, color: 'var(--gris)', lineHeight: 1.55, maxWidth: 780 }}>
              Cada respuesta deja un apunte: quién preguntó, por qué carril se contestó, qué se consultó al motor, qué paró el guardián y
              qué devolvió el auditor. Con su recibo, la cuenta se repite ahora, sin modelo. Aquí no se pregunta ni se cambia nada: solo se revisa.
            </p>
          </div>
        </section>

        <nav className="vistazo" aria-label="De un vistazo">
          {casillas.map((c) => (
            <a key={c.titulo} href="#apuntes" data-bien={c.bien}>
              <span className="titulo"><i aria-hidden="true" />{c.titulo}</span>
              <b>{c.cifra}{c.de && <small> {c.de}</small>}</b>
              <span>{c.texto}</span>
            </a>
          ))}
        </nav>

        <section className="tarjeta cum-cadena" data-ok={cadena.ok} aria-labelledby="t-cadena">
          <div>
            <h2 id="t-cadena">{cadena.ok ? 'El registro está entero' : `El registro se ha tocado en el apunte ${cadena.en}`}</h2>
            <p>
              {cadena.ok
                ? (cadena.apuntes === 1 ? 'El apunte está guardado con su huella: si alguien lo quita o lo cambia, aquí se ve.' : `Los ${cadena.apuntes} apuntes están encadenados: cada uno guarda la huella del anterior. Si alguien quita o cambia uno, aquí se ve.`)
                : cadena.porque === 'cambiado' ? 'Su contenido no da la huella con la que se guardó: alguien lo ha cambiado.' : 'Falta o sobra un apunte: la huella del anterior no cuadra.'}
            </p>
          </div>
          <div className="cum-exportar">
            <a className="cum-boton" href="/api/cumplimiento?formato=csv" download>Descargar en Excel (CSV)</a>
            <a className="cum-boton" href="/api/cumplimiento?formato=json" download>Descargar entero (JSON)</a>
            <small>El JSON lleva cada recibo: las cuentas se repiten fuera de aquí con <code className="mono">pnpm recibo</code>.</small>
          </div>
        </section>

        {k.porBarrera.length > 0 && (
          <section className="tarjeta cum-barreras" aria-labelledby="t-barreras">
            <h2 id="t-barreras">Qué ha parado el auditor</h2>
            <ul>
              {k.porBarrera.map((b) => <li key={b.barrera}><b>{b.veces}</b><span>{b.nombre}</span></li>)}
            </ul>
            <small>Nada de esto llegó al cliente: el borrador se devolvió al modelo y, si insistió, se cambió por un texto prudente.</small>
          </section>
        )}

        <section id="apuntes" className="ancla" aria-labelledby="t-apuntes">
          <div className="cum-cabeza-lista">
            <h2 id="t-apuntes">Respuestas</h2>
            <nav className="cum-filtros" aria-label="Filtrar">
              {SOLO.map((f) => <a key={f.id} href={enlace({ solo: f.id, quien })} aria-current={(solo ?? '') === f.id ? 'true' : undefined}>{f.texto}</a>)}
            </nav>
            <nav className="cum-filtros" aria-label="De quién">
              <a href={enlace({ solo })} aria-current={!quien ? 'true' : undefined}>Cualquiera</a>
              {personas.map((p) => <a key={p} href={enlace({ solo, quien: p })} aria-current={quien === p ? 'true' : undefined}>{dir.usuario(p)?.nombre ?? p}</a>)}
            </nav>
          </div>
          {lista.length === 0 ? <p className="tarjeta cum-vacio">{todas.length === 0 ? 'Aún no hay respuestas. En cuanto alguien pregunte a Hedge, aparecerán aquí.' : 'Ninguna respuesta con ese filtro.'}</p> : (
            <ol className="cum-lista">
              {lista.map((r) => (
                <li key={r.n} className="tarjeta cum-apunte" data-tono={r.bloqueada ? 'mal' : r.reescrituras || paradasPorGuardian(r).length ? 'aviso' : 'bien'}>
                  <div className="cum-linea">
                    <span className="mono cum-n">#{r.n}</span>
                    <span className="cum-quien"><b>{dir.usuario(aliasDe(r))?.nombre ?? aliasDe(r)}</b> · {'cliente' in r.quien ? 'cliente' : 'gestora'}</span>
                    <span className="cum-hora">{hora(r.cuando)}</span>
                    {r.ejemplo && <span className="cum-ejemplo" title="La hizo Hedge de verdad, con las mismas barreras, para que la demo no empiece vacía">Ejemplo de la demo</span>}
                    <Estado r={r} />
                  </div>
                  <p className="cum-pregunta">{r.pregunta ?? 'Saludo de entrada: lo que cambió desde su última visita'}</p>
                  <div className="cum-datos">
                    <span>{VIA[r.via] ?? r.via}</span>
                    <span>{!conModelo(r) ? 'Sin modelo' : r.ejemplo ? 'Un modelo de guion, que se porta mal a propósito' : r.modelo}</span>
                    <span>{r.herramientas.length === 1 ? '1 consulta al motor' : `${r.herramientas.length} consultas al motor`}</span>
                    <span>{r.cifras === 1 ? '1 cifra con su fuente' : `${r.cifras} cifras con su fuente`}</span>
                  </div>
                  {(r.barreras.length > 0 || paradasPorGuardian(r).length > 0) && (
                    <ul className="cum-porque">
                      {r.barreras.map((b) => <li key={b}>Auditor: {NOMBRE_BARRERA[b][0]!.toLowerCase() + NOMBRE_BARRERA[b].slice(1)}</li>)}
                      {r.parado.length > 0 && <li className="cum-parado">Lo que no dejó pasar: {r.parado.map((t, i) => <q key={i}>{t}</q>)}</li>}
                      {paradasPorGuardian(r).map((h, i) => <li key={`g${i}`}>Guardián: <code className="mono">{h.nombre}</code> no existe para este cliente</li>)}
                    </ul>
                  )}
                  <ApunteCumplimiento n={r.n} conRecibo={!!r.recibo} />
                </li>
              ))}
            </ol>
          )}
        </section>

        {compartidas.length > 0 && (
          <section className="tarjeta cum-accesos" aria-labelledby="t-compartidas">
            <h2 id="t-compartidas">Lo que las gestoras han compartido</h2>
            <p>Una gestora puede pasar a su cliente una respuesta de su Hedge. Solo si habla de ese cliente y es algo que él puede ver por su cuenta; queda quién, a quién, cuál y con qué nota.</p>
            <ul>
              {compartidas.map((a) => (
                <li key={a.n}><span className="mono">#{a.n}</span><b>{dir.usuario(a.quien)?.nombre ?? a.quien}</b><span>compartió con {dir.usuario(a.cliente)?.nombre ?? a.cliente}{a.pregunta ? `: «${a.pregunta}»` : ' una respuesta'}{a.nota ? ` · Nota: «${a.nota}»` : ''}</span><span>{hora(a.cuando)}</span></li>
              ))}
            </ul>
          </section>
        )}

        <section className="tarjeta cum-accesos" aria-labelledby="t-accesos">
          <h2 id="t-accesos">Quién ha mirado</h2>
          <p>Abrir una respuesta o descargar el registro también deja su apunte, en la misma cadena.</p>
          {accesos.length === 0 ? <small>Nadie ha abierto todavía ninguna respuesta.</small> : (
            <ul>
              {accesos.map((a) => (
                <li key={a.n}><span className="mono">#{a.n}</span><b>{dir.usuario(a.quien)?.nombre ?? a.quien}</b><span>{a.que === 'exportacion' ? 'descargó el registro' : `abrió la respuesta #${a.apunte}`}</span><span>{hora(a.cuando)}</span></li>
              ))}
            </ul>
          )}
        </section>

        <footer className="cum-pie">
          <p>
            Es lo que MiFID II pide conservar de lo que se dice a un cliente (Directiva 2014/65/UE, art. 16.6 y 16.7; Reglamento Delegado (UE) 2017/565, arts. 72 y 76).
            Hedge nunca ejecuta operaciones: lo que se hace, lo hace el banco, y queda en el hilo del cliente con su gestora.
          </p>
        </footer>
      </div>
    </div>
  );
}
