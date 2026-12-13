'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * El clip del chat (decisión 65): sube la ficha de un fondo en PDF. El servidor la lee y devuelve la respuesta fija que la
 * analiza (`fondo:<id>`); el chat la pide como si fuera un botón, sin modelo.
 */
export function SubirFondo({ desactivado, alSubir, alFallar }: { desactivado: boolean; alSubir: (texto: string, plantilla: string) => void; alFallar: (texto: string, fichero: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);

  async function subir(f: File) {
    setSubiendo(true);
    try {
      const form = new FormData();
      form.append('fichero', f);
      const r = await fetch('/api/fondo', { method: 'POST', body: form });
      const d = (await r.json().catch(() => ({}))) as { error?: string; plantilla?: string; nombre?: string | null; fichero?: string };
      if (!r.ok || !d.plantilla) alFallar(d.error ?? `No he podido leer «${f.name}».`, f.name);
      else alSubir(`He subido «${d.fichero ?? f.name}». ¿Qué te parece este fondo?`, d.plantilla);
    } catch {
      alFallar('Se ha cortado la conexión al subir el documento.', f.name);
    } finally {
      setSubiendo(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <>
      <input ref={input} type="file" accept="application/pdf,.pdf" className="oculto" tabIndex={-1} aria-hidden="true" aria-label="Ficha del fondo en PDF" onChange={(e) => { const f = e.target.files?.[0]; if (f) void subir(f); }} />
      <button type="button" className="adjunto" disabled={desactivado || subiendo} onClick={() => input.current?.click()} aria-label="Subir la ficha de un fondo (PDF)" title="Sube la ficha de un fondo (PDF) y la analizo">
        {subiendo ? <span className="girando" aria-hidden="true" /> : (
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21.4 11.1 12.2 20.3a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg>
        )}
      </button>
    </>
  );
}

/** Lo justo de la Web Speech API (no está en los tipos de TypeScript). */
interface Reconocedor {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  processLocally?: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}
type ConstructorReconocedor = new () => Reconocedor;

/**
 * Dictar en vez de escribir. La voz se convierte en texto en la caja del chat: el cliente lo lee y lo envía él (nunca se envía
 * solo). Lo hace el navegador: si puede en el propio dispositivo, ahí; si no, su servicio de dictado (Chrome lo manda a Google;
 * Safari, a Apple), y se avisa la primera vez. En un navegador sin dictado, el botón no aparece.
 */
export function Dictar({ desactivado, alDictar }: { desactivado: boolean; alDictar: (texto: string, final: boolean) => void }) {
  const [hay, setHay] = useState(false);
  const [escuchando, setEscuchando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const rec = useRef<Reconocedor | null>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: ConstructorReconocedor; webkitSpeechRecognition?: ConstructorReconocedor };
    setHay(!!(w.SpeechRecognition ?? w.webkitSpeechRecognition));
  }, []);

  function empezar() {
    const w = window as unknown as { SpeechRecognition?: ConstructorReconocedor; webkitSpeechRecognition?: ConstructorReconocedor };
    const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!C) return;
    const r = new C();
    r.lang = 'es-ES';
    r.interimResults = true;
    r.continuous = false;
    // En el dispositivo si el navegador sabe (Chrome reciente); si no, su servicio de dictado.
    let local = false;
    try {
      if ('processLocally' in r) {
        r.processLocally = true;
        local = true;
      }
    } catch { /* no lo admite */ }
    if (!local && !localStorage.getItem('hedge-dictado-aviso')) {
      setAviso('Tu navegador convierte la voz en texto con su propio servicio (Chrome usa Google; Safari, Apple). Hedge solo recibe el texto, y no se envía hasta que tú lo mandes.');
      localStorage.setItem('hedge-dictado-aviso', '1');
    }
    r.onresult = (e) => {
      const partes = Array.from(e.results);
      alDictar(partes.map((x) => x[0]?.transcript ?? '').join(' ').trim(), partes.every((x) => x.isFinal));
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setAviso('No tengo permiso para usar el micrófono. Puedes darlo en los ajustes del navegador.');
      else if (e.error === 'language-not-supported' && local) setAviso('Tu navegador aún no sabe dictar en español en el dispositivo.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') setAviso('No he podido escucharte. Prueba otra vez o escríbelo.');
    };
    r.onend = () => setEscuchando(false);
    rec.current = r;
    setEscuchando(true);
    try {
      r.start();
    } catch {
      setEscuchando(false);
    }
  }

  if (!hay) return null;
  return (
    <>
      <button type="button" className={`adjunto${escuchando ? ' escuchando' : ''}`} disabled={desactivado} aria-pressed={escuchando}
        onClick={() => (escuchando ? rec.current?.stop() : empezar())} aria-label={escuchando ? 'Dejar de dictar' : 'Dictar la pregunta'} title={escuchando ? 'Te escucho… toca para terminar' : 'Dicta tu pregunta'}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
      </button>
      {aviso && (
        <div className="aviso-dictado" role="status">
          {aviso}
          <button type="button" onClick={() => setAviso(null)} aria-label="Cerrar el aviso">×</button>
        </div>
      )}
    </>
  );
}
