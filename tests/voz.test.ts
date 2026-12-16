import { describe, expect, it } from 'vitest';
import { comprobarWav, configVoz, direccion, limpiar, MAX_SEGUNDOS, peticion, transcribir, vocabulario, wavDe } from '../src/voz';

/** Un segundo de un tono suave a 16 kHz: basta para probar sin micro ni red. */
const tono = (segundos = 1, hz = 16000) => wavDe(Int16Array.from({ length: Math.round(segundos * hz) }, (_, i) => Math.round(3000 * Math.sin(i / 8))), hz);

describe('La voz del chat (decisión 66)', () => {
  it('sin nada configurado no transcribe el servidor: el navegador dicta', () => {
    expect(configVoz({})).toBeNull();
    expect(configVoz({ GEMINI_API_KEY: 'x', FARO_VOZ: 'no' })).toBeNull();
    expect(configVoz({ GEMINI_API_KEY: 'x' })).toEqual({ proveedor: 'gemini', modelo: 'gemini-transcribe-1', clave: 'x' });
    expect(configVoz({ FARO_VOZ_PROYECTO: 'mi-proyecto', GEMINI_API_KEY: 'x' })).toEqual({ proveedor: 'vertex', modelo: 'gemini-transcribe-1', proyecto: 'mi-proyecto', region: 'eu' });
    expect(configVoz({ FARO_VOZ: 'gemini', FARO_VOZ_PROYECTO: 'p', GEMINI_API_KEY: 'x', FARO_VOZ_MODELO: 'otro' })?.modelo).toBe('otro');
  });

  it('solo acepta un WAV PCM de 16 bits, mono y de menos de un minuto', () => {
    expect(comprobarWav(tono(2))).toEqual({ ok: true, segundos: 2, hz: 16000 });
    expect(comprobarWav(new TextEncoder().encode('%PDF-1.7 esto no es audio, es un PDF con texto de relleno')).error).toMatch(/No es una grabación en WAV/);
    expect(comprobarWav(tono(0.1)).error).toMatch(/demasiado corta/);
    expect(comprobarWav(tono(MAX_SEGUNDOS + 5)).ok).toBe(false);
    const estereo = tono(1);
    new DataView(estereo.buffer).setUint16(22, 2, true);
    expect(comprobarWav(estereo).error).toMatch(/un canal/);
  });

  it('pide español, el modo que quita muletillas y el vocabulario de Hedge', () => {
    const p = peticion(tono(1), vocabulario(['Atalaya Valor Internacional FI', 'MSCI World']));
    expect(p.contents[0]!.parts[0]!.inlineData.mimeType).toBe('audio/wav');
    expect(p.generationConfig?.audioTranscriptionConfig).toMatchObject({ languageCodes: ['es-ES'], mode: 'SMART' });
    const v = p.generationConfig!.audioTranscriptionConfig.customVocabulary!;
    expect(v).toContain('azValor');
    expect(v).toContain('Atalaya Valor Internacional FI');
    expect(v.filter((x) => x === 'MSCI World')).toHaveLength(1);
    expect(direccion({ proveedor: 'vertex', modelo: 'gemini-transcribe-1', proyecto: 'p', region: 'eu' })).toBe('https://aiplatform.eu.rep.googleapis.com/v1/projects/p/locations/eu/publishers/google/models/gemini-transcribe-1:generateContent');
    expect(direccion({ proveedor: 'vertex', modelo: 'gemini-transcribe-1', proyecto: 'p', region: 'europe-southwest1' })).toBe('https://europe-southwest1-aiplatform.googleapis.com/v1/projects/p/locations/europe-southwest1/publishers/google/models/gemini-transcribe-1:generateContent');
  });

  it('transcribe con la clave de AI Studio y devuelve el texto limpio', async () => {
    const vistas: { url: string; init: RequestInit }[] = [];
    const falso = (async (url: string, init: RequestInit) => {
      vistas.push({ url, init });
      return Response.json({ candidates: [{ content: { parts: [{ text: '«¿Cuánto me ha costado', audioTranscription: { text: '«¿Cuánto me ha costado' } }, { audioTranscription: { text: 'el MSCI World este año?»' } }] } }] });
    }) as unknown as typeof fetch;
    const t = await transcribir(tono(2), { proveedor: 'gemini', modelo: 'gemini-transcribe-1', clave: 'clave-de-prueba' }, { fetch: falso });
    expect(t).toEqual({ texto: '¿Cuánto me ha costado el MSCI World este año?', segundos: 2, modelo: 'gemini-transcribe-1', proveedor: 'gemini' });
    expect(vistas[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-transcribe-1:generateContent');
    expect((vistas[0]!.init.headers as Record<string, string>)['x-goog-api-key']).toBe('clave-de-prueba');
  });

  it('en Vertex usa el token de la cuenta de servicio; si el modelo no admite la configuración, repite sin ella', async () => {
    const vistas: { url: string; cuerpo: string; auth?: string }[] = [];
    const falso = (async (url: string, init: RequestInit) => {
      const h = (init.headers ?? {}) as Record<string, string>;
      vistas.push({ url, cuerpo: String(init.body ?? ''), auth: h.Authorization });
      if (url.includes('metadata.google.internal')) return Response.json({ access_token: 'tok', expires_in: 3600 });
      if (vistas.filter((v) => v.url.includes('aiplatform')).length === 1) return Response.json({ error: { message: 'Invalid JSON payload received. Unknown name "audioTranscriptionConfig"' } }, { status: 400 });
      return Response.json({ candidates: [{ content: { parts: [{ text: 'hola' }] } }] });
    }) as unknown as typeof fetch;
    const t = await transcribir(tono(1), { proveedor: 'vertex', modelo: 'gemini-2.5-flash', proyecto: 'p', region: 'europe-west4' }, { fetch: falso });
    expect(t.texto).toBe('hola');
    const llamadas = vistas.filter((v) => v.url.includes('aiplatform'));
    expect(llamadas).toHaveLength(2);
    expect(llamadas[0]!.auth).toBe('Bearer tok');
    expect(llamadas[0]!.cuerpo).toMatch(/audioTranscriptionConfig/);
    expect(llamadas[1]!.cuerpo).not.toMatch(/audioTranscriptionConfig/);
  });

  it('los errores se dicen en palabras, sin la clave', async () => {
    const con = (status: number) => (async () => Response.json({ error: { message: 'API key not valid: clave-secreta' } }, { status })) as unknown as typeof fetch;
    const cfg = { proveedor: 'gemini' as const, modelo: 'gemini-transcribe-1', clave: 'clave-secreta' };
    await expect(transcribir(tono(1), cfg, { fetch: con(403) })).rejects.toThrow(/no vale o no tiene permiso/);
    await expect(transcribir(tono(1), cfg, { fetch: con(429) })).rejects.toThrow(/demasiadas/);
    await expect(transcribir(tono(1), cfg, { fetch: con(500) })).rejects.toThrow(/ha fallado \(500\)/);
    await expect(transcribir(new Uint8Array(10), cfg, { fetch: con(200) })).rejects.toThrow(/WAV/);
  });

  it('el texto vuelve en una línea y sin caracteres de control', () => {
    expect(limpiar('  "Hola\n\u0007 Hedge"  ')).toBe('Hola Hedge');
    expect(limpiar('a'.repeat(1200))).toHaveLength(1000);
  });
});
