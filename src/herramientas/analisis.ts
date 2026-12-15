import Decimal from 'decimal.js';
import { z } from 'zod';
import { CERO, costeInflacion, D, deflactar, diasEntre, flujosCliente, inflacionEntre, rentabilidadTiempo, TIPO_RETENCION, tasaDelPeriodo, tirAnual } from '../motor';
import { cargarCartera, fechaEs } from './cartera';
import { excel, norma, pdf, Registro, supuesto } from './cifras';
import { codigoDivisa, NOMBRE_DIVISA } from './divisas';
import { catalogoFichas, costeAnual } from './fichas';
import { evCambio, evIpc, indiceIpc, mesDe, nombreMes, type SerieIpc, tipoCambio } from './publicos';
import { type ContextoResuelto, definir, ErrorHerramienta, type Evidencia } from './tipos';

/**
 * Lo que dice la cartera con datos de fuera y en el tiempo (decisión 67):
 * - `rentabilidad_real`: después de la inflación del INE, y en euros lo que la inflación se ha comido de lo aportado.
 * - `exposicion_divisas`: en qué monedas está el dinero, con los tipos del BCE, y cuánto mueve un 10 % de una divisa.
 * - `calendario_rentas`: qué dinero le llega y cuándo (intereses de depósitos, vencimientos, dividendos y cupones cobrados) y qué productos acumulan.
 * - `costes_en_el_tiempo`: lo que se llevan los costes de sus productos en varios años, en euros.
 * Informan: el código calcula y cada cifra lleva su fuente. Ninguna es una previsión.
 */

const TODOS = ['asesorada', 'no_asesorada', 'discrecional'] as const;
/** Lo que no es una moneda de fuera: el euro, la mezcla de países de un índice (parte en euros) y lo que no se sabe. */
const SIN_DIVISA = new Set(['EUR', 'Varias', 'Sin dato']);
const hoyDe = (ctx: ContextoResuelto) => ctx.hoy ?? new Date().toISOString().slice(0, 10);
const NORMA_RETENCION = 'RIRPF art. 90 y LIRPF art. 101 (retención del 19 % sobre intereses)';

async function serieIpc(ctx: ContextoResuelto): Promise<SerieIpc> {
  const s = await ctx.datos.ipc?.();
  if (!s || !Object.keys(s.meses).length) throw new ErrorHerramienta('no_encontrada', 'No tengo el IPC del INE en esta instalación: se carga con `pnpm publicos`.');
  return s;
}

/** AAAA-MM-DD un año antes. */
const anioAntes = (f: string) => `${Number(f.slice(0, 4)) - 1}${f.slice(4)}`;

export const rentabilidadReal = definir({
  nombre: 'rentabilidad_real',
  descripcion:
    'La rentabilidad después de la inflación: la de su dinero (TIR) y la de sus productos (TWR) del periodo, menos lo que subieron los precios según el IPC del INE en esos mismos meses. ' +
    'En euros: cuánto tendría que haber ganado lo aportado solo para comprar lo mismo que el día que lo aportó, y lo que de verdad ha ganado en poder de compra. Y lo que pierde la liquidez sin invertir con la inflación del último año. ' +
    'Sin cartera, todas. Si una cartera solo tiene el informe del banco, compara la rentabilidad del año que publica el banco con el IPC del año. Informa: no es una previsión.',
  entrada: z.object({ cartera: z.string().optional().describe('Id de la cartera. Sin ella, todas.') }),
  servicios: [...TODOS],
  porCartera: 'opcional',
  async ejecutar(_e, ctx) {
    const s = await serieIpc(ctx);
    const ipc = (f: string) => indiceIpc(s, f);
    const r = new Registro('real');
    const carteras: Record<string, unknown>[] = [];
    const avisos = new Set<string>();
    const ultimo = Object.keys(s.meses).sort().at(-1)!;
    for (const k of ctx.cartera ? [ctx.cartera] : ctx.ficha.carteras) {
      const p = `${k.id}.`;
      if (!(await ctx.datos.movimientos(k.id))) {
        const u = (await ctx.datos.valoraciones(k.id)).at(-1);
        if (!u?.rentAnioPct) {
          carteras.push({ id: k.id, nombre: k.nombre, sinDato: 'El informe del banco no da la rentabilidad del año de esta cartera.' });
          continue;
        }
        const inicio = `${Number(u.fecha.slice(0, 4)) - 1}-12-31`;
        const inf = inflacionEntre(inicio, u.fecha, ipc);
        if (!inf) continue;
        const nominal = D(u.rentAnioPct).div(100);
        const evI = evIpc(s, [inf.mesDesde, inf.mesHasta]);
        carteras.push({
          id: k.id, nombre: k.nombre, fuente: 'informe del banco', desde: inicio, hasta: u.fecha, ipcDe: { desde: nombreMes(inf.mesDesde), hasta: nombreMes(inf.mesHasta) },
          nominal: r.pctDirecto(`${p}nominal`, `Rentabilidad del año de la ${k.nombre} según el banco`, u.rentAnioPct, [pdf(u.fichero, u.pagina)]),
          inflacion: r.pct(`${p}inflacion`, `Subida de los precios (IPC) de ${nombreMes(inf.mesDesde)} a ${nombreMes(inf.mesHasta)}`, inf.inflacion, [evI], 'IPC del último mes ÷ IPC de diciembre del año anterior − 1'),
          real: r.pct(`${p}real`, `Rentabilidad real del año de la ${k.nombre}`, deflactar(nominal, inf.inflacion), [pdf(u.fichero, u.pagina), evI], '(1 + rentabilidad) ÷ (1 + inflación) − 1'),
        });
        continue;
      }
      const c = await cargarCartera({ ...ctx, cartera: k });
      avisos.add(c.avisoPrecios);
      const flujos = flujosCliente(c.movs, c.st, c.val.total);
      const desde = flujos[0]!.fecha;
      const hasta = c.st.fechaUltimoMovimiento;
      const inf = inflacionEntre(desde, hasta, ipc);
      if (!inf) {
        carteras.push({ id: k.id, nombre: k.nombre, sinDato: `El IPC del INE que tengo empieza después de la primera aportación (${fechaEs(desde)}).` });
        continue;
      }
      if (inf.mesHasta < mesDe(hasta)) avisos.add(`El INE aún no ha publicado el IPC de ${nombreMes(mesDe(hasta))}: uso el de ${nombreMes(inf.mesHasta)}, el último.`);
      const evI = evIpc(s, [inf.mesDesde, inf.mesHasta]);
      const ev = [c.todas, evI];
      const datos: Record<string, unknown> = {
        id: k.id, nombre: k.nombre, desde, hasta, ipcDe: { desde: nombreMes(inf.mesDesde), hasta: nombreMes(inf.mesHasta) },
        inflacion: r.pct(`${p}inflacion`, `Subida de los precios (IPC) de ${nombreMes(inf.mesDesde)} a ${nombreMes(inf.mesHasta)}`, inf.inflacion, [evI], 'IPC del mes final ÷ IPC del mes de la primera aportación − 1'),
      };
      const tir = tirAnual(flujos);
      if (tir) {
        const n = tasaDelPeriodo(tir, desde, hasta);
        datos.suDinero = {
          nominal: r.pct(`${p}dinero.nominal`, 'Rentabilidad de su dinero en el periodo (TIR, sin anualizar)', n, [c.todas]),
          real: r.pct(`${p}dinero.real`, 'Rentabilidad real de su dinero en el periodo, después de la inflación', deflactar(n, inf.inflacion), ev, '(1 + TIR del periodo) ÷ (1 + inflación) − 1'),
        };
      }
      const t = rentabilidadTiempo(c.movs, c.productos);
      if (t) {
        datos.susProductos = {
          nominal: r.pct(`${p}productos.nominal`, 'Rentabilidad de sus productos en el periodo (TWR)', t.twr, [c.todas]),
          real: r.pct(`${p}productos.real`, 'Rentabilidad real de sus productos en el periodo, después de la inflación', deflactar(t.twr, inf.inflacion), ev, '(1 + TWR del periodo) ÷ (1 + inflación) − 1'),
        };
      }
      const aportes = flujos.slice(0, -1).map((f) => ({ fecha: f.fecha, importe: f.importe.neg() }));
      const coste = costeInflacion(aportes, hasta, ipc);
      if (coste) {
        const evC = [c.aportaciones, evIpc(s, coste.meses)];
        datos.enEuros = {
          ganancia: r.eur(`${p}ganancia`, 'Resultado (valor − aportado neto)', c.val.ganancia, [c.todas]),
          seComioLaInflacion: r.eur(`${p}inflacion_euros`, 'Lo que tendría que haber ganado lo aportado solo para comprar lo mismo', coste.euros, evC, 'cada aportación × (IPC final ÷ IPC del mes en que se aportó − 1), y al revés con las retiradas'),
          gananciaReal: r.eur(`${p}ganancia_real`, 'Lo ganado en poder de compra: el resultado menos lo que se comió la inflación', c.val.ganancia.sub(coste.euros), [c.todas, ...evC]),
          aportadoEnEurosDeHoy: r.eur(`${p}aportado_hoy`, `Lo aportado neto, en euros de ${nombreMes(inf.mesHasta)}`, coste.aportadoEnEurosDeHoy, evC, 'cada aportación pasada a precios del mes final con el IPC'),
        };
        if (coste.sinIndice.length) avisos.add('Alguna aportación es anterior al primer mes del IPC que tengo: no cuenta en lo que se comió la inflación.');
      }
      const efectivo = c.val.efectivo;
      const anual = inflacionEntre(anioAntes(hasta), hasta, ipc);
      if (efectivo.gt(0) && anual) {
        const evA = evIpc(s, [anual.mesDesde, anual.mesHasta]);
        datos.liquidez = {
          ipcDe: { desde: nombreMes(anual.mesDesde), hasta: nombreMes(anual.mesHasta) },
          efectivo: r.eur(`${p}efectivo`, 'Liquidez sin invertir', efectivo, [c.todas]),
          inflacionAnual: r.pct(`${p}inflacion_anual`, `Subida de los precios en un año (de ${nombreMes(anual.mesDesde)} a ${nombreMes(anual.mesHasta)})`, anual.inflacion, [evA]),
          poderPerdido: r.eur(`${p}liquidez_perdida`, 'Cambio en el poder de compra de la liquidez con la subida de precios de ese año (negativo: lo que pierde)', efectivo.div(D(1).add(anual.inflacion)).sub(efectivo), [c.todas, evA], 'liquidez ÷ (1 + inflación del año) − liquidez'),
        };
      }
      carteras.push(datos);
    }
    return {
      datos: { ipc: { fuente: 'INE', serie: s.serie, ultimoMes: ultimo, url: s.url }, carteras },
      cifras: r.cifras,
      avisos: [...avisos, 'La inflación es la media de lo que sube la cesta de la compra de todos (IPC): la de cada persona puede ser otra. Es lo que pasó, no una previsión.'],
    };
  },
});

export const exposicionDivisas = definir({
  nombre: 'exposicion_divisas',
  descripcion:
    'En qué monedas está invertido el dinero del cliente: euros, dólares, libras, yenes…, en euros y en % de la cartera, y cuánto está fuera del euro. Mira dentro de cada fondo (por su índice o por la ficha que se haya subido) y, si hay informe del banco, usa su reparto por divisa. ' +
    'Con los tipos de cambio de referencia del BCE: a cuánto está cada divisa, cuánto se ha movido frente al euro en el último año y cuánto ganaría o perdería en euros su parte en esa moneda si se moviera un 10 % (o lo que se pida). Lo que no se sabe, se dice. Informa: no es una previsión.',
  entrada: z.object({
    cartera: z.string().optional().describe('Id de la cartera. Sin ella, todas.'),
    variacion: z.number().min(1).max(50).optional().describe('El movimiento de la divisa que se quiere ver, en %. 10 si no se indica.'),
  }),
  servicios: [...TODOS],
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const v = D(e.variacion ?? 10).div(100);
    const cat = await ctx.datos.divisasProductos?.();
    const tipos = await ctx.datos.tiposCambio?.();
    const subidos = (await ctx.datos.fondosSubidos?.de(ctx.subidoPor ?? ctx.cliente)) ?? [];
    const r = new Registro('divisas');
    const por = new Map<string, { euros: Decimal; ev: Evidencia[]; de: string[] }>();
    const sinDato: Record<string, unknown>[] = [];
    const avisos = new Set<string>();
    let total = CERO;
    let usadoInforme = false;
    let sinDatoEuros = CERO;
    const sumar = (div: string, euros: Decimal, ev: Evidencia[], de: string) => {
      const x = por.get(div) ?? { euros: CERO, ev: [], de: [] };
      x.euros = x.euros.add(euros);
      x.ev.push(...ev);
      if (!x.de.includes(de)) x.de.push(de);
      por.set(div, x);
    };
    for (const k of ctx.cartera ? [ctx.cartera] : ctx.ficha.carteras) {
      if (!(await ctx.datos.movimientos(k.id))) {
        if (usadoInforme) continue;
        const u = (await ctx.datos.valoraciones(k.id)).at(-1);
        const rep = u?.secciones?.distribuciones.find((d) => d.tipo === 'divisa' && d.cuadra);
        if (!u || !rep) {
          if (u) {
            total = total.add(D(u.valor));
            sinDatoEuros = sinDatoEuros.add(D(u.valor));
            sinDato.push({ nombre: k.nombre, valor: r.eur(`${k.id}.sin_dato`, `Valor de la ${k.nombre}`, u.valor, [pdf(u.fichero, u.pagina)]), porque: 'El informe del banco no trae el reparto por divisa.' });
          }
          continue;
        }
        usadoInforme = true;
        for (const f of rep.filas) {
          if (D(f.valor).isZero()) continue;
          const div = /desconocid/i.test(f.etiqueta) ? 'Sin dato' : codigoDivisa(f.etiqueta);
          sumar(div, D(f.valor), [pdf(u.fichero, rep.pagina)], 'el informe del banco');
        }
        total = total.add(D(rep.total));
        avisos.add('El reparto por divisa del informe del banco es de todas sus carteras juntas.');
        continue;
      }
      const c = await cargarCartera({ ...ctx, cartera: k });
      avisos.add(c.avisoPrecios);
      for (const p of c.val.posiciones) {
        total = total.add(p.valor);
        const evPos = c.evidenciaPosicion(p.isin);
        const subido = subidos.find((f) => f.doc.isin?.valor === p.isin && f.doc.detalle.listas.some((l) => l.id === 'divisas'));
        const lista = subido?.doc.detalle.listas.find((l) => l.id === 'divisas');
        if (subido && lista) {
          const suma = lista.filas.reduce((s, x) => s.add(D(x.peso)), CERO);
          if (suma.gt(0)) {
            for (const x of lista.filas) sumar(codigoDivisa(x.nombre), p.valor.mul(D(x.peso)).div(suma), [...evPos, pdf(subido.fichero, lista.pagina)], `la ficha de ${p.nombre} que subiste`);
            continue;
          }
        }
        // «EUR Hedged»: la gestora cubre la divisa, así que se mueve como el euro.
        if (/hedged|cubiert/i.test(p.nombre) && /\beur\b/i.test(p.nombre)) {
          sumar('EUR', p.valor, [...evPos, supuesto(`su nombre (${p.nombre}) dice que cubre la divisa frente al euro`)], 'su cobertura de divisa');
          continue;
        }
        const d = cat?.productos[p.isin];
        if (d) {
          const evD: Evidencia = { tipo: 'publico', organismo: d.organismo, texto: d.texto, url: d.url };
          for (const [div, peso] of Object.entries(d.pesos)) sumar(div, p.valor.mul(D(peso)).div(100), [...evPos, evD], d.base === 'pais' ? 'los países de su índice' : 'su índice');
          if (d.nota) avisos.add(d.nota);
          continue;
        }
        sinDatoEuros = sinDatoEuros.add(p.valor);
        sinDato.push({ nombre: p.nombre, isin: p.isin, valor: r.eur(`${k.id}.${p.isin}.valor`, `Valor de ${p.nombre}`, p.valor, evPos), porque: 'No sé en qué monedas invierte: si subes su ficha comercial (con el reparto por divisa), lo miro.' });
      }
      if (c.val.efectivo.gt(0)) {
        sumar('EUR', c.val.efectivo, [c.todas], 'la liquidez');
        total = total.add(c.val.efectivo);
      }
    }
    if (total.isZero()) throw new ErrorHerramienta('no_encontrada', 'No tengo datos de las posiciones para ver en qué monedas está la cartera.');
    const hoy = hoyDe(ctx);
    const filas = [...por.entries()].sort((a, b) => (a[0] === 'EUR' ? -1 : b[0] === 'EUR' ? 1 : b[1].euros.cmp(a[1].euros))).map(([div, x]) => {
      const id = div === 'Sin dato' ? 'sin_dato' : div.toLowerCase();
      const fila: Record<string, unknown> = {
        divisa: div, nombre: NOMBRE_DIVISA[div] ?? div, segun: x.de,
        euros: r.eur(`${id}.euros`, `Lo que tiene en ${NOMBRE_DIVISA[div] ?? div}`, x.euros, x.ev, 'valor de cada producto × el peso de esa moneda en él'),
        peso: r.pct(`${id}.peso`, `Parte de la cartera en ${NOMBRE_DIVISA[div] ?? div}`, x.euros.div(total), x.ev),
      };
      const ahora = tipos ? tipoCambio(tipos, div, hoy) : null;
      if (tipos && ahora) {
        const antes = tipoCambio(tipos, div, anioAntes(`${ahora.mes}-28`));
        fila.tipo = { unoEuro: r.nivel(`${id}.tipo`, `Unidades de ${NOMBRE_DIVISA[div]} por 1 euro a fin de ${nombreMes(ahora.mes)}`, ahora.valor, [evCambio(tipos, div, [ahora.mes])]), mes: ahora.mes };
        if (antes) {
          fila.unAnio = {
            desde: nombreMes(antes.mes), hasta: nombreMes(ahora.mes),
            frenteAlEuro: r.pct(`${id}.un_anio`, `Cuánto se ha movido el ${NOMBRE_DIVISA[div]} frente al euro de ${nombreMes(antes.mes)} a ${nombreMes(ahora.mes)}`, antes.valor.div(ahora.valor).sub(1), [evCambio(tipos, div, [antes.mes, ahora.mes])], 'tipo de entonces ÷ tipo de ahora − 1 (positivo: la divisa vale más en euros)'),
          };
        }
      }
      if (!SIN_DIVISA.has(div)) {
        fila.siSeMueve = {
          variacion: r.pctDirecto(`${id}.variacion`, 'Movimiento de la divisa que se mira', v.mul(100), [supuesto('es el movimiento que se pide mirar, no una previsión')]),
          euros: r.eur(`${id}.sensibilidad`, `Lo que ganaría o perdería en euros su parte en ${NOMBRE_DIVISA[div] ?? div} si esa moneda se moviera ese % frente al euro`, x.euros.mul(v), x.ev, 'lo que tiene en esa moneda × el movimiento'),
        };
      }
      return fila;
    });
    // Fuera del euro: el total menos lo que está en euros y lo que no se sabe (así cuadra con el informe del banco).
    const fuera = [...por.entries()].filter(([d]) => SIN_DIVISA.has(d)).reduce((s, [, x]) => s.sub(x.euros), total.sub(sinDatoEuros));
    const evFuera = [...por.entries()].flatMap(([, x]) => x.ev);
    return {
      datos: {
        total: r.eur('total', 'Valor de lo que se ha mirado', total, [...por.values()].flatMap((x) => x.ev)),
        fueraDelEuro: { euros: r.eur('fuera.euros', 'Lo que está fuera del euro', fuera, evFuera), peso: r.pct('fuera.peso', 'Parte de la cartera fuera del euro', fuera.div(total), evFuera) },
        porDivisa: filas,
        ...(sinDato.length ? { sinDato } : {}),
        ...(tipos ? { tiposDeCambio: { fuente: 'BCE', url: tipos.url, descargado: tipos.descargado, aFinDe: (() => { const m = tipoCambio(tipos, 'USD', hoy)?.mes; return m ? nombreMes(m) : null; })() } } : {}),
      },
      cifras: r.cifras,
      avisos: [...avisos, 'Un fondo comprado en euros que invierte en empresas de fuera también se mueve con sus monedas, salvo que la gestora cubra la divisa. El movimiento que se mira es una cuenta, no una previsión.'],
    };
  },
});

/** Las fechas de liquidación de un depósito: el mismo día de cada mes desde el inicio hasta el vencimiento. */
function liquidaciones(inicio: string, vencimiento: string, cadaMeses: number): string[] {
  const dia = Number(inicio.slice(8, 10));
  const fechas: string[] = [];
  let [a, m] = [Number(inicio.slice(0, 4)), Number(inicio.slice(5, 7))];
  for (let i = 0; i < 400; i++) {
    m += cadaMeses;
    while (m > 12) { m -= 12; a += 1; }
    const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
    const f = `${a}-${String(m).padStart(2, '0')}-${String(Math.min(dia, ultimo)).padStart(2, '0')}`;
    if (f >= vencimiento) break;
    fechas.push(f);
  }
  return [...fechas, vencimiento];
}

/** Lo que se sabe de un producto del informe del banco por su grupo. */
function porGrupo(grupo: string, nombre: string) {
  if (/renta variable|acciones/i.test(grupo)) return { reparte: 'puede_repartir', porque: 'es una acción: la empresa decide si paga dividendo y cuándo; el informe no trae las fechas' };
  if (/cuentas? a la vista|liquidez/i.test(grupo)) return { reparte: 'sin_dato', porque: 'es una cuenta: el informe no dice si paga intereses' };
  if (/previsi[oó]n|seguros?/i.test(grupo)) return { reparte: 'segun_contrato', porque: 'es un producto de previsión o un seguro: se cobra al rescatarlo o como renta, según su contrato; el informe no trae el calendario' };
  return reparte(nombre, undefined, '');
}

const MESES_LIQUIDACION: Record<string, number> = { mensual: 1, trimestral: 3, semestral: 6, anual: 12 };

/** Si un producto reparte: por la ficha subida, por su tipo o por su nombre («Acc» = acumula); si no, sin dato. */
function reparte(nombre: string, tipo: string | undefined, clase: string, subido?: { valor: string; pagina: number; fichero: string }) {
  if (subido) return { reparte: /distrib|reparte|income|dist/i.test(subido.valor) ? 'reparte' : 'acumula', porque: `lo dice la ficha que subiste (p. ${subido.pagina})`, ev: [pdf(subido.fichero, subido.pagina)] };
  if (clase === 'oro' || tipo === 'etc') return { reparte: 'no_paga', porque: 'el oro no paga intereses ni dividendos: solo cambia su precio' };
  if (/\bacc\b|acumul|accumulat|\bcap\b/i.test(nombre)) return { reparte: 'acumula', porque: 'su nombre lleva «Acc» (acumulación): lo que cobra se reinvierte dentro' };
  if (/\bdist\b|\binc\b|distrib|reparto/i.test(nombre)) return { reparte: 'reparte', porque: 'su nombre dice que reparte (Dist o Inc)' };
  return { reparte: 'sin_dato', porque: 'ni su nombre ni sus datos dicen si reparte: lo diría su ficha' };
}

export const calendarioRentas = definir({
  nombre: 'calendario_rentas',
  descripcion:
    'Qué dinero le llega al cliente y cuándo, sin vender nada: los intereses de sus depósitos fecha a fecha (bruto, retención del 19 % y neto) y lo que se le devuelve al vencer; los dividendos, cupones e intereses que ya ha cobrado, por año y producto, con su fila del extracto; lo cobrado este año según el informe del banco; ' +
    'y, de cada producto, si reparte o acumula (lo que gana se queda dentro). Las fechas futuras solo salen de contratos con calendario (depósitos): de las acciones no se inventan dividendos. Informa: no es una previsión.',
  entrada: z.object({ cartera: z.string().optional().describe('Id de la cartera. Sin ella, todas.') }),
  servicios: [...TODOS],
  porCartera: 'opcional',
  async ejecutar(_e, ctx) {
    const hoy = hoyDe(ctx);
    const r = new Registro('rentas');
    const proximos: Record<string, unknown>[] = [];
    const cobrado: Record<string, unknown>[] = [];
    const productos: Record<string, unknown>[] = [];
    const avisos = new Set<string>();
    const subidos = (await ctx.datos.fondosSubidos?.de(ctx.subidoPor ?? ctx.cliente)) ?? [];
    let informeVisto = false;
    for (const k of ctx.cartera ? [ctx.cartera] : ctx.ficha.carteras) {
      if (!(await ctx.datos.movimientos(k.id))) {
        const u = (await ctx.datos.valoraciones(k.id)).at(-1);
        if (!u) continue;
        for (const p of u.posiciones ?? []) {
          if (/dep[oó]sito/i.test(p.grupo ?? '')) continue;
          productos.push({ cartera: k.nombre, nombre: p.producto, ...porGrupo(p.grupo ?? '', p.producto) });
        }
        const s = u.secciones;
        if (!s || informeVisto) continue;
        informeVisto = true;
        for (const d of s.depositos) {
          const cada = MESES_LIQUIDACION[d.liquidacion.toLowerCase()] ?? 12;
          const ev = [pdf(u.fichero, d.pagina)];
          let anterior = d.inicio;
          let n = 0;
          for (const f of liquidaciones(d.inicio, d.vencimiento, cada)) {
            const dias = diasEntre(anterior, f);
            const desde = anterior;
            anterior = f;
            if (f <= hoy) continue;
            n += 1;
            if (n > 12) continue;
            const bruto = D(d.importe).mul(D(d.interesPct).div(100)).mul(dias).div(365);
            const id = `${k.id}.deposito.${f}`;
            proximos.push({
              fecha: f, que: 'intereses', producto: d.producto, dias, desde,
              bruto: r.eur(`${id}.bruto`, `Intereses de ${d.producto} del ${fechaEs(desde)} al ${fechaEs(f)}`, bruto, ev, `importe × ${d.interesPct} % × ${dias} días ÷ 365`),
              retencion: r.eur(`${id}.retencion`, 'Retención a cuenta del IRPF (19 %)', bruto.mul(TIPO_RETENCION), [...ev, norma(NORMA_RETENCION)], 'intereses × 19 %'),
              neto: r.eur(`${id}.neto`, `Lo que llega a la cuenta el ${fechaEs(f)}`, bruto.mul(D(1).sub(TIPO_RETENCION)), [...ev, norma(NORMA_RETENCION)], 'intereses − retención'),
            });
          }
          if (d.vencimiento > hoy) {
            proximos.push({ fecha: d.vencimiento, que: 'vencimiento', producto: d.producto, devuelve: r.eur(`${k.id}.deposito.vence`, `Lo que devuelve ${d.producto} al vencer`, d.importe, ev) });
          }
          if (n > 12) avisos.add(`De ${d.producto} enseño las 12 próximas liquidaciones: después siguen igual hasta el vencimiento.`);
          avisos.add('Los intereses de cada liquidación se calculan con los días reales y el tipo del depósito (base 365), como el banco: los céntimos pueden variar.');
        }
        if (s.flujos) {
          const ev = [pdf(u.fichero, s.flujos.pagina)];
          cobrado.push({
            fuente: 'informe del banco', desde: s.flujos.desde, hasta: s.flujos.hasta,
            rendimientos: r.eur('informe.rendimientos', `Rendimientos cobrados del ${fechaEs(s.flujos.desde)} al ${fechaEs(s.flujos.hasta)} (intereses, dividendos y cupones)`, s.flujos.rendimientos, ev),
            retenciones: r.eur('informe.retenciones', 'Retenciones de ese periodo', s.flujos.retenciones, ev),
          });
        }
        continue;
      }
      const c = await cargarCartera({ ...ctx, cartera: k });
      const porAnio = new Map<string, { bruto: Decimal; retencion: Decimal; filas: number[] }>();
      for (const x of c.st.rendimientos) {
        const clave = `${x.fecha.slice(0, 4)}|${x.tipo}|${x.isin ?? ''}`;
        const a = porAnio.get(clave) ?? { bruto: CERO, retencion: CERO, filas: [] };
        a.bruto = a.bruto.add(x.bruto);
        a.retencion = a.retencion.add(x.retencion);
        a.filas.push(x.fila);
        porAnio.set(clave, a);
      }
      for (const [clave, a] of porAnio) {
        const [anio, tipo, isin] = clave.split('|');
        const nombre = (isin && c.productos[isin]?.nombre) || 'la cuenta';
        const ev = [excel(c.fichero, a.filas)];
        const id = `${k.id}.${anio}.${tipo!.toLowerCase()}.${isin || 'cuenta'}`;
        cobrado.push({
          cartera: k.nombre, anio, que: tipo, producto: nombre, veces: a.filas.length,
          bruto: r.eur(`${id}.bruto`, `${tipo} de ${nombre} cobrados en ${anio}`, a.bruto, ev),
          retencion: r.eur(`${id}.retencion`, `Retención de esos ${tipo!.toLowerCase()}s`, a.retencion, ev),
        });
      }
      for (const p of c.val.posiciones) {
        const sub = subidos.find((f) => f.doc.isin?.valor === p.isin);
        const dato = sub?.doc.detalle.datos.find((x) => x.id === 'rendimientos');
        const rp = reparte(p.nombre, c.productos[p.isin]?.tipo, p.clase, dato && sub ? { valor: dato.valor, pagina: dato.pagina, fichero: sub.fichero } : undefined);
        productos.push({ cartera: k.nombre, nombre: p.nombre, isin: p.isin, reparte: rp.reparte, porque: rp.porque });
      }
      if (c.val.efectivo.gt(0)) productos.push({ cartera: k.nombre, nombre: 'Liquidez', reparte: 'sin_dato', porque: 'el extracto no dice si la cuenta paga intereses' });
    }
    proximos.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
    const acumulan = productos.filter((p) => p.reparte === 'acumula').length;
    return {
      datos: {
        hoy, proximos, cobrado, productos,
        resumen: {
          productos: r.nivel('productos', 'Productos mirados', productos.length, [supuesto('recuento de los productos de la cartera')]),
          acumulan: r.nivel('acumulan', 'Productos que acumulan (no reparten)', acumulan, [supuesto('recuento de los productos de la cartera')]),
        },
        ...(proximos.length ? {} : { sinFechas: 'No hay cobros con fecha por delante: tus productos no tienen un calendario de pagos (no son depósitos ni bonos con cupón).' }),
      },
      cifras: r.cifras,
      avisos: [...avisos, 'Un fondo que acumula no te paga nada: lo que gana se queda dentro y crece con el valor de la participación. Lo que ya cobraste sale del extracto o del informe; lo que viene, solo de contratos con fecha.'],
    };
  },
});

export const costesEnElTiempo = definir({
  nombre: 'costes_en_el_tiempo',
  descripcion:
    'Lo que se llevan los costes de sus productos (los del KID: corrientes y de operación) en varios años, en euros: producto a producto y en total, si cada producto valiera siempre lo de hoy. ' +
    'Sirve para ver que un 1 % al año no es poco a 10 o 20 años. No incluye lo que cobra el banco por su servicio. Informa: no es una previsión ni compara con otros productos.',
  entrada: z.object({
    anios: z.number().int().min(1).max(40).optional().describe('Cuántos años mirar. 10 si no se indica.'),
    cartera: z.string().optional().describe('Id de la cartera. Sin ella, todas.'),
  }),
  servicios: [...TODOS],
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const n = e.anios ?? 10;
    const c = await catalogoFichas(ctx);
    const r = new Registro('costes_tiempo');
    const filas: Record<string, unknown>[] = [];
    const sinFicha: string[] = [];
    let total = CERO;
    let unAnio = CERO;
    let base = CERO;
    const evTotal: Evidencia[] = [];
    const avisos = new Set<string>();
    for (const k of ctx.cartera ? [ctx.cartera] : ctx.ficha.carteras) {
      if (!(await ctx.datos.movimientos(k.id))) {
        avisos.add('El informe del banco no trae el ISIN de cada producto, así que no puedo cruzarlo con sus fichas (KID).');
        continue;
      }
      const cc = await cargarCartera({ ...ctx, cartera: k });
      avisos.add(cc.avisoPrecios);
      for (const p of [...cc.val.posiciones].sort((a, b) => b.valor.cmp(a.valor))) {
        const f = c.fichas.find((x) => x.isin === p.isin);
        if (!f) {
          sinFicha.push(p.nombre);
          continue;
        }
        const pct = costeAnual(f);
        const tasa = pct.div(100);
        const enN = p.valor.mul(D(1).sub(D(1).sub(tasa).pow(n)));
        const ev = [...cc.evidenciaPosicion(p.isin), excel(c.fichero, [f.fila])];
        evTotal.push(...ev);
        total = total.add(enN);
        unAnio = unAnio.add(p.valor.mul(tasa));
        base = base.add(p.valor);
        filas.push({
          nombre: p.nombre, isin: p.isin,
          valor: r.eur(`${p.isin}.valor`, `Valor de ${p.nombre}`, p.valor, cc.evidenciaPosicion(p.isin)),
          anualPct: r.pctDec(`${p.isin}.pct`, `Costes de cada año de ${p.nombre} (KID)`, pct, 2, [excel(c.fichero, [f.fila])], 'costes corrientes + de operación del KID'),
          enUnAnio: r.eur(`${p.isin}.un_anio`, `Lo que cuesta ${p.nombre} en un año`, p.valor.mul(tasa), ev, `valor × ${pct.toFixed(2)} %`),
          enNAnios: r.eur(`${p.isin}.en_n`, `Lo que se llevan los costes de ${p.nombre} en ${n} años`, enN, ev, `valor × (1 − (1 − ${pct.toFixed(2)} %)^${n}): cada año se cobra sobre lo que queda`),
        });
      }
    }
    if (!filas.length) throw new ErrorHerramienta('no_encontrada', sinFicha.length ? `No tengo la ficha (KID) de ${sinFicha.join(', ')}: sin sus costes no puedo hacer la cuenta.` : [...avisos].join(' ') || 'No hay productos con ficha para hacer la cuenta.');
    return {
      datos: {
        anios: n, productos: filas,
        total: {
          enUnAnio: r.eur('total.un_anio', 'Lo que cuestan sus productos en un año', unAnio, evTotal),
          enNAnios: r.eur('total.en_n', `Lo que se llevan los costes de sus productos en ${n} años`, total, evTotal, 'suma producto a producto'),
          sobreLoDeHoy: r.pct('total.sobre_hoy', `Lo que se llevan en ${n} años sobre lo que valen hoy`, total.div(base), evTotal),
        },
        ...(sinFicha.length ? { sinFicha } : {}),
      },
      cifras: r.cifras,
      avisos: [...avisos, `Es una cuenta con el valor de hoy fijo: si los productos suben, los costes en euros también suben, y al revés. No incluye lo que cobra el banco por su servicio ni los impuestos.`],
    };
  },
});
