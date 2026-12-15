import { auditar } from '../agente/auditor';
import { CLASE, eur, fecha, nivel, perfil as nombrePerfil, pct, SERVICIO } from '../formato';
import { VERSION_MOTOR } from '../motor';
import { type Cifra, type Contexto, ejecutarHerramienta, type Evidencia, FuentesCliente, porSuCuenta, soloDeLaEntidad, textoEvidencia, trimestreDe } from '../herramientas';
import { CLASES, type FichaCliente } from '../herramientas/tipos';
import type { Bloque, Celda, Informe, Nota, Seccion, Valor } from './tipos';

export const VERSION_INFORME = '2026-12-15.r2';

export interface OpcionesInforme {
  /** «AAAA-T1» … «AAAA-T4». Por defecto, el trimestre de los últimos datos. */
  trimestre?: string;
  /** cliente: las fuentes en palabras; gestora: además el fichero, las filas y las páginas. */
  para?: 'cliente' | 'gestora';
  /** Cómo se llama el cliente en pantalla (la ficha solo trae el alias). */
  nombre?: string;
}

/** Datos de una herramienta que ha ido bien. */
type Ok = { datos: Record<string, any>; cifras: Cifra[]; avisos: string[] };

/**
 * Lo que necesita el informe mientras se arma: las herramientas usadas (por el guardián, como el chat), sus cifras y las
 * notas del anexo. Una cifra solo entra en el informe si alguna herramienta la ha devuelto: `v()` falla si no.
 */
class Libro {
  readonly cifras = new Map<string, Cifra>();
  readonly datos: { herramienta: string; datos: unknown }[] = [];
  readonly avisos: string[] = [];
  /** Todas las cifras devueltas, también las que una cartera posterior tapa en `cifras` (mismo id): para el auditor. */
  readonly todas: Cifra[] = [];
  readonly notas: Nota[] = [];
  private porClave = new Map<string, number>();
  private porCifra = new WeakMap<Cifra, number>();

  constructor(private ctx: Contexto, private fuentes: FuentesCliente, private tecnica: boolean) {}

  /** Llama a una herramienta por la única puerta. Si no se puede (servicio, interruptor, sin datos), devuelve null. */
  async usar(nombre: string, entrada: Record<string, unknown> = {}): Promise<Ok | null> {
    const r = await ejecutarHerramienta(nombre, entrada, this.ctx);
    if (!r.ok) return null;
    for (const c of r.cifras) this.cifras.set(c.id, c);
    this.todas.push(...r.cifras);
    this.datos.push({ herramienta: nombre, datos: r.datos });
    this.avisos.push(...r.avisos);
    return { datos: r.datos as Record<string, any>, cifras: r.cifras, avisos: r.avisos };
  }

  tiene(id: string) {
    return this.cifras.has(id);
  }

  /** Una cifra lista para enseñar, con su nota. */
  v(id: string, o: { signo?: boolean; tono?: boolean; abs?: boolean } = {}): Valor {
    const c = this.cifras.get(id);
    if (!c) throw new Error(`El informe usa una cifra que ninguna herramienta ha dado: ${id}`);
    // «Retiraste 1.500,00 €», no «Retiraste −1.500,00 €»: el verbo ya dice el sentido.
    const texto = o.abs ? formatear(c, false).replace(/^[−-]/, '') : formatear(c, o.signo);
    // Por la cifra misma, no por su id: dos carteras pueden dar el mismo id (fiscalidad.saldo) con valores distintos.
    let n = this.porCifra.get(c);
    if (!n) {
      n = this.nueva({
        que: c.etiqueta, valor: texto, fuentes: this.fuentes.explicar(c),
        ...(this.tecnica ? { tecnica: [...new Set(c.evidencias.map(textoEvidencia))] } : {}),
        ...(c.calculo ? { calculo: c.calculo } : {}),
      });
      this.porCifra.set(c, n);
    }
    const neg = c.valor.startsWith('-') && !/^-0(\.0+)?$/.test(c.valor);
    const tono = o.tono ? (neg ? 'negativo' : Number(c.valor) > 0 ? 'positivo' : undefined) : undefined;
    return { texto, nota: n, ...(tono ? { tono } : {}) };
  }

  /** Una nota sin cifra: de dónde salen unas filas que se enseñan tal cual (los movimientos) o unas citas del banco. */
  fuente(que: string, evidencias: Evidencia[]): number {
    const sintetica: Cifra = { id: que, etiqueta: que, valor: '0', unidad: 'EUR', evidencias };
    const clave = `${que}:${evidencias.map(textoEvidencia).join('|')}`;
    const ya = this.porClave.get(clave);
    if (ya) return ya;
    const n = this.nueva({ que, fuentes: this.fuentes.explicar(sintetica), ...(this.tecnica ? { tecnica: evidencias.map(textoEvidencia) } : {}) });
    this.porClave.set(clave, n);
    return n;
  }

  private nueva(nota: Omit<Nota, 'n'>): number {
    const n = this.notas.length + 1;
    this.notas.push({ n, ...nota });
    return n;
  }
}

function formatear(c: Cifra, signo = false): string {
  switch (c.unidad) {
    case 'EUR': return eur(c.valor, signo);
    case '%': return signo && !c.valor.startsWith('-') && Number(c.valor) !== 0 ? `+${pct(c.valor)}` : pct(c.valor);
    case 'pp': return `${signo && !c.valor.startsWith('-') ? '+' : ''}${pct(c.valor).replace(' %', '')} puntos`;
    case 'dias': return `${c.valor} días`;
    case 'nivel': return nivel(c.valor);
    default: return c.valor;
  }
}

const TIPO_CLARO: Record<string, string> = {
  Ingreso: 'Aportación', Retirada: 'Retirada', Compra: 'Compra', Venta: 'Venta', 'Traspaso entrada': 'Traspaso (entra)', 'Traspaso salida': 'Traspaso (sale)',
  Dividendo: 'Dividendo', Cupón: 'Cupón', Interés: 'Interés', Comisión: 'Comisión', Desdoblamiento: 'Desdoblamiento', 'Posición inicial': 'Posición inicial',
};

/** Un nombre de producto largo, cortado por una palabra entera. */
export function corto(nombre: string, max = 44): string {
  if (nombre.length <= max) return nombre;
  let out = '';
  for (const w of nombre.split(/\s+/)) {
    if (`${out} ${w}`.trim().length > max - 1) break;
    out = `${out} ${w}`.trim();
  }
  return `${out || nombre.slice(0, max - 1)}…`;
}

/** Avisos de las herramientas que le sirven al lector (los demás son para el modelo). */
const AVISO_UTIL = [/\(supuesto\)/, /^Valorado al precio/, /^El periodo aún no ha terminado/, /no se puede compensar todavía/, /no coincide con el 19 %/, /^Estimación solo con esta cartera/, /ya van descontados de su precio/, /no hay ficha: su coste/];
const AL_CLIENTE: [RegExp, string][] = [
  [/la cuota real depende de las demás rentas del ahorro del cliente/, 'la cuota real depende de tus demás rentas del ahorro'],
  [/Estimación solo con esta cartera/, 'Estimación solo con esta cartera'],
  [/conviene revisarla con el gestor/, 'conviene revisarla con tu gestora'],
];

const MAX_MOVIMIENTOS = 24;

/**
 * Arma el informe de un cliente sin modelo: cada cifra sale de una herramienta, por el guardián (así respeta el tipo de
 * servicio, los interruptores del gestor y si invierte por su cuenta), y cada texto es fijo. Lo que no se puede calcular
 * para ese cliente no aparece, y se dice por qué.
 */
export async function prepararInforme(ctx: Contexto, o: OpcionesInforme = {}): Promise<Informe> {
  const entera = await ctx.datos.cliente(ctx.cliente);
  if (!entera) throw new Error('No hay datos de este cliente.');
  const para = o.para ?? 'cliente';
  // El informe de la gestora es el de su entidad: sin lo que el cliente tiene en otra (decisión 77).
  if (para === 'gestora') ctx = { ...ctx, soloDeLaEntidad: true };
  const ficha = ctx.soloDeLaEntidad ? soloDeLaEntidad(entera) : entera;
  const libro = new Libro(ctx, await FuentesCliente.crear(ctx.datos, ficha), para === 'gestora');
  const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);
  const privada = !porSuCuenta(ficha);
  const gestora = privada ? ((await ctx.datos.agendaGestor?.(ctx.cliente))?.nombre ?? null) : null;

  const resumen = await libro.usar('resumen_cartera');
  if (!resumen) throw new Error('No se puede preparar el informe: Hedge no tiene datos de este cliente o está en pausa.');
  const carteras = resumen.datos.carteras as Record<string, any>[];
  const varias = carteras.length > 1;
  const conMovs = carteras.filter((k) => 'aportadoNeto' in k);
  const fechaDatos = carteras.map((k) => k.fechaDatos as string | undefined).filter((f): f is string => !!f).sort().at(-1) ?? hoy;
  const trimestre = o.trimestre ?? (conMovs.length ? trimestreDe(fechaDatos) : null);

  const secciones: Seccion[] = [];
  const titulo = (k: Record<string, any>, t: string) => (varias ? `${k.nombre} · ${t}` : t);

  // Portada: el valor de todo y lo ganado desde el principio.
  const valor = varias ? libro.v('resumen.total') : libro.v(`resumen.${carteras[0]!.id}.valor`);
  const resultado = !varias && conMovs.length ? libro.v(`resumen.${carteras[0]!.id}.resultado`, { signo: true, tono: true }) : null;

  if (varias) {
    secciones.push({
      titulo: 'Tus carteras',
      subtitulo: `${carteras.length} carteras, cada una con su tipo de servicio`,
      bloques: [{
        tipo: 'tabla',
        columnas: [{ titulo: 'Cartera', ancho: 4 }, { titulo: 'Servicio', ancho: 2.4 }, { titulo: 'Datos a', ancho: 1.8 }, { titulo: 'Valor', ancho: 2.4, derecha: true }, { titulo: 'Rentab. del año', ancho: 2, derecha: true }],
        filas: carteras.map((k) => [
          k.nombre, `${SERVICIO[k.servicio as keyof typeof SERVICIO]}${k.servicioSupuesto ? ' (supuesto)' : ''}`, k.fechaDatos ? fecha(k.fechaDatos) : '—',
          k.sinDatos ? 'sin datos' : libro.v(`resumen.${k.id}.valor`),
          libro.tiene(`resumen.${k.id}.rent_anio`) ? libro.v(`resumen.${k.id}.rent_anio`, { tono: true }) : '—',
        ]),
        total: ['Total', '', '', libro.v('resumen.total'), ''],
      }],
    });
  }

  let periodoTexto = conMovs.length ? '' : `Situación a ${fecha(fechaDatos)}`;
  let detallePeriodo = conMovs.length ? '' : 'Según el último informe de cartera de tu banco';

  for (const k of carteras) {
    if (k.sinDatos) continue;
    const id = k.id as string;
    if (!('aportadoNeto' in k)) {
      secciones.push(await seccionDeInforme(libro, k, varias));
      continue;
    }

    // El trimestre.
    const per = await libro.usar('periodo', { cartera: id, ...(trimestre ? { trimestre } : {}) });
    const rent = await libro.usar('rentabilidad', { cartera: id });
    const evo = await libro.usar('evolucion', { cartera: id });
    if (per) {
      const d = per.datos;
      periodoTexto ||= d.nombre ?? `Del ${fecha(d.desde)} al ${fecha(d.hasta)}`;
      detallePeriodo ||= `Del ${fecha(d.desde)} al ${fecha(d.hasta)}${d.incompleto ? ' (último día con datos)' : ''}`;
      const bloques: Bloque[] = [
        {
          tipo: 'cifras', items: [
            { etiqueta: 'Valor al empezar', valor: libro.v('periodo.inicial'), detalle: `el ${fecha(diaAnterior(d.desde))}` },
            { etiqueta: d.aportado.startsWith('-') ? 'Retirado (neto)' : 'Aportado (neto)', valor: libro.v('periodo.aportado', { abs: true }) },
            { etiqueta: 'Resultado', valor: libro.v('periodo.resultado', { signo: true, tono: true }), detalle: 'sin contar lo aportado' },
            ...(libro.tiene('periodo.tir_periodo') ? [{ etiqueta: 'Rentabilidad', valor: libro.v('periodo.tir_periodo', { signo: true, tono: true }), detalle: 'del periodo, sin anualizar' }] : []),
          ],
        },
        {
          tipo: 'texto', partes: [
            `Tu cartera pasó de `, libro.v('periodo.inicial'), ` a `, libro.v('periodo.final'), ` el ${fecha(d.hasta)}. `,
            ...(Number(d.aportado) === 0 ? ['No hubo aportaciones ni retiradas. '] : [d.aportado.startsWith('-') ? 'Retiraste ' : 'Aportaste ', libro.v('periodo.aportado', { abs: true }), ' en neto. ']),
            Number(d.resultado) >= 0 ? 'Lo que ganó la cartera, sin contar ese dinero: ' : 'Lo que perdió la cartera, sin contar ese dinero: ',
            libro.v('periodo.resultado', { signo: true, tono: true }), '.',
            // Lo de sus productos (TWR) y, si aportó o retiró, lo que supuso el momento (decisión 62).
            ...(libro.tiene('periodo.twr_periodo') ? [
              ' Tus productos, sin contar cuándo entró o salió el dinero (TWR), rindieron ', libro.v('periodo.twr_periodo', { signo: true, tono: true }),
              ...(libro.tiene('periodo.momento') ? ['; el momento de tus aportaciones y retiradas supuso ', libro.v('periodo.momento', { signo: true, tono: true }), '.'] : ['.']),
            ] : []),
          ],
        },
      ];
      if (evo && (evo.datos.puntos as unknown[]).length >= 2) {
        const pts = evo.datos.puntos as { fecha: string; valor: string; aportado: string }[];
        const primero = pts[0]!;
        const ultimo = pts.at(-1)!;
        bloques.push({
          tipo: 'linea', puntos: pts.map((p) => ({ fecha: p.fecha, valor: Number(p.valor), aportado: Number(p.aportado) })),
          desde: d.desde, hasta: d.hasta,
          etiquetaInicio: libro.v(`evolucion.${primero.fecha}.valor`), etiquetaFin: libro.v(`evolucion.${ultimo.fecha}.valor`),
          nota: libro.fuente('Evolución de la cartera, a fin de cada mes', [evidenciaDe(libro, `evolucion.${ultimo.fecha}.valor`)]),
        });
      }
      const movs = await libro.usar('movimientos', { cartera: id, desde: d.desde, hasta: d.hasta });
      if (movs && movs.datos.numero > 0) {
        const lista = movs.datos.movimientos as { fila: number; fecha: string; tipo: string; producto: string; importe: string }[];
        const fichero = (await ctx.datos.movimientos(id))!.fichero;
        const n = libro.fuente(`Movimientos del ${nombreCorto(periodoTexto)}`, [{ tipo: 'excel', fichero, filas: lista.map((m) => m.fila) }]);
        const vis = lista.slice(0, MAX_MOVIMIENTOS);
        bloques.push({
          tipo: 'tabla',
          columnas: [{ titulo: 'Fecha', ancho: 1.6 }, { titulo: 'Qué', ancho: 2.2 }, { titulo: 'Producto', ancho: 5.6 }, { titulo: 'Importe', ancho: 2, derecha: true }],
          filas: vis.map((m) => [fecha(m.fecha), TIPO_CLARO[m.tipo] ?? m.tipo, corto(m.producto || '—', 48), { texto: eur(m.importe), nota: n }]),
          ...(lista.length > vis.length ? { pie: [`Y ${lista.length - vis.length} movimientos más en tu extracto.`] } : {}),
        });
      }
      secciones.push({ titulo: titulo(k, 'Tu trimestre'), subtitulo: detallePeriodo, bloques });
    }

    // Desde el principio.
    if (rent) {
      const r = rent.datos;
      const anual = Number(r.dias) >= 365;
      secciones.push({
        titulo: titulo(k, 'Desde que empezaste'),
        subtitulo: `Del ${fecha(r.desde)} al ${fecha(r.hasta)}`,
        bloques: [
          {
            tipo: 'cifras', items: [
              { etiqueta: 'Valor', valor: libro.v(`resumen.${id}.valor`), detalle: `el ${fecha(r.hasta)}` },
              { etiqueta: 'Aportado (neto)', valor: libro.v(`resumen.${id}.aportado`) },
              { etiqueta: 'Resultado', valor: libro.v('rentabilidad.resultado', { signo: true, tono: true }) },
              ...(libro.tiene('rentabilidad.tir_periodo') ? [{
                etiqueta: anual ? 'Rentabilidad anual' : 'Rentabilidad',
                valor: anual ? libro.v('rentabilidad.tir_anual', { signo: true, tono: true }) : libro.v('rentabilidad.tir_periodo', { signo: true, tono: true }),
                detalle: anual ? 'TIR, cada año de media' : `TIR, en ${r.dias} días`,
              }] : []),
            ],
          },
          {
            tipo: 'texto', partes: [
              'La rentabilidad tiene en cuenta cuándo pusiste cada euro (es la TIR, como XIRR en Excel). ',
              ...(anual ? [] : ['Llevas menos de un año: se da la del periodo, sin anualizar, porque anualizarla exageraría. ']),
              ...(libro.tiene('rentabilidad.twr_periodo') && libro.tiene('rentabilidad.momento') ? [
                'La de tus productos, sin contar cuándo aportaste (TWR, la que se compara con un fondo o un índice), es ',
                anual ? libro.v('rentabilidad.twr_anual', { signo: true, tono: true }) : libro.v('rentabilidad.twr_periodo', { signo: true, tono: true }), anual ? ' al año' : '',
                '. Lo que separa las dos es el momento en que aportaste: ', libro.v('rentabilidad.momento', { signo: true, tono: true }), '. Es lo que pasó, no una regla para aportar. ',
              ] : []),
              'Tienes ', libro.v(`resumen.${id}.efectivo`), ' en efectivo.',
            ],
          },
        ],
      });
    }

    secciones.push(await seccionReparto(libro, k, ficha, varias));
    const prod = await seccionProductos(libro, k, varias);
    if (prod) secciones.push(prod);
    const fis = await seccionImpuestos(libro, k, fechaDatos, varias);
    if (fis) secciones.push(fis);
  }

  if (privada) {
    const ev = await libro.usar('eventos');
    const proximos = ((ev?.datos.proximos ?? []) as Record<string, any>[]).slice(0, 5);
    if (proximos.length) {
      const f = proximos[0]!.fuente as { fichero: string; pagina: number };
      secciones.push({
        titulo: 'Lo que viene',
        subtitulo: 'Las citas que sigue tu banco en las próximas semanas',
        bloques: [{
          tipo: 'citas',
          nota: libro.fuente('Calendario de eventos del banco', [{ tipo: 'pdf', fichero: f.fichero, pagina: f.pagina }]),
          items: proximos.map((x) => ({ cuando: `${x.aproximada ? 'hacia el ' : ''}${fecha(x.fecha)}`, que: x.evento, texto: x.paraCliente ?? `${x.esperamos}. ${x.impacto}.` })),
        }],
      });
    }
  }

  secciones.push(seccionComoLeer(libro, para, privada, gestora));

  const nombre = o.nombre ?? ficha.alias;
  const informe: Informe = {
    para,
    titulo: para === 'gestora' ? `Informe de la cartera de ${nombre}` : 'Informe de tu cartera',
    periodo: periodoTexto || 'Tu cartera',
    detallePeriodo,
    trimestre,
    cliente: {
      alias: ficha.alias, nombre, perfil: `Perfil ${nombrePerfil(ficha.perfil)}${ficha.perfilEscala ? ` (${ficha.perfilEscala})` : ''}`, gestora,
      carteras: carteras.map((k) => `${k.nombre}: ${SERVICIO[k.servicio as keyof typeof SERVICIO].toLowerCase()}${k.servicioSupuesto ? ' (supuesto)' : ''}`),
    },
    valor, resultado, fechaDatos, generado: hoy,
    secciones, notas: libro.notas,
    versiones: { motor: VERSION_MOTOR, informe: VERSION_INFORME },
  };
  // El mismo auditor que el chat: si algún número del informe no sale de una herramienta, el informe no sale.
  const a = auditar(textoDelInforme(informe), { cifras: libro.todas, datos: libro.datos, usuario: [] });
  if (!a.ok) throw new Error(`El informe tiene cifras sin origen: ${[...a.huerfanos.map((h) => h.texto), ...a.acciones].join(', ')}`);
  return informe;
}

async function seccionReparto(libro: Libro, k: Record<string, any>, ficha: FichaCliente, varias: boolean): Promise<Seccion> {
  const id = k.id as string;
  const modelo = await libro.usar('comparar_con_modelo', { cartera: id });
  const clases = CLASES.filter((cl) => Number(k.porClase[cl]) > 0 || (modelo && Number((modelo.datos.clases as any[]).find((x) => x.clase === cl)?.modelo) > 0));
  const items = clases.map((cl) => ({
    etiqueta: CLASE[cl],
    peso: Number(k.porClase[cl]),
    texto: libro.v(`resumen.${id}.peso.${cl}`),
    ...(modelo ? { modelo: Number(libro.cifras.get(`modelo.${cl}.modelo`)!.valor), textoModelo: libro.v(`modelo.${cl}.modelo`) } : {}),
  }));
  const bloques: Bloque[] = [
    {
      tipo: 'tabla',
      columnas: [{ titulo: 'Clase de activo', ancho: 3.2 }, { titulo: 'Importe', ancho: 2.4, derecha: true }, { titulo: 'Peso', ancho: 1.6, derecha: true },
        ...(modelo ? [{ titulo: 'Modelo', ancho: 1.6, derecha: true }, { titulo: 'Diferencia', ancho: 2.2, derecha: true }] : [])],
      filas: clases.map((cl) => [
        CLASE[cl], libro.v(`resumen.${id}.importe.${cl}`), libro.v(`resumen.${id}.peso.${cl}`),
        ...(modelo ? [libro.v(`modelo.${cl}.modelo`), libro.v(`modelo.${cl}.desvio`, { signo: true })] : []),
      ]),
      total: ['Total', libro.v(`resumen.${id}.valor`), '', ...(modelo ? ['', ''] : [])],
    },
    { tipo: 'barras', items },
  ];
  if (modelo) {
    const mayor = modelo.datos.mayorDesvio as (typeof CLASES)[number];
    const discrecional = k.servicio === 'discrecional';
    bloques.push({
      tipo: 'texto', partes: [
        `La cartera modelo es la que el comité de inversiones del banco propone para el perfil ${nombrePerfil(ficha.perfil).toLowerCase()}. `,
        `Donde más te separas es en ${CLASE[mayor].toLowerCase()}: `, libro.v(`resumen.${id}.peso.${mayor}`), ' frente a ', libro.v(`modelo.${mayor}.modelo`), '. ',
        discrecional ? 'Es una cartera de gestión discrecional: estas decisiones las toma tu gestora dentro del mandato.' : 'Si quieres acercarte al modelo, Hedge te calcula cómo y lo que costaría, y tu gestora decide contigo.',
      ],
    });
  } else {
    bloques.push({ tipo: 'texto', partes: [
      k.servicio === 'no_asesorada'
        ? 'Es una cartera no asesorada: Hedge no la compara con la cartera modelo del banco, porque sería una recomendación personalizada.'
        : 'No hay cartera modelo para tu perfil.',
    ] });
  }
  return { titulo: varias ? `${k.nombre} · Cómo está repartida` : 'Cómo está repartida', subtitulo: `A ${fecha(k.fechaDatos)}`, bloques };
}

async function seccionProductos(libro: Libro, k: Record<string, any>, varias: boolean): Promise<Seccion | null> {
  const id = k.id as string;
  const pos = await libro.usar('posiciones', { cartera: id });
  if (!pos) return null;
  const costes = await libro.usar('costes_cartera', { cartera: id });
  const deCostes = ((costes?.datos.carteras as any[] | undefined)?.find((x) => x.id === id)?.productos ?? []) as { isin: string; riesgo: number }[];
  const riesgo = new Map(deCostes.map((p) => [p.isin, p.riesgo]));
  const lista = [...(pos.datos.posiciones as { isin: string; nombre: string; valor: string }[])].sort((a, b) => Number(b.valor) - Number(a.valor));
  const bloques: Bloque[] = [{
    tipo: 'tabla',
    columnas: [{ titulo: 'Producto', ancho: 5.4 }, { titulo: 'Riesgo', ancho: 1.3, derecha: true }, { titulo: 'Valor', ancho: 2.2, derecha: true }, { titulo: 'Peso', ancho: 1.4, derecha: true }, { titulo: 'Gana o pierde', ancho: 2.6, derecha: true }],
    filas: lista.map((p) => [
      corto(p.nombre, 46), riesgo.has(p.isin) ? `${riesgo.get(p.isin)} de 7` : '—', libro.v(`posiciones.${p.isin}.valor`), libro.v(`posiciones.${p.isin}.peso`),
      libro.v(`posiciones.${p.isin}.latente`, { signo: true, tono: true }),
    ]),
  }, {
    tipo: 'texto', partes: [
      '«Gana o pierde» es el valor de hoy menos lo que pagaste por lo que aún tienes (coste FIFO). ',
      ...(riesgo.size ? ['El riesgo es el indicador de 1 a 7 del documento de datos fundamentales (KID) de cada producto.'] : []),
    ],
  }];
  const c = (costes?.datos.carteras as any[] | undefined)?.find((x) => x.id === id);
  if (c && libro.tiene(`costes.${id}.total`)) {
    const prods = c.productos as { isin: string; nombre: string }[];
    bloques.push({
      tipo: 'tabla',
      columnas: [{ titulo: 'Lo que te cuestan', ancho: 7.6 }, { titulo: 'Al año', ancho: 1.6, derecha: true }, { titulo: 'En euros', ancho: 2.4, derecha: true }],
      filas: prods.map((p) => [corto(p.nombre, 60), libro.v(`costes.${id}.${p.isin}.anual_pct`), libro.v(`costes.${id}.${p.isin}.anual`)]),
      total: ['Total', libro.v(`costes.${id}.medio`), libro.v(`costes.${id}.total`)],
    });
    bloques.push({ tipo: 'texto', partes: ['Los costes de cada producto ya van descontados de su precio: no llegan como un cargo aparte. Lo que cobra el banco por su servicio va en su informe anual de costes.'] });
  }
  return { titulo: varias ? `${k.nombre} · Tus productos` : 'Tus productos', subtitulo: `${lista.length} productos a ${fecha(k.fechaDatos)}`, bloques };
}

async function seccionImpuestos(libro: Libro, k: Record<string, any>, fechaDatos: string, varias: boolean): Promise<Seccion | null> {
  const id = k.id as string;
  const anio = Number(fechaDatos.slice(0, 4));
  const f = await libro.usar('fiscalidad', { cartera: id, anio });
  if (!f) return null;
  const d = f.datos;
  const ventas = d.ventas as { fila: number; fecha: string; producto: string }[];
  const traspasos = d.traspasos as { fecha: string; origen: string; destino: string }[];
  const bloques: Bloque[] = [{
    tipo: 'cifras', items: [
      { etiqueta: 'Ganancias y pérdidas', valor: libro.v('fiscalidad.saldo', { signo: true, tono: true }), detalle: 'de lo vendido este año' },
      { etiqueta: 'Impuesto estimado', valor: libro.v('fiscalidad.cuota'), detalle: 'escala del ahorro' },
      { etiqueta: 'Ya retenido', valor: libro.v('fiscalidad.retenciones') },
      { etiqueta: /devolver/.test(libro.cifras.get('fiscalidad.diferencial')!.etiqueta) ? 'A devolver' : 'A pagar en la renta', valor: libro.v('fiscalidad.diferencial'), detalle: 'impuesto − retenido' },
    ],
  }];
  if (ventas.length) {
    bloques.push({
      tipo: 'tabla',
      columnas: [{ titulo: 'Venta', ancho: 1.6 }, { titulo: 'Producto', ancho: 6 }, { titulo: 'Resultado', ancho: 2.2, derecha: true }, { titulo: 'Retención', ancho: 2, derecha: true }],
      filas: ventas.map((v) => [fecha(v.fecha), corto(v.producto, 50), libro.v(`fiscalidad.venta.${v.fila}.resultado`, { signo: true, tono: true }), libro.v(`fiscalidad.venta.${v.fila}.retencion`)]),
    });
  }
  if (traspasos.length) {
    // Las cifras de cada traspaso van por la fila de su salida, en el mismo orden que los traspasos.
    const ids = f.cifras.map((c) => c.id).filter((x) => /^fiscalidad\.traspaso\.\d+\.valor$/.test(x));
    bloques.push({
      tipo: 'tabla',
      columnas: [{ titulo: 'Traspaso', ancho: 1.6 }, { titulo: 'De… a…', ancho: 6 }, { titulo: 'Importe', ancho: 2.2, derecha: true }, { titulo: 'Sin tributar', ancho: 2, derecha: true }],
      filas: traspasos.map((t, i) => {
        const fila = ids[i]!.split('.')[2];
        return [fecha(t.fecha), `${corto(t.origen, 24)} a ${corto(t.destino, 24)}`, libro.v(`fiscalidad.traspaso.${fila}.valor`), libro.v(`fiscalidad.traspaso.${fila}.aplazada`, { signo: true })];
      }),
    });
  }
  const partes: Celda[] = ['Es una estimación con esta cartera: el impuesto real depende de tus demás rentas del ahorro y de pérdidas de años anteriores. '];
  if (traspasos.length) partes.push('Los traspasos entre fondos no tributan: la ganancia o pérdida se aplaza hasta que vendas. ');
  if (libro.tiene('fiscalidad.pendientes')) {
    partes.push('Hay ', libro.v('fiscalidad.pendientes'), ' de pérdidas que aún no cuentan por la regla de recompra: contarán cuando vendas las participaciones que compraste después.');
  }
  bloques.push({ tipo: 'texto', partes });
  return { titulo: varias ? `${k.nombre} · Impuestos de ${anio}` : `Tus impuestos de ${anio}`, subtitulo: 'Lo vendido y traspasado este año', bloques };
}

/** Una cartera de la que solo hay el informe del banco (sin movimientos): sus grupos y posiciones, con su página. */
async function seccionDeInforme(libro: Libro, k: Record<string, any>, varias: boolean): Promise<Seccion> {
  const id = k.id as string;
  const pos = await libro.usar('posiciones', { cartera: id });
  const bloques: Bloque[] = [{
    tipo: 'cifras', items: [
      { etiqueta: 'Valor', valor: libro.v(`resumen.${id}.valor`), detalle: `a ${fecha(k.fechaDatos)}` },
      ...(libro.tiene(`resumen.${id}.rent_anio`) ? [{ etiqueta: 'Rentabilidad del año', valor: libro.v(`resumen.${id}.rent_anio`, { signo: true, tono: true }), detalle: 'según el banco' }] : []),
    ],
  }];
  if (pos) {
    const grupos = pos.datos.porGrupo as { grupo: string }[];
    if (grupos.length > 1) {
      bloques.push({
        tipo: 'tabla',
        columnas: [{ titulo: 'Tipo de producto', ancho: 6 }, { titulo: 'Valor', ancho: 2.6, derecha: true }, { titulo: 'Peso', ancho: 1.6, derecha: true }],
        filas: grupos.map((g, i) => [g.grupo, libro.v(`posiciones.${id}.grupo.${i}.valor`), libro.v(`posiciones.${id}.grupo.${i}.peso`)]),
      });
    }
    const lista = (pos.datos.posiciones as { producto: string; valor: string }[]).map((p, i) => ({ ...p, i })).sort((a, b) => Number(b.valor) - Number(a.valor));
    bloques.push({
      tipo: 'tabla',
      columnas: [{ titulo: 'Producto', ancho: 6 }, { titulo: 'Valor', ancho: 2.6, derecha: true }, { titulo: 'Peso', ancho: 1.4, derecha: true }, { titulo: 'Rentab. del año', ancho: 2, derecha: true }],
      filas: lista.map((p) => [
        corto(p.producto, 50), libro.v(`posiciones.${id}.${p.i}.valor`), libro.v(`posiciones.${id}.${p.i}.peso`),
        libro.tiene(`posiciones.${id}.${p.i}.rent_anio`) ? libro.v(`posiciones.${id}.${p.i}.rent_anio`, { signo: true, tono: true }) : '—',
      ]),
    });
  }
  const servicio = k.servicio === 'discrecional'
    ? 'La gestiona tu gestora dentro del mandato que firmaste.'
    : k.servicio === 'no_asesorada' ? 'Es una cartera no asesorada: las decisiones son tuyas, y Hedge informa y calcula.' : 'Es una cartera asesorada: tu gestora te propone y tú decides.';
  bloques.push({ tipo: 'texto', partes: [`${servicio} El banco solo manda la foto de esta cartera, sin sus movimientos: por eso aquí no hay trimestre, coste ni impuestos.`] });
  return { titulo: varias ? k.nombre : 'Tu cartera', subtitulo: `${SERVICIO[k.servicio as keyof typeof SERVICIO]} · informe del banco a ${fecha(k.fechaDatos)}`, bloques };
}

function seccionComoLeer(libro: Libro, para: 'cliente' | 'gestora', privada: boolean, gestora: string | null): Seccion {
  const avisos = [...new Set(libro.avisos.filter((a) => AVISO_UTIL.some((re) => re.test(a))).map((a) => AL_CLIENTE.reduce((s, [re, por]) => s.replace(re, por), a)))]
    // Lo de los costes y la estimación fiscal ya se dice en su sección.
    .filter((a) => !/ya van descontados de su precio|^Estimación solo con esta cartera/.test(a));
  return {
    titulo: 'Cómo leer este informe',
    bloques: [
      {
        tipo: 'texto', partes: [
          para === 'gestora'
            ? 'Lo ha preparado Hedge con los datos que manda el banco. Cada cifra tiene su nota en las páginas del final, por secciones: de dónde sale y cómo se calcula. '
            : 'Lo ha preparado Hedge con los datos que manda tu banco. ',
          'Ninguna cifra la escribe un modelo de lenguaje: las calcula el motor de Hedge, que es el mismo que usa el chat. ',
          privada
            ? `Hedge no da órdenes ni hace operaciones: lo que quieras cambiar lo hablas con ${gestora ? `tu gestora, ${gestora}` : 'tu gestor'}, que decide contigo y lo hace en el banco.`
            : 'Hedge no da órdenes ni hace operaciones, y no te recomienda qué hacer: las decisiones son tuyas.',
        ],
      },
      ...(avisos.length ? [{ tipo: 'avisos' as const, textos: avisos }] : []),
      ...(para === 'gestora' ? [{ tipo: 'texto' as const, partes: ['Versión para la gestora: cada nota añade el fichero, las filas o la página de donde sale la cifra.'] }] : []),
    ],
  };
}

function evidenciaDe(libro: Libro, id: string): Evidencia {
  return libro.cifras.get(id)!.evidencias[0]!;
}

const diaAnterior = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const nombreCorto = (periodo: string) => periodo.replace(/ de \d{4}$/, '');

/** Todo el texto que se lee en el informe, para pasarlo por el auditor de cifras. */
export function textoDelInforme(inf: Informe): string {
  const t = (c: Celda) => (typeof c === 'string' ? c : c.texto);
  const out: string[] = [inf.titulo, inf.periodo, inf.detallePeriodo, inf.valor.texto, inf.resultado?.texto ?? ''];
  for (const s of inf.secciones) {
    out.push(s.titulo, s.subtitulo ?? '');
    for (const b of s.bloques) {
      if (b.tipo === 'cifras') out.push(...b.items.flatMap((i) => [i.etiqueta, i.valor.texto, i.detalle ?? '']));
      if (b.tipo === 'texto') out.push(b.partes.map(t).join(''));
      if (b.tipo === 'tabla') out.push(...[...b.filas, b.total ?? [], b.pie ?? []].map((f) => f.map(t).join(' · ')));
      if (b.tipo === 'linea') out.push(b.etiquetaInicio.texto, b.etiquetaFin.texto);
      if (b.tipo === 'barras') out.push(...b.items.flatMap((i) => [i.etiqueta, i.texto.texto, i.textoModelo?.texto ?? '']));
      if (b.tipo === 'citas') out.push(...b.items.flatMap((i) => [i.cuando, i.que, i.texto]));
      if (b.tipo === 'avisos') out.push(...b.textos);
    }
  }
  return out.filter(Boolean).join('\n');
}
