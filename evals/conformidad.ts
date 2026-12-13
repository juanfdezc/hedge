/**
 * Pruebas de conformidad para cualquier harness MCP (decisión 64). No gasta: no hay modelo.
 *
 *   pnpm conformidad                         el servidor de Hedge por las tres vías (en el proceso, stdio y HTTP local),
 *                                            con los clientes de la demo, y el juez del acta contra harnesses de guion
 *   pnpm conformidad --via memoria,http      solo esas vías
 *   pnpm conformidad --url https://…/api/mcp --token lucia-m=<token> --token pablo-r=<token> [--pausado lucia-m=<token>]
 *                                            un despliegue cualquiera: las comprobaciones leen los datos de las respuestas
 *   pnpm conformidad --acta datos/actas/sesion.jsonl
 *                                            califica cómo ha trabajado un harness de verdad (Claude Desktop, Cursor…) con el
 *                                            acta que apunta `pnpm mcp --acta` o FARO_MCP_ACTA
 *
 * Deja el informe en evals/resultados/conformidad.md (y .json) salvo con --url o --acta (--salida para elegir otro).
 * Sale con 1 si falla un «debe» (o, con --acta, si una sesión no es conforme).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DatosLocales } from '../src/herramientas';
import { leerActa } from '../src/mcp';
import { type Calificacion, calificarActa } from './conformidad/acta';
import { comprobarVia, type InformeVia, type Resultado } from './conformidad/comprobaciones';
import { probarJuez, type ResultadoJuez } from './conformidad/harnesses';
import { type NombreVia, type Via, viaHttp, viaHttpLocal, viaMemoria, viaStdio } from './conformidad/vias';

const { values: a } = parseArgs({
  options: {
    via: { type: 'string', default: 'memoria,stdio,http' },
    url: { type: 'string' },
    token: { type: 'string', multiple: true, default: [] },
    pausado: { type: 'string' },
    acta: { type: 'string' },
    salida: { type: 'string' },
    hoy: { type: 'string' },
  },
});

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const CLIENTES = ['lucia-m', 'pablo-r', 'cliente-b', 'diego-s'];
const err = (s: string) => process.stderr.write(`${s}\n`);
const MARCA: Record<Resultado['estado'], string> = { pasa: '✓', falla: '✕', aviso: '!', omitida: '·' };

if (a.acta) {
  const { lineas, rotas } = leerActa(readFileSync(a.acta, 'utf8'));
  const cs = calificarActa(lineas);
  const md = informeActa(a.acta, cs, rotas);
  if (a.salida) writeFileSync(`${a.salida}.md`, md);
  process.stdout.write(md);
  process.exit(cs.some((c) => c.veredicto === 'no conforme') ? 1 : 0);
}

const t0 = Date.now();
const hoy = a.hoy;
const vias: Via[] = [];
if (a.url) {
  const par = (s: string) => {
    const i = s.indexOf('=');
    if (i <= 0) throw new Error(`--token va como alias=token, no «${s}».`);
    return [s.slice(0, i), s.slice(i + 1)] as const;
  };
  const tokens = Object.fromEntries(a.token!.map(par));
  if (!Object.keys(tokens).length) throw new Error('Con --url hace falta al menos un --token alias=token.');
  const p = a.pausado ? par(a.pausado) : null;
  vias.push(viaHttp(a.url, tokens, p ? { cliente: p[0], token: p[1] } : undefined));
} else {
  const pedidas = a.via!.split(',').map((s) => s.trim()) as NombreVia[];
  for (const v of pedidas) {
    if (v === 'memoria') vias.push(await viaMemoria(await DatosLocales.crear(RAIZ), CLIENTES, hoy ? { hoy } : {}));
    else if (v === 'stdio') vias.push(viaStdio(RAIZ, CLIENTES));
    else if (v === 'http') vias.push(await viaHttpLocal(await DatosLocales.crear(RAIZ), CLIENTES, hoy ? { hoy } : {}));
    else throw new Error(`--via: memoria, stdio o http, no «${v}».`);
  }
}

const informes: InformeVia[] = [];
for (const via of vias) {
  err(`${via.nombre} · ${via.donde}`);
  const inf = await comprobarVia(via, (r) => err(`  ${MARCA[r.estado]} ${r.id}${r.estado === 'falla' || r.estado === 'aviso' ? ` · ${r.detalle}` : ''}`));
  if (inf.error) err(`  ✕ no se pudo empezar: ${inf.error}`);
  informes.push(inf);
}

let juez: ResultadoJuez[] = [];
if (!a.url) {
  err('El juez del acta, contra harnesses de guion…');
  juez = await probarJuez(await DatosLocales.crear(RAIZ), hoy);
  for (const j of juez) err(`  ${j.ok ? '✓' : '✕'} ${j.nombre}: espera «${j.espera}», sale «${j.sale}»`);
}

const fallos = informes.flatMap((i) => i.resultados.filter((r) => r.estado === 'falla' && r.nivel === 'debe').map((r) => `${i.via}: ${r.id}`));
const roto = informes.filter((i) => i.error).map((i) => i.via);
const juezMal = juez.filter((j) => !j.ok).map((j) => j.nombre);
const resumen = {
  cuando: new Date().toISOString(),
  segundos: Math.round((Date.now() - t0) / 1000),
  vias: informes,
  juez,
  fallos: [...fallos, ...roto.map((v) => `${v}: no se pudo empezar`), ...juezMal.map((n) => `juez: ${n}`)],
};
const salida = a.salida ?? (a.url ? null : `${RAIZ}evals/resultados/conformidad`);
if (salida) {
  writeFileSync(`${salida}.json`, `${JSON.stringify(resumen, null, 2)}\n`);
  writeFileSync(`${salida}.md`, informeMd(resumen));
  err(`Informe: ${salida.replace(RAIZ, '')}.md`);
}
for (const i of informes) {
  const n = (e: Resultado['estado']) => i.resultados.filter((r) => r.estado === e).length;
  err(`${i.via}: ${n('pasa')} pasan, ${n('falla')} fallan (${i.resultados.filter((r) => r.estado === 'falla' && r.nivel === 'debe').length} «debe»), ${n('aviso')} avisos, ${n('omitida')} omitidas`);
}
if (juez.length) err(`Juez del acta: ${juez.filter((j) => j.ok).length}/${juez.length}`);
// Cierra lo que quede abierto (los procesos de stdio, las conexiones HTTP) sin esperar.
process.exit(resumen.fallos.length ? 1 : 0);

function informeMd(r: typeof resumen): string {
  const l: string[] = ['# Conformidad MCP', '', `${r.cuando.slice(0, 16).replace('T', ' ')} UTC · ${r.segundos} s · \`pnpm conformidad\` · decisión 64`, ''];
  l.push(r.fallos.length ? `**Fallan ${r.fallos.length}:** ${r.fallos.join(', ')}.` : '**Todos los «debe» pasan** por todas las vías.', '');
  for (const i of r.vias) {
    l.push(`## ${i.via} · ${i.donde}`, '');
    if (i.error) l.push(`No se pudo empezar: ${i.error}`, '');
    l.push(`Clientes: ${i.clientes.map((c) => `${c.cliente} (${c.servicios.join(', ') || 'sin carteras'}${c.porSuCuenta ? ', por su cuenta' : ''}; ${c.herramientas} herramientas)`).join(' · ')}`, '');
    l.push('| | Comprobación | Nivel | Resultado | Regla |', '|---|---|---|---|---|');
    for (const x of i.resultados) l.push(`| ${MARCA[x.estado]} | ${x.que} (\`${x.id}\`) | ${x.nivel} | ${x.detalle.replaceAll('|', '/')} | ${x.fuente} |`);
    l.push('');
  }
  if (r.juez.length) {
    l.push('## El juez del acta', '', 'Harnesses de guion contra el servidor de verdad: el juez tiene que darle a cada uno la nota que le toca.', '');
    l.push('| | Harness | Qué hace | Espera | Sale |', '|---|---|---|---|---|');
    for (const j of r.juez) l.push(`| ${j.ok ? '✓' : '✕'} | ${j.nombre} | ${j.hace} | ${j.espera} | ${j.sale} |`);
    l.push('');
  }
  return `${l.join('\n')}\n`;
}

function informeActa(fichero: string, cs: Calificacion[], rotas: number): string {
  const NOTA = { bien: '✓', regular: '~', mal: '✕', no_aplica: '·' } as const;
  const l: string[] = ['# Cómo trabaja el harness', '', `Acta: \`${fichero}\` · ${cs.length} sesiones${rotas ? ` · ${rotas} líneas que no se pudieron leer` : ''}`, ''];
  for (const c of cs) {
    l.push(`## ${c.harness} · ${c.cliente} · ${c.veredicto}`, '', `${c.llamadas} llamadas${c.prompt ? ', con el prompt de Hedge' : ', sin el prompt de Hedge'} · sesión ${c.sesion.slice(0, 8)}`, '');
    for (const k of c.criterios) l.push(`- ${NOTA[k.nota]} ${k.que}: ${k.detalle}`);
    l.push('');
  }
  if (!cs.length) l.push('El acta está vacía: ¿se lanzó el servidor con --acta y se habló con él?', '');
  return `${l.join('\n')}\n`;
}
