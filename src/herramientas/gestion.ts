import { z } from 'zod';
import { esquemaOperacion, simular } from './simulacion';
import { evaluarIdoneidad } from './idoneidad';
import { cuandoTexto, MODOS } from './agenda';
import { definir } from './tipos';

/**
 * Faro no ejecuta nada ni pide aprobaciones: lleva lo que el cliente quiere decir a su gestor, que lo ve, contesta y,
 * si hay que hacer algo, lo hace él en el banco. Cuando el siguiente extracto trae la operación, el hilo queda confirmado. La respuesta del gestor le llega al cliente en el chat.
 */
const AVISO_HILO = 'Tu gestor lo verá en su bandeja. Si decide hacer algo, lo tramita él en el banco: Hedge no ejecuta nada. Cuando conteste, su respuesta aparecerá en este chat.';

export const crearPropuesta = definir({
  nombre: 'crear_propuesta',
  descripcion:
    'Envía al gestor una propuesta de cambios (ventas, traspasos, aportaciones) que el cliente quiere hacer. Recalcula las cifras con el motor y se las manda al gestor junto con el mensaje del cliente: Hedge no ejecuta nada. Solo en carteras asesoradas y cuando el cliente lo pide.',
  entrada: z.object({
    cartera: z.string().optional().describe('Id de la cartera'),
    motivo: z.string().min(10).max(600).describe('Por qué se propone, en palabras del cliente o de la conversación'),
    mensaje: z.string().min(10).max(1200).optional().describe('Lo que el cliente quiere decirle a su gestor, en primera persona y sin cifras (el gestor ya ve las cifras calculadas). Si falta, se usa el motivo'),
    operaciones: z.array(esquemaOperacion).min(1).max(10),
  }),
  servicios: ['asesorada'],
  soloBancaPrivada: true,
  porCartera: 'obligatoria',
  control: 'proponer',
  async ejecutar(e, ctx) {
    const { destinos, ...sim } = await simular(ctx, e.operaciones, 'propuesta');
    // Asesoramiento: lo que se propone tiene que ser idóneo para el cliente (MiFID II). Si no lo es, no sale como propuesta.
    const idoneidad = await evaluarIdoneidad(ctx, sim.datos, destinos);
    const avisos = sim.avisos.filter((a) => !a.startsWith('Simulación:'));
    if (!idoneidad.idonea) {
      return {
        datos: { estado: 'no_enviada', idoneidad, ...sim.datos },
        cifras: sim.cifras,
        avisos: [...avisos, `No la he enviado como propuesta: no es idónea para el perfil del cliente (${idoneidad.norma}). Explícale por qué, con las comprobaciones, sin presentarla como recomendación. Si aun así quiere hacerlo, puede decírselo a su gestor (derivar_a_gestor), que es quien decide.`],
      };
    }
    const { id } = await ctx.datos.abrirHilo({
      cliente: ctx.ficha.alias, cartera: ctx.cartera!.id, tipo: 'propuesta', motivo: e.motivo, texto: e.mensaje ?? e.motivo,
      propuesta: { operaciones: e.operaciones, datos: { ...sim.datos, idoneidad }, cifras: sim.cifras },
    });
    if (idoneidad.comprobaciones.some((c) => c.resultado === 'aviso')) avisos.push('Es idónea, pero tiene avisos (ver idoneidad): cuéntaselos al cliente; el gestor también los ve.');
    return {
      datos: { hilo: id, estado: 'enviada_al_gestor', idoneidad, ...sim.datos },
      cifras: sim.cifras,
      avisos: [...avisos, AVISO_HILO],
    };
  },
});

export const derivarAGestor = definir({
  nombre: 'derivar_a_gestor',
  descripcion:
    'Envía un mensaje del cliente a su gestor humano, con un resumen de la conversación. Úsala cuando el cliente quiera decirle algo a su gestor o hablar con él, quiera una recomendación que Hedge no puede dar en su tipo de servicio, o falten datos.',
  entrada: z.object({
    cartera: z.string().optional(),
    motivo: z.enum(['pide_gestor', 'recomendacion', 'faltan_datos', 'queja', 'otro']),
    resumen: z.string().min(10).max(1200).describe('Lo que el cliente quiere decir o preguntar a su gestor y lo que Hedge le ha contestado, sin datos personales'),
  }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  soloBancaPrivada: true,
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const { id } = await ctx.datos.abrirHilo({ cliente: ctx.ficha.alias, cartera: ctx.cartera?.id ?? null, tipo: 'consulta', motivo: e.motivo, texto: e.resumen });
    return { datos: { hilo: id, estado: 'enviada_al_gestor' }, cifras: [], avisos: [AVISO_HILO] };
  },
});

const ESTADO = { nuevo: 'enviado, sin leer', visto: 'leído por el gestor', respondido: 'contestado por el gestor', confirmado: 'hecho: el extracto del banco ya lo trae' } as const;

export const mensajesGestor = definir({
  nombre: 'mensajes_gestor',
  descripcion:
    'Lo que el cliente ha enviado a su gestor a través de Hedge y lo que este ha contestado: estado de cada mensaje (sin leer, leído, contestado o ya hecho según el extracto del banco) y sus respuestas. Para preguntas como "¿me ha contestado mi gestora?" o "¿en qué quedó lo del traspaso?".',
  entrada: z.object({ cartera: z.string().optional() }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  soloBancaPrivada: true,
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const hilos = (await ctx.datos.hilos({ cliente: ctx.ficha.alias })).filter((h) => !ctx.cartera || h.cartera === ctx.cartera.id);
    return {
      datos: {
        hilos: hilos.map((h) => ({
          hilo: h.id, tipo: h.tipo, cartera: h.cartera, estado: ESTADO[h.estado], enviado: h.creado.slice(0, 10),
          mensajes: h.mensajes.map((m) => ({ de: m.de, fecha: m.cuando.slice(0, 10), texto: m.texto, ...(m.evidencia ? { extracto: m.evidencia.fichero, filas: m.evidencia.filas } : {}) })),
          // Una cita: cuándo, cómo y, si el gestor lo ha puesto, el enlace de la videollamada (decisión 81).
          ...(h.cita ? { cita: { inicio: h.cita.inicio, cuando: cuandoTexto(h.cita.inicio), modo: MODOS[h.cita.modo], tema: h.cita.tema, estado: h.cita.estado === 'pedida' ? 'por confirmar' : h.cita.estado === 'confirmada' ? 'confirmada' : 'el gestor propone otra hora', ...(h.cita.enlace ? { enlace: h.cita.enlace } : {}) } } : {}),
        })),
      },
      cifras: [],
      avisos: hilos.length ? ['Los textos del gestor son suyos: transmítelos tal cual y sin cambiar sus cifras; si da una cifra, di que la da él.'] : ['El cliente no ha enviado nada a su gestor a través de Hedge.'],
    };
  },
});
