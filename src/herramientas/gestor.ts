import Decimal from 'decimal.js';
import { z } from 'zod';
import { CERO, D, NORMA_COMPENSACION, NORMA_TRASPASO, normaRecompra, resumenFiscal } from '../motor';
import { cargarCartera } from './cartera';
import { excel, norma, pdf, Registro } from './cifras';
import { visionComite, vistaDe } from './comite';
import { COMPLEJO, PRUDENTES } from './idoneidad';
import { PERFILES } from '../ingesta/comun';
import { pct } from '../formato';
import { compararConModelo, fiscalidad, movimientos, posiciones, rentabilidad, resumenCartera } from './consulta';
import { eventos } from './eventos';
import { cuandoTexto, MODOS } from './agenda';
import { compararProductos, costesCartera, fichaProducto } from './fichas';
import { informeDelBanco } from './informe-banco';
import { escenariosBanco, vigilar } from './escenarios';
import { borradorRenta, cierreFiscal } from './renta';
import { compromisosDelCliente, memoriaDe } from './memoria';
import { glosarioDe } from './glosario';
import { analizarFondo, buscarEnFondo, estiloFondo, fondoFrenteIndice, solapamientoFondos } from './fondos';
import { calendarioRentas, costesEnElTiempo, exposicionDivisas, rentabilidadReal } from './analisis';
import { semaforoRecompra } from './recompra';
import { actaReunion, acuerdoEntrada, cerrarActa, MAX_ACUERDOS, verActa } from './acta';
import { dudasRecientes } from './dudas';
import { buscarEnInformes, DESCRIPCION_BUSCAR, ENTRADA_BUSCAR } from './informes';
import { resolverCartera } from './guardian';
import { simularOperacion } from './simulacion';
import { planAlModelo } from './plan';
import { AVISO_TEMA, ENTRADA_TEMA, exposicion, temasPedidos, vistaDelBanco } from './temas';
import {
  type Cifra, type Datos, ErrorHerramienta, type Evidencia, type FichaCliente, type HerramientaAlguna, type ResultadoHerramienta, type Servicio, type Clase, soloDeLaEntidad,
} from './tipos';

/**
 * El Faro de la gestora: las mismas reglas (cifras del motor, con su fuente; nunca ejecuta ni envía nada), sobre todos sus clientes.
 * Es una puerta aparte de la del cliente: la gestora es la profesional y puede analizar cualquier cartera de las suyas, también
 * simular en la discrecional, donde decide ella. Los interruptores que pone a Faro con sus clientes no la limitan a ella.
 */
export interface ContextoGestor {
  datos: Datos;
  /** Alias de la gestora. */
  gestor: string;
  /** Sus clientes: solo puede ver estos. */
  clientes: string[];
  hoy?: string;
  /** Comprueba que un texto solo cita cifras con origen (el auditor del bucle): devuelve las que no lo tienen. */
  comprobar?: (texto: string) => string[];
}

interface HerramientaGestor<E extends z.ZodObject = z.ZodObject> {
  nombre: string;
  descripcion: string;
  entrada: E;
  ejecutar(e: z.infer<E>, ctx: ContextoGestor): Promise<{ datos: Record<string, unknown>; cifras: Cifra[]; avisos: string[] }>;
}
const herramienta = <E extends z.ZodObject>(h: HerramientaGestor<E>) => h as unknown as HerramientaGestor;

/** Umbral de desvío en renta variable frente al modelo para marcar una cartera fuera de perfil (el mismo que las alertas). */
export const UMBRAL_FUERA_DE_PERFIL = 10;

const cliente = z.string().describe('Alias del cliente (ver mis_clientes)');

/** Las cifras de un cliente llevan su alias delante: así no se confunden las de dos clientes con el mismo id. */
const conAlias = (alias: string, cifras: Cifra[]) => cifras.map((c) => ({ ...c, id: `${alias}.${c.id}` }));

async function fichaDe(ctx: ContextoGestor, alias: string): Promise<FichaCliente> {
  // Un cliente de otro gestor responde igual que uno que no existe.
  const ficha = ctx.clientes.includes(alias) ? await ctx.datos.cliente(alias) : null;
  if (!ficha) throw new ErrorHerramienta('no_encontrada', `No llevas a ningún cliente «${alias}». Tus clientes son: ${ctx.clientes.join(', ')}.`);
  // Lo que el cliente tiene en otra entidad es suyo: la gestora no lo ve (decisión 77).
  return soloDeLaEntidad(ficha);
}

/** Ejecuta una herramienta del cliente para la gestora, con la cartera resuelta igual que en el chat del cliente. */
async function enCliente(ctx: ContextoGestor, alias: string, h: HerramientaAlguna, entrada: Record<string, unknown>) {
  const ficha = await fichaDe(ctx, alias);
  const e = h.entrada.parse(entrada) as { cartera?: string };
  const cartera = resolverCartera(ficha, e.cartera, h.porCartera);
  const r = await h.ejecutar(e, { datos: ctx.datos, cliente: alias, ficha, ...(cartera ? { cartera } : {}), ...(ctx.hoy ? { hoy: ctx.hoy } : {}) });
  return { ...r, cifras: conAlias(alias, r.cifras) };
}

/**
 * Lo que la gestora le prometió a un cliente, con sus cifras. Los objetivos del cliente son suyos (decisión 70): la
 * gestora no los ve, ni en la consola ni por sus herramientas.
 */
async function compromisosCon(ctx: ContextoGestor, alias: string) {
  const ficha = await fichaDe(ctx, alias);
  const r = await compromisosDelCliente({ datos: ctx.datos, cliente: alias, ficha, ...(ctx.hoy ? { hoy: ctx.hoy } : {}) });
  return { compromisos: r.compromisos as Obj[], cifras: conAlias(alias, r.cifras) };
}

/** Las herramientas del cliente, con el cliente como un campo más. */
const DEL_CLIENTE = [resumenCartera, posiciones, movimientos, rentabilidad, fiscalidad, compararConModelo, simularOperacion, eventos, visionComite];
const envolver = (h: HerramientaAlguna) => herramienta({
  nombre: h.nombre,
  descripcion: `${h.descripcion} Indica el cliente.`,
  entrada: (h.entrada as unknown as z.ZodObject).extend({ cliente }),
  async ejecutar(e, ctx) {
    const { cliente: alias, ...resto } = e as { cliente: string } & Record<string, unknown>;
    return enCliente(ctx, alias, h, resto);
  },
});
const envueltas = DEL_CLIENTE.map(envolver);
/** Añadidas después: al final del catálogo, para no romper la caché del prompt. */
const informeDelBancoCliente = envolver(informeDelBanco);
const escenariosCliente = envolver(escenariosBanco);
const rentaCliente = envolver(borradorRenta);
const cierreCliente = envolver(cierreFiscal);
/** Datos de fuera y en el tiempo (decisión 67), de un cliente. */
const DE_FUERA = [rentabilidadReal, exposicionDivisas, calendarioRentas, costesEnElTiempo].map(envolver);
/** Decisión 71 en adelante: lo nuevo del cliente que también sirve a la gestora, con el cliente como un campo más. */
const DESPUES = [semaforoRecompra, actaReunion].map(envolver);

const misClientes = herramienta({
  nombre: 'mis_clientes',
  descripcion:
    'Todos tus clientes de un vistazo: perfil, cada cartera con su tipo de servicio y valor, la renta variable frente a la cartera modelo de su perfil (fuera de perfil si se separa 10 puntos o más en una asesorada o discrecional; en una no asesorada solo se informa) y los mensajes que tienes sin leer o por contestar. Úsala primero para preguntas sobre varios clientes.',
  entrada: z.object({}),
  async ejecutar(_e, ctx) {
    const r = new Registro('gestor');
    const cifras: Cifra[] = [];
    const avisos: string[] = [];
    const hilos = await ctx.datos.hilos();
    let total = CERO;
    const evTotal: Evidencia[] = [];
    const lista = [];
    for (const alias of ctx.clientes) {
      const ficha = await fichaDe(ctx, alias);
      const res = await enCliente(ctx, alias, resumenCartera, {});
      cifras.push(...res.cifras);
      avisos.push(...res.avisos.map((a) => `${alias}: ${a}`));
      const filas = (res.datos as { carteras: { id: string; valor?: string; fechaDatos?: string; sinDatos?: boolean }[] }).carteras;
      const carteras = [];
      for (const k of ficha.carteras) {
        const f = filas.find((x) => x.id === k.id);
        let rv: { cartera: string; modelo: string; desvio: string } | null = null;
        if (await ctx.datos.movimientos(k.id)) {
          const comp = await enCliente(ctx, alias, compararConModelo, { cartera: k.id });
          cifras.push(...comp.cifras);
          rv = (comp.datos as { clases: { clase: string; cartera: string; modelo: string; desvio: string }[] }).clases.find((c) => c.clase === 'renta_variable') ?? null;
        }
        if (f?.valor) {
          total = total.add(D(f.valor));
          evTotal.push(...res.cifras.filter((c) => c.id === `${alias}.resumen.${k.id}.valor`).flatMap((c) => c.evidencias));
        }
        carteras.push({
          id: k.id, nombre: k.nombre, servicio: k.servicio, servicioSupuesto: k.servicioSupuesto, valor: f?.valor ?? null, fechaDatos: f?.fechaDatos ?? null,
          ...(rv
            ? {
              rentaVariable: { cartera: rv.cartera, modelo: rv.modelo, desvio: rv.desvio },
              // En una no asesorada el banco no le recomienda nada: el desvío se enseña, pero no se marca como fuera de perfil.
              fueraDePerfil: k.servicio !== 'no_asesorada' && Math.abs(Number(rv.desvio)) >= UMBRAL_FUERA_DE_PERFIL,
              ...(k.servicio === 'no_asesorada' ? { nota: 'No asesorada: el desvío es informativo; el banco no le recomienda acercarse al modelo.' } : {}),
            }
            : { rentaVariable: null, nota: 'Sin movimientos: no se compara con el modelo.' }),
        });
      }
      const suyos = hilos.filter((h) => h.cliente === alias);
      lista.push({
        cliente: alias, perfil: ficha.perfil, carteras,
        mensajes: { sinLeer: suyos.filter((h) => h.estado === 'nuevo').length, porContestar: suyos.filter((h) => h.estado === 'nuevo' || h.estado === 'visto').length },
      });
    }
    return {
      datos: {
        clientes: lista,
        patrimonio: r.eur('patrimonio', 'Patrimonio de todos tus clientes con Hedge', total, evTotal, 'suma de las carteras, cada una a la fecha de sus datos'),
        umbralFueraDePerfilPp: UMBRAL_FUERA_DE_PERFIL,
      },
      cifras: [...cifras, ...r.cifras],
      avisos: [...new Set(avisos)],
    };
  },
});

const ESTADOS_PENDIENTES = new Set(['nuevo', 'visto']);

const mensajesClientes = herramienta({
  nombre: 'mensajes_clientes',
  descripcion:
    'Lo que tus clientes te han dicho a través de Hedge: propuestas (con lo que calculó el motor y su idoneidad) y consultas, con su estado (nuevo, visto, respondido, confirmado por el extracto) y la conversación. Por defecto, las pendientes de contestar.',
  entrada: z.object({ todos: z.boolean().optional().describe('También las ya respondidas y confirmadas'), cliente: cliente.optional() }),
  async ejecutar(e, ctx) {
    if (e.cliente) await fichaDe(ctx, e.cliente);
    const hilos = (await ctx.datos.hilos(e.cliente ? { cliente: e.cliente } : {}))
      .filter((h) => ctx.clientes.includes(h.cliente) && (e.todos || ESTADOS_PENDIENTES.has(h.estado)));
    const cifras: Cifra[] = [];
    const datos = hilos.map((h) => {
      if (h.propuesta) cifras.push(...conAlias(h.cliente, h.propuesta.cifras));
      const p = h.propuesta?.datos as { operaciones?: unknown; idoneidad?: { idonea: boolean; comprobaciones: { resultado: string; texto: string }[] } } | undefined;
      return {
        hilo: h.id, cliente: h.cliente, cartera: h.cartera, tipo: h.tipo, motivo: h.motivo, estado: h.estado, creado: h.creado,
        mensajes: h.mensajes.slice(-6).map((m) => ({ de: m.de, texto: m.texto, cuando: m.cuando })),
        ...(p ? { propuesta: { operaciones: p.operaciones, idoneidad: p.idoneidad } } : {}),
        ...(h.cita ? { cita: { cuando: cuandoTexto(h.cita.inicio), inicio: h.cita.inicio, fin: h.cita.fin, modo: h.cita.modo, tema: h.cita.tema, estado: h.cita.estado } } : {}),
        ...(h.borrador ? { borradorPreparado: true } : {}),
      };
    });
    return {
      datos: { hilos: datos },
      cifras,
      avisos: hilos.length ? [] : [e.todos ? 'No hay mensajes de tus clientes.' : 'No tienes mensajes pendientes de contestar.'],
    };
  },
});

const borradorRespuesta = herramienta({
  nombre: 'borrador_respuesta',
  descripcion:
    'Deja preparada en un hilo una respuesta para que la gestora la revise y la envíe ella. No se envía al cliente. El texto va dirigido al cliente, en segunda persona, sin jerga; solo puede citar cifras que hayan devuelto las herramientas en esta conversación.',
  entrada: z.object({ hilo: z.string().describe('Id del hilo (ver mensajes_clientes)'), texto: z.string().min(1).max(1200) }),
  async ejecutar(e, ctx) {
    const h = (await ctx.datos.hilos()).find((x) => x.id === e.hilo && ctx.clientes.includes(x.cliente));
    if (!h) throw new ErrorHerramienta('no_encontrada', `No hay ningún hilo «${e.hilo}» de tus clientes.`);
    const huerfanos = ctx.comprobar?.(e.texto) ?? [];
    if (huerfanos.length) {
      throw new ErrorHerramienta('entrada_invalida', `Estas cifras del borrador no salen de ninguna herramienta: ${huerfanos.join(', ')}. Calcúlalas antes con una herramienta o quítalas.`);
    }
    await ctx.datos.guardarBorrador(h.id, e.texto.trim());
    return { datos: { hilo: h.id, cliente: h.cliente, preparado: true, enviado: false }, cifras: [], avisos: ['Preparado, no enviado: la gestora lo verá en el hilo para revisarlo y enviarlo.'] };
  },
});

/** Minúsculas, sin tildes y sin signos: «S&P 500» y «s p 500» casan. */
const normal = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Zonas que los fondos no escriben como las dice la gente. */
const SINONIMOS: [RegExp, string[]][] = [
  [/^(ee ?uu|estados unidos|usa|eeuu|america|norteamerica)$/, ['u s', 's p 500', 'usa', 'america', 'nasdaq']],
  [/^(europa|europe|eurozona)$/, ['europe', 'european', 'euro stoxx', 'eurozone', 'europa']],
  [/^(japon|japan)$/, ['japan', 'japon', 'topix', 'nikkei']],
  [/^(emergentes|mercados emergentes|emerging)$/, ['emerging', 'emergentes']],
];

const quienTiene = herramienta({
  nombre: 'quien_tiene',
  descripcion:
    'Qué clientes tienen un producto o una clase de activo, con su valor y su peso en cada cartera. Busca por ISIN, por palabras del nombre (por ejemplo «S&P 500», «MSCI World», «oro») o por clase (renta_variable, renta_fija, liquidez, alternativos, oro). Para cruzar con un cambio del comité, llama antes a vision_comite.',
  entrada: z.object({ busca: z.string().min(2).describe('ISIN, palabras del nombre o clase de activo') }),
  async ejecutar(e, ctx) {
    const r = new Registro('quien_tiene');
    const avisos: string[] = [];
    const q = normal(e.busca);
    // «EE. UU.» no sale así en los nombres de los fondos: se buscan también sus formas habituales, y se dice.
    const alternativas = SINONIMOS.find(([re]) => re.test(q))?.[1] ?? [q];
    if (alternativas[0] !== q) avisos.push(`«${e.busca}» se ha buscado como: ${alternativas.join(', ')} (supuesto: por el nombre del producto).`);
    const palabraEn = (p: string, n: string) => n.split(' ').includes(p) || (p.length >= 3 && n.includes(p));
    const casa = (nombre: string, isin?: string, clase?: string) => {
      const n = normal(nombre);
      return (isin && isin.toLowerCase() === q.replace(/ /g, '')) || (clase && normal(clase) === q)
        || alternativas.some((alt) => alt.split(' ').every((p) => palabraEn(p, n)));
    };
    const hay = [];
    const evTotal: Evidencia[] = [];
    let total = CERO;
    for (const alias of ctx.clientes) {
      const ficha = await fichaDe(ctx, alias);
      for (const k of ficha.carteras) {
        const sub = { datos: ctx.datos, cliente: alias, ficha, cartera: k };
        if (await ctx.datos.movimientos(k.id)) {
          const c = await cargarCartera(sub);
          for (const p of c.val.posiciones.filter((x) => casa(x.nombre, x.isin, x.clase))) {
            const ev = c.evidenciaPosicion(p.isin);
            const id = `${alias}.${k.id}.${p.isin}`;
            hay.push({
              cliente: alias, cartera: k.id, servicio: k.servicio, producto: p.nombre, isin: p.isin, clase: p.clase, fechaDatos: c.st.fechaUltimoMovimiento,
              valor: r.eur(`${id}.valor`, `Valor de ${p.nombre} (${alias})`, p.valor, ev),
              peso: r.pct(`${id}.peso`, `Peso de ${p.nombre} en la cartera de ${alias}`, p.peso, [c.todas]),
              latente: r.eur(`${id}.latente`, `Plusvalía latente de ${p.nombre} (${alias})`, p.latente, ev, 'valor − coste FIFO'),
            });
            total = total.add(p.valor);
            evTotal.push(...ev);
          }
        } else {
          const u = (await ctx.datos.valoraciones(k.id)).at(-1);
          (u?.posiciones ?? []).forEach((p, i) => {
            if (!casa(p.producto, undefined, p.grupo ?? undefined)) return;
            const ev = [pdf(u!.fichero, p.pagina)];
            const id = `${alias}.${k.id}.${i}`;
            hay.push({
              cliente: alias, cartera: k.id, servicio: k.servicio, producto: p.producto, grupo: p.grupo, fechaDatos: p.fecha,
              valor: r.eur(`${id}.valor`, `Valor de ${p.producto} (${alias})`, p.valor, ev),
              peso: r.pctDirecto(`${id}.peso`, `Peso de ${p.producto} en la ${k.nombre}`, p.pesoPct, ev),
            });
            total = total.add(D(p.valor));
            evTotal.push(...ev);
          });
          if (u?.posiciones?.length) avisos.push(`${k.nombre} (${alias}): el informe del banco no trae ISIN; se busca por el nombre y el grupo del informe.`);
        }
      }
    }
    if (!hay.length) avisos.unshift(`Ningún cliente tiene nada que case con «${e.busca}». Prueba con otras palabras del nombre o con el ISIN.`);
    return {
      datos: { busca: e.busca, posiciones: hay, ...(hay.length ? { total: r.eur('total', `Valor total de lo que casa con «${e.busca}»`, total, evTotal, 'suma de las posiciones') } : {}) },
      cifras: r.cifras,
      avisos: [...new Set(avisos)],
    };
  },
});

const oportunidadesFiscales = herramienta({
  nombre: 'oportunidades_fiscales',
  descripcion:
    'Clientes con ganancias realizadas en el año que podrían compensar con pérdidas latentes (o con saldo negativo que podrían aprovechar realizando ganancias), cartera a cartera, con los plazos de la regla de recompra. Es información para la gestora, no una orden.',
  entrada: z.object({ anio: z.number().int().min(2000).max(2100).optional().describe('Por defecto, el año de hoy'), cliente: cliente.optional() }),
  async ejecutar(e, ctx) {
    const anio = e.anio ?? Number((ctx.hoy ?? new Date().toISOString()).slice(0, 4));
    const r = new Registro(`oportunidades.${anio}`);
    const avisos: string[] = [];
    const lista = [];
    for (const alias of e.cliente ? [e.cliente] : ctx.clientes) {
      const ficha = await fichaDe(ctx, alias);
      for (const k of ficha.carteras) {
        if (!(await ctx.datos.movimientos(k.id))) {
          avisos.push(`${k.nombre} (${alias}): sin movimientos no se conocen las ganancias realizadas ni el coste; no se puede calcular.`);
          continue;
        }
        const c = await cargarCartera({ datos: ctx.datos, cliente: alias, ficha, cartera: k });
        const rf = resumenFiscal(c.st, anio);
        const id = `${alias}.${k.id}`;
        const evVentas = excel(c.fichero, rf.ventas.flatMap((v) => v.fuente.filas));
        const perdidas = c.val.posiciones.filter((p) => p.latente.lt(0));
        const ganancias = c.val.posiciones.filter((p) => p.latente.gt(0));
        const sumaPerdidas = perdidas.reduce((t, p) => t.add(p.latente), CERO).neg();
        const sumaGanancias = ganancias.reduce((t, p) => t.add(p.latente), CERO);
        const fila: Record<string, unknown> = {
          cliente: alias, cartera: k.id, servicio: k.servicio, fechaDatos: c.st.fechaUltimoMovimiento,
          saldoRealizado: r.eur(`${id}.saldo`, `Ganancias menos pérdidas realizadas en ${anio} (${alias})`, rf.saldo, [evVentas, norma(NORMA_COMPENSACION)]),
        };
        const posicion = (p: (typeof perdidas)[number]) => {
          const ficha = c.productos[p.isin]!;
          return {
            producto: p.nombre, isin: p.isin, tipo: ficha.tipo,
            latente: r.eur(`${id}.${p.isin}.latente`, `Plusvalía latente de ${p.nombre} (${alias})`, p.latente, [...c.evidenciaPosicion(p.isin)], 'valor − coste FIFO'),
            reglaRecompra: normaRecompra(ficha.cotiza),
            ...(ficha.tipo === 'fondo' ? { comoRealizarla: 'reembolso, no traspaso: el traspaso aplaza la ganancia o la pérdida' } : {}),
          };
        };
        if (rf.saldo.gt(0) && perdidas.length) {
          fila.compensable = r.eur(`${id}.compensable`, `Ganancia de ${anio} que podría compensar con pérdidas latentes (${alias})`, Decimal.min(rf.saldo, sumaPerdidas), [evVentas, ...perdidas.flatMap((p) => c.evidenciaPosicion(p.isin)), norma(NORMA_COMPENSACION)], 'el menor entre el saldo realizado y las pérdidas latentes');
          fila.conPerdidas = perdidas.map(posicion);
          lista.push(fila);
        } else if (rf.saldo.lt(0) && ganancias.length) {
          fila.aprovechable = r.eur(`${id}.aprovechable`, `Ganancia que podría realizar en ${anio} sin pagar impuestos (${alias})`, Decimal.min(rf.saldo.neg(), sumaGanancias), [evVentas, ...ganancias.flatMap((p) => c.evidenciaPosicion(p.isin)), norma(NORMA_COMPENSACION)], 'el menor entre el saldo negativo y las ganancias latentes');
          fila.conGanancias = ganancias.map(posicion);
          lista.push(fila);
        }
      }
    }
    if (!lista.length) avisos.push(`En ${anio} no hay ninguna cartera con ganancias realizadas y pérdidas latentes a la vez, ni al revés.`);
    avisos.push(
      `Regla de recompra: si vende con pérdidas y vuelve a comprar el mismo producto dentro del plazo (2 meses si cotiza, 1 año si no; LIRPF art. 33.5.f y g), la pérdida no cuenta hasta que venda lo recomprado.`,
      `En fondos, un traspaso no realiza la ganancia ni la pérdida (${NORMA_TRASPASO}): para usarla hace falta un reembolso.`,
      'Estimación por cartera: la cuota real depende de las demás rentas del cliente y de pérdidas de años anteriores. Los datos de cada cartera llegan hasta su último extracto.',
    );
    return { datos: { anio, carteras: lista }, cifras: r.cifras, avisos };
  },
});

/** La misma búsqueda en los informes del banco que tiene el cliente; no depende de ningún cliente. */
const buscarInformesGestora = herramienta({
  nombre: 'buscar_informes',
  descripcion: DESCRIPCION_BUSCAR,
  entrada: ENTRADA_BUSCAR,
  ejecutar: (e, ctx) => buscarEnInformes(ctx.datos, e.consulta, e.max),
});

/** Qué hacer con cada cliente según el servicio de la cartera expuesta: textos fijos, sin cifras. */
const QUE_HACER: Record<Servicio, string> = {
  asesorada: 'Llámale: repasad cómo le afecta y, si conviene cambiar algo, Hedge prepara la simulación con sus impuestos.',
  discrecional: 'Cuéntale cómo lo está llevando la gestión de su mandato: las decisiones son tuyas.',
  no_asesorada: 'Puedes avisarle de su exposición, sin recomendarle nada: en esta cartera no hay asesoramiento. Si quiere consejo, ofrécele el servicio.',
};

/**
 * «El Brent sube un 3 %. ¿A quién llamo?»: los clientes de la gestora con exposición directa al tema, de más a menos,
 * con sus productos, su peso, qué hacer según el servicio y lo que opina el comité. No predice nada: ordena llamadas.
 */
const aQuienLlamar = herramienta({
  nombre: 'a_quien_llamar',
  descripcion:
    'Ante un tema o una noticia de mercado («el Brent sube un 3 %», «bajan los tipos», «China»), qué clientes tienen exposición directa, de más a menos, con sus productos en euros y en porcentaje, qué hacer con cada uno según el tipo de servicio y lo que opina el comité del banco con su página. No predice nada.',
  entrada: ENTRADA_TEMA,
  async ejecutar(e, ctx) {
    const r = new Registro('a_quien_llamar');
    const temas = await temasPedidos(ctx.datos, e.tema);
    const salida = [];
    for (const t of temas) {
      const con = [];
      const sin: string[] = [];
      for (const alias of ctx.clientes) {
        const ficha = await fichaDe(ctx, alias);
        const x = await exposicion(ctx.datos, ficha, t, r, `${alias}.`);
        if (!x.carteras.length) {
          sin.push(alias);
          continue;
        }
        const servicios = [...new Set(x.carteras.map((k) => k.servicio))];
        con.push({ orden: x.totalDecimal, cliente: alias, carteras: x.carteras, ...(x.total ? { total: x.total, peso: x.peso } : {}), queHacer: servicios.map((s) => QUE_HACER[s]) });
      }
      con.sort((a, b) => b.orden.cmp(a.orden));
      salida.push({
        id: t.id, nombre: t.nombre, porque: t.porque, indirecta: t.indirecta,
        clientes: con.map(({ orden: _, ...c }) => c), sinExposicionDirecta: sin, banco: await vistaDelBanco(ctx.datos, t),
      });
    }
    return { datos: { temas: salida }, cifras: r.cifras, avisos: [AVISO_TEMA, 'Ordenados por lo que tienen expuesto, en euros. Cada cartera, con los datos de su último extracto o informe.'] };
  },
});

/** Lo que tiene un cliente en una divisa, según el reparto por divisa de su informe del banco (de todas sus carteras). */
async function conDivisa(ctx: ContextoGestor, ficha: FichaCliente, divisa: string, r: Registro) {
  for (const k of ficha.carteras) {
    const v = (await ctx.datos.valoraciones(k.id)).at(-1);
    const d = v?.secciones?.distribuciones.find((x) => x.tipo === 'divisa');
    if (!v || !d) continue;
    const f = d.filas.find((x) => new RegExp(`\\b${divisa}\\b`).test(x.etiqueta));
    if (!f || !D(f.valor).gt(0)) return [];
    const ev = [pdf(v.fichero, d.pagina)];
    const servicios = [...new Set(ficha.carteras.map((x) => x.servicio))];
    return [{
      cartera: 'global', nombre: 'todas sus carteras', servicios, producto: f.etiqueta,
      valor: r.eur(`${ficha.alias}.${divisa}.valor`, `En ${divisa} entre todas sus carteras (${ficha.alias})`, f.valor, ev),
      peso: r.pctDirecto(`${ficha.alias}.${divisa}.peso`, `Peso del ${divisa} en su patrimonio (${ficha.alias})`, f.pct, ev),
    }];
  }
  return [];
}

/**
 * El vigía: cada señal de alerta del comité frente al último nivel de mercado, cuánto le falta para cruzar el umbral y,
 * de las que están cruzadas o cerca (o de la que plantee la gestora), qué clientes tocan, con qué productos y qué hacer.
 * Nunca ejecuta: la señal convoca un comité del banco, que es quien decide.
 */
const vigiaSenales = herramienta({
  nombre: 'vigia_senales',
  descripcion:
    'Las señales de alerta del comité del banco (Brent, prima francesa, yen, S&P 500…) frente al último nivel de mercado: si están cruzadas, cerca (a menos de un 10 %) o lejos, cuánto les falta, la respuesta que el comité decidió de antemano con su página y, de las cruzadas o cerca, qué clientes tocan, con qué productos y qué hacer con cada uno. Con `hipotesis`, lo mismo para un nivel que plantee la gestora («¿y si el Brent pasa de 110?»). No predice nada.',
  entrada: z.object({
    hipotesis: z.array(z.object({
      variable: z.enum(['brent', 'oat_bund', 'usdjpy', 'sp500']).describe('brent ($/barril), oat_bund (pb), usdjpy (yenes por dólar), sp500 (puntos)'),
      valor: z.number().positive(),
    })).max(4).optional().describe('Niveles supuestos, en lugar del último de mercado.'),
  }),
  async ejecutar(e, ctx) {
    const r = new Registro('vigia');
    const hip = Object.fromEntries((e.hipotesis ?? []).map((h) => [h.variable, h.valor]));
    const v = await vigilar(ctx.datos, r, hip);
    const temas = (await ctx.datos.temas?.()) ?? [];
    const senales = [];
    for (const s of v.senales) {
      const mirar = s.estado === 'cruzada' || s.estado === 'cerca' || ('hipotesis' in s && s.hipotesis);
      if (!mirar) {
        senales.push(s);
        continue;
      }
      const def = (await ctx.datos.senales?.())!.senales.find((x) => x.id === s.id)!;
      const clientes = [];
      for (const alias of ctx.clientes) {
        const ficha = await fichaDe(ctx, alias);
        if (ficha.canal === 'por_su_cuenta') continue;
        const carteras: Obj[] = [];
        for (const id of s.temas) {
          const t = temas.find((x) => x.id === id);
          if (!t) continue;
          const x = await exposicion(ctx.datos, ficha, t, r, `${s.id}.${alias}.`);
          for (const k of x.carteras) carteras.push({ tema: t.nombre, ...k });
        }
        if (def.divisa) for (const k of await conDivisa(ctx, ficha, def.divisa, r)) carteras.push({ tema: def.divisa, ...k });
        if (!carteras.length) continue;
        const servicios = [...new Set(carteras.flatMap((k) => (k.servicios ?? [k.servicio]) as Servicio[]))];
        clientes.push({ cliente: alias, carteras, queHacer: servicios.length > 1 ? [QUE_HACER_VARIAS] : servicios.map((x) => QUE_HACER[x]) });
      }
      senales.push({ ...s, clientes });
    }
    return {
      datos: { fecha: v.fecha, principio: v.principio, senales },
      cifras: r.cifras,
      avisos: [
        'Cerca es a menos de un 5 % del umbral. Algunas señales piden además que dure (el Brent, dos semanas): Hedge solo ve el último nivel.',
        'El último nivel es el que ha pasado la entidad (su informe de mercado), no uno en tiempo real.',
        AVISO_TEMA,
      ],
    };
  },
});

/** Lo que toca a todo el patrimonio de un cliente con carteras de varios tipos (una divisa, por ejemplo). */
const QUE_HACER_VARIAS = 'Tiene carteras de varios tipos: en la asesorada podéis hablar de cambiar algo, en la discrecional lo decides tú y en la no asesorada solo se le informa.';

type Obj = Record<string, any>;

/**
 * «Prepárame la reunión con lucia-m»: lo que la gestora necesita en una hoja, cartera a cartera: cuánto vale y cómo va,
 * frente a su perfil, lo fiscal del año, lo que opina el comité de sus productos, lo que viene y los mensajes abiertos.
 * Los temas que propone salen de reglas sobre esos datos, no del modelo; cada cifra, de las herramientas del cliente.
 */
const prepararReunion = herramienta({
  nombre: 'preparar_reunion',
  descripcion:
    'Prepara la reunión con un cliente: cada cartera con su valor, resultado, rentabilidad (la de su dinero, TIR, la de sus productos, TWR, y lo que le dio o quitó el momento de aportar), desvío frente al modelo de su perfil, impuestos del año y pérdidas que no cuentan todavía; lo que opina el comité de sus productos (con página), lo que viene en el calendario, los mensajes abiertos, las palabras que le han costado en el chat (leCuesta, sin lo que escribió) y una lista de temas para hablar, según su tipo de servicio. Indica el cliente.',
  entrada: z.object({ cliente }),
  async ejecutar(e, ctx) {
    const alias = e.cliente;
    const ficha = await fichaDe(ctx, alias);
    const cifras: Cifra[] = [];
    const avisos: string[] = [];
    const usar = async (h: HerramientaAlguna, entrada: Record<string, unknown> = {}) => {
      const r = await enCliente(ctx, alias, h, entrada);
      cifras.push(...r.cifras);
      avisos.push(...r.avisos);
      return r.datos as Obj;
    };
    const temas: string[] = [];
    const resumen = await usar(resumenCartera);
    const carteras = [];
    for (const k of ficha.carteras) {
      const f = (resumen.carteras as Obj[]).find((x) => x.id === k.id) ?? {};
      const fila: Obj = {
        id: k.id, nombre: k.nombre, servicio: k.servicio, ...(k.servicioSupuesto ? { servicioSupuesto: true } : {}),
        valor: f.valor ?? null, fechaDatos: f.fechaDatos ?? null, ...(f.resultado ? { aportadoNeto: f.aportadoNeto, resultado: f.resultado } : {}),
      };
      if (await ctx.datos.movimientos(k.id)) {
        const rent = await usar(rentabilidad, { cartera: k.id });
        fila.rentabilidad = {
          desde: rent.desde, hasta: rent.hasta, tirAnual: rent.tirAnual, tirPeriodo: rent.tirPeriodo,
          ...(rent.productos ? { productosPeriodo: rent.productos.periodo, productosAnual: rent.productos.anual, momento: rent.momento.euros } : {}),
        };
        // Si el momento de aportar le ha restado de verdad (más del 1 % de lo que tiene), su TIR queda por debajo de sus
        // productos: conviene explicárselo antes de que lo lea como que sus fondos van mal.
        if (rent.momento && Number(rent.momento.euros) < -0.01 * Number(rent.momento.valorFinal)) {
          temas.push(`${k.nombre}: sus productos han ido mejor que su dinero, porque aportó en tramos que luego fueron peor. Explícale la diferencia entre la TWR y la TIR (pídeme su rentabilidad) antes de que piense que sus fondos van mal; sin consejos sobre cuándo aportar.`);
        }
        const comp = await usar(compararConModelo, { cartera: k.id });
        const rv = (comp.clases as Obj[]).find((c) => c.clase === 'renta_variable');
        if (rv) {
          fila.rentaVariable = { cartera: rv.cartera, modelo: rv.modelo, desvio: rv.desvio };
          if (Math.abs(Number(rv.desvio)) >= UMBRAL_FUERA_DE_PERFIL) {
            temas.push(k.servicio === 'no_asesorada'
              ? `${k.nombre}: se separa del modelo de su perfil en renta variable. Es no asesorada: puedes informarle, no recomendarle; si quiere consejo, ofrécele el servicio.`
              : k.servicio === 'discrecional'
                ? `${k.nombre}: se separa del modelo de su perfil en renta variable. Explícale cómo lo gestiona el mandato.`
                : `${k.nombre}: fuera de perfil en renta variable. Lleva el plan para volver al modelo (traspasos primero, sin impuestos): pídeme «el plan al modelo de ${alias}».`);
          }
        }
        const fis = await usar(fiscalidad, { cartera: k.id });
        fila.fiscalidad = { anio: fis.anio, saldo: fis.saldo, cuota: fis.cuota, ...(Number(fis.perdidasPendientes) ? { perdidasPendientes: fis.perdidasPendientes } : {}) };
        if (Number(fis.perdidasPendientes)) temas.push(`${k.nombre}: tiene pérdidas que aún no cuentan por la regla de recompra; recuérdale cuándo podrán compensarse.`);
        if (Number(fis.saldo) > 0) temas.push(`${k.nombre}: ganancias realizadas este año: mira si puede compensarlas con pérdidas antes del 31/12 («¿Quién puede compensar ganancias antes de fin de año?»).`);
      } else {
        fila.nota = 'Solo hay informe de posiciones: sin movimientos no hay rentabilidad, fiscalidad ni comparación con el modelo.';
      }
      carteras.push(fila);
    }
    const comite = await usar(visionComite);
    const cambios = ((comite.tusProductos ?? []) as Obj[]).flatMap((k) => (k.productos as Obj[])
      .filter((p) => p.antes && p.antes !== p.vision)
      .map((p) => ({ cartera: k.cartera, producto: p.producto, peso: p.peso, linea: p.linea, antes: p.antes, vision: p.vision, pagina: p.pagina })));
    const porLinea = new Map<string, Obj[]>();
    for (const c of cambios) porLinea.set(c.linea, [...(porLinea.get(c.linea) ?? []), c]);
    for (const [linea, cs] of porLinea) temas.push(`El comité pasa «${linea}» de ${cs[0]!.antes} a ${cs[0]!.vision} (p. ${cs[0]!.pagina}), y tiene ${cs.map((c) => c.producto).join(', ')}.`);
    const ev = await usar(eventos);
    const proximos = ((ev.proximos ?? []) as Obj[]).slice(0, 4).map((x) => ({ fecha: x.fecha, aproximada: x.aproximada, evento: x.evento, pagina: x.fuente?.pagina }));
    const hilos = (await ctx.datos.hilos()).filter((h) => h.cliente === alias && h.estado !== 'confirmado');
    const abiertos = hilos.map((h) => ({ id: h.id, estado: h.estado, motivo: h.motivo, actualizado: h.actualizado, ...(h.propuesta ? { propuesta: true } : {}) }));
    if (hilos.some((h) => h.estado === 'nuevo' || h.estado === 'visto')) temas.unshift('Tiene mensajes sin contestar: empieza por ahí.');
    if (ficha.carteras.some((k) => k.servicioSupuesto)) temas.push('El tipo de servicio de alguna cartera es un supuesto: confírmalo en la reunión.');
    // Lo apuntado (decisiones 60 y 70): tus compromisos con él y tus notas. Sus objetivos son suyos: aquí no entran.
    const mem = ctx.datos.memoria ? await compromisosCon(ctx, alias) : null;
    if (mem) cifras.push(...mem.cifras);
    const notas = ctx.datos.memoria ? await ctx.datos.memoria.notas(alias, ctx.gestor) : [];
    // Lo que le ha costado entender en el chat (decisión 61): las palabras y cuántas veces se perdió, nunca lo que escribió.
    const dudas = await dudasRecientes(ctx.datos, alias, ctx.hoy, await glosarioDe(ctx.datos));
    if (dudas) {
      const palabras = dudas.palabras.slice(0, 3).map((p) => p.termino);
      temas.push(palabras.length
        ? `En el chat le ha costado entender ${palabras.length > 1 ? `${palabras.slice(0, -1).join(', ')} y ${palabras.at(-1)}` : palabras[0]}: explícaselo con su propia cartera.`
        : 'Se ha perdido alguna vez en el chat: pregúntale qué no le queda claro.');
    }
    for (const c of (mem?.compromisos ?? []) as Obj[]) {
      if (c.estado === 'vencido' || c.estado === 'vence_pronto' || c.estado === 'pendiente') temas.unshift(`${c.estado === 'vencido' ? 'Tienes vencido' : 'Le debes'}: «${c.texto}» (antes del ${c.vence.split('-').reverse().join('/')}).`);
    }
    return {
      datos: {
        cliente: alias, perfil: ficha.perfil, carteras,
        comite: { fecha: comite.comite, resumen: comite.resumen, cambiosEnSusProductos: cambios, proximo: comite.proximo },
        proximos, mensajesAbiertos: abiertos,
        ...(mem ? { compromisos: mem.compromisos } : {}),
        ...(notas.length ? { notas: notas.map((n) => ({ texto: n.texto, fecha: n.creado.slice(0, 10) })) } : {}),
        ...(dudas ? { leCuesta: dudas } : {}),
        temas,
      },
      cifras,
      avisos: [...new Set(avisos)],
    };
  },
});

/** El plan para volver al modelo, para la gestora: en asesoradas (lo propone ella) y discrecionales (lo decide ella). */
const planAlModeloGestora = herramienta({
  nombre: 'plan_al_modelo',
  descripcion:
    'Plan calculado con el motor para acercar una cartera a la cartera modelo de su perfil: primero traspasos entre fondos (sin impuestos), después ventas solo para la liquidez, lo que no se puede cubrir y la simulación entera (impuestos, pesos, distancia al modelo e idoneidad en las asesoradas). Solo carteras asesoradas y discrecionales. Indica el cliente y, si tiene varias, la cartera.',
  entrada: z.object({ cliente, cartera: z.string().optional().describe('Id de la cartera') }),
  async ejecutar(e, ctx) {
    const ficha = await fichaDe(ctx, e.cliente);
    const cartera = resolverCartera(ficha, e.cartera, 'obligatoria');
    if (cartera!.servicio === 'no_asesorada') {
      throw new ErrorHerramienta('no_permitida', `${cartera!.nombre} es no asesorada: un plan para acercarla al modelo sería una recomendación. Puedes informarle del desvío y, si quiere consejo, ofrecerle el servicio.`);
    }
    if (!(await ctx.datos.movimientos(cartera!.id))) throw new ErrorHerramienta('no_encontrada', `${cartera!.nombre} solo tiene informe de posiciones: sin movimientos el motor no puede simular.`);
    const r = await planAlModelo({ datos: ctx.datos, cliente: e.cliente, ficha, cartera: cartera!, ...(ctx.hoy ? { hoy: ctx.hoy } : {}) }, 'plan');
    return { ...r, cifras: conAlias(e.cliente, r.cifras) };
  },
});

/** La clase de una idea del comité por su nombre (supuesto): las de bonos y deuda, renta fija; el resto, renta variable. */
const claseDeIdea = (idea: string): Clase => (/deuda|bonos?\b|renta fija|cr[eé]dito|letras/i.test(idea) ? 'renta_fija' : /oro\b/i.test(idea) ? 'oro' : 'renta_variable');

/**
 * «¿A quién le encaja este producto?»: un producto del catálogo o una idea del comité, frente a cada cartera de sus clientes.
 * Encaja si el perfil llega (el mínimo de la idea), no es complejo para un perfil prudente y en su clase le falta peso frente al
 * modelo. Las no asesoradas salen aparte: ahí no se recomienda, solo se informa si el cliente pregunta.
 */
const RELLENO = new Set(['los', 'las', 'del', 'que', 'una', 'uno', 'con', 'para', 'por', 'sus', 'ultimo', 'ultima', 'comite', 'idea', 'ideas', 'producto', 'banco', 'casa', 'este', 'esta', 'nuevo', 'nueva']);

const clientesParaProducto = herramienta({
  nombre: 'clientes_para_producto',
  descripcion:
    'A qué clientes les encaja un producto o una idea del comité (por ISIN, por su nombre o por la idea: «bonos ligados a la inflación», «bancos de la eurozona»): por perfil (el mínimo de la idea), complejidad y hueco en su clase frente a la cartera modelo, con el motivo de cada uno, de más a menos hueco. Las carteras no asesoradas salen aparte (solo informar). No es una propuesta: es por dónde empezar.',
  entrada: z.object({ producto: z.string().min(2).max(200).describe('ISIN, nombre del producto o idea del comité') }),
  async ejecutar(e, ctx) {
    const q = normal(e.producto);
    const catalogo = await ctx.datos.productos();
    const comite = await ctx.datos.comite();
    // Palabras que cuentan, sin las de relleno, y por su raíz (6 letras): «bonos» casa con «bono», «semiconductores» con «semiconductor».
    const palabras = q.split(' ').filter((w) => w.length > 2 && !RELLENO.has(w)).map((w) => w.slice(0, 6));
    const casa = (nombre: string) => { const n = normal(nombre); return n === q || (palabras.length > 0 && palabras.every((w) => n.includes(w))); };
    const isin = Object.keys(catalogo).find((i) => i.toLowerCase() === e.producto.trim().toLowerCase()) ?? Object.entries(catalogo).find(([, p]) => casa(p.nombre))?.[0];
    const idea = comite?.ideas.find((i) => casa(i.idea) || (isin && palabras.length > 0 && normal(i.idea).split(' ').filter((w) => w.length > 3).every((w) => normal(catalogo[isin]!.nombre).includes(w))));
    if (!isin && !idea) {
      throw new ErrorHerramienta('no_encontrada', `No encuentro «${e.producto}» en el catálogo ni entre las ideas del comité. Ideas que entran: ${(comite?.ideas ?? []).filter((i) => i.entra).map((i) => i.idea).join('; ')}.`);
    }
    const nombre = isin ? catalogo[isin]!.nombre : idea!.idea;
    const clase: Clase = isin ? catalogo[isin]!.clase : claseDeIdea(idea!.idea);
    const claseSupuesta = !isin || !!catalogo[isin]!.clasificacion_supuesta;
    const vista = comite ? vistaDe(comite.vistas, nombre, clase) : null;
    const minimo = idea?.perfilMinimo ?? null;
    const complejo = COMPLEJO.test(nombre);
    const cifras: Cifra[] = [];
    const avisos: string[] = [];
    const r = new Registro('encaje');
    const candidatos: Obj[] = [];
    const soloInformar: Obj[] = [];
    for (const alias of ctx.clientes) {
      const ficha = await fichaDe(ctx, alias);
      for (const k of ficha.carteras) {
        const motivos: string[] = [];
        let bloquea = false;
        if (idea && !idea.entra) {
          bloquea = true;
          motivos.push(`El comité la saca de sus ideas (p. ${idea.pagina}).`);
        } else if (vista?.vision === 'infraponderar') {
          motivos.push(`El comité infrapondera «${vista.activo}» (p. ${vista.pagina}).`);
        }
        if (minimo && PERFILES.indexOf(ficha.perfil) < PERFILES.indexOf(minimo)) {
          bloquea = true;
          motivos.push(`Su perfil (${ficha.perfil}) no llega al mínimo de la idea (${minimo}).`);
        }
        if (complejo && PRUDENTES.has(ficha.perfil)) {
          bloquea = true;
          motivos.push(`Parece un producto complejo y su perfil es ${ficha.perfil}.`);
        }
        // El hueco en su clase: lo que le falta para el peso del modelo.
        let hueco: Obj | null = null;
        if (await ctx.datos.movimientos(k.id)) {
          const comp = await enCliente(ctx, alias, compararConModelo, { cartera: k.id });
          cifras.push(...comp.cifras);
          const cl = (comp.datos as { clases: Obj[] }).clases.find((x) => x.clase === clase);
          if (cl) hueco = { cartera: cl.cartera, modelo: cl.modelo, desvio: cl.desvio, importe: cl.importeHastaModelo };
          const pos = await cargarCartera({ datos: ctx.datos, cliente: alias, ficha, cartera: k });
          if (pos.val.posiciones.some((p) => (isin && p.isin === isin) || casa(p.nombre))) motivos.push('Ya lo tiene.');
        } else {
          motivos.push('Solo hay informe de posiciones, y buena parte sin clase (fondos, previsión, seguros): no se compara con el modelo.');
        }
        if (hueco) {
          const falta = -Number(hueco.desvio);
          if (falta >= 1) motivos.push(`En ${clase.replace('_', ' ')} tiene un ${pct(hueco.cartera)} y el modelo lleva un ${pct(hueco.modelo)}: le falta.`);
          else motivos.push(`En ${clase.replace('_', ' ')} ya está en el modelo o por encima (${pct(hueco.cartera)} frente a ${pct(hueco.modelo)}): tendría que salir de otro producto de la misma clase.`);
        }
        const fila = { cliente: alias, perfil: ficha.perfil, cartera: k.id, nombre: k.nombre, servicio: k.servicio, ...(hueco ? { hueco } : {}), motivos };
        if (k.servicio === 'no_asesorada') {
          soloInformar.push({ ...fila, nota: 'No asesorada: no se le recomienda. Si pregunta, se le informa; si quiere consejo, se le ofrece el servicio.' });
          continue;
        }
        const encaja = bloquea ? 'no' : hueco && -Number(hueco.desvio) >= 1 ? 'si' : hueco ? 'cambiando_otro' : 'sin_datos';
        candidatos.push({ ...fila, encaja, ...(k.servicio === 'discrecional' ? { nota: 'Discrecional: lo decides tú dentro del mandato.' } : {}) });
      }
    }
    const ordenEncaje: Record<string, number> = { si: 0, cambiando_otro: 1, sin_datos: 2, no: 3 };
    candidatos.sort((a, b) => ordenEncaje[a.encaja]! - ordenEncaje[b.encaja]! || Number(b.hueco?.importe ?? 0) - Number(a.hueco?.importe ?? 0));
    if (claseSupuesta) avisos.push(`La clase de «${nombre}» (${clase.replace('_', ' ')}) se ha deducido del nombre: supuesto.`);
    if (idea && !idea.entra) avisos.push(`El comité saca «${idea.idea}» (p. ${idea.pagina})${idea.motivo ? `: ${idea.motivo.toLowerCase()}` : ''}.`);
    avisos.push('Es por dónde empezar, no una propuesta: la idoneidad de una operación concreta la da la simulación.');
    return {
      datos: {
        producto: { nombre, ...(isin ? { isin } : {}), clase, ...(minimo ? { perfilMinimo: minimo } : {}), complejo,
          ...(idea ? { idea: { texto: idea.idea, entra: idea.entra, pagina: idea.pagina } } : {}),
          ...(vista ? { comite: { activo: vista.activo, vision: vista.vision, pagina: vista.pagina } } : {}) },
        clientes: candidatos, soloInformar,
      },
      cifras: [...cifras, ...r.cifras],
      avisos: [...new Set(avisos)],
    };
  },
});

/** Orden fijo: cambiarlo rompe la caché del prompt. Lo nuevo, al final. */
/**
 * Fichas y costes. La ficha y la comparación no necesitan un cliente: sin él, el coste se calcula por cada 10.000 € (o el
 * importe que diga la gestora); con él, también lo que le cuesta a ese cliente lo que ya tiene. Los costes de cartera, de un cliente.
 */
const CATALOGO = [fichaProducto, compararProductos].map((h) => herramienta({
  nombre: h.nombre,
  descripcion: `${h.descripcion} Con cliente, también lo que le cuesta lo que ya tiene.`,
  entrada: (h.entrada as unknown as z.ZodObject).extend({ cliente: cliente.optional() }),
  async ejecutar(e, ctx) {
    const { cliente: alias, ...resto } = e as { cliente?: string } & Record<string, unknown>;
    if (alias) return enCliente(ctx, alias, h, resto);
    const ficha: FichaCliente = { alias: '', perfil: 'moderado', carteras: [] };
    return h.ejecutar(h.entrada.parse(resto), { datos: ctx.datos, cliente: '', ficha, ...(ctx.hoy ? { hoy: ctx.hoy } : {}) });
  },
}));
const costesDeCliente = herramienta({
  nombre: costesCartera.nombre,
  descripcion: `${costesCartera.descripcion} Indica el cliente.`,
  entrada: (costesCartera.entrada as unknown as z.ZodObject).extend({ cliente }),
  async ejecutar(e, ctx) {
    const { cliente: alias, ...resto } = e as { cliente: string } & Record<string, unknown>;
    return enCliente(ctx, alias, costesCartera, resto);
  },
});

/** Sus citas con clientes desde hoy: las que le han pedido (por confirmar) y las confirmadas, por orden. */
const misCitas = herramienta({
  nombre: 'mis_citas',
  descripcion:
    'Tus citas con clientes pedidas a través de Hedge, desde hoy: las que esperan tu confirmación y las confirmadas, con el cliente, la hora, cómo (videollamada, teléfono u oficina) y el tema. Para "¿qué citas tengo?" o "¿quién me ha pedido cita?". Para preparar una, usa preparar_reunion.',
  entrada: z.object({ cliente: cliente.optional() }),
  async ejecutar(e, ctx) {
    if (e.cliente) await fichaDe(ctx, e.cliente);
    const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);
    const citas = (await ctx.datos.hilos(e.cliente ? { cliente: e.cliente } : {}))
      .filter((h) => ctx.clientes.includes(h.cliente) && h.cita && h.cita.estado !== 'otra_hora' && h.cita.inicio.slice(0, 10) >= hoy)
      .sort((a, b) => a.cita!.inicio.localeCompare(b.cita!.inicio))
      .map((h) => ({ hilo: h.id, cliente: h.cliente, cuando: cuandoTexto(h.cita!.inicio), inicio: h.cita!.inicio, fin: h.cita!.fin, modo: MODOS[h.cita!.modo], tema: h.cita!.tema, estado: h.cita!.estado === 'pedida' ? 'por confirmar' : 'confirmada' }));
    return { datos: { citas }, cifras: [], avisos: citas.length ? [] : ['No tienes citas pedidas a través de Hedge desde hoy.'] };
  },
});

/** Lo que la gestora tiene apuntado de un cliente (decisiones 60 y 70): sus compromisos con él y sus notas, que solo ve ella. */
const NOTAS_SUYAS = 'Las notas son tuyas: el cliente no las ve. No las pongas en un borrador para él salvo que te lo pidan.';
const OBJETIVOS_SUYOS = 'Los objetivos que el cliente apunta en Hedge son suyos: tú no los ves. Si quieres hablar de sus metas, pregúntaselas.';
const memoriaCliente = herramienta({
  nombre: 'memoria_cliente',
  descripcion:
    'Lo que tienes apuntado de un cliente: tus compromisos con él, con su fecha y si ya están hechos, y tus notas sobre él (solo las ves tú). Para "¿qué le prometí a…?" o "¿qué tengo apuntado de…?". Los objetivos que el cliente apunta en Hedge son suyos y no salen aquí.',
  entrada: z.object({ cliente }),
  async ejecutar(e, ctx) {
    const r = await compromisosCon(ctx, e.cliente);
    const notas = await memoriaDe(ctx.datos).notas(e.cliente, ctx.gestor);
    return {
      datos: { cliente: e.cliente, compromisos: r.compromisos, notas: notas.map((n) => ({ id: n.id, texto: n.texto, fecha: n.creado.slice(0, 10) })) },
      cifras: r.cifras,
      avisos: [OBJETIVOS_SUYOS, ...(r.compromisos.length ? ['Los compromisos los escribiste tú, como los lee el cliente.'] : ['No le has prometido nada que esté apuntado.']), ...(notas.length ? [NOTAS_SUYAS] : [])],
    };
  },
});

/** Lo que tiene pendiente con todos sus clientes: sus compromisos vencidos, a punto de vencer y hechos. */
const misCompromisos = herramienta({
  nombre: 'mis_compromisos',
  descripcion:
    'Lo que tienes pendiente con tus clientes: tus compromisos con cada uno (vencidos, que vencen esta semana o más adelante, y los hechos). Para "¿qué tengo pendiente?", "¿qué le prometí a quién?" o "¿se me ha pasado algo?".',
  entrada: z.object({}),
  async ejecutar(_e, ctx) {
    const cifras: Cifra[] = [];
    const compromisos: Obj[] = [];
    for (const alias of ctx.clientes) {
      const r = await compromisosCon(ctx, alias);
      const suyos = r.compromisos.filter((x) => x.gestora === ctx.gestor);
      for (const c of suyos) compromisos.push({ cliente: alias, ...c });
      cifras.push(...r.cifras.filter((c) => suyos.some((x) => c.id.startsWith(`${alias}.compromiso.${x.id}.`))));
    }
    const orden: Record<string, number> = { vencido: 0, vence_pronto: 1, pendiente: 2, hecho: 3 };
    compromisos.sort((a, b) => orden[a.estado]! - orden[b.estado]! || a.vence.localeCompare(b.vence));
    const avisos = ['Los compromisos los escribiste tú, como los lee el cliente. Hedge no los cumple ni avisa al cliente por ti: los de una propuesta los da por hechos el extracto del banco; los demás, márcalos tú en su ficha.'];
    if (!compromisos.length) avisos.push('No tienes compromisos apuntados.');
    return { datos: { compromisos }, cifras, avisos };
  },
});

/** Apunta una nota privada sobre un cliente. No se envía a nadie: es para ella. */
const apuntarNota = herramienta({
  nombre: 'apuntar_nota',
  descripcion:
    'Apunta una nota tuya sobre un cliente (una preferencia, algo de su vida que importa para su dinero, lo que habéis hablado). Solo la ves tú: el cliente no la ve y Hedge no la usa con él. Solo cuando la gestora lo pide. No apuntes contraseñas, números de cuenta ni datos de salud.',
  entrada: z.object({ cliente, texto: z.string().trim().min(3).max(600) }),
  async ejecutar(e, ctx) {
    await fichaDe(ctx, e.cliente);
    if (/\b(contrase[nñ]a|password|pin|cvv)\b|\bES\d{2}[\s\d]{20,}/i.test(e.texto)) throw new ErrorHerramienta('entrada_invalida', 'Esa nota parece llevar una contraseña o un número de cuenta: no se guarda.');
    const n = await memoriaDe(ctx.datos).apuntarNota({ cliente: e.cliente, gestor: ctx.gestor, texto: e.texto });
    return { datos: { nota: { id: n.id, cliente: n.cliente, texto: n.texto } }, cifras: [], avisos: ['Apuntada. Solo la ves tú, en su ficha y cuando preparas la reunión.'] };
  },
});

/**
 * Cierra una reunión con un cliente (decisión 76): deja el acta que los dos ven igual. La hoja de cifras la pone el
 * código, con los datos del cliente de ese día; la gestora escribe lo hablado y lo acordado.
 */
const cerrarReunion = herramienta({
  nombre: 'cerrar_reunion',
  descripcion:
    'Cierra la reunión con un cliente y deja el acta: lo que se habló (resumen, escrito por la gestora) y lo que acordaron (cada acuerdo, quién lo hará y antes de cuándo). La hoja con las cifras del cliente de ese día la pone el código, cada una con su fuente: no las escribas tú. Lo que promete la gestora queda como compromiso vigilado; lo del cliente queda escrito. El cliente ve la misma acta. Solo cuando la gestora lo pide y con lo que ella dicte: no inventes acuerdos. No ejecuta nada.',
  entrada: z.object({
    cliente,
    resumen: z.string().trim().min(10).max(2000).describe('Lo que se habló, como lo leerá el cliente'),
    acuerdos: z.array(acuerdoEntrada).max(MAX_ACUERDOS).default([]),
  }),
  async ejecutar(e, ctx) {
    const ficha = await fichaDe(ctx, e.cliente);
    const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);
    const acta = await cerrarActa(ctx.datos, { gestor: ctx.gestor, ficha, hoy, resumen: e.resumen, acuerdos: e.acuerdos });
    const reg = new Registro(`acta.${acta.id}`);
    const vista = await verActa(ctx.datos, acta, hoy, reg);
    const tuyos = acta.acuerdos.filter((a) => a.compromiso).length;
    return {
      datos: { acta: vista, cliente: e.cliente },
      cifras: conAlias(e.cliente, reg.cifras),
      avisos: [
        `Acta guardada. ${ficha.alias} la ve igual que tú, en ${vista.enlace}.`,
        ...(tuyos ? [`${tuyos === 1 ? 'Tu compromiso queda vigilado' : `Tus ${tuyos} compromisos quedan vigilados`}: márcalo como hecho cuando lo cumplas.`] : []),
        ...(acta.sinComprobar.length ? [`En lo hablado hay cifras que no salen de los datos del cliente (${acta.sinComprobar.join(', ')}): en el acta salen marcadas como dichas en la reunión, no comprobadas.`] : []),
      ],
    };
  },
});

/** La semana de trabajo de la gestora: de lunes a domingo. En fin de semana, la que empieza el lunes siguiente. */
export function semanaDe(hoy: string): { desde: string; hasta: string } {
  const d = new Date(`${hoy}T12:00:00Z`);
  const dia = d.getUTCDay();
  const aLunes = dia === 0 ? 1 : dia === 6 ? 2 : 1 - dia;
  const mas = (n: number) => new Date(d.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  return { desde: mas(aLunes), hasta: mas(aLunes + 6) };
}

/** Por qué un cliente necesita a la gestora esta semana. Lo decide el código, con un peso fijo por tipo (decisión 63). */
export type TipoMotivo = 'mensaje' | 'compromiso_vencido' | 'compromiso' | 'cita' | 'fuera_de_perfil' | 'le_cuesta' | 'momento' | 'comite' | 'fiscal' | 'supuesto';
export const PESO_MOTIVO: Record<TipoMotivo, number> = {
  mensaje: 50, compromiso_vencido: 45, cita: 40, compromiso: 35, fuera_de_perfil: 25, le_cuesta: 15, momento: 15, comite: 15, fiscal: 10, supuesto: 5,
};
export interface Motivo { tipo: TipoMotivo; texto: string; peso: number }

/**
 * Quién necesita a la gestora esta semana y por qué, sin modelo: lo que ya sabe preparar_reunion (mensajes, compromisos,
 * desvíos, dudas, momento, comité e impuestos) y sus citas de la semana, con un peso por motivo. Sin cifras:
 * las razones se dicen con palabras; los números los pone quien las cuente (la nota de la noche o la reunión).
 */
const miSemana = herramienta({
  nombre: 'mi_semana',
  descripcion:
    'Tu semana con tus clientes (de lunes a domingo): quién te necesita y por qué, primero lo más urgente (mensajes sin contestar, compromisos vencidos o que vencen, citas, carteras fuera de perfil, palabras que les cuestan, el momento de aportar, cambios del comité en sus productos, impuestos antes del 31/12), y quién está tranquilo. Lo decide el código con reglas fijas, sin cifras. Para "¿qué tengo esta semana?", "¿por quién empiezo?" o "prepárame el lunes".',
  entrada: z.object({}),
  async ejecutar(_e, ctx) {
    const hoy = ctx.hoy ?? new Date().toISOString().slice(0, 10);
    const semana = semanaDe(hoy);
    const citas = (await misCitas.ejecutar({}, ctx)).datos.citas as Obj[];
    const clientes: Obj[] = [];
    const tranquilos: string[] = [];
    for (const alias of ctx.clientes) {
      const r = await prepararReunion.ejecutar({ cliente: alias }, ctx);
      const d = r.datos as Obj;
      const motivos: Motivo[] = [];
      const poner = (tipo: TipoMotivo, texto: string) => motivos.push({ tipo, texto, peso: PESO_MOTIVO[tipo] });
      const sinContestar = (d.mensajesAbiertos as Obj[]).filter((h) => h.estado === 'nuevo' || h.estado === 'visto');
      if (sinContestar.length) poner('mensaje', sinContestar.length === 1 ? `Te espera un mensaje: «${sinContestar[0]!.motivo}».` : `Te esperan ${sinContestar.length} mensajes; el primero: «${sinContestar[0]!.motivo}».`);
      for (const c of ((d.compromisos ?? []) as Obj[]).filter((x) => x.gestora === ctx.gestor)) {
        const vence = c.vence.split('-').reverse().join('/');
        if (c.estado === 'vencido') poner('compromiso_vencido', `Le prometiste «${c.texto}» antes del ${vence}, y ya ha pasado.`);
        else if (c.estado !== 'hecho' && c.vence <= semana.hasta) poner('compromiso', `Le prometiste «${c.texto}» antes del ${vence}.`);
      }
      for (const c of citas.filter((x) => x.cliente === alias && x.inicio.slice(0, 10) <= semana.hasta)) {
        poner('cita', c.estado === 'por confirmar' ? `Te ha pedido cita el ${c.cuando} (${c.modo}), sin confirmar: «${c.tema}».` : `Tenéis cita el ${c.cuando} (${c.modo}): «${c.tema}».`);
      }
      // Con una cartera se habla de «su»; con varias, se dice cuál.
      const varias = (d.carteras as Obj[]).length > 1;
      for (const k of d.carteras as Obj[]) {
        const en = varias ? `En ${k.nombre}, ` : '';
        const may = (t: string) => (varias ? t : t.charAt(0).toUpperCase() + t.slice(1));
        if (k.rentaVariable && Math.abs(Number(k.rentaVariable.desvio)) >= UMBRAL_FUERA_DE_PERFIL) {
          poner('fuera_de_perfil', `${en}${may('su renta variable se separa del modelo de su perfil')}${k.servicio === 'no_asesorada' ? ' (no asesorada: solo se le informa)' : k.servicio === 'discrecional' ? ' (discrecional: lo decides tú)' : ''}.`);
        }
        if (k.rentabilidad?.momento && Number(k.rentabilidad.momento) < -0.01 * Number(k.valor)) poner('momento', `${en}${may('sus productos han ido mejor que su dinero por cuándo aportó')}: explícale la diferencia antes de que lo lea mal.`);
        if (hoy.slice(5, 7) === '12' && Number(k.fiscalidad?.saldo) > 0) poner('fiscal', `${en}${may('tiene ganancias realizadas este año')}: mira si puede compensarlas antes del 31/12.`);
      }
      const leCuesta = d.leCuesta as { palabras: { termino: string }[] } | undefined;
      if (leCuesta) {
        const ps = leCuesta.palabras.slice(0, 3).map((p) => p.termino);
        poner('le_cuesta', ps.length ? `En el chat le ha costado entender ${ps.length > 1 ? `${ps.slice(0, -1).join(', ')} y ${ps.at(-1)}` : ps[0]}.` : 'Se ha perdido alguna vez en el chat.');
      }
      const cambios = (d.comite as Obj).cambiosEnSusProductos as Obj[];
      if (cambios.length) {
        const lineas = [...new Set(cambios.map((c) => `«${c.linea}»`))];
        poner('comite', `El comité ha cambiado de opinión sobre ${lineas.length > 1 ? `${lineas.slice(0, -1).join(', ')} y ${lineas.at(-1)}` : lineas[0]}, y tiene productos de ${lineas.length > 1 ? 'esas líneas' : 'esa línea'}.`);
      }
      if ((d.carteras as Obj[]).some((k) => k.servicioSupuesto)) poner('supuesto', 'El tipo de servicio de alguna cartera es un supuesto: confírmalo.');
      if (!motivos.length) { tranquilos.push(alias); continue; }
      motivos.sort((a, b) => b.peso - a.peso);
      clientes.push({ cliente: alias, urgencia: motivos[0]!.peso, prioridad: motivos.reduce((s, m) => s + m.peso, 0), motivos });
    }
    // Primero lo más urgente (un mensaje sin contestar gana a tres avisos pequeños); a igual urgencia, quien tiene más.
    clientes.sort((a, b) => b.urgencia - a.urgencia || b.prioridad - a.prioridad || a.cliente.localeCompare(b.cliente));
    return {
      datos: { semana, clientes, tranquilos },
      cifras: [],
      avisos: ['El orden lo pone el código con reglas fijas (mensajes, compromisos y citas primero). Hedge no escribe ni envía nada a tus clientes.'],
    };
  },
});

/** Los fondos que sube la gestora en su Faro y el estilo de cualquier fondo (decisión 65). Con cliente, junto a lo que él tiene. */
const conClienteOpcional = ['analizar_fondo', 'solapamiento_fondos'];
const FONDOS = [analizarFondo, estiloFondo, buscarEnFondo, fondoFrenteIndice, solapamientoFondos].map((h) => herramienta({
  nombre: h.nombre,
  descripcion: `${h.descripcion} Los documentos son los que has subido tú.${conClienteOpcional.includes(h.nombre) ? ' Con cliente, también cómo queda junto a lo que él tiene.' : ''}`,
  entrada: conClienteOpcional.includes(h.nombre) ? (h.entrada as unknown as z.ZodObject).extend({ cliente: cliente.optional() }) : (h.entrada as unknown as z.ZodObject),
  async ejecutar(e, ctx) {
    const { cliente: alias, ...resto } = e as { cliente?: string } & Record<string, unknown>;
    const ficha: FichaCliente = alias ? await fichaDe(ctx, alias) : { alias: '', perfil: 'moderado', carteras: [] };
    const r = await h.ejecutar(h.entrada.parse(resto), { datos: ctx.datos, cliente: alias ?? '', ficha, subidoPor: ctx.gestor, ...(ctx.hoy ? { hoy: ctx.hoy } : {}) });
    return alias ? { ...r, cifras: conAlias(alias, r.cifras) } : r;
  },
}));

export const HERRAMIENTAS_GESTOR: HerramientaGestor[] = [misClientes, mensajesClientes, borradorRespuesta, quienTiene, oportunidadesFiscales, ...envueltas, buscarInformesGestora, aQuienLlamar, prepararReunion, planAlModeloGestora, clientesParaProducto, ...CATALOGO, costesDeCliente, misCitas, informeDelBancoCliente, escenariosCliente, vigiaSenales, rentaCliente, cierreCliente, memoriaCliente, misCompromisos, apuntarNota, miSemana, ...FONDOS, ...DE_FUERA, ...DESPUES, cerrarReunion];

export function catalogoGestor() {
  return HERRAMIENTAS_GESTOR.map((h) => ({ nombre: h.nombre, descripcion: h.descripcion, esquema: z.toJSONSchema(h.entrada, { target: 'draft-2020-12' }) as Record<string, unknown> }));
}

/** La puerta de la gestora. Como la del cliente, nunca lanza: devuelve ok = false con un mensaje que el modelo puede explicar. */
export async function ejecutarHerramientaGestor(nombre: string, entrada: unknown, ctx: ContextoGestor): Promise<ResultadoHerramienta> {
  const fallo = (motivo: Extract<ResultadoHerramienta, { ok: false }>['motivo'], mensaje: string): ResultadoHerramienta => ({ ok: false, herramienta: nombre, motivo, mensaje });
  const h = HERRAMIENTAS_GESTOR.find((x) => x.nombre === nombre);
  if (!h) return fallo('no_encontrada', `No existe la herramienta ${nombre}.`);
  const e = h.entrada.safeParse(entrada ?? {});
  if (!e.success) return fallo('entrada_invalida', e.error.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; '));
  try {
    return { ok: true, herramienta: nombre, ...(await h.ejecutar(e.data, ctx)) };
  } catch (err) {
    if (err instanceof ErrorHerramienta) return fallo(err.motivo, err.message);
    if (err instanceof z.ZodError) return fallo('entrada_invalida', err.issues.map((i) => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; '));
    return fallo('error', `Error interno al calcular: ${err instanceof Error ? err.message : String(err)}`);
  }
}

