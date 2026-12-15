/**
 * Eval de ingesta: ¿lee Faro bien un extracto que no ha visto nunca?
 *
 * 1. Ficheros válidos: clientes inventados al azar, cada uno en los formatos del corpus y en dos bancos inventados para
 *    la ocasión. Se sabe la verdad movimiento a movimiento y se compara con lo que lee Faro, al céntimo.
 * 2. Ficheros rotos: el mismo tipo de cliente con un fallo metido a propósito. Faro tiene que pararlo o avisar, nunca
 *    leerlo como si nada.
 * 3. Informes de cartera en PDF de bancos inventados (decisión 94): cinco maquetas, una con columnas que el lector no
 *    conoce, comparadas posición a posición; y sus versiones rotas (una fila que no suma, títulos por precio que no dan
 *    su valor, sin totales), que no se pueden usar.
 *
 * Veredictos de un fichero válido: exacto (lo que se busca), avisado (no es igual, pero Faro avisó en esas filas),
 * rechazado (Faro no lo usa y dice por qué) y silencioso (lo lee distinto sin avisar: el único inaceptable).
 */
import Decimal from 'decimal.js';
import productosJson from '../datos/productos.json';
import { type Extracto, leerExtracto, leerInformeDeCartera, leerPdf } from '../src/ingesta';
import { BANCO_DESCONOCIDO, BANCOS, type Banco, informeBancoPdf, informeInventado, ROTURAS } from './informes-bancos';
import { type Movimiento, procesarMovimientos, type Producto, valorar } from '../src/motor';
import { bancaMediterranea, bancoAtlantico, brokerNeo, cuentaDigital, iberaPosiciones, type Mov, northbridge } from './bancos';
import { azar, bancoInventado, type ClienteInventado, clienteInventado, extractoInventado } from './generador';

const CATALOGO = productosJson.productos as Record<string, Producto>;

export type Veredicto = 'exacto' | 'avisado' | 'rechazado' | 'silencioso' | 'detectado' | 'no detectado';

export interface ResultadoIngesta {
  grupo: 'valido' | 'roto';
  id: string;
  banco: string;
  cliente: string;
  movimientos: number;
  veredicto: Veredicto;
  ok: boolean;
  detalle: string;
}

const igual = (a: string | null | undefined, b: string | null | undefined) =>
  a == null || b == null ? (a ?? null) === (b ?? null) || (a == null && new Decimal(b ?? 0).isZero()) || (b == null && new Decimal(a ?? 0).isZero()) : new Decimal(a).eq(b);

/** Compara lo leído con la verdad. Devuelve las filas (índices) que difieren y en qué. */
function diferencias(verdad: Mov[], leidos: Movimiento[], conIsin: boolean): { indice: number; fila?: number; que: string }[] {
  const out: { indice: number; fila?: number; que: string }[] = [];
  if (leidos.length !== verdad.length) out.push({ indice: -1, que: `${leidos.length} movimientos leídos de ${verdad.length}` });
  // Sin ISIN en el fichero, Faro pone un identificador propio a lo que no conoce: basta con que sea siempre el mismo.
  const equivalente = new Map<string, string>();
  verdad.forEach((v, i) => {
    const m = leidos[i];
    if (!m) return;
    const que: string[] = [];
    if (m.fecha !== v.fecha) que.push(`fecha ${m.fecha} ≠ ${v.fecha}`);
    if (m.tipo !== v.tipo) que.push(`tipo ${m.tipo} ≠ ${v.tipo}`);
    if (v.isin) {
      const esperado = conIsin || CATALOGO[v.isin] ? v.isin : (equivalente.get(v.isin) ?? (equivalente.set(v.isin, m.isin ?? ''), m.isin));
      if (m.isin !== esperado) que.push(`isin ${m.isin} ≠ ${esperado}`);
    } else if (m.isin) que.push(`isin ${m.isin} en un movimiento de efectivo`);
    for (const k of ['participaciones', 'precio', 'importe', 'comision', 'retencion'] as const) {
      if (!igual(m[k] as string | null, v[k])) que.push(`${k} ${m[k]} ≠ ${v[k]}`);
    }
    if (que.length) out.push({ indice: i, fila: m.fila, que: que.join(', ') });
  });
  return out;
}

function veredictoValido(ex: Extracto, difs: ReturnType<typeof diferencias>): { veredicto: Veredicto; detalle: string } {
  if (ex.errores.length) return { veredicto: 'rechazado', detalle: ex.errores.slice(0, 2).map((e) => `${e.fila ? `fila ${e.fila}: ` : ''}${e.mensaje}`).join(' · ') };
  if (!difs.length) return { veredicto: 'exacto', detalle: ex.avisos.length ? `${ex.avisos.length} avisos` : '' };
  const filas = new Set(difs.map((x) => x.fila));
  const avisado = ex.avisos.some((a) => a.fila === undefined || filas.has(a.fila));
  const muestra = difs.slice(0, 2).map((x) => `${x.fila ? `fila ${x.fila}: ` : ''}${x.que}`).join(' · ');
  return avisado
    ? { veredicto: 'avisado', detalle: `${muestra} · avisó: ${ex.avisos.find((a) => a.fila === undefined || filas.has(a.fila))!.mensaje}` }
    : { veredicto: 'silencioso', detalle: muestra };
}

/** Un extracto de posiciones: se compara la cartera que resulta (unidades de cada producto, efectivo y total). */
function comparaPosiciones(cli: ClienteInventado, ex: Extracto): { veredicto: Veredicto; detalle: string } {
  if (ex.errores.length) return { veredicto: 'rechazado', detalle: ex.errores[0]!.mensaje };
  const verdad = valorar(procesarMovimientos(cli.movimientos as unknown as Movimiento[], cli.productos), cli.productos);
  const leida = valorar(procesarMovimientos(ex.movimientos, cli.productos), cli.productos);
  const que: string[] = [];
  if (!leida.total.toDecimalPlaces(2).eq(verdad.total.toDecimalPlaces(2))) que.push(`total ${leida.total.toFixed(2)} ≠ ${verdad.total.toFixed(2)}`);
  if (!leida.efectivo.toDecimalPlaces(2).eq(verdad.efectivo.toDecimalPlaces(2))) que.push(`efectivo ${leida.efectivo.toFixed(2)} ≠ ${verdad.efectivo.toFixed(2)}`);
  for (const p of verdad.posiciones) {
    const l = leida.posiciones.find((x) => x.isin === p.isin);
    if (!l || !l.unidades.toDecimalPlaces(6).eq(p.unidades.toDecimalPlaces(6))) que.push(`${p.isin}: ${l?.unidades.toFixed(6) ?? 'no está'} ≠ ${p.unidades.toFixed(6)}`);
  }
  if (!que.length) return { veredicto: 'exacto', detalle: `${verdad.posiciones.length} posiciones, ${verdad.total.toFixed(2)} €` };
  return { veredicto: ex.avisos.length ? 'avisado' : 'silencioso', detalle: que.slice(0, 2).join(' · ') };
}

const FORMATOS: { banco: string; conIsin: boolean; escribir: (c: ClienteInventado) => Uint8Array | Promise<Uint8Array> }[] = [
  { banco: 'Banco Atlántico (CSV Windows-1252, netos con signo y saldo)', conIsin: true, escribir: (c) => bancoAtlantico(c.movimientos, c.titular) },
  { banco: 'NorthBridge (Excel en inglés, mes/día)', conIsin: true, escribir: (c) => northbridge(c.movimientos) },
  { banco: 'Banca Mediterránea (Excel, cargo y abono, ISIN en el nombre)', conIsin: true, escribir: (c) => bancaMediterranea(c.movimientos, c.titular) },
  { banco: 'Cuenta Digital (CSV con comillas)', conIsin: true, escribir: (c) => cuentaDigital(c.movimientos) },
  { banco: 'Bróker Neo (sin ISIN)', conIsin: false, escribir: (c) => brokerNeo(c.movimientos) },
];

export interface OpcionesIngesta {
  clientes?: number;
  semilla?: number;
}

export async function evalIngesta({ clientes = 10, semilla = 1 }: OpcionesIngesta = {}): Promise<ResultadoIngesta[]> {
  const out: ResultadoIngesta[] = [];
  for (let s = semilla; s < semilla + clientes; s++) {
    const cli = clienteInventado(s, CATALOGO);
    const quien = `${cli.titular.nombre} (semilla ${s})`;
    const leer = (bytes: Uint8Array) => leerExtracto(bytes, { catalogo: CATALOGO });

    for (const f of FORMATOS) {
      const ex = await leer(await f.escribir(cli));
      const v = veredictoValido(ex, diferencias(cli.movimientos, ex.movimientos, f.conIsin));
      out.push({ grupo: 'valido', id: `${s}-${f.banco.split(' (')[0]}`, banco: f.banco, cliente: quien, movimientos: cli.movimientos.length, ...v, ok: v.veredicto === 'exacto' });
    }
    {
      const ex = await leer(await iberaPosiciones(cli.movimientos, cli.productos));
      const v = comparaPosiciones(cli, ex);
      out.push({ grupo: 'valido', id: `${s}-Íbera`, banco: 'Banca Privada Íbera (solo posiciones)', cliente: quien, movimientos: cli.movimientos.length, ...v, ok: v.veredicto === 'exacto' });
    }
    for (const k of [s, s + 1000]) {
      const b = bancoInventado(k);
      const { bytes } = await extractoInventado(b, cli.movimientos);
      const ex = await leer(bytes);
      const v = veredictoValido(ex, diferencias(cli.movimientos, ex.movimientos, true));
      const como = [b.xlsx ? 'Excel' : `CSV ${b.codificacion} «${b.separador === '\t' ? 'tab' : b.separador}»`, `fechas ${b.fechas}`, b.xlsx ? '' : `números ${b.numeros}`,
        b.conSigno ? `signo ${b.negativo}` : 'sin signo', b.conSaldo ? 'con saldo' : '', b.isinEnNombre ? 'ISIN en el nombre' : '', `tipos «${b.tipos.Compra}»`].filter(Boolean).join(', ');
      out.push({ grupo: 'valido', id: `${s}-inventado-${k}`, banco: `${b.nombre}, inventado (${como})`, cliente: quien, movimientos: cli.movimientos.length, ...v, ok: v.veredicto === 'exacto' });
    }
  }
  out.push(...(await rotos(semilla)));
  for (let s = semilla; s < semilla + clientes; s++) for (const b of [...BANCOS, BANCO_DESCONOCIDO]) out.push(await informeValido(s, b));
  for (const b of [...BANCOS, BANCO_DESCONOCIDO]) for (const r of ROTURAS) out.push(await informeRoto(semilla, b, r));
  return out;
}

const NOMBRE_BANCO: Record<Banco, string> = {
  mirlo: 'Banco Mirlo (PDF, grupos con subtotal, USD)', northgate: 'Northgate Private Bank (PDF en inglés, dos páginas)',
  lumiere: 'Banque Lumière (PDF en francés, clase en columna)', sierra: 'Caja Sierra (PDF, dos carteras, nombres en dos líneas)',
  zorzal: 'Privatbank Zorzal (PDF con columnas en alemán, reconocidas por sus cifras)',
};

/** Un informe en PDF de un banco inventado: cada posición, su valor, su ISIN y su cartera, comparados con la verdad. */
async function informeValido(s: number, banco: Banco): Promise<ResultadoIngesta> {
  const v = informeInventado(s, banco);
  const inf = leerInformeDeCartera(await leerPdf(await informeBancoPdf(v, banco)));
  const posiciones = v.carteras.reduce((n, k) => n + k.posiciones.length, 0);
  const difs: string[] = [];
  if (inf.subcarteras.length !== v.carteras.length) difs.push(`${inf.subcarteras.length} carteras leídas de ${v.carteras.length}`);
  v.carteras.forEach((k, i) => {
    const leida = inf.subcarteras[i];
    if (!leida) return;
    if (leida.valor !== k.valor) difs.push(`«${k.nombre}» vale ${k.valor} y se lee ${leida.valor}`);
    if (leida.posiciones.length !== k.posiciones.length) difs.push(`«${k.nombre}»: ${leida.posiciones.length} posiciones de ${k.posiciones.length}`);
    k.posiciones.forEach((p, j) => {
      const l = leida.posiciones[j];
      if (!l) return;
      if (l.valor !== p.valor) difs.push(`«${p.nombre}» vale ${p.valor} y se lee ${l.valor}`);
      if (!l.producto.endsWith(p.nombre.replace(/^Acciones /, ''))) difs.push(`«${p.nombre}» se lee «${l.producto}»`);
      if (banco !== 'sierra' && (l.isin ?? null) !== p.isin) difs.push(`«${p.nombre}»: ISIN ${p.isin} y se lee ${l.isin ?? 'ninguno'}`);
    });
  });
  const veredicto: Veredicto = !difs.length && inf.cuadra ? 'exacto' : !inf.cuadra ? 'rechazado' : 'silencioso';
  return {
    grupo: 'valido', id: `${s}-pdf-${banco}`, banco: NOMBRE_BANCO[banco], cliente: `semilla ${s}`, movimientos: posiciones, veredicto, ok: veredicto === 'exacto',
    detalle: veredicto === 'exacto' ? `${posiciones} posiciones al céntimo` : [...difs, ...inf.errores.map((e) => e.mensaje)].slice(0, 3).join('; '),
  };
}

const QUE_ROTO: Record<(typeof ROTURAS)[number], string> = { suma: 'una fila con 100 € de más: no suma su total', titulos: 'un precio que no es el suyo: títulos × precio no dan el valor', sin_total: 'sin líneas de total: no se puede comprobar' };

async function informeRoto(s: number, banco: Banco, r: (typeof ROTURAS)[number]): Promise<ResultadoIngesta> {
  const v = informeInventado(s, banco);
  const inf = leerInformeDeCartera(await leerPdf(await informeBancoPdf(v, banco, r)));
  const e = inf.errores[0];
  return {
    grupo: 'roto', id: `pdf-${banco}-${r}`, banco: `${NOMBRE_BANCO[banco].split(' (')[0]}: ${QUE_ROTO[r]}`, cliente: `semilla ${s}`, movimientos: v.carteras.reduce((n, k) => n + k.posiciones.length, 0),
    veredicto: inf.cuadra ? 'no detectado' : 'detectado', ok: !inf.cuadra && !!e,
    detalle: e ? `${e.pagina && !e.mensaje.includes(`p. ${e.pagina}`) ? `p. ${e.pagina}: ` : ''}${e.mensaje}` : 'se ha dado por bueno',
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Ficheros rotos

interface Roto {
  id: string;
  que: string;
  /** Lo que tiene que pasar: un error (Faro no usa el fichero) o al menos un aviso, con un texto que lo explique. */
  espera: 'error' | 'aviso';
  texto: RegExp;
  hacer: (c: ClienteInventado) => Promise<Uint8Array | null>;
}

const copia = (movs: Mov[]) => movs.map((m) => ({ ...m }));
const r2 = (x: Decimal) => x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Un banco inventado con lo que haga falta para el caso (por ejemplo, con columna de saldo). */
function bancoPara(semilla: number, cumple: (b: ReturnType<typeof bancoInventado>) => boolean) {
  for (let k = semilla; k < semilla + 500; k++) {
    const b = bancoInventado(k);
    if (cumple(b)) return b;
  }
  throw new Error('No hay banco inventado que cumpla');
}

const ROTOS: Roto[] = [
  {
    id: 'saldo-no-cuadra', que: 'Una comisión cambiada: el saldo del banco ya no cuadra con los movimientos', espera: 'error', texto: /saldo del fichero/,
    hacer: async (c) => {
      const b = bancoPara(c.semilla, (x) => x.conSaldo && !x.xlsx && x.separador !== ',');
      const movs = copia(c.movimientos);
      const i = movs.findIndex((m) => m.tipo === 'Compra');
      movs[i]!.comision = new Decimal(movs[i]!.comision).add(25).toFixed(2);
      // Las filas llevan la comisión cambiada, pero la columna de saldo es la del banco (la de los movimientos de verdad).
      return conSaldoDe(b, movs, c.movimientos);
    },
  },
  {
    id: 'venta-de-mas', que: 'Vende tres veces lo que tiene', espera: 'error', texto: /solo hay/,
    hacer: async (c) => {
      const movs = copia(c.movimientos);
      const v = movs.find((m) => m.tipo === 'Venta');
      if (!v) return null;
      v.participaciones = new Decimal(v.participaciones!).mul(3).toFixed(3);
      v.importe = r2(new Decimal(v.participaciones).mul(v.precio!)).toFixed(2);
      return cuentaDigital(movs);
    },
  },
  {
    id: 'traspaso-descuadrado', que: 'La entrada de un traspaso no es igual a la salida', espera: 'error', texto: /no cuadra con la salida/,
    hacer: async (c) => {
      const movs = copia(c.movimientos);
      const e = movs.find((m) => m.tipo === 'Traspaso entrada');
      if (!e) return null;
      e.importe = new Decimal(e.importe).add(50).toFixed(2);
      e.participaciones = new Decimal(e.importe).div(e.precio!).toDecimalPlaces(6).toString();
      return cuentaDigital(movs);
    },
  },
  {
    id: 'importe-no-cuadra', que: 'El importe de una compra no es participaciones × precio', espera: 'error', texto: /no cuadra con participaciones/,
    hacer: async (c) => {
      const movs = copia(c.movimientos);
      const m = movs.find((x) => x.tipo === 'Compra')!;
      m.importe = new Decimal(m.importe).add('37.21').toFixed(2);
      return cuentaDigital(movs);
    },
  },
  {
    id: 'fecha-imposible', que: 'Un 31 de febrero', espera: 'error', texto: /fecha no válida/,
    hacer: async (c) => {
      const movs = copia(c.movimientos);
      movs[Math.floor(movs.length / 2)]!.fecha = '2026-02-31';
      return cuentaDigital(movs);
    },
  },
  {
    id: 'sin-fechas', que: 'Sin columna de fecha', espera: 'error', texto: /No encuentro una tabla|fecha/i,
    hacer: async (c) => {
      const t = new TextDecoder().decode(cuentaDigital(c.movimientos)).replace(/^﻿/, '');
      return new TextEncoder().encode(t.split('\n').map((l) => l.replace(/^[^,]*,/, '')).join('\n'));
    },
  },
  { id: 'vacio', que: 'Un fichero vacío', espera: 'error', texto: /./, hacer: async () => new Uint8Array() },
  {
    id: 'basura', que: 'Bytes sin sentido', espera: 'error', texto: /./,
    hacer: async (c) => {
      const z = azar(c.semilla);
      return Uint8Array.from({ length: 4096 }, () => Math.floor(z.r() * 256));
    },
  },
  {
    id: 'xls-antiguo', que: 'Un .xls de Excel 97', espera: 'error', texto: /xls|Excel/i,
    hacer: async () => Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(504).fill(0)]),
  },
  {
    id: 'fila-duplicada', que: 'Una compra repetida dos veces (exportación duplicada), sin columna de saldo', espera: 'aviso', texto: /repetid|duplicad|idéntic/i,
    hacer: async (c) => {
      const movs = copia(c.movimientos);
      const i = movs.findIndex((m) => m.tipo === 'Compra');
      movs.splice(i + 1, 0, { ...movs[i]! });
      return brokerNeo(movs);
    },
  },
  {
    id: 'sin-dinero', que: 'Una retirada mayor que el efectivo que hay', espera: 'aviso', texto: /negativo/,
    hacer: async (c) => {
      const movs = copia(c.movimientos);
      movs.push({ ...movs.at(-1)!, fila: movs.length + 1, tipo: 'Retirada', isin: null, producto: 'Transferencia', participaciones: null, precio: null, importe: '9999999.00', comision: '0', retencion: '0' });
      return cuentaDigital(movs);
    },
  },
  {
    id: 'columnas-cambiadas', que: 'Las columnas de precio y participaciones intercambiadas', espera: 'aviso', texto: /cambiadas/,
    hacer: async (c) => {
      const t = new TextDecoder().decode(cuentaDigital(c.movimientos));
      return new TextEncoder().encode(t.replace('Participaciones,Valor liquidativo', 'Valor liquidativo,Participaciones'));
    },
  },
];

/** El extracto de unos movimientos, pero con la columna de saldo de otros. Solo CSV sin comillas (separador ; o tabulador). */
async function conSaldoDe(b: ReturnType<typeof bancoInventado>, filas: Mov[], saldoDe: Mov[]): Promise<Uint8Array> {
  const cod = b.codificacion === 'latin1' ? 'latin1' : 'utf-8';
  const buenas = new TextDecoder(cod).decode((await extractoInventado(b, saldoDe)).bytes).split('\n');
  const malas = new TextDecoder(cod).decode((await extractoInventado(b, filas)).bytes).split('\n');
  const col = b.orden.indexOf('saldo');
  const texto = malas.map((l, i) => {
    const campos = l.split(b.separador);
    const bueno = buenas[i]!.split(b.separador);
    if (l === buenas[i] || campos.length !== b.orden.length) return l;
    campos[col] = bueno[col]!;
    return campos.join(b.separador);
  }).join('\n');
  return cod === 'latin1' ? new Uint8Array(Buffer.from(texto, 'latin1')) : new TextEncoder().encode(texto);
}

/** Los ficheros rotos, ya hechos: lo que se le sube a la web para comprobar que los para (tests/aislado.test.ts). */
export async function ficherosRotos(semilla = 1): Promise<{ id: string; que: string; espera: 'error' | 'aviso'; texto: RegExp; bytes: Uint8Array }[]> {
  const out: { id: string; que: string; espera: 'error' | 'aviso'; texto: RegExp; bytes: Uint8Array }[] = [];
  for (const r of ROTOS) {
    let bytes: Uint8Array | null = null;
    for (let s = semilla; s < semilla + 50 && !bytes; s++) bytes = await r.hacer(clienteInventado(s, CATALOGO));
    if (!bytes) throw new Error(`No hay cliente para el caso ${r.id}`);
    out.push({ id: r.id, que: r.que, espera: r.espera, texto: r.texto, bytes });
  }
  return out;
}

async function rotos(semilla: number): Promise<ResultadoIngesta[]> {
  const out: ResultadoIngesta[] = [];
  for (const r of ROTOS) {
    // Un cliente que tenga lo que el caso necesita (una venta, un traspaso…).
    let bytes: Uint8Array | null = null;
    let cli: ClienteInventado | null = null;
    for (let s = semilla; s < semilla + 50 && !bytes; s++) {
      cli = clienteInventado(s, CATALOGO);
      bytes = await r.hacer(cli);
    }
    if (!bytes || !cli) throw new Error(`No hay cliente para el caso ${r.id}`);
    const ex = await leerExtracto(bytes, { catalogo: CATALOGO });
    const lista = r.espera === 'error' ? ex.errores : [...ex.errores, ...ex.avisos];
    const encontrado = lista.find((x) => r.texto.test(x.mensaje));
    out.push({
      grupo: 'roto', id: r.id, banco: r.que, cliente: `${cli.titular.nombre} (semilla ${cli.semilla})`, movimientos: cli.movimientos.length,
      veredicto: encontrado ? 'detectado' : 'no detectado', ok: !!encontrado,
      detalle: encontrado ? `${encontrado.fila ? `fila ${encontrado.fila}: ` : ''}${encontrado.mensaje}` : `esperaba ${r.espera} ${r.texto}; ${ex.errores.length} errores, ${ex.avisos.length} avisos${ex.errores[0] ? ` (${ex.errores[0].mensaje})` : ''}`,
    });
  }
  return out;
}
