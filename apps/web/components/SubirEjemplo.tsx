'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { entrar } from '@/app/acciones';

/**
 * Subir un cliente de ejemplo a la sala de demo (fase 5 de la plataforma, decisión 89). El visitante deja el extracto o
 * el informe de su banco, dice quién es y cómo invierte, y Hedge lo lee aparte. Mientras tanto, aquí se ve cómo va; si
 * entra, aparece en la sala como uno más y se puede entrar como él. Si no, se dice por qué, con su fila.
 */
interface EjemploVisto {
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

const TIPOS: { valor: EjemploVisto['tipo']; texto: string }[] = [
  { valor: 'asesorada', texto: 'Con gestora · asesorada' },
  { valor: 'no_asesorada', texto: 'Con gestora · no asesorada' },
  { valor: 'discrecional', texto: 'Con gestora · discrecional' },
  { valor: 'por_su_cuenta', texto: 'Por su cuenta, sin gestor' },
];
const PERFILES = [['conservador', 'Conservador'], ['moderado', 'Moderado'], ['equilibrado', 'Equilibrado'], ['dinamico', 'Dinámico'], ['agresivo', 'Agresivo']] as const;
const ESTADO: Record<EjemploVisto['estado'], string> = { esperando: 'En cola', leyendo: 'Leyendo…', listo: 'Ya está', no_entra: 'No ha entrado' };

export function SubirEjemplo() {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState<EjemploVisto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const listos = useRef(new Set<string>());
  const primera = useRef(true);

  const mirar = useCallback(async () => {
    const r = await fetch('/api/ejemplo', { cache: 'no-store' }).then((x) => x.json() as Promise<{ ejemplos: EjemploVisto[] }>).catch(() => null);
    if (!r) return;
    setLista(r.ejemplos);
    // Uno que acaba de entrar: la sala se vuelve a pintar con él dentro.
    const nuevos = r.ejemplos.filter((e) => e.estado === 'listo' && !listos.current.has(e.id));
    for (const e of nuevos) listos.current.add(e.id);
    if (nuevos.length && !primera.current) router.refresh();
    primera.current = false;
  }, [router]);

  useEffect(() => {
    void mirar();
  }, [mirar]);

  const pendientes = lista.some((e) => e.estado === 'esperando' || e.estado === 'leyendo');
  useEffect(() => {
    if (!pendientes) return;
    const t = setInterval(() => void mirar(), 2000);
    return () => clearInterval(t);
  }, [pendientes, mirar]);

  async function enviar(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      const r = await fetch('/api/ejemplo', { method: 'POST', body: new FormData(ev.currentTarget) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) return setError(j.error ?? 'No se ha podido subir. Prueba otra vez.');
      ev.currentTarget?.reset();
      setAbierto(false);
      await mirar();
      // Subir el primero abre el espacio de la visita: la sala pasa a ser la suya.
      router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="tarjeta-nueva subir-ejemplo">
      <span className="mas" aria-hidden="true">+</span>
      <b>¿Un cliente tuyo?</b>
      <span>
        Sube su extracto (Excel o CSV de cualquier banco) o el informe en PDF de su banco. Hedge lo lee con las mismas reglas
        que a los demás. Solo lo ves tú, y se borra con tu espacio.
      </span>
      {!abierto && (
        <button type="button" className="boton" onClick={() => setAbierto(true)}>Subir un cliente</button>
      )}
      {abierto && (
        <form className="form-ejemplo" onSubmit={enviar}>
          <label>
            <span>Fichero</span>
            <input name="fichero" type="file" required accept=".xlsx,.csv,.txt,.pdf,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
          </label>
          <label>
            <span>Nombre</span>
            <input name="nombre" required minLength={2} maxLength={60} placeholder="Por ejemplo, Ana P." autoComplete="off" />
          </label>
          <label>
            <span>Perfil de riesgo</span>
            <select name="perfil" defaultValue="moderado">
              {PERFILES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          <label>
            <span>Cómo invierte</span>
            <select name="tipo" defaultValue="asesorada">
              {TIPOS.map((t) => <option key={t.valor} value={t.valor}>{t.texto}</option>)}
            </select>
          </label>
          <small>No subas datos de una persona real sin su permiso: usa un extracto de prueba o quita los nombres.</small>
          {error && <p className="error-ejemplo" role="alert">{error}</p>}
          <div className="botones-ejemplo">
            <button type="button" className="boton" onClick={() => setAbierto(false)} disabled={enviando}>Cancelar</button>
            <button className="boton primario" disabled={enviando}>{enviando ? 'Subiendo…' : 'Subirlo'}</button>
          </div>
        </form>
      )}
      {lista.length > 0 && (
        <ul className="lista-ejemplos" aria-label="Tus clientes de ejemplo" aria-live="polite">
          {lista.map((e) => (
            <li key={e.id} data-estado={e.estado}>
              <div className="linea-ejemplo">
                <b>{e.nombre}</b>
                <span className="mono estado-ejemplo">{ESTADO[e.estado]}</span>
              </div>
              <span className="fichero-ejemplo">{e.fichero}{e.filas ? ` · ${e.filas} ${e.contenido === 'informe PDF' ? 'posiciones' : 'filas'}` : ''}</span>
              {e.estado === 'listo' && e.alias && (
                <form action={entrar}>
                  <button name="usuario" value={e.alias} className="boton-cabeza">Entrar como {e.nombre}</button>
                </form>
              )}
              {e.estado === 'no_entra' && (
                <ul className="errores-ejemplo">
                  {e.errores.slice(0, 4).map((x) => <li key={x}>{x}</li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
