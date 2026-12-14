import Decimal from 'decimal.js';
import { z } from 'zod';
import { type Cajon, cajonEnMemoria, cortar } from '../almacen';
import type { PropuestaLeida } from '../ingesta/propuesta';
import { CERO, D, perdidaQueAplaza, type Producto, ventanasRecompra } from '../motor';
import { cargarCartera, fechaEs } from './cartera';
import { excel, norma, pdf, Registro, supuesto } from './cifras';
import { buscarFicha, costeAnual, type FichaProducto, RIESGO } from './fichas';
import type { FondoSubido } from './fondos';
import { type GuardarOriginal, Subidos } from './subidos';
import { evaluarIdoneidad } from './idoneidad';
import { type OperacionInterna, simular } from './simulacion';
import { type Cifra, type ContextoResuelto, definir, ErrorHerramienta, type Evidencia } from './tipos';

/**
 * «Antes de firmar» (decisión 72). El cliente trae lo que le propone su banco (el PDF de la propuesta, o lo dice él) y Hedge
 * le cuenta, con sus números y sin opinar, cuatro cosas: cuánto le cuesta en euros, qué impuestos dispara, cómo cambia su
 * cartera y qué se pisa con lo que ya tiene. Todo sale del mismo motor que la simulación; los costes, del KID que pasa el
 * banco o de la ficha que ha subido el cliente. Hedge no dice «firma» ni «no firmes»: deja las preguntas que puede hacer.
 */

// ——— Las propuestas subidas ———

export interface PropuestaSubida {
  /** Los 12 primeros caracteres de la huella de sus bytes. */
  id: string;
  dueno: string;
  /** Como lo citan las evidencias («subido-<id>.pdf»). */
  fichero: string;
  /** El nombre con el que lo subió. */
  original: string;
  /** AAAA-MM-DDTHH:MM:SS. */
  subido: string;
  propuesta: PropuestaLeida;
}

export interface PropuestasSubidas {
  guardar(dueno: string, original: string, propuesta: PropuestaLeida, bytes: Uint8Array): Promise<PropuestaSubida>;
  de(dueno: string): Promise<PropuestaSubida[]>;
  /** Una suya por id o por el nombre del fichero; sin nada, la última. */
  una(dueno: string, q?: string): Promise<PropuestaSubida | null>;
}

/** Como mucho 10 por persona: lo más antiguo se olvida. */
export const MAX_PROPUESTAS_SUBIDAS = 10;

/** Propuestas subidas, sobre un cajón (por defecto, en memoria). El original se guarda aparte, para el recibo y el visor. */
export class PropuestasSubidasLocal implements PropuestasSubidas {
  private readonly subidas: Subidos<PropuestaSubida>;
  constructor(private readonly guardarOriginal: GuardarOriginal = () => {}, cajon: Cajon<PropuestaSubida> = cajonEnMemoria()) {
    this.subidas = new Subidos(cajon, MAX_PROPUESTAS_SUBIDAS);
  }

  async guardar(dueno: string, original: string, propuesta: PropuestaLeida, bytes: Uint8Array): Promise<PropuestaSubida> {
    const id = propuesta.huella.slice(0, 12);
    const fichero = `subido-${id}.pdf`;
    await this.guardarOriginal(fichero, bytes);
    return this.subidas.poner({ id, dueno, fichero, original: cortar(original, 120), subido: new Date().toISOString().slice(0, 19), propuesta: { ...propuesta, fichero } });
  }

  de(dueno: string): Promise<PropuestaSubida[]> {
    return this.subidas.de(dueno);
  }

  async una(dueno: string, q?: string): Promise<PropuestaSubida | null> {
    const suyas = await this.de(dueno);
    if (!q?.trim()) return suyas[0] ?? null;
    const t = q.trim().toLowerCase();
    return suyas.find((p) => p.id === t || p.fichero.toLowerCase() === t || p.original.toLowerCase() === t) ?? suyas.find((p) => p.original.toLowerCase().includes(t)) ?? null;
  }
}

// ——— Qué producto es cada uno, y sus costes ———

interface Conocido {
  isin: string;
  nombre: string;
  /** El producto para el motor (clase y si cotiza); `null` si ya está en el catálogo del banco. */
  extra: (Producto & { clasificacion_supuesta?: boolean }) | null;
  ficha: FichaProducto | null;
  subido: FondoSubido | null;
  avisos: string[];
}

const dueno = (ctx: ContextoResuelto) => ctx.subidoPor ?? ctx.cliente;
const CLASE_MOTOR: Record<string, Producto['clase']> = { renta_variable: 'renta_variable', renta_fija: 'renta_fija', mixto: 'renta_variable', monetario: 'renta_fija' };

async function conocer(ctx: ContextoResuelto, q: string): Promise<Conocido> {
  const productos = await ctx.datos.productos();
  const cat = await ctx.datos.fichasProducto?.();
  const t = q.trim();
  const subido = (await ctx.datos.fondosSubidos?.de(dueno(ctx)))?.find((f) => f.id === t || f.doc.isin?.valor === t.toUpperCase())
    ?? (/^[A-Z]{2}[A-Z0-9]{9}\d$/i.test(t) ? null : (await ctx.datos.fondosSubidos?.uno(dueno(ctx), t)) ?? null);
  const isin = subido?.doc.isin?.valor ?? (/^[A-Z]{2}[A-Z0-9]{9}\d$/i.test(t) ? t.toUpperCase() : null);
  const fichas = cat ? buscarFicha(cat.fichas, isin ?? t) : [];
  const ficha = fichas.length === 1 ? fichas[0]! : null;
  const id = isin ?? ficha?.isin ?? null;
  if (id && productos[id]) return { isin: id, nombre: productos[id]!.nombre, extra: null, ficha, subido: subido ?? null, avisos: [] };
  if (subido && id) {
    const d = subido.doc;
    const nombre = d.nombre?.valor ?? subido.original;
    const etf = /\bETF\b/i.test(nombre);
    const avisos: string[] = [];
    if (!d.clase) avisos.push(`La ficha de ${nombre} no dice si es de renta variable o fija: lo cuento como renta variable, que es el caso de más riesgo (supuesto).`);
    else if (d.clase.valor === 'mixto') avisos.push(`${nombre} es un fondo mixto: lo cuento entero como renta variable, que es su parte de más riesgo (supuesto).`);
    return {
      isin: id, nombre, ficha, subido, avisos,
      extra: { nombre, tipo: etf ? 'etf' : 'fondo', cotiza: etf, clase: CLASE_MOTOR[d.clase?.valor ?? 'renta_variable']!, ...(!d.clase || d.clase.valor === 'mixto' ? { clasificacion_supuesta: true } : {}) },
    };
  }
  if (fichas.length > 1) throw new ErrorHerramienta('entrada_invalida', `«${q}» encaja con varios productos: ${fichas.map((f) => `${f.nombre} (${f.isin})`).join('; ')}. Indica el ISIN.`);
  throw new ErrorHerramienta('no_encontrada', `No tengo la ficha de «${q}»: no está en el catálogo de tu banco ni la has subido. Sube su KID (el documento de datos fundamentales) con el clip del chat y lo calculo.`);
}

interface Costes {
  /** % al año: corrientes + operación. */
  anual: Decimal;
  entrada: Decimal;
  salida: Decimal;
  riesgo: number | null;
  plazo: number | null;
  ev: Evidencia[];
  de: string;
}

function costesDe(p: Conocido, cat: { fichero: string } | null | undefined): Costes | null {
  const d = p.subido?.doc;
  if (d?.costes.corrientes) {
    const pags = [d.costes.corrientes, d.costes.operacion, d.costes.entrada, d.costes.salida].flatMap((x) => (x ? [x.pagina] : []));
    return {
      anual: D(d.costes.corrientes.valor).add(D(d.costes.operacion?.valor ?? 0)), entrada: D(d.costes.entrada?.valor ?? 0), salida: D(d.costes.salida?.valor ?? 0),
      riesgo: d.riesgo?.valor ?? null, plazo: d.plazoAnios ? Number(d.plazoAnios.valor) : null,
      ev: [...new Set(pags)].map((n) => pdf(p.subido!.fichero, n)), de: `la ficha que has subido (${p.subido!.original})`,
    };
  }
  if (p.ficha && cat) {
    return {
      anual: costeAnual(p.ficha), entrada: D(p.ficha.entrada), salida: D(p.ficha.salida), riesgo: p.ficha.riesgo, plazo: p.ficha.plazoAnios,
      ev: [excel(cat.fichero, [p.ficha.fila])], de: 'el KID que nos pasa tu banco',
    };
  }
  return null;
}

// ——— La herramienta ———

const operacion = z.object({
  tipo: z.enum(['comprar', 'vender', 'traspasar']),
  producto: z.string().describe('ISIN del producto que se compra, o del que se vende o se traspasa. Si es un fondo cuya ficha ha subido, vale el id del documento.'),
  destino: z.string().optional().describe('Solo en un traspaso: ISIN (o id del documento subido) del fondo de destino.'),
  importe: z.number().positive().max(100_000_000).optional().describe('Euros. En una venta o un traspaso se puede dejar sin indicar y poner todo = true.'),
  todo: z.boolean().optional().describe('Vender o traspasar todo lo que tiene de ese producto.'),
  con_dinero_nuevo: z.boolean().optional().describe('Solo al comprar: el dinero viene de fuera de la cartera. Si no, sale de su liquidez.'),
});
type OpFirmar = z.infer<typeof operacion> & { pagina?: number };

const ORDEN = { vender: 0, traspasar: 1, comprar: 2 } as const;
const VERBO = { comprar: 'Comprar', vender: 'Vender', traspasar: 'Traspasar' } as const;

export const antesDeFirmar = definir({
  nombre: 'antes_de_firmar',
  descripcion:
    'Lo que cambia si firma lo que le propone su banco, antes de firmarlo: (1) cuánto le cuesta en euros (entrada, salida y cada año, frente a lo que le cuesta hoy ese dinero), ' +
    '(2) qué impuestos dispara (FIFO, retención, cuánto sube el IRPF del año), (3) cómo cambia su cartera (pesos por clase, riesgo del producto frente a lo que tiene y, en una asesorada, la distancia a su modelo y la idoneidad) ' +
    'y (4) qué se pisa con lo que ya tiene, además de si alguna compra aplazaría una pérdida por la regla de recompra. Trae las preguntas que puede hacerle al banco. ' +
    'Usa `documento` si ha subido el PDF de la propuesta; si la cuenta él, pásala en `operaciones`. Un fondo que no vende su banco necesita que suba su KID. No ejecuta nada ni dice si firmar o no.',
  entrada: z.object({
    documento: z.string().optional().describe('Id o nombre de la propuesta que ha subido (PDF). Sin él ni operaciones, la última.'),
    operaciones: z.array(operacion).min(1).max(12).optional().describe('Las operaciones que le proponen, si las dice él en vez de subir el documento.'),
    cartera: z.string().optional().describe('Id de la cartera'),
  }),
  // En una discrecional decide el gestor: no hay nada que firmar operación a operación.
  servicios: ['asesorada', 'no_asesorada'],
  porCartera: 'obligatoria',
  control: 'fiscalidad',
  soloConMovimientos: true,
  async ejecutar(e, ctx) {
    const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);
    const subida = e.operaciones ? null : (await ctx.datos.propuestasSubidas?.una(dueno(ctx), e.documento)) ?? null;
    if (!e.operaciones && !subida) {
      throw new ErrorHerramienta('no_encontrada', e.documento
        ? `No encuentro «${e.documento}» entre las propuestas subidas.`
        : 'Aún no ha subido ninguna propuesta. Puede subir el PDF que le ha dado su banco con el clip del chat, o decir qué le proponen (qué vender o comprar y cuánto).');
    }
    const pedidas: OpFirmar[] = e.operaciones ?? subida!.propuesta.operaciones.map((o) => ({
      tipo: o.tipo, producto: o.isin, ...(o.destino ? { destino: o.destino } : {}), ...(o.importe ? { importe: Number(o.importe) } : {}), ...(o.todo ? { todo: true } : {}), pagina: o.pagina,
    }));
    // Primero lo que da dinero y después lo que lo gasta: el resultado de la propuesta es el mismo y el efectivo llega.
    const ops = pedidas.map((o, i) => ({ o, i })).sort((a, b) => ORDEN[a.o.tipo] - ORDEN[b.o.tipo] || a.i - b.i).map((x) => x.o);

    const c = await cargarCartera(ctx);
    const cat = await ctx.datos.fichasProducto?.();
    const conocidos = new Map<string, Conocido>();
    const conoce = async (q: string) => {
      const p = await conocer(ctx, q);
      conocidos.set(p.isin, p);
      return p;
    };
    const extra: Record<string, Producto & { clasificacion_supuesta?: boolean }> = {};
    const internas: OperacionInterna[] = [];
    const resueltas: { o: OpFirmar; p: Conocido; destino: Conocido | null }[] = [];
    for (const o of ops) {
      const p = await conoce(o.producto);
      const destino = o.tipo === 'traspasar' ? await conoce(o.destino ?? '') : null;
      for (const x of [p, destino]) if (x?.extra) extra[x.isin] = x.extra;
      const cuanto = o.todo ? { todo: true } : o.importe ? { importe: o.importe } : null;
      if (o.tipo === 'comprar') {
        if (!o.importe) throw new ErrorHerramienta('entrada_invalida', `Falta el importe de la compra de ${p.nombre}.`);
        internas.push(o.con_dinero_nuevo ? { tipo: 'aportacion', importe: o.importe, isin: p.isin } : { tipo: 'compra', isin: p.isin, importe: o.importe });
      } else {
        if (!cuanto) throw new ErrorHerramienta('entrada_invalida', `Falta cuánto se ${o.tipo === 'vender' ? 'vende' : 'traspasa'} de ${p.nombre}: un importe o todo.`);
        internas.push(o.tipo === 'vender' ? { tipo: 'venta', isin: p.isin, ...cuanto } : { tipo: 'traspaso', isin: p.isin, destino: destino!.isin, ...cuanto });
      }
      resueltas.push({ o, p, destino });
    }

    const { destinos, ...sim } = await simular(ctx, internas, 'firmar', extra);
    const r = new Registro('firmar');
    const avisos = new Set<string>(sim.avisos);
    for (const p of conocidos.values()) for (const a of p.avisos) avisos.add(a);
    const detalle = sim.datos.operaciones as Record<string, string>[];
    const total = sim.datos.total as Record<string, unknown> & { impuestoAdicional: string; retenciones: string; distanciaModelo?: { antes: string; despues: string } };
    const evProp = (o: OpFirmar): Evidencia[] => (subida && o.pagina ? [pdf(subida.fichero, o.pagina)] : [supuesto('operación que indica el cliente')]);

    // 1. Lo que cuesta: lo que entra (entrada y cada año) frente a lo que ese dinero cuesta hoy donde está.
    const filasCoste: Record<string, unknown>[] = [];
    const preguntas: string[] = [];
    let anualNuevo = CERO;
    let anualHoy = CERO;
    let unaVez = CERO;
    const evCostes: Evidencia[] = [];
    const sinFicha: string[] = [];
    let plazoMax = 0;
    for (const [i, { o, p, destino }] of resueltas.entries()) {
      const d = detalle[i]!;
      const importe = D(o.tipo === 'vender' ? d.valorTransmision! : o.tipo === 'traspasar' ? d.importe! : d.invertido!);
      const id = `op${i + 1}`;
      const fila: Record<string, unknown> = { operacion: VERBO[o.tipo], producto: p.nombre, isin: p.isin, ...(destino ? { destino: destino.nombre, isinDestino: destino.isin } : {}), ...(o.pagina ? { pagina: o.pagina } : {}) };
      // Lo que sale (venta o traspaso): lo que costaba al año y, si lo hay, su coste de salida.
      if (o.tipo !== 'comprar') {
        const k = costesDe(p, cat);
        if (k) {
          const ev = [...k.ev, ...evProp(o)];
          evCostes.push(...ev);
          anualHoy = anualHoy.add(importe.mul(k.anual).div(100));
          fila.hoyCuestaAlAnio = r.eur(`${id}.anual_hoy`, `Lo que cuesta hoy al año lo que saldría de ${p.nombre}`, importe.mul(k.anual).div(100), ev, `importe × ${k.anual.toFixed(2)} % (costes corrientes + de operación)`);
          if (k.salida.gt(0)) {
            unaVez = unaVez.add(importe.mul(k.salida).div(100));
            fila.salida = r.eur(`${id}.salida`, `Coste de salida de ${p.nombre}, como máximo`, importe.mul(k.salida).div(100), ev, `importe × ${k.salida.toFixed(2)} %`);
          }
        } else sinFicha.push(p.nombre);
      }
      // Lo que entra (compra o destino del traspaso): entrada, cada año y en su plazo recomendado.
      const entra = o.tipo === 'comprar' ? p : destino;
      if (entra) {
        const k = costesDe(entra, cat);
        if (k) {
          const ev = [...k.ev, ...evProp(o)];
          evCostes.push(...ev);
          const anual = importe.mul(k.anual).div(100);
          anualNuevo = anualNuevo.add(anual);
          fila.segun = k.de;
          fila.anualPct = r.pctDec(`${id}.anual_pct`, `Costes de cada año de ${entra.nombre}`, k.anual, 2, k.ev, 'costes corrientes + de operación');
          fila.cuestaAlAnio = r.eur(`${id}.anual`, `Lo que costaría al año lo que entra en ${entra.nombre}`, anual, ev, `importe × ${k.anual.toFixed(2)} %`);
          if (k.entrada.gt(0)) {
            unaVez = unaVez.add(importe.mul(k.entrada).div(100));
            fila.entradaPct = r.pctDec(`${id}.entrada_pct`, `Coste de entrada de ${entra.nombre}, como máximo`, k.entrada, 2, k.ev);
            fila.entrada = r.eur(`${id}.entrada`, `Coste de entrada de ${entra.nombre}, como máximo`, importe.mul(k.entrada).div(100), ev, `importe × ${k.entrada.toFixed(2)} %`);
            if (k.entrada.gte('0.25')) preguntas.push(`${entra.nombre} tiene comisión de entrada: ¿se puede suscribir sin ella, o hay otra clase del fondo que no la cobre?`);
          }
          if (k.plazo) {
            plazoMax = Math.max(plazoMax, k.plazo);
            const tasa = k.anual.div(100);
            fila.plazoAnios = k.plazo;
            fila.enSuPlazo = r.eur(`${id}.en_plazo`, `Lo que se llevarían los costes de ${entra.nombre} en los ${k.plazo} años de su plazo recomendado`, importe.mul(D(1).sub(D(1).sub(tasa).pow(k.plazo))), ev, `importe × (1 − (1 − ${k.anual.toFixed(2)} %)^${k.plazo}), si valiera siempre lo mismo`);
          }
          if (k.riesgo) fila.riesgo = { nivel: k.riesgo, de: 7, texto: RIESGO[k.riesgo] };
        } else sinFicha.push(entra.nombre);
      }
      filasCoste.push(fila);
    }
    const costes: Record<string, unknown> = { porOperacion: filasCoste };
    if (evCostes.length) {
      costes.alAnioDespues = r.eur('costes.anual_despues', 'Lo que costaría al año el dinero que mueve la propuesta, después', anualNuevo, evCostes, 'suma de importe × costes de cada producto que entra');
      costes.alAnioHoy = r.eur('costes.anual_hoy', 'Lo que cuesta hoy al año ese mismo dinero', anualHoy, evCostes, 'suma de importe × costes de cada producto del que sale (la liquidez no tiene costes de producto)');
      costes.diferenciaAlAnio = r.eur('costes.diferencia', 'Lo que cambia el coste de cada año si firma', anualNuevo.sub(anualHoy), evCostes, 'después − hoy');
      if (unaVez.gt(0)) costes.unaVez = r.eur('costes.una_vez', 'Costes de entrada y de salida, una sola vez y como máximo', unaVez, evCostes, 'suma de los costes de entrada y de salida');
      if (anualNuevo.sub(anualHoy).gt('0.005')) preguntas.push('Lo que entra cuesta más cada año que lo que sale: ¿qué te da a cambio de esa diferencia?');
    }
    if (sinFicha.length) avisos.add(`No tengo la ficha con los costes de ${[...new Set(sinFicha)].join(', ')}: sus costes no están en la cuenta.`);
    avisos.add('Los costes son los de cada producto (KID). No incluyen lo que cobre el banco por su servicio de asesoramiento o de custodia.');
    if (plazoMax) preguntas.push(`El plazo recomendado es de ${plazoMax} años: ¿qué pasa si necesitas el dinero antes?`);

    // 2. Impuestos: los de la simulación.
    const impuestos = { subeElIrpf: total.impuestoAdicional, retenciones: total.retenciones, operaciones: detalle };
    if (D(total.impuestoAdicional).gt('0.005') && resueltas.some(({ o, p }) => o.tipo === 'vender' && (c.productos[p.isin]?.tipo ?? p.extra?.tipo) === 'fondo')) {
      preguntas.push('Hay un fondo que se vende y tributa: si el dinero va a otro fondo, ¿puede hacerse como traspaso, que no tributa ahora?');
    }

    // 3. Cómo cambia la cartera: pesos (de la simulación), riesgo de lo que entra frente a lo que tiene y, en asesorada, el modelo.
    const riesgosHoy = c.val.posiciones.flatMap((p) => { const f = cat?.fichas.find((x) => x.isin === p.isin); return f ? [f.riesgo] : []; });
    const riesgosNuevos = filasCoste.flatMap((f) => (f.riesgo ? [(f.riesgo as { nivel: number }).nivel] : []));
    const perfil: Record<string, unknown> = { perfil: ctx.ficha.perfil, pesos: total.pesos, mayorPosicion: total.mayorPosicion ?? null };
    if (riesgosHoy.length && riesgosNuevos.length) {
      perfil.riesgo = { deLoQueEntra: Math.max(...riesgosNuevos), deLoQueTienes: { min: Math.min(...riesgosHoy), max: Math.max(...riesgosHoy) }, de: 7 };
      if (Math.max(...riesgosNuevos) > Math.max(...riesgosHoy)) preguntas.push(`Lo que entra tiene más riesgo (${Math.max(...riesgosNuevos)} de 7) que todo lo que tienes hoy: ¿cómo encaja con tu perfil ${ctx.ficha.perfil}?`);
    }
    if (total.distanciaModelo) {
      perfil.distanciaModelo = total.distanciaModelo;
      if (D(total.distanciaModelo.despues).gte(D(total.distanciaModelo.antes).add(1))) preguntas.push('Con esto tu cartera queda más lejos de la cartera modelo de tu perfil: ¿por qué te lo proponen?');
    }
    if (ctx.cartera!.servicio === 'asesorada') perfil.idoneidad = await evaluarIdoneidad(ctx, sim.datos, destinos);

    // 4. Lo que se pisa: lo que ya tiene del mismo producto y, si la ficha subida trae posiciones, las acciones que ya tiene.
    const sePisa: Record<string, unknown>[] = [];
    const cifrasDeFuera: Cifra[] = [];
    const recompra: Record<string, unknown>[] = [];
    const ventanas = ventanasRecompra(c.st, c.productos, hoy).filter((v) => v.abierta);
    for (const [i, { o, p, destino }] of resueltas.entries()) {
      const entra = o.tipo === 'comprar' ? p : destino;
      if (!entra) continue;
      const d = detalle[i]!;
      const importe = D(o.tipo === 'traspasar' ? d.importe! : d.invertido!);
      const ya = c.val.posiciones.find((x) => x.isin === entra.isin);
      if (ya) {
        const ev = [...c.evidenciaPosicion(entra.isin), ...evProp(o)];
        sePisa.push({
          producto: entra.nombre, isin: entra.isin, que: 'ya lo tienes',
          tienes: r.eur(`pisa.${entra.isin}.tienes`, `Lo que ya tiene en ${entra.nombre}`, ya.valor, c.evidenciaPosicion(entra.isin), 'participaciones × último precio'),
          tendrias: r.eur(`pisa.${entra.isin}.tendrias`, `Lo que tendría en ${entra.nombre} si firma`, ya.valor.add(importe), ev, 'lo que tiene + lo que entra'),
        });
      }
      if (entra.subido && ctx.datos.fondosSubidos) {
        try {
          const { solapamientoFondos } = await import('./fondos');
          const s = await solapamientoFondos.ejecutar({ documentos: [entra.subido.id], con_mi_cartera: true }, ctx);
          const con = ((s.datos as { conTuCartera?: { fondo: string; coinciden?: Record<string, unknown>[] }[] }).conTuCartera ?? []).filter((x) => x.coinciden?.length);
          if (con.length) {
            sePisa.push({ producto: entra.nombre, isin: entra.isin, que: 'empresas que ya tienes directamente', coinciden: con[0]!.coinciden });
            cifrasDeFuera.push(...s.cifras);
          }
        } catch {
          // Sin posiciones publicadas en la ficha no hay nada que cruzar.
        }
      }
      // La regla de recompra: ¿esta compra aplazaría una pérdida que ya tiene? (Solo compras: en un traspaso no hay venta con pérdida realizada.)
      for (const v of ventanas.filter((x) => x.isin === entra.isin)) {
        const ref = c.st.ultimoPrecio.get(v.isin);
        const aplaza = ref ? perdidaQueAplaza(v, importe.div(ref.precio)).neg() : v.enJuego.neg();
        const ev = [excel(c.fichero, c.st.ventas.find((x) => x.fila === v.filaVenta)!.fuente.filas), norma(v.norma), ...evProp(o)];
        recompra.push({
          producto: entra.nombre, isin: entra.isin, vendidoEl: v.fechaVenta, hasta: v.hasta, libreDesde: v.libreDesde,
          aplazaria: r.eur(`recompra.${entra.isin}.aplazaria`, `Pérdida de ${entra.nombre} que esta compra dejaría sin contar este año`, aplaza, ev, 'pérdida por participación × participaciones que compraría (como mucho, las que quedan en juego)'),
        });
        preguntas.push(`Comprar ${entra.nombre} antes del ${fechaEs(v.libreDesde)} deja sin contar este año una pérdida que ya tienes: ¿puede esperar la compra a ese día?`);
      }
    }

    avisos.add('Es lo que cambia con los datos de hoy: no dice si conviene firmar. Eso depende también de para qué quieres el dinero y de lo que te explique tu banco.');
    if (subida) for (const a of subida.propuesta.avisos) avisos.add(a);
    return {
      datos: {
        propuesta: subida
          ? { id: subida.id, fichero: subida.original, fecha: subida.propuesta.fecha, paginas: subida.propuesta.paginas, sinEntender: subida.propuesta.sinEntender.map((x) => x.linea) }
          : { dichaPorElCliente: true },
        fechaDatos: sim.datos.fecha,
        operaciones: resueltas.map(({ o, p, destino }, i) => ({
          operacion: VERBO[o.tipo], producto: p.nombre, isin: p.isin, ...(destino ? { destino: destino.nombre } : {}),
          importe: (o.tipo === 'vender' ? detalle[i]!.valorTransmision : o.tipo === 'traspasar' ? detalle[i]!.importe : detalle[i]!.invertido) ?? null,
          ...(o.con_dinero_nuevo ? { conDineroNuevo: true } : {}),
          // Un ETF o una acción se compran por participaciones enteras: lo invertido puede quedar por debajo de lo propuesto.
          ...(o.tipo === 'comprar' && o.importe && detalle[i]!.invertido && !D(o.importe).eq(detalle[i]!.invertido!)
            ? { propuesto: r.eur(`op${i + 1}.propuesto`, `Importe propuesto para ${p.nombre}`, o.importe, evProp(o)) } : {}),
        })),
        costes, impuestos, cartera: perfil, sePisa, recompra,
        efectivoDespues: total.efectivoFinal,
        preguntasParaTuBanco: [...new Set(preguntas)],
      },
      cifras: [...sim.cifras, ...r.cifras, ...cifrasDeFuera],
      avisos: [...avisos],
    };
  },
});
