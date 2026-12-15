'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { entrar } from '@/app/acciones';

/**
 * Subir tus datos (decisión 93): el extracto de tu banco o el informe de tu cartera, a tu espacio, que empieza vacío.
 * Hedge lo lee aparte, en otro proceso y sin modelo; aquí se ve cómo va. Si entra, entras como ese cliente sin pulsar
 * nada más. Si no, se dice por qué, con su fila o su página.
 */
interface Subido {
  id: string;
  fichero: string;
  nombre: string;
  tipo: 'asesorada' | 'no_asesorada' | 'discrecional' | 'por_su_cuenta';
  estado: 'esperando' | 'leyendo' | 'listo' | 'no_entra';
  alias: string | null;
  contenido: string | null;
  filas: number | null;
  errores: string[];
  avisos: string[];
}

const TIPOS: { valor: Subido['tipo']; texto: string }[] = [
  { valor: 'por_su_cuenta', texto: 'Por mi cuenta, sin gestor' },
  { valor: 'asesorada', texto: 'Con gestor · asesorada' },
  { valor: 'no_asesorada', texto: 'Con gestor · no asesorada' },
  { valor: 'discrecional', texto: 'Con gestor · discrecional (gestión de carteras)' },
];
const PERFILES = [['conservador', 'Conservador'], ['moderado', 'Moderado'], ['equilibrado', 'Equilibrado'], ['dinamico', 'Dinámico'], ['agresivo', 'Agresivo']] as const;
const ESTADO: Record<Subido['estado'], string> = { esperando: 'En cola', leyendo: 'Leyendo…', listo: 'Ya está', no_entra: 'No se ha podido leer' };

export function SubirTusDatos({ hayDatos }: { hayDatos: boolean }) {
  const [abierto, setAbierto] = useState(!hayDatos);
  const [lista, setLista] = useState<Subido[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [fichero, setFichero] = useState<string | null>(null);
  // El que acaba de subir: cuando entre, entra como él.
  const esperando = useRef<string | null>(null);

  const mirar = useCallback(async () => {
    const r = await fetch('/api/ejemplo', { cache: 'no-store' }).then((x) => x.json() as Promise<{ ejemplos: Subido[] }>).catch(() => null);
    if (!r) return;
    setLista(r.ejemplos);
    const suyo = r.ejemplos.find((e) => e.id === esperando.current);
    if (suyo?.estado === 'listo' && suyo.alias) {
      esperando.current = null;
      const f = new FormData();
      f.set('usuario', suyo.alias);
      f.set('donde', 'tuyo');
      await entrar(f);
    } else if (suyo?.estado === 'no_entra') {
      esperando.current = null;
    }
  }, []);

  useEffect(() => {
    void mirar();
  }, [mirar]);

  const pendientes = lista.some((e) => e.estado === 'esperando' || e.estado === 'leyendo');
  useEffect(() => {
    if (!pendientes) return;
    const t = setInterval(() => void mirar(), 1500);
    return () => clearInterval(t);
  }, [pendientes, mirar]);

  async function enviar(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    setError(null);
    setEnviando(true);
    try {
      const r = await fetch('/api/ejemplo', { method: 'POST', body: new FormData(form) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; ejemplo?: Subido };
      if (!r.ok || !j.ejemplo) return setError(j.error ?? 'No se ha podido subir. Prueba otra vez.');
      esperando.current = j.ejemplo.id;
      form.reset();
      setFichero(null);
      setAbierto(false);
      await mirar();
    } catch {
      setError('No se ha podido conectar con Hedge. Prueba otra vez.');
    } finally {
      setEnviando(false);
    }
  }

  const leyendo = lista.find((e) => e.estado === 'esperando' || e.estado === 'leyendo');

  return (
    <section className="tarjeta subir-tus-datos" aria-label="Sube tu fichero">
      {leyendo ? (
        <div className="leyendo-tus-datos" role="status" aria-live="polite">
          <span className="punto-vivo" aria-hidden="true" />
          <div>
            <b>Leyendo {leyendo.fichero}…</b>
            <span>Hedge lo lee con el código, sin modelo, y comprueba que cada tabla cuadra con su total. Un informe largo tarda unos segundos; entrarás solo cuando esté.</span>
          </div>
        </div>
      ) : !abierto ? (
        <button type="button" className="boton" onClick={() => setAbierto(true)}>Subir otro fichero</button>
      ) : (
        <form className="form-tus-datos" onSubmit={enviar}>
          <label className="zona-fichero" data-lleno={fichero ? 'si' : 'no'}>
            <input
              name="fichero" type="file" required
              accept=".xlsx,.csv,.txt,.pdf,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => setFichero(e.currentTarget.files?.[0]?.name ?? null)}
            />
            <b>{fichero ?? 'Elige tu fichero'}</b>
            <span>{fichero ? 'Pulsa para cambiarlo' : 'El extracto de movimientos o de posiciones (Excel o CSV, de cualquier banco) o el informe de tu cartera en PDF. Hasta 8 MB.'}</span>
          </label>
          <div className="campos-tus-datos">
            <label>
              <span>Cómo te llamamos</span>
              <input name="nombre" required minLength={2} maxLength={60} placeholder="Tu nombre o un alias" autoComplete="off" />
            </label>
            <label>
              <span>Tu perfil de riesgo</span>
              <select name="perfil" defaultValue="moderado">
                {PERFILES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </label>
            <label>
              <span>Cómo inviertes</span>
              <select name="tipo" defaultValue="por_su_cuenta">
                {TIPOS.map((t) => <option key={t.valor} value={t.valor}>{t.texto}</option>)}
              </select>
            </label>
          </div>
          <small>Con gestor, tendrás una gestora de ejemplo (Marta R.) a la que escribir y podrás ver también su lado. El tipo de servicio decide qué puede hacer Hedge: con uno asesorado, proponer; sin asesoramiento, solo informar y simular.</small>
          {error && <p className="error-ejemplo" role="alert">{error}</p>}
          <div className="botones-ejemplo">
            {hayDatos && <button type="button" className="boton" onClick={() => setAbierto(false)} disabled={enviando}>Cancelar</button>}
            <button className="boton primario" disabled={enviando}>{enviando ? 'Subiendo…' : 'Leer mi fichero'}</button>
          </div>
        </form>
      )}

      {lista.some((e) => e.estado === 'no_entra') && (
        <ul className="lista-ejemplos" aria-label="Lo que no se ha podido leer">
          {lista.filter((e) => e.estado === 'no_entra').slice(0, 3).map((e) => (
            <li key={e.id} data-estado={e.estado}>
              <div className="linea-ejemplo">
                <b>{e.fichero}</b>
                <span className="mono estado-ejemplo">{ESTADO[e.estado]}</span>
              </div>
              <ul className="errores-ejemplo">
                {e.errores.slice(0, 5).map((x) => <li key={x}>{x}</li>)}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
