/**
 * Las capturas de la web del README (docs/imagenes/cliente.png, gestora.png, movil-cartera.png y movil-chat.png).
 *
 *   pnpm tsx scripts/capturas-readme.ts --url http://localhost:3121 [--salida docs/imagenes] [--solo cliente,gestora]
 *
 * Abre Chrome sin ventana, entra en la demo como cada persona (por /entrar, como lo haría cualquiera) y hace la captura a
 * doble resolución. Contra la web local sin modelo, como producción mientras no tenga clave: las preguntas van por sus
 * botones y las contesta el código. No escribe nada en la base: entra en la demo de ficheros.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const arg = (nombre: string, def?: string) => {
  const i = process.argv.indexOf(`--${nombre}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const URL_WEB = arg('url', 'http://localhost:3121')!.replace(/\/$/, '');
const SALIDA = resolve(arg('salida', 'docs/imagenes')!);
const SOLO = arg('solo')?.split(',');

type Sesion = { mandar: (metodo: string, params?: object) => Promise<any>; cerrar: () => Promise<void> };

async function abrirChrome(): Promise<{ ws: WebSocket; cerrar: () => Promise<void> }> {
  const perfil = mkdtempSync(join(tmpdir(), 'hedge-capturas-'));
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' });
  const fichero = join(perfil, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(fichero); i++) await esperar(100);
  const [puerto, ruta] = readFileSync(fichero, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${puerto}${ruta}`);
  await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = mal; });
  return {
    ws,
    cerrar: async () => {
      ws.close();
      const fuera = new Promise((ok) => chrome.once('exit', ok));
      chrome.kill();
      await fuera;
      rmSync(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

/** Una pestaña nueva, con su propia sesión del protocolo (y sus propias cookies: cada persona entra en la suya). */
async function pestana(ws: WebSocket): Promise<Sesion> {
  let n = 0;
  const pendientes = new Map<number, { ok: (v: any) => void; mal: (e: Error) => void }>();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data));
    const p = pendientes.get(m.id);
    if (!p) return;
    pendientes.delete(m.id);
    if (m.error) p.mal(new Error(`${m.error.message}`)); else p.ok(m.result);
  });
  const crudo = (metodo: string, params: object = {}, sessionId?: string) => new Promise<any>((ok, mal) => {
    const id = ++n + Math.floor(Math.random() * 1e6) * 1000;
    pendientes.set(id, { ok, mal });
    ws.send(JSON.stringify({ id, method: metodo, params, sessionId }));
  });
  const { browserContextId } = await crudo('Target.createBrowserContext');
  const { targetId } = await crudo('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await crudo('Target.attachToTarget', { targetId, flatten: true });
  return {
    mandar: (metodo, params) => crudo(metodo, params, sessionId),
    cerrar: async () => { await crudo('Target.disposeBrowserContext', { browserContextId }); },
  };
}

const evaluar = async (s: Sesion, js: string) => (await s.mandar('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true })).result?.value;

async function hasta(s: Sesion, js: string, que: string, ms = 60_000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await evaluar(s, `(() => { try { return !!(${js}); } catch { return false; } })()`)) return;
    await esperar(250);
  }
  throw new Error(`No llegó: ${que}`);
}

async function entrar(s: Sesion, alias: string, destino: string) {
  await s.mandar('Page.navigate', { url: `${URL_WEB}/entrar` });
  await hasta(s, `document.querySelector('button[name=usuario][value="${alias}"]')`, `la tarjeta de ${alias}`);
  await evaluar(s, `document.querySelector('button[name=usuario][value="${alias}"]').click()`);
  await hasta(s, `location.pathname === '${destino}'`, `entrar como ${alias}`);
  // Que haya terminado de pintar: la cabecera y el saludo de Hedge.
  await hasta(s, `document.querySelector('.cabecera')`, 'la página');
  // Una conversación nueva: la demo recuerda la de la vez anterior.
  if (destino === '/cliente') {
    await evaluar(s, `fetch('/api/chat', { method: 'DELETE' }).then(() => true)`);
    await s.mandar('Page.reload');
    await esperar(1000);
    await hasta(s, `document.querySelector('.cabecera')`, 'la página');
  }
  await esperar(2500);
}

async function tamano(s: Sesion, ancho: number, alto: number, movil = false) {
  await s.mandar('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: movil ? 3 : 2, mobile: movil });
  if (movil) await s.mandar('Emulation.setTouchEmulationEnabled', { enabled: true });
}

async function captura(s: Sesion, fichero: string) {
  // Que las animaciones de entrada hayan acabado, y sin el cursor de texto parpadeando.
  await evaluar(s, `document.activeElement?.blur()`);
  await esperar(1200);
  const { data } = await s.mandar('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SALIDA, fichero), Buffer.from(data, 'base64'));
  console.error(`  ${fichero}`);
}

/** Pregunta por el botón de una respuesta fija, como lo hace el panel (`faro:preguntar`), y espera a que termine. */
async function preguntar(s: Sesion, texto: string, plantilla: string, espera: string) {
  // Mientras Hedge escribe el saludo, el chat no acepta preguntas: se repite hasta que la pregunta sale en la conversación.
  const hecha = `[...document.querySelectorAll('.entra')].some((e) => e.textContent === ${JSON.stringify(texto)})`;
  for (let i = 0; i < 40 && !(await evaluar(s, hecha)); i++) {
    await evaluar(s, `window.dispatchEvent(new CustomEvent('faro:preguntar', { detail: { texto: ${JSON.stringify(texto)}, plantilla: ${JSON.stringify(plantilla)} } }))`);
    await esperar(1000);
  }
  await hasta(s, espera, `la respuesta a «${texto}»`);
  await esperar(1500);
}

/** Lleva la conversación a que se vea `selector` entero, con su pregunta lo más arriba posible. */
async function enfocar(s: Sesion, selector: string, { margen = 16, final = false, soloSiNoCabe = false } = {}) {
  await evaluar(s, `(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].at(-1);
    if (!el) return;
    let p = el.parentElement;
    while (p && !(p.scrollHeight > p.clientHeight + 4 && getComputedStyle(p).overflowY !== 'visible')) p = p.parentElement;
    if (!p) return;
    const a = el.getBoundingClientRect(), b = p.getBoundingClientRect();
    if (${soloSiNoCabe} && a.bottom <= b.bottom) return;
    p.scrollTop += ${final} ? a.bottom - b.bottom + ${margen} : a.top - b.top - ${margen};
  })()`);
  await esperar(600);
}

const CAPTURAS: Record<string, (ws: WebSocket) => Promise<void>> = {
  async gestora(ws) {
    const s = await pestana(ws);
    await tamano(s, 1440, 900);
    await entrar(s, 'marta-r', '/gestor');
    await captura(s, 'gestora.png');
    await s.cerrar();
  },
  async cliente(ws) {
    const s = await pestana(ws);
    // Algo más alta que la de la gestora: caben la pregunta, la tabla y las barras.
    await tamano(s, 1440, 1000);
    await entrar(s, 'lucia-m', '/cliente');
    await preguntar(s, '¿Cuánto me cuestan mis fondos?', 'costes', `/44,84/.test(document.body.innerText)`);
    // La pregunta arriba; si las barras no caben, hasta su final.
    await enfocar(s, '.entra[style*="flex-end"]');
    await enfocar(s, '.grafico-chat', { final: true, margen: 20, soloSiNoCabe: true });
    await captura(s, 'cliente.png');
    await s.cerrar();
  },
  async movil(ws) {
    const s = await pestana(ws);
    await tamano(s, 390, 844, true);
    await entrar(s, 'lucia-m', '/cliente');
    // «Tu cartera», la pestaña del panel.
    await evaluar(s, `[...document.querySelectorAll('[role=tab], .pestanas button')].find((b) => /Tu cartera/.test(b.textContent))?.click()`);
    await esperar(1200);
    await captura(s, 'movil-cartera.png');
    await evaluar(s, `[...document.querySelectorAll('[role=tab], .pestanas button')].find((b) => /Hedge/.test(b.textContent))?.click()`);
    await preguntar(s, '¿Cuánto pagaría a Hacienda este año?', 'hacienda', `/161,61/.test(document.body.innerText)`);
    // Que se vea el final de la respuesta: el traspaso, la recompra y los botones.
    await evaluar(s, `(() => { const el = [...document.querySelectorAll('.cifra-citada')].find((b) => /161,61/.test(b.textContent)); el?.closest('p')?.scrollIntoView({ block: 'start' }); })()`);
    await esperar(800);
    await captura(s, 'movil-chat.png');
    await s.cerrar();
  },
};

const { ws, cerrar } = await abrirChrome();
try {
  for (const [nombre, hacer] of Object.entries(CAPTURAS)) {
    if (SOLO && !SOLO.includes(nombre)) continue;
    console.error(nombre);
    await hacer(ws);
  }
} finally {
  await cerrar();
}
