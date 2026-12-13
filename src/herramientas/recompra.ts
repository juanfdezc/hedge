import Decimal from 'decimal.js';
import { z } from 'zod';
import { D, diasEntre, lotesRecientes, perdidaQueAplaza, ventanasRecompra } from '../motor';
import { cargarCartera } from './cartera';
import { excel, norma, Registro, supuesto } from './cifras';
import { type ContextoResuelto, definir, ErrorHerramienta } from './tipos';

/**
 * El semáforo de recompra (decisión 71): antes de comprar, hasta qué fecha esa compra aplazaría una pérdida que ya tiene
 * (LIRPF art. 33.5.f y g). Y al revés: qué tiene comprado hace tan poco que, si vende una parte con pérdidas, no contarían.
 * Solo fechas y lo que está en juego, con el mismo motor que calcula sus impuestos. No dice qué comprar ni cuándo.
 */

const TODOS = ['asesorada', 'no_asesorada', 'discrecional'] as const;
const plazo = (meses: number) => (meses === 12 ? 'un año' : `${meses} meses`);
const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export type ColorRecompra = 'rojo' | 'ambar' | 'verde';

export const semaforoRecompra = definir({
  nombre: 'semaforo_recompra',
  descripcion:
    'El semáforo de la regla de recompra (LIRPF art. 33.5.f y g), producto a producto. Rojo: vendió con pérdidas hace poco y, si vuelve a comprar el mismo producto antes de la fecha que se indica, ' +
    'esa pérdida no se puede restar este año (2 meses si cotiza, 1 año si no); dice cuánto está en juego y desde qué día ya puede comprar sin tocarla. Ámbar: lo compró hace menos de ese plazo y va en pérdidas: ' +
    'si vende solo una parte, la pérdida de esas participaciones tampoco contaría. Verde: nada en juego. Con `producto` e `importe`, cuánto aplazaría esa compra concreta. ' +
    'Úsala antes de simular o proponer una compra de algo que vendió, y para «¿puedo volver a comprar…?». Informa de fechas: no dice qué comprar ni cuándo.',
  entrada: z.object({
    cartera: z.string().optional().describe('Id de la cartera. Sin ella, todas las que tienen movimientos.'),
    producto: z.string().optional().describe('ISIN o nombre del producto que piensa comprar. Sin él, todos.'),
    importe: z.number().positive().max(100_000_000).optional().describe('Euros que piensa comprar de ese producto, para saber cuánta pérdida aplazaría.'),
  }),
  servicios: [...TODOS],
  porCartera: 'opcional',
  control: 'fiscalidad',
  soloConMovimientos: true,
  async ejecutar(e, ctx) {
    const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);
    const r = new Registro('recompra');
    const filas: Record<string, unknown>[] = [];
    const avisos = new Set<string>();
    const busca = e.producto ? sinTildes(e.producto.trim()) : null;
    const casa = (isin: string, nombre: string) => !busca || isin.toLowerCase() === busca || sinTildes(nombre).includes(busca);
    let encontrado = false;

    for (const k of ctx.cartera ? [ctx.cartera] : ctx.ficha.carteras) {
      if (!(await ctx.datos.movimientos(k.id))) continue;
      const c = await cargarCartera({ ...ctx, cartera: k } as ContextoResuelto);
      const nombreDe = (isin: string) => c.productos[isin]?.nombre ?? isin;
      const porIsin = new Map<string, Record<string, unknown>>();
      const fila = (isin: string) => {
        let f = porIsin.get(isin);
        if (!f) {
          f = { cartera: k.id, nombreCartera: k.nombre, isin, nombre: nombreDe(isin), cotiza: !!c.productos[isin]?.cotiza, color: 'verde' as ColorRecompra, ventas: [] as Record<string, unknown>[] };
          porIsin.set(isin, f);
        }
        return f;
      };

      // Rojo: ventas con pérdidas cuyo plazo sigue abierto. Verde: las del año que ya no tienen nada en juego.
      for (const v of ventanasRecompra(c.st, c.productos, hoy)) {
        if (!casa(v.isin, nombreDe(v.isin))) continue;
        const delAnio = v.fechaVenta.slice(0, 4) === hoy.slice(0, 4);
        if (!v.abierta && !delAnio && hoy > v.hasta) continue;
        encontrado = true;
        const id = `${k.id}.${v.isin}.${v.filaVenta}`;
        const ev = [excel(c.fichero, c.st.ventas.find((x) => x.fila === v.filaVenta)!.fuente.filas), norma(v.norma)];
        const f = fila(v.isin);
        const venta: Record<string, unknown> = {
          fila: v.filaVenta, fecha: v.fechaVenta, plazo: plazo(v.meses),
          perdida: r.eur(`${id}.perdida`, `Pérdida de la venta de ${nombreDe(v.isin)} del ${v.fechaVenta.split('-').reverse().join('/')}`, v.perdida.neg(), ev, 'lo que costaron − lo que se cobró'),
          hasta: v.hasta, libreDesde: v.libreDesde, abierta: v.abierta,
        };
        if (!v.yaAplazada.isZero()) venta.yaAplazada = r.eur(`${id}.aplazada`, `Parte de esa pérdida que ya no cuenta este año, por lo comprado dentro del plazo`, v.yaAplazada.neg(), ev, 'pérdida por participación × participaciones compradas dentro del plazo');
        if (v.abierta) {
          venta.enJuego = r.eur(`${id}.en_juego`, `Pérdida de ${nombreDe(v.isin)} que dejaría de contar este año si vuelve a comprarlo dentro del plazo`, v.enJuego.neg(), ev, 'pérdida de la venta − lo ya aplazado');
          venta.quedan = r.dias(`${id}.quedan`, `Días que quedan del plazo de recompra de ${nombreDe(v.isin)}`, diasEntre(hoy, v.hasta), ev, `del ${hoy.split('-').reverse().join('/')} al ${v.hasta.split('-').reverse().join('/')}`);
          f.color = 'rojo';
          // Una compra concreta: cuánto aplazaría.
          const ref = c.st.ultimoPrecio.get(v.isin);
          if (e.importe && busca && ref) {
            const unidades = D(e.importe).div(ref.precio);
            const aplaza = perdidaQueAplaza(v, unidades).neg();
            venta.siCompra = {
              importe: r.eur(`${id}.compra`, `Compra de ${nombreDe(v.isin)} que se plantea`, e.importe, [supuesto(`importe que indica: ${D(e.importe).toFixed(2)} €`)]),
              aplazaria: r.eur(`${id}.aplazaria`, `Pérdida que esa compra dejaría sin contar este año`, aplaza, [...ev, excel(c.fichero, [ref.fila]), supuesto('al precio de su última operación')], 'pérdida por participación × participaciones que compraría (como mucho, las que quedan en juego)'),
              todo: Decimal.min(unidades, v.unidadesEnJuego).eq(v.unidadesEnJuego),
            };
          }
        }
        (f.ventas as Record<string, unknown>[]).push(venta);
      }

      // Ámbar: comprado dentro del plazo y en pérdidas. En una cartera discrecional vende el gestor: no se mira.
      if (k.servicio !== 'discrecional') {
        for (const l of lotesRecientes(c.st, c.productos, hoy)) {
          const p = c.val.posiciones.find((x) => x.isin === l.isin);
          if (!p || !p.latente.lt(0) || !casa(l.isin, p.nombre)) continue;
          encontrado = true;
          const f = fila(l.isin);
          const ev = [excel(c.fichero, l.filas), ...c.evidenciaPosicion(l.isin), norma(l.norma)];
          f.siVendeUnaParte = {
            plazo: plazo(l.meses), hasta: l.hasta, libreDesde: l.libreDesde,
            latente: r.eur(`${k.id}.${l.isin}.latente`, `Pérdida de ${p.nombre} si lo vendiera al último precio`, p.latente.neg(), c.evidenciaPosicion(l.isin), 'coste − valor al último precio'),
            recientes: r.participaciones(`${k.id}.${l.isin}.recientes`, `Participaciones de ${p.nombre} compradas hace menos de ${plazo(l.meses)}`, l.recientes, ev),
            todasRecientes: l.recientes.eq(l.unidades),
          };
          if (f.color === 'verde') f.color = 'ambar';
          avisos.add(c.avisoPrecios);
        }
      }
      filas.push(...porIsin.values());
    }

    if (busca && !encontrado) {
      // Lo que pregunta no tiene nada en juego: se dice, si el producto es suyo o del catálogo.
      const productos = await ctx.datos.productos();
      const [isin, prod] = Object.entries(productos).find(([i, p]) => casa(i, p.nombre)) ?? [];
      if (!isin || !prod) throw new ErrorHerramienta('no_encontrada', `No encuentro «${e.producto}» entre los productos de sus extractos ni en el catálogo. Indica el ISIN.`);
      filas.push({ isin, nombre: prod.nombre, cotiza: prod.cotiza, color: 'verde' as ColorRecompra, ventas: [] });
    }
    const orden: Record<ColorRecompra, number> = { rojo: 0, ambar: 1, verde: 2 };
    filas.sort((a, b) => orden[a.color as ColorRecompra] - orden[b.color as ColorRecompra]);
    avisos.add('La regla cuenta las compras del mismo producto en cualquier entidad: Hedge solo ve las de este banco.');
    return {
      datos: {
        hoy,
        regla: 'Una pérdida no se puede restar el año de la venta si se compra el mismo producto en los 2 meses de antes o de después (1 año si no cotiza, como un fondo). No se pierde: se suma al coste de lo comprado y cuenta cuando se venda.',
        productos: filas,
        enRojo: filas.filter((f) => f.color === 'rojo').length,
        enAmbar: filas.filter((f) => f.color === 'ambar').length,
        nota: 'Son fechas de la ley, no una recomendación: comprar o no depende de más cosas que del impuesto.',
      },
      cifras: r.cifras,
      avisos: [...avisos],
    };
  },
});
