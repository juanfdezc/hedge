/**
 * OpenFIGI (decisión 68): el registro público y gratuito de identificadores de valores de Bloomberg. Dice qué empresa es
 * un ISIN o un ticker en una bolsa, y busca por nombre. Hedge lo usa para comprobar su tabla de empresas
 * (`pnpm empresas`) y, al subir una ficha, para reconocer una empresa que no está en la tabla. Solo se le mandan nombres e
 * identificadores de empresas cotizadas, nunca datos del cliente.
 *
 * Es una de las `FuentesEmpresas` posibles: una entidad puede poner la suya (su maestro de valores, Morningstar, Refinitiv…)
 * con la misma interfaz.
 */

/** Lo que una fuente externa dice de un valor. */
export interface Candidato {
  nombre: string;
  ticker: string;
  /** Código de la bolsa en OpenFIGI (SM Madrid, US Estados Unidos, LN Londres, GY Xetra…). */
  mercado: string;
  /** El FIGI compuesto: el mismo para todas las bolsas de un país; sirve para comparar dos respuestas. */
  figi: string;
  /** El FIGI de la clase de acción: el mismo en todas las bolsas donde cotiza. */
  clase?: string;
  tipo: string;
}

/** Una fuente de identificadores de valores (OpenFIGI, o la de la entidad). */
export interface FuenteEmpresas {
  /** Quién responde, para la evidencia («OpenFIGI»). */
  nombre: string;
  url: string;
  porIsin(isin: string): Promise<Candidato[]>;
  porTicker(ticker: string, mercado: string): Promise<Candidato[]>;
  /** Búsqueda por nombre: solo acciones. */
  buscar(texto: string): Promise<Candidato[]>;
}

type Fetch = typeof fetch;
const API = 'https://api.openfigi.com/v3';
const ACCION = /common stock|ordinary|depositary receipt|adr|preference|reit/i;

interface Dato { figi: string; compositeFIGI?: string | null; name?: string | null; ticker?: string | null; exchCode?: string | null; securityType?: string | null; securityType2?: string | null; marketSector?: string | null; shareClassFIGI?: string | null }

function candidatos(datos: Dato[] | undefined): Candidato[] {
  return (datos ?? [])
    .filter((d) => d.marketSector === 'Equity' && ACCION.test(`${d.securityType ?? ''} ${d.securityType2 ?? ''}`) && d.name)
    .map((d) => ({ nombre: d.name!, ticker: d.ticker ?? '', mercado: d.exchCode ?? '', figi: d.compositeFIGI ?? d.figi, ...(d.shareClassFIGI ? { clase: d.shareClassFIGI } : {}), tipo: d.securityType2 ?? d.securityType ?? '' }));
}

/**
 * OpenFIGI por HTTP. Sin clave admite pocas peticiones por minuto: espera y repite ante un 429. `clave` (FARO_OPENFIGI_CLAVE)
 * sube el límite. `fetch` es inyectable: los tests no salen a la red.
 */
export function openFigi(op: { clave?: string; fetch?: Fetch; esperar?: (ms: number) => Promise<void> } = {}): FuenteEmpresas {
  const f = op.fetch ?? fetch;
  const esperar = op.esperar ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const cabeceras: Record<string, string> = { 'Content-Type': 'application/json', ...(op.clave ? { 'X-OPENFIGI-APIKEY': op.clave } : {}) };
  async function pedir<T>(ruta: string, cuerpo: unknown): Promise<T> {
    for (let intento = 0; ; intento++) {
      const r = await f(`${API}${ruta}`, { method: 'POST', headers: cabeceras, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(20_000) });
      if (r.status === 429 && intento < 5) {
        await esperar(Number(r.headers.get('ratelimit-reset') ?? 0) * 1000 || 7_000 * (intento + 1));
        continue;
      }
      if (!r.ok) throw new Error(`OpenFIGI ${ruta}: ${r.status}`);
      const json = (await r.json()) as T;
      // OpenFIGI dice que una petición está mal con un 200 y {"error": …}: no se toma por «nada encontrado».
      if (json && typeof json === 'object' && !Array.isArray(json) && 'error' in json) throw new Error(`OpenFIGI ${ruta}: ${String((json as { error: unknown }).error)}`);
      return json;
    }
  }
  const mapear = async (job: Record<string, string>) => candidatos((await pedir<{ data?: Dato[] }[]>('/mapping', [job]))[0]?.data);
  return {
    nombre: 'OpenFIGI',
    url: 'https://www.openfigi.com',
    porIsin: (isin) => mapear({ idType: 'ID_ISIN', idValue: isin }),
    porTicker: (ticker, mercado) => mapear({ idType: 'TICKER', idValue: ticker, exchCode: mercado }),
    buscar: async (texto) => candidatos((await pedir<{ data?: Dato[] }>('/search', { query: texto, marketSecDes: 'Equity' })).data),
  };
}
