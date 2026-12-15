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
      const d = (await r.json().catch(() => ({}))) as { error?: string; plantilla?: string; nombre?: string | null; fichero?: string; tipo?: string };
      if (!r.ok || !d.plantilla) alFallar(d.error ?? `No he podido leer «${f.name}».`, f.name);
      else alSubir(d.tipo === 'propuesta' ? `He subido «${d.fichero ?? f.name}». ¿Qué cambia si firmo lo que me propone mi banco?` : `He subido «${d.fichero ?? f.name}». ¿Qué te parece este fondo?`, d.plantilla);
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
/** 16 kHz y mono: lo que pide la transcripción y lo justo para la voz (un minuto ocupa menos de 2 MB). */
const HZ = 16000;
const MAX_SEGUNDOS = 60;

/** Las muestras del micro, a 16 kHz y en WAV PCM de 16 bits. Se promedia cada tramo: así no se cuela el ruido de arriba. */
function aWav(trozos: Float32Array[], hzOrigen: number): Blob {
  const todo = new Float32Array(trozos.reduce((n, t) => n + t.length, 0));
  let k = 0;
  for (const t of trozos) {
    todo.set(t, k);
    k += t.length;
  }
  const paso = hzOrigen / HZ;
  const n = Math.floor(todo.length / paso);
  const pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const desde = Math.floor(i * paso);
    const hasta = Math.max(desde + 1, Math.floor((i + 1) * paso));
    let suma = 0;
    for (let j = desde; j < hasta && j < todo.length; j++) suma += todo[j]!;
    const m = Math.max(-1, Math.min(1, suma / (hasta - desde)));
    pcm[i] = m < 0 ? m * 0x8000 : m * 0x7fff;
  }
  const b = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(b);
  const pon = (i: number, t: string) => [...t].forEach((c, x) => v.setUint8(i + x, c.charCodeAt(0)));
  pon(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length * 2, true);
  pon(8, 'WAVE');
  pon(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, HZ, true);
  v.setUint32(28, HZ * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  pon(36, 'data');
  v.setUint32(40, pcm.length * 2, true);
  pcm.forEach((x, i) => v.setInt16(44 + i * 2, x, true));
  return new Blob([b], { type: 'audio/wav' });
}

interface Grabacion {
  parar: () => void;
  cancelar: () => void;
}

/**
 * El micro del chat (decisión 66). Si el servidor transcribe (Gemini en la UE), graba la pregunta en WAV, la manda a
 * `/api/voz` y pone el texto en la caja; si no, usa el dictado del navegador. En los dos casos el texto no se envía hasta
 * que la persona lo revisa y lo manda.
 */
export function Dictar({ desactivado, alDictar }: { desactivado: boolean; alDictar: (texto: string, final: boolean) => void }) {
  const [hay, setHay] = useState(false);
  const [servidor, setServidor] = useState<string | null>(null);
  const [escuchando, setEscuchando] = useState(false);
  const [pasando, setPasando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);
  const rec = useRef<Reconocedor | null>(null);
  const grab = useRef<Grabacion | null>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: ConstructorReconocedor; webkitSpeechRecognition?: ConstructorReconocedor };
    const navegador = !!(w.SpeechRecognition ?? w.webkitSpeechRecognition);
    setHay(navegador);
    let vivo = true;
    fetch('/api/voz').then((r) => r.json()).then((j: { servidor?: boolean; proveedor?: string }) => {
      if (!vivo || !j.servidor || !navigator.mediaDevices?.getUserMedia) return;
      setServidor(j.proveedor ?? 'el servidor');
      setHay(true);
    }).catch(() => {});
    return () => {
      vivo = false;
      grab.current?.cancelar();
      rec.current?.stop();
    };
  }, []);

  async function grabar() {
    try {
      if (!localStorage.getItem('hedge-voz-aviso')) {
        setAviso(`Tu voz se pasa a texto con ${servidor} y no se guarda. El texto vuelve a la caja y no se envía hasta que tú lo mandes.`);
        localStorage.setItem('hedge-voz-aviso', '1');
      }
    } catch { /* almacenamiento restringido */ }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch {
      setAviso('No tengo permiso para usar el micrófono. Puedes darlo en los ajustes del navegador.');
      return;
    }
    const ctx = new AudioContext();
    const fuente = ctx.createMediaStreamSource(stream);
    // ScriptProcessor está en todos los navegadores; con un minuto de voz basta.
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const trozos: Float32Array[] = [];
    proc.onaudioprocess = (e) => trozos.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    fuente.connect(proc);
    proc.connect(ctx.destination);
    const inicio = Date.now();
    const reloj = window.setInterval(() => {
      const s = Math.floor((Date.now() - inicio) / 1000);
      setSegundos(s);
      if (s >= MAX_SEGUNDOS) grab.current?.parar();
    }, 250);
    let parado = false;
    const soltar = () => {
      if (parado) return false;
      parado = true;
      window.clearInterval(reloj);
      proc.disconnect();
      fuente.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      const hz = ctx.sampleRate;
      void ctx.close();
      grab.current = null;
      return hz;
    };
    grab.current = {
      parar: () => {
        const hz = soltar();
        if (hz === false) return;
        setEscuchando(false);
        if (Date.now() - inicio < 500) return;
        void enviar(aWav(trozos, hz));
      },
      cancelar: () => {
        soltar();
      },
    };
    setSegundos(0);
    setEscuchando(true);
  }

  async function enviar(wav: Blob) {
    setPasando(true);
    try {
      const r = await fetch('/api/voz', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
      const j = (await r.json().catch(() => ({}))) as { texto?: string; error?: string };
      if (!r.ok) setAviso(j.error ?? 'No he podido pasar tu voz a texto. Prueba otra vez o escríbelo.');
      else if (!j.texto) setAviso('No he oído nada. Prueba otra vez, un poco más cerca del micro.');
      else alDictar(j.texto, true);
    } catch {
      setAviso('No he podido pasar tu voz a texto. Prueba otra vez o escríbelo.');
    } finally {
      setPasando(false);
    }
  }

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
    try {
      if (!local && !localStorage.getItem('hedge-dictado-aviso')) {
        setAviso('Tu navegador convierte la voz en texto con su propio servicio (Chrome usa Google; Safari, Apple). Hedge solo recibe el texto, y no se envía hasta que tú lo mandes.');
        localStorage.setItem('hedge-dictado-aviso', '1');
      }
    } catch { /* almacenamiento restringido */ }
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
  const pulsar = () => {
    if (servidor) return escuchando ? grab.current?.parar() : void grabar();
    return escuchando ? rec.current?.stop() : empezar();
  };
  const titulo = pasando ? 'Pasando tu voz a texto…' : escuchando ? `Te escucho (${segundos} s)… toca para terminar` : 'Dicta tu pregunta';
  return (
    <>
      <button type="button" className={`adjunto${escuchando ? ' escuchando' : ''}`} disabled={desactivado || pasando} aria-pressed={escuchando}
        onClick={pulsar} aria-label={escuchando ? 'Dejar de dictar' : pasando ? 'Pasando tu voz a texto' : 'Dictar la pregunta'} title={titulo}>
        {pasando ? <span className="girando" aria-hidden="true" /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>}
      </button>
      {escuchando && servidor && <span className="segundos-voz" aria-live="polite">{segundos} s</span>}
      {aviso && (
        <div className="aviso-dictado" role="status">
          {aviso}
          <button type="button" onClick={() => setAviso(null)} aria-label="Cerrar el aviso">×</button>
        </div>
      )}
    </>
  );
}
