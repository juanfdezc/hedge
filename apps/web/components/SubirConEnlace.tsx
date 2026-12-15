'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Subir un documento con el enlace de un asistente (decisión 95): una vez, y después se ve cómo va. Cuando está, se
 * vuelve al asistente: la conversación sigue allí.
 */
interface Documento {
  fichero: string;
  estado: 'esperando' | 'leyendo' | 'listo' | 'no_entra';
  errores: string[];
}

export function SubirConEnlace({ codigo, inicial }: { codigo: string; inicial: Documento | null }) {
  const [doc, setDoc] = useState<Documento | null>(inicial);
  const [fichero, setFichero] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const ruta = `/api/subir/${encodeURIComponent(codigo)}`;

  const mirar = useCallback(async () => {
    const r = await fetch(ruta, { cache: 'no-store' }).then((x) => x.json() as Promise<{ documento: Documento | null }>).catch(() => null);
    if (r?.documento) setDoc(r.documento);
  }, [ruta]);

  const pendiente = doc?.estado === 'esperando' || doc?.estado === 'leyendo';
  useEffect(() => {
    if (!pendiente) return;
    const t = setInterval(() => void mirar(), 1500);
    return () => clearInterval(t);
  }, [pendiente, mirar]);

  async function enviar(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      const r = await fetch(ruta, { method: 'POST', body: new FormData(ev.currentTarget) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) return setError(j.error ?? 'No se ha podido subir. Prueba otra vez.');
      await mirar();
    } catch {
      setError('No se ha podido conectar con Hedge. Prueba otra vez.');
    } finally {
      setEnviando(false);
    }
  }

  if (doc) {
    return (
      <div className="leyendo-tus-datos" role="status" aria-live="polite" data-estado={doc.estado}>
        {pendiente && <span className="punto-vivo" aria-hidden="true" />}
        <div>
          {pendiente && <><b>Leyendo {doc.fichero}…</b><span>Un informe largo tarda unos segundos.</span></>}
          {doc.estado === 'listo' && <><b>Ya está: Hedge ha leído {doc.fichero}.</b><span>Vuelve a tu asistente y pregúntale por tu cartera.</span></>}
          {doc.estado === 'no_entra' && (
            <>
              <b>No se ha podido usar {doc.fichero}.</b>
              <ul className="errores-ejemplo">{doc.errores.map((x) => <li key={x}>{x}</li>)}</ul>
              <span>Este enlace ya se ha usado: pide otro a tu asistente para subir otro documento.</span>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <form className="form-tus-datos" onSubmit={enviar}>
      <label className="zona-fichero" data-lleno={fichero ? 'si' : 'no'}>
        <input
          name="fichero" type="file" required
          accept=".xlsx,.csv,.txt,.pdf,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => setFichero(e.currentTarget.files?.[0]?.name ?? null)}
        />
        <b>{fichero ?? 'Elige tu documento'}</b>
        <span>{fichero ? 'Pulsa para cambiarlo' : 'Excel, CSV o PDF, de cualquier banco. Hasta 8 MB.'}</span>
      </label>
      {error && <p className="error-ejemplo" role="alert">{error}</p>}
      <div className="botones-ejemplo">
        <button className="boton primario" disabled={enviando || !fichero}>{enviando ? 'Subiendo…' : 'Subir'}</button>
      </div>
    </form>
  );
}
