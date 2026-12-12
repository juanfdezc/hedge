import Decimal from 'decimal.js';
import { z } from 'zod';
import { CERO } from '../motor';
import { cargarCartera } from './cartera';
import { pdf, Registro, supuesto } from './cifras';
import { claseDeGrupo } from './comite';
import {
  type Clase, type ContextoResuelto, type Datos, definir, ErrorHerramienta, type Evidencia, type FichaCliente, porSuCuenta, type Servicio, type Tema,
} from './tipos';

/**
 * «¿Cómo me afecta…?» y «¿a quién llamo?»: qué parte de una cartera está expuesta a un tema de mercado (el petróleo, los
 * tipos, China…). Dice cuánto hay expuesto y lo que opina el banco, con su página; nunca qué va a pasar.
 * Qué productos toca cada tema se decide por su nombre o su clase (datos/ref/temas.json): es un supuesto, y se dice.
 */

/** Los temas que reconoce un texto libre («sube el Brent un 3 %» → petróleo). */
export function temasDe(temas: Tema[], texto: string): Tema[] {
  return temas.filter((t) => t.pregunta.some((p) => new RegExp(p, 'iu').test(texto)));
}

const toca = (t: Tema, nombre: string, clase: Clase | null) =>
  t.productos.some((p) => new RegExp(p, 'iu').test(nombre)) || (!!clase && !!t.clases?.includes(clase));

export async function temasPedidos(datos: Datos, texto: string): Promise<Tema[]> {
  const temas = (await datos.temas?.()) ?? [];
  const elegidos = temasDe(temas, texto);
  if (!elegidos.length) {
    throw new ErrorHerramienta('no_encontrada', `No reconozco ningún tema en «${texto}». Los que Hedge sabe cruzar con una cartera son: ${temas.map((t) => t.nombre[0]!.toLowerCase() + t.nombre.slice(1)).join(', ')}.`);
  }
  return elegidos;
}

export interface ExposicionCartera {
  cartera: string;
  nombre: string;
  servicio: Servicio;
  fechaDatos: string;
  posiciones: { producto: string; isin?: string; valor: string; peso: string }[];
  total: string;
  peso: string;
}

/**
 * Lo que un cliente tiene expuesto a un tema, cartera a cartera. `pre` va delante de cada id de cifra (el alias, en la
 * gestora). Las carteras sin nada expuesto no salen.
 */
export async function exposicion(datos: Datos, ficha: FichaCliente, t: Tema, r: Registro, pre = '') {
  const carteras: ExposicionCartera[] = [];
  const evTodo: Evidencia[] = [];
  let total = CERO;
  let valorCliente = CERO;
  const evCliente: Evidencia[] = [];
  const quien = pre ? ` (${ficha.alias})` : '';
  for (const k of ficha.carteras) {
    const id = `${pre}${t.id}.${k.id}`;
    const pos: ExposicionCartera['posiciones'] = [];
    const ev: Evidencia[] = [];
    let suma = CERO;
    let valorCartera: Decimal;
    let evCartera: Evidencia;
    let fechaDatos: string;
    if (await datos.movimientos(k.id)) {
      const c = await cargarCartera({ datos, cliente: ficha.alias, ficha, cartera: k });
      valorCartera = c.val.total;
      evCartera = c.todas;
      fechaDatos = c.st.fechaUltimoMovimiento;
      for (const p of c.val.posiciones.filter((x) => toca(t, x.nombre, x.clase))) {
        const e = c.evidenciaPosicion(p.isin);
        pos.push({
          producto: p.nombre, isin: p.isin,
          valor: r.eur(`${id}.${p.isin}.valor`, `Valor de ${p.nombre}${quien}`, p.valor, e),
          peso: r.pct(`${id}.${p.isin}.peso`, `Peso de ${p.nombre} en ${k.nombre}${quien}`, p.peso, [c.todas]),
        });
        suma = suma.add(p.valor);
        ev.push(...e);
      }
    } else {
      const u = (await datos.valoraciones(k.id)).at(-1);
      if (!u) continue;
      valorCartera = new Decimal(u.valor);
      evCartera = pdf(u.fichero, u.pagina);
      fechaDatos = u.fecha;
      (u.posiciones ?? []).forEach((p, i) => {
        if (!toca(t, p.producto, claseDeGrupo(p.grupo))) return;
        const e = [pdf(u.fichero, p.pagina)];
        pos.push({
          producto: p.producto,
          valor: r.eur(`${id}.${i}.valor`, `Valor de ${p.producto}${quien}`, p.valor, e),
          peso: r.pctDirecto(`${id}.${i}.peso`, `Peso de ${p.producto} en ${k.nombre}${quien}`, p.pesoPct, e),
        });
        suma = suma.add(p.valor);
        ev.push(...e);
      });
    }
    valorCliente = valorCliente.add(valorCartera);
    evCliente.push(evCartera);
    if (!pos.length) continue;
    const como = supuesto(`productos de «${t.nombre}» por su nombre o su clase (datos/ref/temas.json)`);
    carteras.push({
      cartera: k.id, nombre: k.nombre, servicio: k.servicio, fechaDatos, posiciones: pos,
      total: r.eur(`${id}.total`, `Expuesto a ${t.nombre.toLowerCase()} en ${k.nombre}${quien}`, suma, [...ev, como], 'suma de los productos expuestos'),
      peso: r.pct(`${id}.peso`, `Parte de ${k.nombre} expuesta a ${t.nombre.toLowerCase()}${quien}`, suma.div(valorCartera), [...ev, evCartera, como], 'expuesto ÷ valor de la cartera'),
    });
    total = total.add(suma);
    evTodo.push(...ev);
  }
  const varias = carteras.length && ficha.carteras.length > 1;
  return {
    carteras,
    totalDecimal: total,
    ...(varias ? {
      total: r.eur(`${pre}${t.id}.total`, `Expuesto a ${t.nombre.toLowerCase()} entre todas las carteras${quien}`, total, evTodo, 'suma de las carteras'),
      peso: r.pct(`${pre}${t.id}.peso`, `Parte del patrimonio expuesta a ${t.nombre.toLowerCase()}${quien}`, total.div(valorCliente), [...evTodo, ...evCliente], 'expuesto ÷ valor de todas las carteras'),
    } : {}),
  };
}

/** Lo que opina el comité del banco de un tema (sus líneas de la matriz), con la página. Sin cifras: es su opinión. */
export async function vistaDelBanco(datos: Datos, t: Tema) {
  const c = await datos.comite();
  if (!c) return null;
  const vistas = c.vistas.filter((v) => t.vistas.includes(v.id));
  if (!vistas.length) return null;
  return {
    informe: c.fichero, fecha: c.fecha,
    lineas: vistas.map((v) => ({ activo: v.activo, vision: v.vision, ...(v.antes !== v.vision ? { antes: v.antes } : {}), motivo: v.motivo, pagina: v.pagina })),
  };
}

export const AVISO_TEMA = 'Qué productos tocan el tema se decide por su nombre o su clase (supuesto): Hedge no tiene la composición de los fondos. Esto dice cuánto hay expuesto, no qué va a pasar: Hedge no hace previsiones.';

export const ENTRADA_TEMA = z.object({
  tema: z.string().min(2).max(300).describe('El tema o la noticia, con las palabras de quien pregunta: «el petróleo», «sube el Brent un 3 %», «los tipos», «China»'),
});

/** «¿Cómo me afecta que suba el petróleo?» para el cliente: su exposición y, si es de banca privada, lo que opina su banco. */
export const comoMeAfecta = definir({
  nombre: 'como_me_afecta',
  descripcion:
    'Cuánto de la cartera del cliente está expuesto a un tema de mercado (petróleo y energía, tecnología, bolsa de EE. UU., China, emergentes, Europa, España, bancos, oro, tipos de interés), producto a producto, en euros y en porcentaje, con una explicación general y, para clientes de banca privada, la opinión del comité con su página. No predice nada.',
  entrada: ENTRADA_TEMA,
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  async ejecutar(e, ctx: ContextoResuelto) {
    const r = new Registro('como_me_afecta');
    const temas = await temasPedidos(ctx.datos, e.tema);
    const ficha = ctx.cartera ? { ...ctx.ficha, carteras: [ctx.cartera] } : ctx.ficha;
    const salida = [];
    for (const t of temas) {
      const x = await exposicion(ctx.datos, ficha, t, r);
      salida.push({
        id: t.id, nombre: t.nombre, porque: t.porque, indirecta: t.indirecta,
        carteras: x.carteras, ...(x.total ? { total: x.total, peso: x.peso } : {}),
        expuesto: x.carteras.length > 0,
        // Quien invierte por su cuenta no tiene «su banco»: no hay visión de la casa que contarle.
        ...(porSuCuenta(ctx.ficha) ? {} : { banco: await vistaDelBanco(ctx.datos, t) }),
      });
    }
    return { datos: { temas: salida }, cifras: r.cifras, avisos: [AVISO_TEMA] };
  },
});
