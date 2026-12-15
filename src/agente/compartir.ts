import Decimal from 'decimal.js';
import { ejecutarHerramienta, FuentesCliente } from '../herramientas';
import { type Controles, type Datos, ErrorHerramienta, type RespuestaCompartidaHilo, soloDeLaEntidad } from '../herramientas/tipos';
import { afirmacionesFalsas, comoSeLee, extraerNumeros, recomendacionesPersonales } from './auditor';
import { CON_EFECTOS, type Recibo } from './recibo';

/**
 * La gestora comparte con su cliente una respuesta de su Hedge (decisión 84). Lo hace ella con un botón, como el aviso
 * (decisión 79): Hedge no comparte nada por su cuenta. Llega por el hilo, dentro de Hedge, sin enlace público (lo pidió el
 * usuario): queda en `historial` quién compartió qué y cuándo, y no puede acabar en manos de un tercero por error.
 *
 * Lo que decide el código, no la pantalla:
 * 1. Una respuesta de un solo cliente, y que sea suyo. La que mira a varios («¿quién tiene Repsol?») enseñaría datos de otros.
 * 2. Solo lo que el cliente podría haber visto por sí mismo: cada consulta de la respuesta se repite como el cliente, por su
 *    guardián (su tipo de servicio, su canal, sus interruptores) y solo con lo que tiene en la entidad. Si el guardián se la
 *    niega (las notas privadas de la gestora, lo que le cuesta entender, una herramienta que él no tiene), no se comparte,
 *    y a la gestora se le dice por qué.
 * 3. Cada cifra citada tiene que salir igual al repetirla. Así le llega comprobada, con su fuente en palabras.
 * 4. Lo que recomienda algo no llega a quien no tiene una cartera asesorada, y la nota de la gestora no puede decir que algo
 *    se ha hecho ni llevar cifras que no estén en la respuesta.
 */

export const MAX_NOTA_COMPARTIR = 600;
const SECRETO = /\b(contrase[nñ]a|password|pin|cvv)\b|\bES\d{2}[\s\d]{20,}/i;

export interface ParaCompartir {
  gestor: string;
  /** Los clientes de esa gestora. */
  clientes: string[];
  recibo: Recibo;
  /** La pregunta que hizo de verdad (la guarda el servidor). */
  pregunta: string | null;
  /** Una línea suya encima («Te lo paso para la reunión del lunes»). */
  nota?: string | undefined;
  /** Los interruptores de ese cliente (pausa, fiscalidad, proponer), si los hay. */
  controles?: ((cliente: string) => Controles | undefined | Promise<Controles | undefined>) | undefined;
  /** Cómo se llama ese cliente, para los mensajes a la gestora. Sin ella, su alias. */
  nombre?: ((cliente: string) => string | undefined) | undefined;
}

export interface ListaParaCompartir {
  cliente: string;
  compartida: RespuestaCompartidaHilo;
  nota: string | null;
}

/** Lo que solo ve la gestora, dicho en claro. */
const SOLO_GESTORA: Record<string, string> = {
  preparar_reunion: 'la hoja de la reunión, con tus notas',
  memoria_cliente: 'tus notas y lo que le has prometido',
  mis_compromisos: 'tus compromisos',
  oportunidades_fiscales: 'las oportunidades fiscales de tus clientes',
  mensajes_clientes: 'los mensajes de tus clientes',
  todas_mis_entidades: 'lo que tiene en otra entidad',
};

/** ¿Aparece ese nombre (o alias) en el texto, como palabra entera y sin mirar mayúsculas ni tildes? */
function nombra(texto: string, nombre: string | undefined): boolean {
  const plano = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const n = nombre ? plano(nombre).replace(/[.\s]+$/, '').trim() : '';
  if (n.length < 3) return false;
  const t = plano(texto);
  for (let i = t.indexOf(n); i >= 0; i = t.indexOf(n, i + 1)) {
    const antes = t[i - 1] ?? ' ';
    const despues = t[i + n.length] ?? ' ';
    if (!/[\p{L}\p{N}-]/u.test(antes) && !/[\p{L}\p{N}-]/u.test(despues)) return true;
  }
  return false;
}

const no = (mensaje: string): never => {
  throw new ErrorHerramienta('no_permitida', mensaje);
};

/** Comprueba que se puede compartir y prepara lo que le llegará al cliente. No envía nada. */
export async function prepararCompartir(datos: Datos, a: ParaCompartir): Promise<ListaParaCompartir> {
  const r = a.recibo;
  if (!('gestor' in r.quien) || r.quien.gestor !== a.gestor) no('Esa respuesta no es tuya.');
  if (!r.llamadas.length || !r.cifras.length) no('Esa respuesta no lleva cifras de un cliente: no hay nada que compartir con él.');
  const hizo = r.llamadas.find((l) => CON_EFECTOS.has(l.nombre));
  if (hizo) no('Esa respuesta hizo algo (un borrador, una nota, un acta): no se puede repetir, así que no se comparte.');
  // 1. De un solo cliente, y suyo.
  const de = [...new Set(r.llamadas.map((l) => (l.entrada as { cliente?: unknown } | null)?.cliente).map((c) => (typeof c === 'string' ? c : null)))];
  if (de.includes(null) || de.length !== 1) no('Esa respuesta mira a varios clientes o a toda tu cartera de clientes: compartirla enseñaría datos de otros.');
  const cliente = de[0]!;
  if (!a.clientes.includes(cliente)) no('Solo puedes compartir con tus clientes.');
  const entera = await datos.cliente(cliente);
  if (!entera) no('No encuentro a ese cliente.');
  const ficha = soloDeLaEntidad(entera!);
  const nombre = a.nombre?.(cliente) ?? cliente;
  // El texto no puede nombrar a otro cliente suyo, aunque todas las consultas sean de este: lo que el modelo recuerda de
  // una pregunta anterior («como el Cliente B, que también tiene Repsol») no pasa por ninguna consulta de esta respuesta.
  const otro = a.clientes.filter((c) => c !== cliente).find((c) => nombra(r.texto, c) || nombra(r.texto, a.nombre?.(c)));
  if (otro) no(`Esa respuesta nombra a otro cliente (${a.nombre?.(otro) ?? otro}): compartirla enseñaría algo suyo a ${nombre}.`);
  // 2 y 3. Cada consulta, repetida como el cliente y por su guardián; cada cifra citada, igual.
  const controles = await a.controles?.(cliente);
  const ctx = { datos, cliente, soloDeLaEntidad: true, ...(r.hoy ? { hoy: r.hoy } : {}), ...(controles ? { controles } : {}) };
  const rehechas = [];
  for (const l of r.llamadas) {
    const { cliente: _, ...entrada } = l.entrada as Record<string, unknown>;
    const res = await ejecutarHerramienta(l.nombre, entrada, ctx).catch(() => null);
    if (!res || !res.ok) {
      const que = SOLO_GESTORA[l.nombre] ?? l.nombre.replace(/_/g, ' ');
      // Una herramienta que el cliente no tiene, o una que su guardián le niega (su servicio, sus interruptores).
      throw new ErrorHerramienta('no_permitida', !res || res.motivo === 'no_encontrada'
        ? `Esta respuesta lleva algo que solo ves tú (${que}): ${nombre} no lo puede ver por su cuenta. No se comparte.`
        : `${nombre} no puede ver esto por su cuenta (${que}): ${res.mensaje} No se comparte.`);
    }
    rehechas.push(res.cifras);
  }
  const fuentes = await FuentesCliente.crear(datos, ficha);
  const cifras: RespuestaCompartidaHilo['cifras'] = [];
  const vistas = new Set<string>();
  for (const c of r.cifras) {
    const ahora = rehechas[c.llamada]?.[c.puesto];
    // En el Hedge de la gestora cada cifra de un cliente lleva su alias delante; vista por él, no.
    if (!ahora || (ahora.id !== c.id && `${cliente}.${ahora.id}` !== c.id) || ahora.valor !== c.valor || ahora.unidad !== c.unidad) {
      no('Sus datos han cambiado desde esta respuesta, o no salen igual vistos como él. Pregúntalo otra vez y comparte la nueva.');
    }
    const clave = `${ahora!.id}|${c.valor}`;
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    cifras.push({ id: ahora!.id, etiqueta: ahora!.etiqueta, valor: c.valor, unidad: c.unidad, fuentes: fuentes.explicar(ahora!), ...(ahora!.calculo ? { calculo: ahora!.calculo } : {}) });
  }
  // 4. Las barreras del aviso: una recomendación solo llega a quien tiene una cartera asesorada.
  const nota = a.nota?.trim() || null;
  if (nota && nota.length > MAX_NOTA_COMPARTIR) throw new ErrorHerramienta('entrada_invalida', `La nota es demasiado larga: como mucho, ${MAX_NOTA_COMPARTIR} caracteres.`);
  if (nota && SECRETO.test(nota)) throw new ErrorHerramienta('entrada_invalida', 'La nota parece llevar una contraseña o un número de cuenta: no se envía por aquí.');
  const recomienda = recomendacionesPersonales(`${r.texto}\n${nota ?? ''}`);
  if (recomienda.length && !ficha.carteras.some((k) => k.servicio === 'asesorada')) {
    no(`Lo que compartes recomienda algo («${recomienda[0]}») y ${nombre} no tiene una cartera asesorada: sería una recomendación personalizada.`);
  }
  if (nota) {
    const hecho = afirmacionesFalsas(nota, 'cliente');
    if (hecho.length) no(`La nota dice que algo ya está hecho («${hecho[0]}»). Las operaciones se hacen en el banco y las confirma el siguiente extracto: quítalo.`);
    // Una cifra en la nota tiene que ser una de las de la respuesta: las demás no las ha comprobado nadie.
    const esSuya = (n: { valor: Decimal; unidad: string | null }) => cifras.some((c) => c.unidad === n.unidad && n.valor.abs().minus(new Decimal(c.valor).abs()).abs().lt('0.05'));
    const suelta = extraerNumeros(comoSeLee(nota)).find((n) => (n.unidad === 'EUR' || n.unidad === '%' || n.unidad === 'pp') && !esSuya(n));
    if (suelta) no(`La nota lleva una cifra («${suelta.texto}») que no está en la respuesta. Quítala o pregúntasela a Hedge y comparte esa respuesta.`);
  }
  return { cliente, nota, compartida: { recibo: r.id, pregunta: a.pregunta?.slice(0, 500) ?? null, texto: r.texto, cifras, comprobada: new Date().toISOString() } };
}

/** Comparte la respuesta: un mensaje de la gestora en un hilo con su cliente, con la respuesta dentro. */
export async function compartirConCliente(datos: Datos, a: ParaCompartir): Promise<{ cliente: string; hilo: string; nota: string | null }> {
  if (!datos.compartir) throw new ErrorHerramienta('no_permitida', 'Aquí no se puede compartir con los clientes.');
  const p = await prepararCompartir(datos, a);
  const { id } = await datos.compartir({ gestor: a.gestor, cliente: p.cliente, texto: p.nota ?? 'Te comparto esta respuesta de Hedge sobre tu cartera.', compartida: p.compartida });
  return { cliente: p.cliente, hilo: id, nota: p.nota };
}
