import Decimal from 'decimal.js';
import { z } from 'zod';
import { CERO, D, NORMA_TRASPASO } from '../motor';
import { cargarCartera } from './cartera';
import { norma, pdf, Registro, supuesto } from './cifras';
import { vistaDe } from './comite';
import { evaluarIdoneidad } from './idoneidad';
import { simular, type OperacionSimulada } from './simulacion';
import { type Clase, CLASES, type ContextoResuelto, definir, ErrorHerramienta, type Evidencia, type VistaComite } from './tipos';

/**
 * «Vuelve a acercarme a mi perfil»: el plan lo calcula el código, no el modelo.
 *
 * 1. Traspasos entre fondos, de las clases que sobran a las que faltan: no tributan (LIRPF art. 94.1.a).
 *    Sale primero lo que el comité infrapondera, y entra en lo que sobrepondera; dentro de eso, lo más grande.
 * 2. Ventas solo para la liquidez que pide el modelo, de lo que sobra: primero lo que está en pérdidas (no paga),
 *    después lo que el comité infrapondera y, a igualdad, lo que menos ganancia tiene por euro.
 * 3. Lo que no se puede cubrir con lo que tiene (una clase sin ningún producto) queda dicho, para que elija el gestor.
 * Después se simula entero con el motor (FIFO, recompra, IRPF) y, en una asesorada, se pasa la idoneidad.
 * No se mueven desvíos de menos de un punto, ni operaciones de menos de 100 €.
 */
const MINIMO_PP = 1;
const MINIMO_EUR = D(100);

const ORDEN_VISION: Record<string, number> = { infraponderar: 0, neutral: 1, sobreponderar: 2 };

interface Paso {
  op: OperacionSimulada;
  importe: Decimal;
  origen: string;
  destino?: string;
  porque: string;
  ev: Evidencia[];
}

/**
 * La visión del comité en palabras de cliente, sin «infraponderar» ni páginas: la página va en la evidencia del modelo.
 * `conActivo`: la primera vez dice «el comité del banco»; la segunda, solo «el comité».
 */
function enClaro(v: { vision: string; activo: string }, conActivo = true): string {
  const que = v.vision === 'sobreponderar' ? 'prefiere tener más de lo normal' : v.vision === 'infraponderar' ? 'prefiere tener menos de lo normal' : 'mantiene el peso normal';
  return `En «${v.activo}», el comité ${conActivo ? 'del banco ' : ''}${que}`;
}

export async function planAlModelo(ctx: ContextoResuelto, prefijo: string) {
  const c = await cargarCartera(ctx);
  const modelo = await ctx.datos.carteraModelo(ctx.ficha.perfil);
  if (!modelo) throw new ErrorHerramienta('no_encontrada', `No hay cartera modelo para el perfil ${ctx.ficha.perfil}.`);
  const comite = await ctx.datos.comite();
  const vistas: VistaComite[] = comite?.vistas ?? [];
  const evModelo = pdf(modelo.fichero, modelo.pagina);
  const total = c.val.total;
  const r = new Registro(prefijo);

  // Cuánto sobra (+) o falta (−) de cada clase frente al modelo, en euros.
  const sobra = Object.fromEntries(CLASES.map((cl) => [cl, c.val.porClase[cl]!.sub(D(modelo.pesos[cl]!).div(100)).mul(total)])) as Record<Clase, Decimal>;
  const cuenta = (cl: Clase) => sobra[cl].abs().div(total).mul(100).gte(MINIMO_PP);
  const vision = (nombre: string, clase: Clase | null) => vistaDe(vistas, nombre, clase);
  const pos = c.val.posiciones.map((p) => ({ ...p, tipo: c.productos[p.isin]?.tipo ?? null, libre: p.valor }));
  const pasos: Paso[] = [];

  // 1. Traspasos entre fondos.
  const destinos = (cl: Clase) => pos.filter((p) => p.clase === cl && p.tipo === 'fondo')
    .sort((a, b) => (ORDEN_VISION[vision(b.nombre, b.clase)?.vision ?? 'neutral']! - ORDEN_VISION[vision(a.nombre, a.clase)?.vision ?? 'neutral']!) || b.valor.cmp(a.valor));
  const origenes = () => pos.filter((p) => p.tipo === 'fondo' && sobra[p.clase as Clase]?.gt(0) && cuenta(p.clase as Clase) && p.libre.gt(0))
    .sort((a, b) => (ORDEN_VISION[vision(a.nombre, a.clase)?.vision ?? 'neutral']! - ORDEN_VISION[vision(b.nombre, b.clase)?.vision ?? 'neutral']!) || b.libre.cmp(a.libre));
  for (const cl of CLASES.filter((x) => x !== 'liquidez' && sobra[x].lt(0) && cuenta(x))) {
    const destino = destinos(cl)[0];
    if (!destino) continue;
    for (const o of origenes()) {
      const falta = sobra[cl].neg();
      if (falta.lt(MINIMO_EUR)) break;
      const sobraOrigen = sobra[o.clase as Clase];
      const importe = Decimal.min(falta, sobraOrigen, o.libre);
      // Si se lleva casi todo el fondo (deja menos de 100 €), mejor entero: participaciones exactas, sin restos.
      const todo = o.libre.sub(importe).lt(MINIMO_EUR) && o.libre.eq(o.valor);
      const imp = todo ? o.valor : importe.toDecimalPlaces(0, Decimal.ROUND_DOWN);
      if (imp.lt(MINIMO_EUR)) continue;
      const vo = vision(o.nombre, o.clase);
      const vd = vision(destino.nombre, destino.clase);
      pasos.push({
        op: todo ? { tipo: 'traspaso', isin: o.isin, destino: destino.isin, todo: true } : { tipo: 'traspaso', isin: o.isin, destino: destino.isin, importe: imp.toNumber() },
        importe: imp, origen: o.nombre, destino: destino.nombre,
        porque: `Traspaso entre fondos, sin tributar: sobra ${o.clase?.replace('_', ' ')} y falta ${cl.replace('_', ' ')}.${vo ? ` ${enClaro(vo)}.` : ''}${vd && vd !== vo ? ` ${enClaro(vd, false)}.` : ''}`,
        ev: [...c.evidenciaPosicion(o.isin), ...c.evidenciaPosicion(destino.isin), evModelo, norma(NORMA_TRASPASO)],
      });
      o.libre = o.libre.sub(imp);
      sobra[o.clase as Clase] = sobraOrigen.sub(imp);
      sobra[cl] = sobra[cl].add(imp);
    }
  }

  // 2. Ventas para la liquidez que falta.
  if (sobra.liquidez.lt(0) && cuenta('liquidez')) {
    const vendibles = pos.filter((p) => p.clase && p.clase !== 'liquidez' && sobra[p.clase].gt(MINIMO_EUR) && p.libre.gt(0))
      // Primero lo que está en pérdidas (no paga), después lo que el comité infrapondera, y dentro de eso lo que menos gana por euro.
      .sort((a, b) => Number(b.latente.lt(0)) - Number(a.latente.lt(0))
        || (ORDEN_VISION[vision(a.nombre, a.clase)?.vision ?? 'neutral']! - ORDEN_VISION[vision(b.nombre, b.clase)?.vision ?? 'neutral']!)
        || a.latente.div(a.valor).cmp(b.latente.div(b.valor)));
    for (const v of vendibles) {
      const falta = sobra.liquidez.neg();
      if (falta.lt(MINIMO_EUR)) break;
      const importe = Decimal.min(falta, sobra[v.clase!], v.libre);
      const todo = v.libre.sub(importe).lt(MINIMO_EUR) && v.libre.eq(v.valor);
      const imp = todo ? v.valor : Decimal.min(importe.toDecimalPlaces(0, Decimal.ROUND_UP), v.libre.toDecimalPlaces(0, Decimal.ROUND_DOWN));
      if (imp.lt(MINIMO_EUR)) continue;
      const vv = vision(v.nombre, v.clase);
      pasos.push({
        op: todo ? { tipo: 'venta', isin: v.isin, todo: true } : { tipo: 'venta', isin: v.isin, importe: imp.toNumber() },
        importe: imp, origen: v.nombre,
        porque: `Venta para la liquidez que pide el modelo, de lo que sobra (${v.clase!.replace('_', ' ')}). ${v.latente.lt(0) ? 'Está en pérdidas: no paga impuestos.' : 'Tiene ganancias: tributa la ganancia de la parte que se vende.'}${vv ? ` ${enClaro(vv)}.` : ''}`,
        ev: [...c.evidenciaPosicion(v.isin), evModelo],
      });
      v.libre = v.libre.sub(imp);
      sobra[v.clase!] = sobra[v.clase!].sub(imp);
      sobra.liquidez = sobra.liquidez.add(imp);
    }
  }

  // 3. Lo que queda sin cubrir: clases que faltan y no tienen ningún fondo donde traspasar.
  const sinCubrir = CLASES.filter((cl) => sobra[cl].lt(0) && cuenta(cl)).map((cl) => ({
    clase: cl,
    falta: r.eur(`sin_cubrir.${cl}`, `Lo que aún faltaría en ${cl.replace('_', ' ')} para el modelo`, sobra[cl].neg(), [c.todas, evModelo, supuesto('Después de las operaciones del plan, con los últimos precios del extracto.')], 'peso del modelo × valor − lo que tendría'),
    porque: cl === 'liquidez' ? 'No queda nada que vender sin quedarse corto en otra clase.' : `En la cartera no hay ningún fondo de ${cl.replace('_', ' ')} al que traspasar: el producto lo elige el gestor (comprar exige vender antes, y eso tributa).`,
  }));

  const operaciones = pasos.map((p, i) => ({
    ...p.op,
    origen: p.origen, ...(p.destino ? { destino_nombre: p.destino } : {}),
    importe_estimado: r.eur(`op${i + 1}.importe`, `${p.op.tipo === 'traspaso' ? 'Traspaso' : 'Venta'} de ${p.origen}`, p.importe, p.ev, 'lo que falta en la clase de destino, sin pasar de lo que sobra en la de origen ni de lo que hay en el producto'),
    porque: p.porque,
  }));
  if (!pasos.length) {
    return { datos: { perfil: ctx.ficha.perfil, operaciones: [], sinCubrir, nota: 'Con lo que tiene, no hay ningún traspaso ni venta de más de 100 € que la acerque al modelo.' }, cifras: r.cifras, avisos: [c.avisoPrecios] };
  }
  const { destinos: dest, ...sim } = await simular(ctx, pasos.map((p) => p.op), `${prefijo}.simulacion`);
  const idoneidad = ctx.cartera!.servicio === 'asesorada' ? await evaluarIdoneidad(ctx, sim.datos, dest) : undefined;
  return {
    datos: {
      perfil: ctx.ficha.perfil, comite: modelo.comite,
      operaciones, sinCubrir, simulacion: sim.datos.total, ...(idoneidad ? { idoneidad } : {}),
      // Lo que se pasa tal cual a crear_propuesta si el cliente quiere enviárselo a su gestor.
      paraProponer: pasos.map((p) => p.op),
    },
    cifras: [...r.cifras, ...sim.cifras],
    avisos: [...new Set([...sim.avisos, 'Es un plan calculado con reglas fijas (traspasos primero, ventas solo para la liquidez); el gestor puede preferir otro.'])],
  };
}

export const planAlModeloHerramienta = definir({
  nombre: 'plan_al_modelo',
  descripcion:
    'Calcula con el motor un plan para acercar la cartera a la cartera modelo de su perfil: primero traspasos entre fondos (sin impuestos), después ventas solo para la liquidez (primero lo que está en pérdidas), y lo que no se puede cubrir con lo que tiene. Simula el plan entero (impuestos, pesos antes y después, distancia al modelo) y dice si sería idóneo. No envía nada: si el cliente quiere, sus operaciones (paraProponer) van a crear_propuesta. Solo en carteras asesoradas.',
  entrada: z.object({ cartera: z.string().optional().describe('Id de la cartera') }),
  servicios: ['asesorada'],
  soloBancaPrivada: true,
  porCartera: 'obligatoria',
  control: 'proponer',
  ejecutar: (_e, ctx) => planAlModelo(ctx, 'plan'),
});
