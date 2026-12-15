/**
 * El trabajador de Hedge sobre Postgres (docs/plataforma.md §12, decisión 88): lo que la web deja para después.
 *
 *   pnpm trabajos               cada pocos segundos: lee la carpeta de la entidad y hace lo que haya en la cola
 *   pnpm trabajos --una-vez     una pasada y termina (para probar, o para lanzarlo desde un programador)
 *   --cada <segundos>           cuánto espera entre pasadas (por defecto 5)
 *   --sin-carpeta               no lee la carpeta de la entidad (FARO_ENTRADA, por defecto datos/entrada)
 *   --con-modelo                si el código no sabe escribir una fija, lo intenta un modelo (gasta; con los topes de gasto)
 *   --sin-caducar               no borra los espacios de visitante caducados (lo hace como mucho una vez por minuto)
 *
 * Cada trabajo se hace dentro de su espacio y como la persona que lo dejó. Sin --con-modelo no gasta nada.
 * Otra base: FARO_BASE_URL (el servicio) y FARO_BASE_URL_APP (faro_app, con su contraseña). En una que no es de este
 * ordenador no escribe sin --en-esa-base.
 * Desplegado (docs/plataforma.md §13): los originales en Storage (FARO_ORIGINALES=storage), cada fichero subido lo lee el
 * servicio de ingesta (FARO_INGESTA_URL, con el token de identidad de la cuenta del trabajador; FARO_INGESTA_TOKEN=no sin
 * él, para probarlo en local) y, si hay PORT, contesta en él a Cloud Run (`/vivo`) mientras trabaja.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { escribirConClaude, type Escribir } from '../src/agente';
import { CarpetaEntidad } from '../src/herramientas';
import { proponerConClaude } from '../src/ingesta';
import { COSTE_ESTIMADO, contarGasto, limitesDeEntorno, mensajeTope } from '../src/plataforma';
import { GESTORA_DEMO } from '../src/plataforma/personas-demo';
import { createServer } from 'node:http';
import { leerEnServicio, tokenDeGoogle } from '../src/ingesta/servicio-lectura';
import {
  almacenesEn, caducarEspacios, colaDeServicio, conectar, direccionApp, direccionBase, entradaA, esLocal, originalesDeEntorno, plataformaEnPostgres, sinClave, topesEn, trabajosDeHedge,
} from '../src/plataforma/postgres';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const valor = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const direccion = direccionBase();
if (!esLocal(direccion) && !args.includes('--en-esa-base')) {
  console.error(`La base ${sinClave(direccion)} no es de este ordenador: el trabajador escribe en ella. Si es lo que quieres, añade --en-esa-base.`);
  process.exit(1);
}

const app = conectar(direccionApp(), { max: 4, como: 'faro_app' });
const servicio = conectar(direccion, { max: 2 });
const originales = originalesDeEntorno(raiz);
// Desplegado, lo que sube un visitante lo lee el servicio de ingesta (D3); en local, otro proceso de esta máquina.
const urlIngesta = process.env.FARO_INGESTA_URL?.trim();
const leer = urlIngesta ? leerEnServicio(urlIngesta, process.env.FARO_INGESTA_TOKEN === 'no' ? {} : { token: tokenDeGoogle(urlIngesta) }) : undefined;
const limites = limitesDeEntorno();
const conModelo = args.includes('--con-modelo');
let escribir: Escribir | undefined;
let proponer: ((muestra: string, correccion?: string) => ReturnType<ReturnType<typeof proponerConClaude>>) | undefined;
if (conModelo) {
  const topes = topesEn(app, limites);
  const escribe = contarGasto(topes).escribir(escribirConClaude());
  const propone = proponerConClaude();
  // El tope del escritor y del mapeo es de toda la plataforma: el trabajador no tiene visita, pide como «trabajos».
  escribir = async (m, motivo) => {
    const p = await topes.pedir('escritor', 'trabajos');
    if (!p.ok) {
      console.error(`Escritor: ${mensajeTope(p)}`);
      return null;
    }
    return escribe(m, motivo);
  };
  proponer = async (muestra, correccion) => {
    const p = await topes.pedir('mapeo', 'trabajos');
    if (!p.ok) {
      console.error(`Mapeo: ${mensajeTope(p)}`);
      throw new Error(mensajeTope(p));
    }
    await topes.gastar(COSTE_ESTIMADO.mapeo ?? 0).catch((e) => console.error('Topes: no se pudo apuntar el gasto.', e));
    return propone(muestra, correccion);
  };
}

const plataforma = plataformaEnPostgres({
  app, originales, limites,
  ...(process.env.FARO_ESPACIO ? { espacio: process.env.FARO_ESPACIO } : {}),
  ...(args.includes('--sin-carpeta') ? {} : {
    carpeta: {
      servicio, gestora: GESTORA_DEMO,
      carpeta: new CarpetaEntidad(resolve(raiz, process.env.FARO_ENTRADA ?? 'datos/entrada'), {
        // Los formatos que ya entendió, en la base; uno nuevo lo propone un modelo solo con --con-modelo.
        formatos: almacenesEn(entradaA(app, { espacio: await plataformaEspacio(), persona: null })).formatos(),
        ...(proponer ? { proponer } : {}),
      }),
    },
  }),
});

async function plataformaEspacio(): Promise<string> {
  if (process.env.FARO_ESPACIO) return process.env.FARO_ESPACIO;
  const [f] = await app<{ id: string | null }[]>`select plataforma.espacio_de_la_demo() as id`;
  if (!f?.id) throw new Error('La base no tiene la plantilla de la demo: pnpm base sembrar.');
  return f.id;
}

const cola = colaDeServicio(servicio);
// Los clientes de ejemplo que suben los visitantes los escribe el servicio, por la puerta de la ingesta.
const hacer = trabajosDeHedge({ app, servicio, originales, gestora: GESTORA_DEMO, ...(escribir ? { escribir } : {}), ...(leer ? { leer } : {}) });

// En Cloud Run, un servicio tiene que contestar en su puerto: /vivo dice cuándo fue la última pasada.
let ultimaPasada: string | null = null;
let fallos = 0;
const puerto = process.env.PORT ? Number(process.env.PORT) : null;
const salud = puerto
  ? createServer((req, res) => {
      const vivo = req.url === '/vivo' || req.url === '/';
      res.writeHead(vivo ? 200 : 404, { 'content-type': 'application/json' }).end(vivo ? JSON.stringify({ ok: true, ultimaPasada, fallos }) : '{}');
    }).listen(puerto)
  : null;

let caducadoEn = 0;
async function pasada(): Promise<void> {
  // Los espacios de visitante que han caducado, con lo suyo y los ficheros que ya no conoce nadie.
  if (!args.includes('--sin-caducar') && Date.now() - caducadoEn >= 60_000) {
    caducadoEn = Date.now();
    try {
      const c = await caducarEspacios(servicio, { originales });
      if (c.espacios) console.log(`Espacios caducados: ${c.espacios} borrados${c.ficheros ? `, con ${c.ficheros} ficheros que ya no usa nadie` : ''}.`);
      for (const e of c.errores) console.error(`No se ha podido borrar un original: ${e}`);
    } catch (e) {
      console.error('Caducar espacios:', e instanceof Error ? e.message : e);
    }
  }
  if (plataforma.sincronizar) {
    try {
      for (const n of await plataforma.sincronizar()) console.log(`Carpeta: ${n.fichero} → ${n.alias} (${n.nuevo ? 'nuevo' : `${n.movimientos.length} movimientos nuevos`})`);
    } catch (e) {
      console.error('Carpeta de la entidad:', e instanceof Error ? e.message : e);
    }
  }
  for (;;) {
    const r = await cola.unaVez(hacer);
    if (!r) break;
    console.log(`Trabajo ${r.tipo}: ${r.fin}${r.error ? ` (${r.error})` : ''}`);
  }
}

let seguir = true;
const parar = () => {
  seguir = false;
};
process.on('SIGINT', parar);
process.on('SIGTERM', parar);
console.log(`Trabajador ${cola.quien} en ${sinClave(direccion)}${conModelo ? ', con modelo' : ''}${urlIngesta ? `, lee con ${urlIngesta}` : ''}.`);
try {
  do {
    try {
      await pasada();
      ultimaPasada = new Date().toISOString();
      fallos = 0;
    } catch (e) {
      // Una pasada que falla (la base no contesta un momento) no tira al trabajador: lo intenta en la siguiente.
      fallos++;
      console.error('Pasada:', e instanceof Error ? e.message : e);
      if (fallos >= 20) throw e;
    }
    if (args.includes('--una-vez')) break;
    await new Promise((r) => setTimeout(r, Number(valor('--cada') ?? 5) * 1000));
  } while (seguir);
} finally {
  salud?.close();
  await Promise.all([app.end({ timeout: 2 }), servicio.end({ timeout: 2 })]);
}
