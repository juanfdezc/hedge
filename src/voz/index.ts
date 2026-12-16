/**
 * La voz del chat (decisión 66): el navegador graba la pregunta en WAV (16 kHz, mono) y el servidor la pasa a texto con
 * Gemini Transcribe (`gemini-transcribe-1`, unos 0,003 $ por minuto), en español y con el vocabulario de Hedge (nombres de
 * fondos, TIR, ETF…). El texto vuelve a la caja del chat y no se envía hasta que la persona lo revisa: el modelo de Hedge
 * nunca recibe audio y la transcripción no es una instrucción.
 *
 * Dos maneras de llamarlo, con la misma petición:
 * - `gemini`: la API de Google AI Studio con su clave (`GEMINI_API_KEY`). Para probar; en el plan de pago Google no usa
 *   los datos para entrenar.
 * - `vertex`: Google Cloud (Vertex AI, hoy «Agent Platform») en la multirregión `eu` (`FARO_VOZ_PROYECTO`, `FARO_VOZ_REGION`;
 *   `gemini-transcribe-1` solo está en `eu` y `us`, no en una región suelta como `europe-west4`), con la cuenta de servicio de
 *   Cloud Run (el token sale del servidor de metadatos) o `GOOGLE_OAUTH_TOKEN` en local. Para producción.
 * Sin ninguna, la web usa el dictado del navegador.
 */
import { cortar } from '../almacen/texto';

export interface ConfigVoz {
  proveedor: 'gemini' | 'vertex';
  modelo: string;
  clave?: string;
  proyecto?: string;
  region?: string;
  /** Un token fijo (pruebas o `gcloud auth print-access-token`); si no, el del servidor de metadatos. */
  token?: string;
}

export const MODELO_VOZ = 'gemini-transcribe-1';
/** Lo más largo que se acepta: una pregunta, no una reunión. */
export const MAX_SEGUNDOS = 60;
/** 60 s a 16 kHz, mono, 16 bits, más la cabecera: menos de 2 MB. Un poco más por si el navegador graba a 22 kHz. */
export const MAX_BYTES_VOZ = 2_700_000;

/** Lee la configuración del entorno. Sin nada configurado, `null`: la web usa el dictado del navegador. */
export function configVoz(env: Record<string, string | undefined> = process.env): ConfigVoz | null {
  const modelo = env.FARO_VOZ_MODELO?.trim() || MODELO_VOZ;
  const quiere = env.FARO_VOZ?.trim().toLowerCase();
  if (quiere === 'no') return null;
  if ((quiere === 'vertex' || (!quiere && env.FARO_VOZ_PROYECTO)) && env.FARO_VOZ_PROYECTO) {
    return { proveedor: 'vertex', modelo, proyecto: env.FARO_VOZ_PROYECTO.trim(), region: env.FARO_VOZ_REGION?.trim() || 'eu', ...(env.GOOGLE_OAUTH_TOKEN ? { token: env.GOOGLE_OAUTH_TOKEN } : {}) };
  }
  if ((quiere === 'gemini' || !quiere) && env.GEMINI_API_KEY) return { proveedor: 'gemini', modelo, clave: env.GEMINI_API_KEY };
  return null;
}

export interface Wav {
  ok: boolean;
  segundos: number;
  hz: number;
  error?: string;
}

/** Comprueba que es un WAV PCM de 16 bits y mono, y cuánto dura. No se manda a nadie lo que no lo es. */
export function comprobarWav(b: Uint8Array): Wav {
  const mal = (error: string): Wav => ({ ok: false, segundos: 0, hz: 0, error });
  if (b.length > MAX_BYTES_VOZ) return mal(`Es demasiado largo: como mucho ${MAX_SEGUNDOS} segundos.`);
  const txt = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (b.length < 44 || txt(0, 4) !== 'RIFF' || txt(8, 4) !== 'WAVE') return mal('No es una grabación en WAV.');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 12;
  let hz = 0;
  let canales = 0;
  let bits = 0;
  let formato = 0;
  let datos = -1;
  while (i + 8 <= b.length) {
    const id = txt(i, 4);
    const n = v.getUint32(i + 4, true);
    if (id === 'fmt ') {
      formato = v.getUint16(i + 8, true);
      canales = v.getUint16(i + 10, true);
      hz = v.getUint32(i + 12, true);
      bits = v.getUint16(i + 22, true);
    } else if (id === 'data') {
      datos = Math.min(n, b.length - i - 8);
      break;
    }
    i += 8 + n + (n % 2);
  }
  if (formato !== 1 || bits !== 16 || canales !== 1) return mal('La grabación tiene que ser PCM de 16 bits y un canal.');
  if (hz < 8000 || hz > 48000) return mal('La frecuencia de la grabación no es válida.');
  if (datos < 0) return mal('La grabación está vacía.');
  const segundos = datos / (hz * 2);
  if (segundos < 0.3) return mal('No se oye nada: la grabación es demasiado corta.');
  if (segundos > MAX_SEGUNDOS + 1) return mal(`Es demasiado largo: como mucho ${MAX_SEGUNDOS} segundos.`);
  return { ok: true, segundos: Math.round(segundos * 10) / 10, hz };
}

/** Palabras que Hedge espera oír y que un reconocedor general escribe mal. Se completan con los nombres de los datos. */
export const VOCABULARIO_BASE = [
  'Hedge', 'TIR', 'TWR', 'ETF', 'ETFs', 'ISIN', 'KID', 'KIID', 'MSCI World', 'MSCI', 'S&P 500', 'Nasdaq', 'Euro Stoxx 50', 'Ibex 35',
  'renta fija', 'renta variable', 'plan de pensiones', 'traspaso', 'reembolso', 'plusvalía', 'minusvalía', 'regla de los dos meses',
  'value', 'growth', 'quality', 'azValor', 'Cobas', 'Magallanes', 'Bestinver', 'Fundsmith', 'Carmignac', 'Vanguard', 'iShares',
  'Amundi', 'Xtrackers', 'BlackRock', 'Pictet', 'Robeco', 'DWS', 'Morningstar', 'SFDR', 'IRPF', 'MiFID', 'BCE', 'Fed', 'Brent',
];

/** El vocabulario de una petición: el de Hedge y los nombres que pasan los datos, sin repetir y como mucho 1.000. */
export function vocabulario(extra: string[] = []): string[] {
  const vistos = new Set<string>();
  const fuera: string[] = [];
  for (const t of [...VOCABULARIO_BASE, ...extra]) {
    const x = t.replace(/\s+/g, ' ').trim();
    if (x.length < 2 || x.length > 60 || vistos.has(x.toLowerCase())) continue;
    vistos.add(x.toLowerCase());
    fuera.push(x);
    if (fuera.length >= 1000) break;
  }
  return fuera;
}

export interface Transcripcion {
  texto: string;
  segundos: number;
  modelo: string;
  proveedor: ConfigVoz['proveedor'];
}

type Fetch = typeof fetch;
let tokenGuardado: { token: string; hasta: number } | null = null;

/** El token de la cuenta de servicio en Cloud Run, del servidor de metadatos (sin dependencias), guardado hasta que caduca. */
async function tokenVertex(cfg: ConfigVoz, f: Fetch): Promise<string> {
  if (cfg.token) return cfg.token;
  if (tokenGuardado && tokenGuardado.hasta > Date.now() + 60_000) return tokenGuardado.token;
  const r = await f('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' } });
  if (!r.ok) throw new Error('No hay credenciales de Google Cloud para la transcripción.');
  const j = (await r.json()) as { access_token: string; expires_in: number };
  tokenGuardado = { token: j.access_token, hasta: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

/** La dirección de la petición en cada proveedor. */
export function direccion(cfg: ConfigVoz): string {
  if (cfg.proveedor === 'vertex') {
    // Una multirregión (`eu`, `us`) tiene su propia dirección; una región suelta, la suya; `global`, la general.
    const host = cfg.region === 'global' ? 'aiplatform.googleapis.com' : cfg.region === 'eu' || cfg.region === 'us' ? `aiplatform.${cfg.region}.rep.googleapis.com` : `${cfg.region}-aiplatform.googleapis.com`;
    return `https://${host}/v1/projects/${cfg.proyecto}/locations/${cfg.region}/publishers/google/models/${cfg.modelo}:generateContent`;
  }
  return `https://generativelanguage.googleapis.com/v1beta/models/${cfg.modelo}:generateContent`;
}

/** El cuerpo de la petición: el audio en línea, en español, en modo «smart» (sin muletillas) y con el vocabulario. */
export function peticion(wav: Uint8Array, vocab: string[], conConfig = true) {
  return {
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: Buffer.from(wav).toString('base64') } }] }],
    ...(conConfig ? { generationConfig: { audioTranscriptionConfig: { languageCodes: ['es-ES'], mode: 'SMART', ...(vocab.length ? { customVocabulary: vocab } : {}) } } } : {}),
  };
}

interface RespuestaGemini {
  candidates?: { content?: { parts?: { text?: string; audioTranscription?: { text?: string } }[] } }[];
  error?: { message?: string };
}

/** El texto de la respuesta: cada parte, unidas con espacios (con varias voces o idiomas vienen en varias). */
export function textoDe(r: RespuestaGemini): string {
  const partes = r.candidates?.[0]?.content?.parts ?? [];
  return partes.map((p) => p.audioTranscription?.text ?? p.text ?? '').map((t) => t.trim()).filter(Boolean).join(' ');
}

/** Lo que vuelve a la caja del chat: una línea, sin comillas alrededor y como mucho 1.000 caracteres. */
export function limpiar(t: string): string {
  const x = t.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().replace(/^["«“](.*)["»”]$/, '$1');
  return x.length > 1000 ? `${cortar(x, 999).trimEnd()}…` : x;
}

/**
 * Pasa una grabación a texto. `fetch` se inyecta en los tests. Si el modelo no admite la configuración de transcripción
 * (otro modelo puesto en `FARO_VOZ_MODELO`), se repite una vez sin ella.
 */
export async function transcribir(wav: Uint8Array, cfg: ConfigVoz, op: { fetch?: Fetch; vocabulario?: string[] } = {}): Promise<Transcripcion> {
  const w = comprobarWav(wav);
  if (!w.ok) throw new Error(w.error);
  const f = op.fetch ?? fetch;
  const cabeceras: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.proveedor === 'gemini') cabeceras['x-goog-api-key'] = cfg.clave!;
  else cabeceras.Authorization = `Bearer ${await tokenVertex(cfg, f)}`;
  const vocab = op.vocabulario ?? vocabulario();
  let conConfig = true;
  for (let intento = 0; intento < 2; intento++) {
    const r = await f(direccion(cfg), { method: 'POST', headers: cabeceras, body: JSON.stringify(peticion(wav, vocab, conConfig)), signal: AbortSignal.timeout(30_000) });
    const j = (await r.json().catch(() => ({}))) as RespuestaGemini;
    if (r.ok) return { texto: limpiar(textoDe(j)), segundos: w.segundos, modelo: cfg.modelo, proveedor: cfg.proveedor };
    if (r.status === 400 && conConfig && /audio_?transcription_?config|unknown name|invalid json payload/i.test(j.error?.message ?? '')) {
      conConfig = false;
      continue;
    }
    if (r.status === 401 || r.status === 403) throw new Error('La clave de la transcripción no vale o no tiene permiso.');
    if (r.status === 429) throw new Error('Hay demasiadas transcripciones a la vez. Prueba dentro de un momento.');
    throw new Error(`La transcripción ha fallado (${r.status}).`);
  }
  throw new Error('La transcripción ha fallado.');
}

/** Un WAV PCM de 16 bits y mono a partir de muestras (para los tests y para quien grabe en el servidor). */
export function wavDe(muestras: Int16Array, hz: number): Uint8Array {
  const b = new Uint8Array(44 + muestras.length * 2);
  const v = new DataView(b.buffer);
  const pon = (i: number, s: string) => [...s].forEach((c, k) => (b[i + k] = c.charCodeAt(0)));
  pon(0, 'RIFF');
  v.setUint32(4, 36 + muestras.length * 2, true);
  pon(8, 'WAVE');
  pon(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, hz, true);
  v.setUint32(28, hz * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  pon(36, 'data');
  v.setUint32(40, muestras.length * 2, true);
  muestras.forEach((m, k) => v.setInt16(44 + k * 2, m, true));
  return b;
}
