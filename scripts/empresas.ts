/**
 * pnpm empresas: comprueba con OpenFIGI cada empresa de datos/ref/empresas-semilla.json y escribe datos/ref/empresas.json
 * (decisión 68). No gasta: OpenFIGI es público y gratuito (FARO_OPENFIGI_CLAVE sube el límite de peticiones).
 *
 * Para cada empresa se pregunta por su ISIN y por su ticker en su bolsa. Si los dos dan el mismo valor (el mismo FIGI
 * compuesto), vale; si el ISIN no cuadra, se quita y se avisa; si no responde ninguno, la empresa no entra. Dos entradas
 * con el mismo nombre o el mismo ISIN son la misma empresa (Alphabet A y C).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { idEmpresa, type CatalogoEmpresas, type EmpresaConocida } from '../src/herramientas/empresas';
import { isinValido } from '../src/ingesta/comun';
import { openFigi, type Candidato } from '../src/herramientas/openfigi';

interface Semilla {
  descripcion: string;
  listas: { id: string; fuente: string; url: string; consultado: string; empresas: { nombre: string; ticker: string; mercado: string; pais?: string; sector?: string; isin?: string; alias?: string[] }[] }[];
}

const raiz = join(import.meta.dirname, '..');
const semilla = JSON.parse(readFileSync(join(raiz, 'datos/ref/empresas-semilla.json'), 'utf8')) as Semilla;
const figi = openFigi({ clave: process.env.FARO_OPENFIGI_CLAVE });
const pausa = () => new Promise((r) => setTimeout(r, process.env.FARO_OPENFIGI_CLAVE ? 300 : 2_600));
const avisos: string[] = [];
const porId = new Map<string, EmpresaConocida>();

for (const lista of semilla.listas) {
  for (const s of lista.empresas) {
    let porIsin: Candidato[] = [];
    if (s.isin && !isinValido(s.isin)) avisos.push(`${s.nombre}: el ISIN ${s.isin} no pasa el dígito de control; no se usa.`);
    else if (s.isin) { porIsin = await figi.porIsin(s.isin); await pausa(); }
    const porTicker = await figi.porTicker(s.ticker, s.mercado);
    await pausa();
    // El mismo valor: el mismo FIGI compuesto o la misma clase de acción (OpenFIGI da como mucho 10 cotizaciones por ISIN, y la
    // de su bolsa puede no estar entre ellas).
    const compuestoTicker = new Set(porTicker.map((c) => c.figi));
    const claseTicker = new Set(porTicker.flatMap((c) => (c.clase ? [c.clase] : [])));
    const mismo = (c: Candidato) => compuestoTicker.has(c.figi) || (!!c.clase && claseTicker.has(c.clase));
    const isinCuadra = porIsin.length > 0 && (porTicker.length === 0 || porIsin.some(mismo));
    if (s.isin && isinValido(s.isin) && !isinCuadra) avisos.push(`${s.nombre}: OpenFIGI no da el mismo valor para el ISIN ${s.isin} y el ticker ${s.ticker} (${s.mercado}); el ISIN no se usa.`);
    const buenos = porTicker.length ? porTicker : isinCuadra ? porIsin : [];
    if (!buenos.length) {
      avisos.push(`${s.nombre}: OpenFIGI no la encuentra ni por ISIN ni por ${s.ticker} (${s.mercado}); no entra.`);
      continue;
    }
    const id = idEmpresa(s.nombre);
    const ya = porId.get(id) ?? [...porId.values()].find((e) => s.isin && isinCuadra && e.isins.includes(s.isin));
    const e: EmpresaConocida = ya ?? {
      id, nombre: s.nombre, alias: [], isins: [], tickers: [], figis: [], oficial: buenos[0]!.nombre, pais: s.pais, sector: s.sector,
      fuente: { texto: lista.fuente, url: lista.url },
    };
    if (ya && ya.nombre !== s.nombre && !ya.alias.includes(s.nombre)) ya.alias.push(s.nombre);
    for (const a of s.alias ?? []) if (!e.alias.includes(a)) e.alias.push(a);
    if (isinCuadra && s.isin && !e.isins.includes(s.isin)) e.isins.push(s.isin);
    if (!e.tickers.some((t) => t.ticker === s.ticker && t.mercado === s.mercado)) e.tickers.push({ ticker: s.ticker, mercado: s.mercado });
    for (const f of new Set(buenos.map((c) => c.figi))) if (!e.figis.includes(f)) e.figis.push(f);
    porId.set(e.id, e);
    process.stderr.write(`✓ ${s.nombre} → ${buenos[0]!.nombre}\n`);
  }
}

const catalogo: CatalogoEmpresas = {
  descripcion: `${semilla.descripcion} Comprobada con OpenFIGI (https://www.openfigi.com).`,
  generado: new Date().toISOString().slice(0, 10),
  empresas: [...porId.values()].sort((a, b) => a.id.localeCompare(b.id)),
};
writeFileSync(join(raiz, 'datos/ref/empresas.json'), `${JSON.stringify(catalogo, null, 2)}\n`);
console.log(`${catalogo.empresas.length} empresas en datos/ref/empresas.json`);
for (const a of avisos) console.log(`! ${a}`);
