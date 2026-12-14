import Decimal from 'decimal.js';
import { z } from 'zod';
import { extraerNumeros } from '../agente/auditor';
import { evBancoCentral, type FechaOficial, fechasOficiales, reunionesSinComentar } from './bancos-centrales';
import { pdf, Registro } from './cifras';
import { compararConModelo } from './consulta';
import { type Cifra, type ContextoResuelto, definir, ErrorHerramienta } from './tipos';

/** A partir de cuántos puntos de desvío en renta variable se avisa de que una cartera se aleja de su perfil. */
export const UMBRAL_DESVIO = 10;
const DIAS = 45;

const enDias = (desde: string, n: number) => new Date(Date.parse(`${desde}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Lo que el cliente debería saber aunque no lo pregunte («Mientras no mirabas»): las próximas citas del calendario
 * del banco, con su página, y si una cartera asesorada o discrecional se ha alejado de su perfil.
 * El calendario no lleva cifras (el texto es del comité); el desvío sale del motor, como en comparar_con_modelo.
 * En una no asesorada no se avisa del desvío: compararla con la cartera modelo sería una recomendación personalizada.
 */
export const eventos = definir({
  nombre: 'eventos',
  descripcion:
    'Lo que conviene saber aunque no se pregunte: próximas citas del calendario del banco (bancos centrales, comité de inversiones, elecciones) con lo que espera el comité y su página, y las carteras asesoradas o discrecionales que se han alejado de su perfil. Para "¿qué viene?", "¿algo que deba saber?" o "¿qué ha pasado mientras no miraba?".',
  entrada: z.object({ dias: z.number().int().min(1).max(200).optional().describe(`Horizonte del calendario en días (${DIAS} si no se indica)`) }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  soloBancaPrivada: true,
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);
    const hasta = enDias(hoy, e.dias ?? DIAS);
    const avisos: string[] = [];
    const cifras: Cifra[] = [];

    const cal = await ctx.datos.calendario();
    // Las fechas oficiales de los bancos centrales (decisión 80): ponen día a lo que el banco escribe como «mediados de mes».
    const bc = (await ctx.datos.bancosCentrales?.()) ?? null;
    const proximos = (cal?.eventos ?? [])
      .map((x) => ({ ...x, oficial: fechasOficiales(x, bc) }))
      // Una cita aproximada cuya reunión oficial aún no ha pasado sigue viva aunque su fecha aproximada ya sí.
      .filter((x) => (x.fecha >= hoy || x.oficial.some((o) => o.fecha >= hoy)) && x.fecha <= hasta)
      .map((x) => ({ ...x, fuente: { fichero: cal!.fichero, pagina: cal!.pagina, publicado: cal!.publicado } }));
    // Reuniones oficiales que el último informe del banco no comenta: se enseñan sin opinión, con su fuente.
    const dichas: FechaOficial[] = (cal?.eventos ?? []).flatMap((x) => fechasOficiales(x, bc));
    const oficiales = cal ? reunionesSinComentar(bc, hoy, hasta, dichas) : [];
    // Un calendario leído del PDF por el código lleva los textos del banco tal cual, con sus porcentajes: se apuntan con su página.
    if (cal?.leido) {
      const fuente = [pdf(cal.fichero, cal.pagina)];
      const r = new Registro('eventos.calendario');
      proximos.forEach((x, i) => {
        for (const [k, n] of extraerNumeros(`${x.evento}. ${x.esperamos}. ${x.impacto}`).entries()) {
          if (n.unidad !== '%' && n.unidad !== 'pp') continue;
          const etiqueta = `Dato del calendario del banco, «${x.evento}»`;
          if (n.unidad === '%') r.pctDirecto(`${i + 1}.${k}`, etiqueta, new Decimal(n.valor), fuente, 'leído tal cual del informe');
          else r.pp(`${i + 1}.${k}`, etiqueta, new Decimal(n.valor), fuente, 'leído tal cual del informe');
        }
      });
      cifras.push(...r.cifras);
    }
    if (!cal) avisos.push('No hay calendario de eventos del banco cargado.');
    else if (proximos.length) avisos.push(`Las citas y lo que se espera son del comité del banco (${cal.fichero}, p. ${cal.pagina}); di que son su previsión, no una certeza, y cita la página. Las fechas aproximadas, dilas como «a mediados de mes» o «a principios de mes».`);
    if (bc && (oficiales.length || proximos.some((x) => x.oficial.length))) avisos.push(`Las fechas «oficiales» son del calendario de cada banco central (bajado el ${bc.descargado}); de las reuniones que el banco no comenta di solo la fecha: no hay previsión.`);

    const desvios = [];
    for (const k of ctx.ficha.carteras) {
      if (k.servicio === 'no_asesorada') continue;
      const c = await comparar(ctx, k.id);
      if (!c) continue;
      const rv = c.clases.find((x) => x.clase === 'renta_variable')!;
      if (Math.abs(Number(rv.desvio)) < UMBRAL_DESVIO) continue;
      // Las mismas cifras que comparar_con_modelo, con su evidencia, con un id por cartera.
      for (const ci of c.cifras.filter((x) => x.id.startsWith('modelo.renta_variable.') && !x.id.endsWith('.importe'))) {
        cifras.push({ ...ci, id: `eventos.${k.id}.${ci.id.slice('modelo.'.length)}` });
      }
      desvios.push({
        cartera: k.id, nombre: k.nombre, servicio: k.servicio, perfil: ctx.ficha.perfil,
        rentaVariable: rv.cartera, modelo: rv.modelo, desvio: rv.desvio, comite: c.comite,
        fuenteModelo: c.fuente,
      });
    }
    if (desvios.length) {
      avisos.push(`Una cartera se aleja de su perfil cuando la renta variable difiere en ${UMBRAL_DESVIO} puntos o más de la cartera modelo del comité.`);
      if (desvios.some((d) => d.servicio === 'discrecional')) avisos.push('En la discrecional decide el gestor dentro del mandato: explica el desvío, no propongas cambios.');
    }
    return { datos: { hoy, hasta, proximos, oficiales: oficiales.map((o) => ({ ...o, fuente: bc ? evBancoCentral(o, bc.descargado) : null })), desvios }, cifras, avisos };
  },
});

/** La comparación con el modelo de una cartera, o null si no se puede hacer (sin posiciones, sin modelo…). */
async function comparar(ctx: ContextoResuelto, id: string) {
  const cartera = ctx.ficha.carteras.find((k) => k.id === id)!;
  try {
    const r = await compararConModelo.ejecutar({ cartera: id }, { ...ctx, cartera });
    const d = r.datos as { comite: string; clases: { clase: string; cartera: string; modelo: string; desvio: string }[] };
    const modelo = await ctx.datos.carteraModelo(ctx.ficha.perfil);
    return { ...d, cifras: r.cifras, fuente: modelo ? pdf(modelo.fichero, modelo.pagina) : null };
  } catch (err) {
    if (err instanceof ErrorHerramienta) return null;
    throw err;
  }
}
