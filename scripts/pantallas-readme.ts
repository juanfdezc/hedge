/**
 * La captura de las pantallas del MCP del README (docs/imagenes/mcp-pantallas.png), con los resultados de verdad.
 *
 *   pnpm tsx scripts/pantallas-readme.ts [--quien cliente|gestora] [--salida fichero.png] [--html fichero.html]
 *
 * Arma el servidor MCP de Lucía (o el de su gestora) en memoria, llama a las tres herramientas que tienen pantalla, lee
 * cada pantalla como la serviría a ese asistente y la pinta en una página que hace de anfitrión (contesta al saludo de
 * MCP Apps y le pasa el resultado). Chrome sin ventana la fotografía al doble de resolución. No gasta: no hay modelo.
 * Chrome se busca en la ruta de macOS o en CHROME.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { DatosLocales } from '../src/herramientas';
import { crearServidorMcp, EXTENSION_UI, MIME_PANTALLA } from '../src/mcp';

const { values: a } = parseArgs({ options: { quien: { type: 'string', default: 'cliente' }, salida: { type: 'string' }, html: { type: 'string' } } });
const gestora = a.quien === 'gestora';
const salida = resolve(a.salida ?? 'docs/imagenes/mcp-pantallas.png');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ANCHO = 1440;

const datos = await DatosLocales.crear();
const servidor = await crearServidorMcp({
  datos, hoy: '2026-12-15',
  ...(gestora ? { gestora: { alias: 'marta-r', clientes: ['lucia-m'] } } : { cliente: 'lucia-m' }),
});
const [x, y] = InMemoryTransport.createLinkedPair();
const c = new Client({ name: 'captura', version: '0' }, { capabilities: { extensions: { [EXTENSION_UI]: { mimeTypes: [MIME_PANTALLA] } } } as never });
await Promise.all([servidor.connect(x), c.connect(y)]);

const argumentos = gestora ? { cliente: 'lucia-m' } : {};
const PREGUNTAS = gestora
  ? [['mi_semana', '¿Qué tengo esta semana?'], ['resumen_cartera', '¿Cómo va Lucía?'], ['costes_cartera', '¿Cuánto le cuestan sus fondos?']]
  : [['resumen_cartera', '¿Cómo va mi cartera?'], ['evolucion', '¿Cómo ha ido mes a mes?'], ['costes_cartera', '¿Cuánto me cuestan mis fondos?']];
const tarjetas = [];
for (const [herramienta, pregunta] of PREGUNTAS) {
  const t = (await c.listTools()).tools.find((h) => h.name === herramienta);
  const uri = (t?._meta as { ui?: { resourceUri?: string } } | undefined)?.ui?.resourceUri;
  if (!uri) throw new Error(`${herramienta} no tiene pantalla.`);
  const html = ((await c.readResource({ uri })).contents[0] as { text: string }).text;
  const entrada = herramienta === 'mi_semana' ? {} : argumentos;
  const resultado = await c.callTool({ name: herramienta!, arguments: entrada });
  tarjetas.push({ pregunta, html, entrada, resultado });
}
await c.close();

// El anfitrión: tres columnas iguales, cada una con la pregunta y su pantalla en un iframe aislado, como en un asistente.
const anfitrion = `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
body{margin:0;background:#eef1ed;font:15px/1.4 -apple-system,"Segoe UI",system-ui,sans-serif;color:#17201b}
main{display:grid;grid-template-columns:repeat(3,1fr);gap:22px;padding:28px;align-items:stretch}
section{background:#fff;border-radius:18px;box-shadow:0 1px 0 rgba(0,0,0,.04),0 12px 30px -18px rgba(0,0,0,.25);padding:18px 14px 6px;display:flex;flex-direction:column}
.p{align-self:flex-end;background:#f0eee6;border-radius:14px;padding:7px 12px;margin:0 4px 8px;font-size:14px;max-width:85%}
iframe{border:0;width:100%;display:block}
</style></head><body><main>${tarjetas.map((t, i) => `<section><div class="p">${t.pregunta}</div><iframe id="f${i}" sandbox="allow-scripts"></iframe></section>`).join('')}</main>
<script>
const T = ${JSON.stringify(tarjetas).replace(/</g, '\\u003c')};
T.forEach((t, i) => {
  const f = document.getElementById('f' + i);
  f.srcdoc = t.html;
  window.addEventListener('message', (e) => {
    if (e.source !== f.contentWindow) return;
    const m = e.data;
    if (m.method === 'ui/initialize') {
      f.contentWindow.postMessage({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, hostContext: { theme: 'light' } } }, '*');
      f.contentWindow.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: { arguments: t.entrada } }, '*');
      f.contentWindow.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: t.resultado }, '*');
    } else if (m.method === 'ui/notifications/size-changed') {
      f.style.height = m.params.height + 'px';
      document.body.dataset.alto = String(Math.ceil(document.querySelector('main').getBoundingClientRect().height));
    }
  });
});
</script></body></html>`;
const dir = mkdtempSync(join(tmpdir(), 'hedge-pantallas-'));
const pagina = a.html ? resolve(a.html) : join(dir, 'pantallas.html');
writeFileSync(pagina, anfitrion);

const chrome = (extra: string[], alto: number) => execFileSync(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${join(dir, 'perfil')}`,
  // Sin aislar procesos: cada iframe con su origen opaco iría a otro proceso y, sin ventana, los mensajes se pierden a veces.
  '--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process',
  '--virtual-time-budget=5000', `--window-size=${ANCHO},${alto}`, ...extra, `file://${pagina}`,
], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();

// Primero se mide (el alto lo dice la página cuando cada pantalla ha pintado), después se fotografía a ese alto.
const dom = chrome(['--dump-dom'], 1400);
const alto = Number(/data-alto="(\d+)"/.exec(dom)?.[1]);
if (!alto) throw new Error('Las pantallas no han pintado: ¿Chrome está en ' + CHROME + '?');
chrome(['--force-device-scale-factor=2', `--screenshot=${salida}`], alto);
console.log(`${salida}: ${ANCHO * 2} × ${alto * 2} px (${Math.round(readFileSync(salida).length / 1024)} KB)`);
