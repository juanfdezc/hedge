import { limpiarTextos } from '../almacen';
import { huecosGestor, pedirCita } from './agenda';
import { z } from 'zod';
import { compararConModelo, evolucion, fiscalidad, movimientos, periodo, posiciones, rentabilidad, resumenCartera } from './consulta';
import { visionComite } from './comite';
import { eventos } from './eventos';
import { buscarInformes } from './informes';
import { crearPropuesta, derivarAGestor, mensajesGestor } from './gestion';
import { simularOperacion } from './simulacion';
import { comoMeAfecta } from './temas';
import { planAlModeloHerramienta } from './plan';
import { compararProductos, costesCartera, fichaProducto } from './fichas';
import { informeDelBanco } from './informe-banco';
import { escenariosBanco } from './escenarios';
import { borradorRenta, cierreFiscal } from './renta';
import { apuntarObjetivo, objetivos, olvidarObjetivo } from './memoria';
import { queSignifica } from './glosario';
import { analizarFondo, buscarEnFondo, estiloFondo, fondoFrenteIndice, solapamientoFondos } from './fondos';
import { calendarioRentas, costesEnElTiempo, exposicionDivisas, rentabilidadReal } from './analisis';
import { semaforoRecompra } from './recompra';
import { antesDeFirmar } from './firmar';
import { actaReunion } from './acta';
import { todasMisEntidades } from './entidades';
import { apuntarVigia, quitarVigia, vigias } from './vigias';
import { conversacionesAnteriores } from './historial';
import {
  type CarteraInfo, type Contexto, ErrorHerramienta, type FichaCliente, type HerramientaAlguna, porSuCuenta, type ResultadoHerramienta, type Servicio, soloDeLaEntidad, variasEntidades,
} from './tipos';

/** Orden fijo: cambiarlo rompe la caché del prompt. */
export const HERRAMIENTAS: HerramientaAlguna[] = [
  resumenCartera, posiciones, movimientos, rentabilidad, fiscalidad, compararConModelo, simularOperacion, crearPropuesta, derivarAGestor, mensajesGestor, eventos, visionComite, buscarInformes, comoMeAfecta, planAlModeloHerramienta, evolucion,
  fichaProducto, compararProductos, costesCartera, huecosGestor, pedirCita, periodo, informeDelBanco, escenariosBanco, borradorRenta, cierreFiscal,
  objetivos, apuntarObjetivo, olvidarObjetivo, queSignifica, analizarFondo, estiloFondo, buscarEnFondo,
  fondoFrenteIndice, solapamientoFondos, rentabilidadReal, exposicionDivisas, calendarioRentas, costesEnElTiempo,
  // Decisión 71 en adelante.
  semaforoRecompra, antesDeFirmar, vigias, apuntarVigia, quitarVigia, actaReunion, todasMisEntidades,
  // Decisión 88: solo donde se guardan las conversaciones (la web).
  conversacionesAnteriores,
];

const NOMBRE_SERVICIO: Record<Servicio, string> = { asesorada: 'asesorada', no_asesorada: 'no asesorada', discrecional: 'de gestión discrecional' };

/**
 * Por qué no, y qué sí: el modelo (o el harness externo por MCP) recibe el motivo y las alternativas, para que el cliente
 * no se quede con un «no puedo» seco.
 */
const SI_NO_ASESORADA = 'Lo que sí puede hacer: enseñar cómo va cada producto (posiciones, rentabilidad), calcular lo que costaría la operación que el cliente plantee (simular_operacion) y pasar la pregunta a su gestor (derivar_a_gestor), que puede ofrecerle asesoramiento.';
const SI_DISCRECIONAL = 'Lo que sí puede hacer: explicar qué tiene y por qué (posiciones, rentabilidad, vision_comite) y pasarle a su gestor lo que el cliente quiera decirle (derivar_a_gestor).';
const POR_QUE: Record<string, Partial<Record<Servicio, string>>> = {
  crear_propuesta: {
    no_asesorada: `En una cartera no asesorada Hedge informa y simula, pero no propone cambios: sería asesoramiento, y el banco no lo presta en este servicio. ${SI_NO_ASESORADA}`,
    discrecional: `En una cartera de gestión discrecional las decisiones las toma el gestor dentro del mandato. ${SI_DISCRECIONAL}`,
  },
  comparar_con_modelo: {
    no_asesorada: `En una cartera no asesorada Hedge no la compara con la cartera modelo de su perfil, porque sería una recomendación personalizada. ${SI_NO_ASESORADA}`,
  },
  simular_operacion: {
    discrecional: `En una cartera de gestión discrecional el cliente no da órdenes: las decide el gestor dentro del mandato. ${SI_DISCRECIONAL}`,
  },
};

/** Un cliente que invierte por su cuenta no tiene gestor ni visión de la casa: qué le contesta Faro y qué sí puede hacer. */
const POR_SU_CUENTA = 'Este cliente usa Hedge por su cuenta, sin gestor ni asesoramiento: no hay nadie a quien pasarle la pregunta ni una visión de la casa que contarle. Lo que sí puede hacer Hedge: enseñarle sus posiciones, su rentabilidad y sus impuestos, calcular lo que costaría una operación que él plantee (simular_operacion) y explicarle cómo le afecta un tema de mercado (como_me_afecta). Las decisiones son suyas.';

/**
 * Herramientas que se pueden usar en al menos una cartera del cliente, con las restricciones por cartera en la descripción.
 * `historial`: si hay conversaciones guardadas (la web); por MCP, no.
 */
export function catalogo(ficha: FichaCliente, controles: Contexto['controles'] = {}, op: { historial?: boolean } = {}) {
  if (controles.pausado) return [];
  return HERRAMIENTAS.filter((h) => !(h.soloConHistorial && !op.historial) && !(h.control && controles[h.control] === false) && !(h.soloBancaPrivada && porSuCuenta(ficha)) && !(h.soloConInforme && !ficha.carteras.some((k) => k.conInforme)) && !(h.soloConMovimientos && !ficha.carteras.some((k) => k.conMovimientos)) && !(h.soloVariasEntidades && !variasEntidades(ficha)))
    .map((h) => {
      const si = ficha.carteras.filter((k) => h.servicios.includes(k.servicio));
      if (!si.length) return null;
      const no = ficha.carteras.filter((k) => !h.servicios.includes(k.servicio));
      const descripcion = no.length ? `${h.descripcion} Solo en: ${si.map((k) => k.id).join(', ')}.` : h.descripcion;
      return { nombre: h.nombre, descripcion, esquema: z.toJSONSchema(h.entrada, { target: 'draft-2020-12' }) as Record<string, unknown> };
    })
    .filter((x) => x !== null);
}

export function resolverCartera(ficha: FichaCliente, id: string | undefined, modo: HerramientaAlguna['porCartera']): CarteraInfo | undefined {
  if (id) {
    const k = ficha.carteras.find((x) => x.id === id);
    // Una cartera de otro cliente responde igual que una que no existe.
    if (!k) throw new ErrorHerramienta('no_encontrada', `No hay ninguna cartera "${id}". Las carteras del cliente son: ${ficha.carteras.map((x) => x.id).join(', ')}.`);
    return k;
  }
  if (modo === 'opcional') return undefined;
  if (ficha.carteras.length === 1) return ficha.carteras[0];
  throw new ErrorHerramienta('entrada_invalida', `El cliente tiene varias carteras: indica cuál (${ficha.carteras.map((k) => `${k.id}, ${NOMBRE_SERVICIO[k.servicio]}`).join('; ')}).`);
}

/**
 * Única puerta de entrada a las herramientas, para el chat y para el servidor MCP.
 * Comprueba la entrada, que la cartera es del cliente de la sesión, el tipo de servicio y los interruptores del gestor.
 * Nunca lanza: devuelve un resultado con ok = false que el modelo puede explicar.
 */
export async function ejecutarHerramienta(nombre: string, entrada: unknown, ctx: Contexto): Promise<ResultadoHerramienta> {
  const fallo = (motivo: Extract<ResultadoHerramienta, { ok: false }>['motivo'], mensaje: string): ResultadoHerramienta => ({ ok: false, herramienta: nombre, motivo, mensaje });
  const h = HERRAMIENTAS.find((x) => x.nombre === nombre);
  if (!h) return fallo('no_encontrada', `No existe la herramienta ${nombre}.`);
  if (ctx.controles?.pausado) return fallo('no_permitida', 'El gestor ha pausado Hedge para este cliente. Puede seguir hablando con su gestor.');
  if (h.control && ctx.controles?.[h.control] === false) return fallo('no_permitida', 'El gestor ha desactivado esta función de Hedge para este cliente.');
  if (h.soloConHistorial && !ctx.historial) return fallo('no_permitida', 'Aquí no se guardan las conversaciones: no hay nada anterior que mirar.');
  // El texto que llega de fuera (el modelo, un asistente por MCP), sin lo que la base no guarda.
  const e = h.entrada.safeParse(limpiarTextos(entrada ?? {}));
  if (!e.success) return fallo('entrada_invalida', e.error.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; '));
  try {
    const entera = await ctx.datos.cliente(ctx.cliente);
    if (!entera) return fallo('no_encontrada', 'No hay datos de este cliente.');
    // Cuando mira la entidad, lo que el cliente tiene en otra no existe (decisión 77).
    const ficha = ctx.soloDeLaEntidad ? soloDeLaEntidad(entera) : entera;
    if (h.soloBancaPrivada && porSuCuenta(ficha)) return fallo('no_permitida', POR_SU_CUENTA);
    if (h.soloVariasEntidades && !variasEntidades(ficha)) return fallo('no_permitida', 'Solo tiene carteras en una entidad: el resumen de su cartera ya lo dice todo.');
    const datosEntrada = e.data as { cartera?: string };
    const cartera = resolverCartera(ficha, datosEntrada.cartera, h.porCartera);
    if (cartera && !h.servicios.includes(cartera.servicio)) {
      return fallo('no_permitida', POR_QUE[h.nombre]?.[cartera.servicio] ?? `Esta función no está disponible en una cartera ${NOMBRE_SERVICIO[cartera.servicio]}.`);
    }
    const r = await h.ejecutar(e.data, { ...ctx, ficha, ...(cartera ? { cartera } : {}) });
    return { ok: true, herramienta: nombre, ...r };
  } catch (err) {
    if (err instanceof ErrorHerramienta) return fallo(err.motivo, err.message);
    return fallo('error', `Error interno al calcular: ${err instanceof Error ? err.message : String(err)}`);
  }
}
