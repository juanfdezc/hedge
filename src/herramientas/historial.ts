/**
 * De qué se habló antes (docs/plataforma.md §8b, decisión 88). Hedge recuerda los temas de las conversaciones anteriores
 * de quien pregunta, nunca sus cifras: lo que devuelve no lleva números (el código los quitó al guardar) y no apunta
 * ninguna cifra, así que una cifra «recordada» no tiene origen y el auditor la para. Para decir una cifra, Hedge vuelve
 * a llamar a la herramienta que la calcula, con los datos de hoy.
 */
import { z } from 'zod';
import { definir, ErrorHerramienta, type Historial, type RecuerdoConversacion } from './tipos';

export const DESCRIPCION_HISTORIAL =
  'De qué se habló en conversaciones anteriores (no en esta): fecha, lo que se preguntó y qué se consultó, sin cifras. Úsala cuando pregunte por algo de otro día («lo que hablamos la semana pasada», «¿qué te pregunté del oro?»). Para dar una cifra de entonces, vuelve a pedirla a su herramienta: será la de hoy, y dilo así. Nunca digas una cifra de memoria.';

const entrada = z.object({
  buscar: z.string().trim().min(2).max(200).optional().describe('Palabras del tema que busca («oro», «impuestos», «cita»). Sin ellas, las últimas conversaciones.'),
});

/** Lo que devuelven las dos: las conversaciones y cómo usarlas. */
async function recordar(historial: Historial | undefined, persona: string, buscar: string | undefined) {
  if (!historial) throw new ErrorHerramienta('no_permitida', 'Aquí no se guardan las conversaciones: no hay nada anterior que mirar.');
  const lista: RecuerdoConversacion[] = await historial.anteriores(persona, buscar ? { buscar } : {});
  return {
    datos: { conversaciones: lista, ...(buscar ? { buscado: buscar } : {}) },
    cifras: [],
    avisos: [
      lista.length
        ? 'Son temas, no cifras: los números se quitaron al guardar. Si hace falta una cifra, pídela otra vez a su herramienta y di que es la de hoy.'
        : buscar ? `No hay ninguna conversación anterior sobre «${buscar}».` : 'No hay conversaciones anteriores.',
    ],
  };
}

export const conversacionesAnteriores = definir({
  nombre: 'conversaciones_anteriores',
  descripcion: DESCRIPCION_HISTORIAL,
  entrada,
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  soloConHistorial: true,
  async ejecutar(e, ctx) {
    return recordar(ctx.historial, ctx.cliente, e.buscar);
  },
});

/** La de la gestora: sus conversaciones con su Hedge, no las de sus clientes (esas son de ellos). */
export const conversacionesAnterioresGestora = {
  nombre: 'conversaciones_anteriores',
  descripcion: `${DESCRIPCION_HISTORIAL} Son tus conversaciones con Hedge; las de tus clientes con el suyo son de ellos y no las ves.`,
  entrada,
  ejecutar: (e: z.infer<typeof entrada>, ctx: { gestor: string; historial?: Historial }) => recordar(ctx.historial, ctx.gestor, e.buscar),
};
