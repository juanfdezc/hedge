import { z } from 'zod';
import { PERFILES } from '../ingesta/comun';
import { pdf, Registro } from './cifras';
import { posiciones } from './consulta';
import { type Cifra, type Clase, type ContextoResuelto, definir, ErrorHerramienta, type Vision, type VistaComite } from './tipos';

const ORDEN: Record<Vision, number> = { infraponderar: 0, neutral: 1, sobreponderar: 2 };

/** La clase de una posición del informe del banco, por el nombre de su grupo («Renta variable», «Bonos»…). */
export function claseDeGrupo(grupo: string | null | undefined): Clase | null {
  const g = (grupo ?? '').toLowerCase();
  if (/variable|acciones|equit|^actions\b|aktien/.test(g)) return 'renta_variable';
  if (/fija|bonos|bond|deuda|fixed income|obligations?\b|renten|anleihen/.test(g)) return 'renta_fija';
  if (/liquidez|monetari|mon[eé]taire|tesorer|efectivo|a la vista|dep[oó]sito|cuentas?\b|\bcash\b|liquidit|konten|\bkonto/.test(g)) return 'liquidez';
  if (/altern|retorno absoluto|inmobil/.test(g)) return 'alternativos';
  return null;
}

/** La línea de la matriz que corresponde a un producto: primero por palabras de su nombre, y si no, la de su clase. */
export function vistaDe(vistas: VistaComite[], nombre: string, clase: Clase | null): VistaComite | null {
  const porNombre = vistas.find((v) => v.palabras.length && (!v.clase || !clase || v.clase === clase) && v.palabras.some((p) => new RegExp(p, 'iu').test(nombre)));
  // Sin palabras que encajen, la línea general de su clase (la que se llama como la clase).
  return porNombre ?? (clase ? (vistas.find((v) => v.id === clase) ?? null) : null);
}

/**
 * La visión del comité de inversiones del banco, con su página: qué sobrepondera, qué infrapondera y qué ha cambiado,
 * el mensaje para el cliente, el próximo comité y la cartera modelo de su perfil.
 * En las carteras asesoradas y discrecionales la cruza con lo que tiene el cliente (cada producto, a una línea de la
 * matriz por su nombre: supuesto). En una no asesorada solo cuenta la visión general: cruzarla con sus posiciones
 * sería una recomendación personalizada (MiFID II).
 */
export const visionComite = definir({
  nombre: 'vision_comite',
  descripcion:
    'Lo que opina el comité de inversiones del banco y en qué página lo dice: visión por clase de activo, región y sector (sobreponderar, neutral, infraponderar) y qué ha cambiado, el mensaje para el cliente, las ideas que entran y salen, el próximo comité y la cartera modelo del perfil. En carteras asesoradas y discrecionales, también qué dice el comité de cada producto que tiene el cliente. Para "¿qué piensa el banco?", "¿qué dice el comité de mis fondos?" o "¿por qué me proponen esto?".',
  entrada: z.object({ cartera: z.string().optional().describe('Id de la cartera; si no se indica, todas las del cliente') }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  soloBancaPrivada: true,
  porCartera: 'opcional',
  async ejecutar(_e, ctx) {
    const com = await ctx.datos.comite();
    if (!com) throw new ErrorHerramienta('no_encontrada', 'No hay ningún comité de inversiones cargado.');
    const r = new Registro('comite');
    const cifras: Cifra[] = [];
    const avisos = [
      `Es la opinión del comité del banco del ${com.fecha.split('-').reverse().join('/')} (${com.fichero}): dila como suya, con su página, no como una certeza ni como una orden.`,
    ];

    const vistas = com.vistas.map((v) => ({
      id: v.id, activo: v.activo, vision: v.vision, antes: v.antes,
      cambio: v.vision === v.antes ? null : ORDEN[v.vision] > ORDEN[v.antes] ? 'mejora' : 'empeora',
      motivo: v.motivo, pagina: v.pagina,
    }));

    const modelo = await ctx.datos.carteraModelo(ctx.ficha.perfil);
    const pesosModelo = modelo
      ? Object.fromEntries(Object.entries(modelo.pesos).map(([cl, p]) => [cl, r.pctDirecto(`modelo.${cl}`, `Peso de ${cl.replace('_', ' ')} en la cartera modelo del perfil ${ctx.ficha.perfil}`, p, [pdf(modelo.fichero, modelo.pagina)])]))
      : null;

    const carteras = ctx.cartera ? [ctx.cartera] : ctx.ficha.carteras;
    const tusProductos = [];
    for (const k of carteras) {
      if (k.servicio === 'no_asesorada') {
        avisos.push(`En la ${k.nombre} (no asesorada) Hedge cuenta la visión general del comité, pero no la cruza con sus productos: sería una recomendación personalizada. Si el cliente la quiere, que hable con su gestor.`);
        continue;
      }
      let pos;
      try {
        pos = await posiciones.ejecutar({}, { ...ctx, cartera: k } as ContextoResuelto);
      } catch (err) {
        if (err instanceof ErrorHerramienta) continue;
        throw err;
      }
      const lista = (pos.datos as { posiciones: { isin?: string; nombre?: string; producto?: string; clase?: Clase; grupo?: string | null; peso: string }[] }).posiciones;
      const productos = lista.map((p, i) => {
        const nombre = p.nombre ?? p.producto ?? '';
        const v = vistaDe(com.vistas, nombre, p.clase ?? claseDeGrupo(p.grupo));
        const idPeso = p.isin ? `posiciones.${p.isin}.peso` : `posiciones.${k.id}.${i}.peso`;
        const c = pos.cifras.find((x) => x.id === idPeso);
        if (c) cifras.push({ ...c, id: `comite.${k.id}.${p.isin ?? i}.peso` });
        return { producto: nombre, peso: p.peso, ...(v ? { linea: v.activo, vision: v.vision, antes: v.antes, pagina: v.pagina } : { linea: null }) };
      });
      tusProductos.push({ cartera: k.id, nombre: k.nombre, servicio: k.servicio, productos });
      const sinLinea = productos.filter((p) => !p.linea).length;
      if (sinLinea) avisos.push(`${sinLinea === 1 ? 'Un producto' : `${sinLinea} productos`} de la ${k.nombre} no ${sinLinea === 1 ? 'tiene' : 'tienen'} una línea propia en la matriz del comité (planes, seguros, fondos mixtos…): dilo así, sin inventarle una visión.`);
      if (k.servicio === 'discrecional') avisos.push(`La ${k.nombre} es discrecional: el gestor aplica la visión del comité dentro del mandato. Explica, no propongas.`);
    }
    if (tusProductos.length) {
      avisos.push('Cada producto se ha asignado a una línea de la matriz por su nombre (supuesto): dilo así, «por su nombre, el comité lo encuadra en…». Un fondo global no tiene línea propia: va con su clase.');
    }

    // Las ideas que entran llevan un perfil mínimo: solo se cuentan si el cliente tiene alguna cartera donde Faro puede orientar.
    const orienta = ctx.ficha.carteras.some((k) => k.servicio !== 'no_asesorada');
    const nivel = PERFILES.indexOf(ctx.ficha.perfil);
    const ideas = com.ideas.map((i) => ({
      ...i, ...(i.entra && i.perfilMinimo && orienta ? { encajaEnTuPerfil: PERFILES.indexOf(i.perfilMinimo) <= nivel } : {}),
    }));
    if (orienta && ideas.some((i) => i.encajaEnTuPerfil === false)) avisos.push('Alguna idea del comité pide un perfil de riesgo más alto que el del cliente: no encaja con él, dilo así.');

    return {
      datos: {
        comite: com.fecha, fichero: com.fichero, resumen: com.resumen, mensaje: com.mensaje, proximo: com.proximo,
        perfil: ctx.ficha.perfil, carteraModelo: pesosModelo ? { pesos: pesosModelo, pagina: modelo!.pagina } : null,
        vistas, ideas, tusProductos,
      },
      cifras: [...r.cifras, ...cifras],
      avisos,
    };
  },
});
