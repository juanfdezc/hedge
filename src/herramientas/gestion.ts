import { z } from 'zod';
import { esquemaOperacion, simular } from './simulacion';
import { definir } from './tipos';

export const crearPropuesta = definir({
  nombre: 'crear_propuesta',
  descripcion:
    'Prepara una propuesta de cambios (ventas, traspasos, aportaciones) para que el cliente la envíe a su gestor. Recalcula las cifras con el motor y la deja pendiente de aprobación: Faro no ejecuta nada. Solo en carteras asesoradas y cuando el cliente lo pide.',
  entrada: z.object({
    cartera: z.string().optional().describe('Id de la cartera'),
    motivo: z.string().min(10).max(600).describe('Por qué se propone, en palabras del cliente o de la conversación'),
    operaciones: z.array(esquemaOperacion).min(1).max(10),
  }),
  servicios: ['asesorada'],
  porCartera: 'obligatoria',
  control: 'proponer',
  async ejecutar(e, ctx) {
    const sim = await simular(ctx, e.operaciones, 'propuesta');
    const { id } = await ctx.datos.guardarPropuesta({ cliente: ctx.ficha.alias, cartera: ctx.cartera!.id, motivo: e.motivo, operaciones: e.operaciones, datos: sim.datos, cifras: sim.cifras });
    return {
      datos: { propuesta: id, estado: 'pendiente_gestor', ...sim.datos },
      cifras: sim.cifras,
      avisos: [...sim.avisos.filter((a) => !a.startsWith('Simulación:')), 'La propuesta queda pendiente de que el gestor la apruebe, la cambie o la rechace. No se ha ejecutado nada.'],
    };
  },
});

export const derivarAGestor = definir({
  nombre: 'derivar_a_gestor',
  descripcion:
    'Pasa la duda al gestor humano con un resumen de la conversación. Úsala cuando el cliente pida hablar con su gestor, quiera una recomendación que Faro no puede dar en su tipo de servicio, o falten datos.',
  entrada: z.object({
    cartera: z.string().optional(),
    motivo: z.enum(['pide_gestor', 'recomendacion', 'faltan_datos', 'queja', 'otro']),
    resumen: z.string().min(10).max(1200).describe('Qué pregunta el cliente y qué se le ha dicho, sin datos personales'),
  }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const { id } = await ctx.datos.guardarConsulta({ cliente: ctx.ficha.alias, cartera: ctx.cartera?.id ?? null, motivo: e.motivo, resumen: e.resumen });
    return { datos: { consulta: id, estado: 'enviada_al_gestor' }, cifras: [], avisos: ['El gestor recibirá el resumen en su bandeja.'] };
  },
});
