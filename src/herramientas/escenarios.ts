import Decimal from 'decimal.js';
import { z } from 'zod';
import { CERO, D } from '../motor';
import { cargarCartera } from './cartera';
import { pdf, Registro, supuesto } from './cifras';
import {
  type CarteraInfo, type Clase, CLASES, type ContextoResuelto, type Datos, definir, ErrorHerramienta, type Evidencia, type EscenarioClase, type FichaCliente,
} from './tipos';

/**
 * Los escenarios del banco aplicados a una cartera (decisión 51). Las cifras de cada escenario son del banco, con su página
 * (Perspectivas 2027); el código solo multiplica lo que tiene el cliente en cada clase de activo por el rango que da el
 * banco para esa clase. Donde el banco no da cifra, lo dice con sus palabras y esa parte no se suma.
 * No es una previsión de Hedge, ni una media ponderada por las probabilidades: son tres caminos, cada uno con la suya.
 */

const NOMBRE_CLASE: Record<Clase, string> = { liquidez: 'Liquidez', renta_fija: 'Renta fija', renta_variable: 'Renta variable', oro: 'Oro', alternativos: 'Alternativos' };

/** Las clases del reparto del informe del banco, en las de Hedge. «Estructurados» y «Otros» (coberturas) no tienen cifra. */
const DEL_INFORME: Record<string, Clase> = { Liquidez: 'liquidez', 'Renta Fija': 'renta_fija', 'Renta Variable': 'renta_variable', Alternativos: 'alternativos' };

interface PorClase {
  valor: Decimal;
  total: Decimal;
  ev: Evidencia[];
  /** Lo que no entra en ninguna clase (coberturas del informe del banco), en palabras. */
  fuera?: string;
}

/** Cuánto tiene una cartera en cada clase de activo: del extracto por el motor, o del reparto del informe del banco. */
async function clasesDe(datos: Datos, ficha: FichaCliente, k: CarteraInfo): Promise<{ total: Decimal; fecha: string; clases: Partial<Record<Clase, PorClase>>; fuera?: string } | null> {
  if (await datos.movimientos(k.id)) {
    const c = await cargarCartera({ datos, cliente: ficha.alias, ficha, cartera: k });
    const clases: Partial<Record<Clase, PorClase>> = {};
    for (const cl of CLASES) {
      const v = c.val.importePorClase[cl];
      if (v.gt(0)) clases[cl] = { valor: v, total: c.val.total, ev: [c.todas] };
    }
    return { total: c.val.total, fecha: c.st.fechaUltimoMovimiento, clases };
  }
  const v = (await datos.valoraciones(k.id)).at(-1);
  const a = v?.secciones?.activos.find((x) => x.servicio === k.servicio);
  if (!v || !a) return null;
  const total = D(v.valor);
  const clases: Partial<Record<Clase, PorClase>> = {};
  let otros = CERO;
  for (const c of a.clases) {
    const cl = DEL_INFORME[c.clase];
    if (!cl) {
      otros = otros.add(c.pct);
      continue;
    }
    const valor = total.mul(c.pct).div(100);
    if (valor.gt(0)) clases[cl] = { valor, total, ev: [pdf(v.fichero, a.pagina), pdf(v.fichero, v.pagina)] };
  }
  // Con derivados, el banco cuenta en cada clase su exposición y la compensa con «Otros» (negativo): los escenarios se
  // aplican a la exposición, que es lo que gana o pierde con el mercado.
  const fuera = otros.abs().gte(1)
    ? otros.isNeg()
      ? 'El banco cuenta en cada clase la exposición de sus derivados y la compensa con «Otros»: los escenarios se aplican a esa exposición, que es lo que se mueve con el mercado. Por eso las clases suman más que la cartera.'
      : 'Una parte del informe del banco está en «Otros» o en estructurados, sin cifra en los escenarios.'
    : undefined;
  return { total, fecha: v.fecha, clases, ...(fuera ? { fuera } : {}) };
}

/** El rango del banco para una clase, en fracción (−0,25 a −0,15), y cómo se ha sacado. */
function rango(c: EscenarioClase): { desde: Decimal; hasta: Decimal; calculo?: string } | null {
  if (c.desde !== undefined && c.hasta !== undefined) return { desde: D(c.desde).div(100), hasta: D(c.hasta).div(100) };
  if (c.indices?.length) {
    const subidas = c.indices.map((i) => D(i.hasta).div(i.desde).minus(1));
    const min = Decimal.min(...subidas);
    const max = Decimal.max(...subidas);
    return { desde: min, hasta: max, calculo: `lo que suben los objetivos del banco: ${c.indices.map((i) => `${i.nombre} de ${i.desde} a ${i.hasta}`).join('; ')}` };
  }
  return null;
}

export const escenariosBanco = definir({
  nombre: 'escenarios_banco',
  descripcion:
    'Los tres escenarios del banco a doce meses (central, adverso y favorable, con su probabilidad), aplicados a lo que el cliente tiene en cada clase de activo: cuánto podría ganar o perder en euros según el rango que da el banco para cada clase, con su página. Donde el banco no da cifra, sus palabras. Para «¿qué pasaría si hay una crisis?», «¿qué espera el banco para el año que viene?», «¿cuánto podría perder?». No es una previsión de Hedge: son los escenarios del banco; no los mezcles ni los promedies.',
  entrada: z.object({
    cartera: z.string().optional().describe('Id de la cartera. Sin ella, todas, y el total.'),
    escenario: z.enum(['central', 'adverso', 'favorable']).optional().describe('Solo uno de los tres. Sin él, los tres.'),
  }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  soloBancaPrivada: true,
  async ejecutar(e, ctx) {
    const esc = await ctx.datos.escenarios?.();
    if (!esc) throw new ErrorHerramienta('no_encontrada', 'El banco no ha pasado sus escenarios.');
    const r = new Registro('escenarios');
    const evEsc = (p: number) => [pdf(esc.fichero, p)];
    const elegidos = esc.escenarios.filter((x) => !e.escenario || x.id === e.escenario);
    const carteras = [];
    const avisos: string[] = [];
    const conCifraEn = new Set<string>();
    const totales = new Map<string, { desde: Decimal; hasta: Decimal; valor: Decimal; ev: Evidencia[] }>();
    // El rango de cada clase en cada escenario es del banco y el mismo para todas las carteras: se apunta una vez.
    const rangos = new Map<string, { desde: string; hasta: string } | null>();
    const rangoDe = (x: (typeof esc.escenarios)[number], cl: Clase) => {
      const k = `${x.id}.${cl}`;
      if (!rangos.has(k)) {
        const c = x.clases[cl];
        const rg = c ? rango(c) : null;
        rangos.set(k, rg && c ? {
          desde: r.pct(`${k}.desde`, `${NOMBRE_CLASE[cl]} en el escenario ${x.nombre.toLowerCase()}: lo peor del rango del banco`, rg.desde, evEsc(c.pagina), rg.calculo),
          hasta: r.pct(`${k}.hasta`, `${NOMBRE_CLASE[cl]} en el escenario ${x.nombre.toLowerCase()}: lo mejor del rango del banco`, rg.hasta, evEsc(c.pagina), rg.calculo),
        } : null);
      }
      return rangos.get(k)!;
    };

    for (const k of ctx.cartera ? [ctx.cartera] : ctx.ficha.carteras) {
      const cl = await clasesDe(ctx.datos, ctx.ficha, k);
      if (!cl) {
        avisos.push(`De la ${k.nombre} no hay reparto por clase de activo: no se pueden aplicar los escenarios.`);
        continue;
      }
      if (cl.fuera) avisos.push(`${k.nombre}: ${cl.fuera}`);
      const evTotal = Object.values(cl.clases).flatMap((x) => x!.ev);
      const clases = Object.entries(cl.clases).map(([c, x]) => ({
        clase: c as Clase,
        valor: r.eur(`${k.id}.${c}.valor`, `${NOMBRE_CLASE[c as Clase]} en la ${k.nombre}`, x!.valor, x!.ev, k.conInforme ? 'valor de la cartera × peso de la clase en el informe del banco' : undefined),
        peso: r.pct(`${k.id}.${c}.peso`, `Peso de ${NOMBRE_CLASE[c as Clase].toLowerCase()} en la ${k.nombre}`, x!.valor.div(cl.total), x!.ev),
      }));
      const escenarios = elegidos.map((x) => {
        let desde = CERO;
        let hasta = CERO;
        const ev: Evidencia[] = [...evEsc(x.pagina)];
        const porClase = Object.entries(cl.clases).map(([c, v]) => {
          const clase = c as Clase;
          const dice = x.clases[clase];
          const rg = rangoDe(x, clase);
          if (!dice || !rg) {
            return { clase, ...(dice ? { banco: dice.texto } : {}), sinCifra: true };
          }
          const a = v!.valor.mul(D(rg.desde).div(100));
          const b = v!.valor.mul(D(rg.hasta).div(100));
          desde = desde.add(a);
          hasta = hasta.add(b);
          ev.push(...v!.ev, ...evEsc(dice.pagina));
          return {
            clase, banco: dice.texto, ...(dice.nota ? { nota: dice.nota } : {}), desdePct: rg.desde, hastaPct: rg.hasta,
            desde: r.eur(`${k.id}.${x.id}.${clase}.desde`, `${NOMBRE_CLASE[clase]} de la ${k.nombre} en el escenario ${x.nombre.toLowerCase()}, lo peor`, a, [...v!.ev, ...evEsc(dice.pagina)], 'valor de la clase × lo peor del rango del banco'),
            hasta: r.eur(`${k.id}.${x.id}.${clase}.hasta`, `${NOMBRE_CLASE[clase]} de la ${k.nombre} en el escenario ${x.nombre.toLowerCase()}, lo mejor`, b, [...v!.ev, ...evEsc(dice.pagina)], 'valor de la clase × lo mejor del rango del banco'),
          };
        });
        const conCifra = porClase.filter((p) => !('sinCifra' in p));
        if (conCifra.length) conCifraEn.add(x.id);
        const t = totales.get(x.id) ?? { desde: CERO, hasta: CERO, valor: CERO, ev: [] };
        totales.set(x.id, { desde: t.desde.add(desde), hasta: t.hasta.add(hasta), valor: t.valor.add(cl.total), ev: [...t.ev, ...ev, ...evTotal] });
        return {
          id: x.id, nombre: x.nombre, probabilidad: r.pctDirecto(`${x.id}.probabilidad`, `Probabilidad del escenario ${x.nombre.toLowerCase()} según el comité`, x.probabilidad, evEsc(x.pagina)),
          relato: x.relato, queHaceElBanco: x.queHace, clases: porClase,
          ...(conCifra.length ? {
            total: {
              desde: r.eur(`${k.id}.${x.id}.total.desde`, `La ${k.nombre} en el escenario ${x.nombre.toLowerCase()}, lo peor`, desde, ev, 'suma de las clases con cifra del banco'),
              hasta: r.eur(`${k.id}.${x.id}.total.hasta`, `La ${k.nombre} en el escenario ${x.nombre.toLowerCase()}, lo mejor`, hasta, ev, 'suma de las clases con cifra del banco'),
              desdePct: r.pct(`${k.id}.${x.id}.total.desde_pct`, `La ${k.nombre} en el escenario ${x.nombre.toLowerCase()}, lo peor, sobre su valor`, desde.div(cl.total), [...ev, ...evTotal], 'suma ÷ valor de la cartera'),
              hastaPct: r.pct(`${k.id}.${x.id}.total.hasta_pct`, `La ${k.nombre} en el escenario ${x.nombre.toLowerCase()}, lo mejor, sobre su valor`, hasta.div(cl.total), [...ev, ...evTotal], 'suma ÷ valor de la cartera'),
            },
          } : { total: null }),
        };
      });
      carteras.push({
        id: k.id, nombre: k.nombre, servicio: k.servicio, fechaDatos: cl.fecha,
        valor: r.eur(`${k.id}.valor`, `Valor de la ${k.nombre}`, cl.total, evTotal), clases, escenarios,
      });
    }
    if (!carteras.length) throw new ErrorHerramienta('no_encontrada', avisos.join(' ') || 'No hay carteras a las que aplicar los escenarios.');
    const varias = carteras.length > 1;
    return {
      datos: {
        fuente: 'escenarios del comité del banco', informe: esc.fichero, fecha: esc.fecha, horizonte: esc.horizonte,
        carteras,
        ...(varias ? {
          total: elegidos.filter((x) => conCifraEn.has(x.id)).map((x) => {
            const t = totales.get(x.id)!;
            return {
              escenario: x.id,
              desde: r.eur(`todas.${x.id}.desde`, `Todas sus carteras en el escenario ${x.nombre.toLowerCase()}, lo peor`, t.desde, t.ev, 'suma de las carteras'),
              hasta: r.eur(`todas.${x.id}.hasta`, `Todas sus carteras en el escenario ${x.nombre.toLowerCase()}, lo mejor`, t.hasta, t.ev, 'suma de las carteras'),
            };
          }),
        } : {}),
        queLesHariaCambiar: esc.cambiar.texto,
      },
      cifras: r.cifras,
      avisos: [
        ...avisos,
        'Son los escenarios del banco, no una previsión de Hedge. Cada uno es un camino posible con su probabilidad: no se suman ni se promedian.',
        'Se aplica el rango del banco a cada clase de activo entera: un fondo concreto puede ir mejor o peor que su clase.',
      ],
    };
  },
});

// ——— El vigía de señales (gestora) ———

export type EstadoSenal = 'cruzada' | 'cerca' | 'lejos' | 'sin_umbral' | 'sin_dato';
/** Una señal está «cerca» si al indicador le falta menos de esto para cruzar el umbral. */
export const CERCA = D('0.05');

/**
 * Cada señal del comité frente al último nivel de mercado (o al que plantee la gestora, «¿y si el Brent pasa de 110?»):
 * cuánto le falta para cruzar el umbral y en qué estado está. Las cifras son el nivel, el umbral y la distancia.
 */
export async function vigilar(datos: Datos, r: Registro, hipotesis: Record<string, number> = {}) {
  const s = await datos.senales?.();
  if (!s) throw new ErrorHerramienta('no_encontrada', 'El banco no ha pasado sus señales de alerta.');
  const mercado = (await datos.mercado?.()) ?? [];
  const desconocidas = Object.keys(hipotesis).filter((v) => !s.senales.some((x) => x.variable === v));
  if (desconocidas.length) {
    throw new ErrorHerramienta('entrada_invalida', `No hay señales sobre ${desconocidas.join(', ')}. Las que tienen umbral son: ${s.senales.filter((x) => x.variable).map((x) => x.variable).join(', ')}.`);
  }
  const senales = s.senales.map((x) => {
    const base = { id: x.id, riesgo: x.riesgo, senal: x.senal, respuesta: x.respuesta, temas: x.temas, informe: x.fichero, pagina: x.pagina, ...(x.tambien ? { tambien: x.tambien } : {}) };
    if (!x.variable || !x.umbral || !x.operador) return { ...base, estado: 'sin_umbral' as EstadoSenal, ...(x.nivelTexto ? { nivelSegunElBanco: x.nivelTexto } : {}) };
    const m = mercado.find((y) => y.variable === x.variable);
    const supuesta = hipotesis[x.variable];
    if (!m && supuesta === undefined) return { ...base, estado: 'sin_dato' as EstadoSenal };
    const valor = supuesta !== undefined ? D(supuesta) : D(m!.valor);
    const evNivel = supuesta !== undefined ? [supuesto('nivel que plantea la gestora')] : [pdf(m!.fichero, m!.pagina)];
    const evUmbral = [pdf(x.fichero, x.pagina)];
    const umbral = D(x.umbral);
    const cruzada = x.operador === '>' ? valor.gt(umbral) : valor.lt(umbral);
    const falta = umbral.minus(valor).abs();
    const pct = valor.abs().gt(0) ? falta.div(valor.abs()) : null;
    const estado: EstadoSenal = cruzada ? 'cruzada' : pct && pct.lte(CERCA) ? 'cerca' : 'lejos';
    return {
      ...base, estado, variable: x.variable, ...(x.durante ? { durante: x.durante } : {}),
      nivel: r.nivel(`${x.id}.nivel`, `${m?.nombre ?? x.variable}${supuesta !== undefined ? ' (supuesto)' : ''}`, valor, evNivel),
      unidad: m?.unidad ?? '', fechaNivel: supuesta !== undefined ? null : m!.fecha, ...(m?.aproximado && supuesta === undefined ? { aproximado: true, nota: m.nota } : {}),
      hipotesis: supuesta !== undefined,
      umbral: r.nivel(`${x.id}.umbral`, `Umbral de la señal «${x.riesgo}»`, umbral, evUmbral, x.calculoUmbral),
      ...(cruzada ? {} : {
        falta: r.nivel(`${x.id}.falta`, `Distancia de ${m?.nombre ?? x.variable} a su umbral`, falta, [...evNivel, ...evUmbral], '|umbral − nivel|'),
        ...(pct ? { faltaPct: r.pct(`${x.id}.falta_pct`, `Lo que tiene que moverse ${m?.nombre ?? x.variable} para llegar a su umbral`, pct, [...evNivel, ...evUmbral], '|umbral − nivel| ÷ nivel') } : {}),
      }),
    };
  });
  const orden: Record<EstadoSenal, number> = { cruzada: 0, cerca: 1, lejos: 2, sin_umbral: 3, sin_dato: 4 };
  senales.sort((a, b) => orden[a.estado] - orden[b.estado]);
  return { principio: s.principio, fecha: s.fecha, senales };
}
