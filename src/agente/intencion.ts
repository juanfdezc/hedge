import type { Clase } from '../herramientas';
import type { Conversacion } from './bucle';

/**
 * El carril sin modelo también para lo que el cliente escribe. Si la pregunta es de las que se responden solo con datos
 * («¿cuánto tengo en renta fija?», «¿cómo voy?»), la contesta una plantilla: exacta, inmediata y gratis. Lo demás va al modelo.
 *
 * Es conservador a propósito. Una pregunta se reconoce solo si:
 * - contiene la frase de una intención, y
 * - todas las demás palabras son de relleno conocido (ninguna nueva: «vendo», «por qué», «europea»… la mandan al modelo), y
 * - encaja con una sola intención, y esa plantilla vale para el cliente (servicio y canal).
 * Equivocarse hacia el modelo cuesta unos céntimos; equivocarse hacia una plantilla sería contestar otra cosa.
 */
export const VERSION_INTENCION = '2026-12-14.i15';

/** Palabras que no cambian lo que se pregunta. Si una pregunta trae otra cualquiera, va al modelo. */
const RELLENO = new Set(`
  y o en de del la el los las lo mi mis me te que cuanto cuanta cuantos cuantas tengo tienes hay llevo tiene es son esta estan
  cartera carteras dinero total parte porcentaje peso pesa cantidad invertido invertida ahora hoy actualmente actual mismo un una unos
  a al por favor faro hola oye dime dame decirme ver quiero saber podrias puedes ensename muestrame cual cuales con como va van voy tal
  sobre para mucho tan bien ya este esta ano
`.trim().split(/\s+/));

interface Intencion {
  /** Plantilla de `plantillas.ts`. */
  plantilla: string;
  /** Frases que la identifican (normalizadas: sin tildes, en minúsculas). Basta una. */
  frases: string[];
  /** Palabras propias de esta intención que, además del relleno, no la sacan de aquí. */
  admite?: string[];
}

const CLASES: [Clase, string[]][] = [
  ['renta_fija', ['renta fija', 'fija', 'bonos', 'bono', 'deuda']],
  ['renta_variable', ['renta variable', 'variable']],
  ['liquidez', ['liquidez', 'efectivo', 'cash', 'dinero sin invertir', 'dinero parado']],
  ['oro', ['oro']],
  ['alternativos', ['alternativos', 'alternativas', 'inversion alternativa']],
];

const INTENCIONES: Intencion[] = [
  ...CLASES.map(([cl, frases]) => ({ plantilla: `clase:${cl}`, frases, admite: ['renta', 'peso'] })),
  {
    plantilla: 'como_voy',
    frases: ['como voy', 'como va mi cartera', 'como va la cartera', 'como va todo', 'que tal voy', 'que tal va', 'cuanto vale mi cartera', 'cuanto vale', 'cuanto he ganado', 'cuanto llevo ganado', 'cuanto gano', 'que rentabilidad', 'rentabilidad', 'resumen', 'cuanto tengo'],
    admite: ['vale', 'ganado', 'gano', 'llevo', 'he', 'rentabilidad', 'tir', 'resumen'],
  },
  {
    plantilla: 'cada_cartera',
    // Con varias carteras, «¿cómo voy?» o «¿cuánto tengo?» es esta (la de una sola no vale para el cliente).
    frases: ['cada cartera', 'cada una de mis carteras', 'mis carteras', 'cuanto vale cada', 'cuanto vale', 'cuanto vale mi cartera', 'cuanto tengo', 'como voy'],
    admite: ['vale', 'valen', 'cada'],
  },
  {
    plantilla: 'cada_producto',
    frases: ['cada producto', 'cada fondo', 'mis fondos', 'mis productos', 'mis posiciones', 'posiciones', 'que fondos tengo', 'que productos tengo', 'en que estoy invertido', 'donde estoy invertido', 'que tengo'],
    admite: ['cada', 'fondo', 'fondos', 'producto', 'productos', 'estoy', 'donde', 'tengo', 'invertido'],
  },
  {
    plantilla: 'hacienda',
    frases: ['hacienda', 'impuestos', 'irpf', 'cuanto pagaria', 'cuanto tributo', 'fiscalidad'],
    admite: ['pagaria', 'pagar', 'pago', 'tributo', 'tributar', 'impuestos', 'irpf', 'hacienda', 'fiscalidad'],
  },
  {
    plantilla: 'perfil',
    frases: ['me alejo', 'fuera de mi perfil', 'fuera de perfil', 'me desvio', 'cartera modelo', 'mi perfil', 'el modelo', 'comparada con el modelo', 'comparado con mi perfil'],
    admite: ['alejo', 'desvio', 'fuera', 'perfil', 'modelo', 'comparada', 'comparado', 'estoy'],
  },
  {
    plantilla: 'volver',
    frases: ['volver a mi perfil', 'volveria a mi perfil', 'vuelvo a mi perfil', 'volver al modelo', 'acercarme a mi perfil', 'acercarme al modelo'],
    admite: ['volver', 'volveria', 'vuelvo', 'acercarme', 'perfil', 'modelo', 'tendria', 'hacer', 'puedo', 'hago', 'haria'],
  },
  {
    plantilla: 'que_viene',
    frases: ['que viene', 'calendario', 'proximas semanas', 'proximos dias', 'eventos', 'agenda'],
    admite: ['viene', 'calendario', 'proximas', 'proximos', 'semanas', 'dias', 'eventos', 'agenda', 'banco', 'estas', 'estos', 'mes'],
  },
  {
    plantilla: 'comite',
    frases: ['comite'],
    admite: ['dice', 'opina', 'piensa', 'fondos', 'productos', 'banco', 'vision'],
  },
  {
    plantilla: 'afecta_petroleo',
    frases: ['petroleo', 'brent', 'crudo'],
    admite: ['afecta', 'suba', 'sube', 'baje', 'baja', 'si', 'exposicion', 'expuesto'],
  },
  { plantilla: 'que_puedo', frases: ['que puedo hacer'], admite: ['puedo', 'hacer', 'cada'] },
  {
    plantilla: 'momento',
    frases: ['momento de aportar', 'momento de entrar', 'momento de invertir', 'buen momento', 'mal momento', 'twr', 'ponderada por tiempo', 'rentabilidad de gestion', 'rentabilidad de mis productos', 'rendido mis productos', 'mis productos o mi dinero', 'mi dinero o mis productos', 'cuando he aportado', 'cuando aporte'],
    admite: ['me', 'ha', 'he', 'salido', 'bien', 'mal', 'el', 'en', 'un', 'aportado', 'aporte', 'entrado', 'entre', 'invertido', 'elegido', 'elegi', 'acertado', 'acerte', 'cual', 'es', 'mi', 'la', 'que', 'han', 'cuanto', 'frente', 'y', 'tir', 'cuesta', 'costado', 'buen', 'momento', 'dinero', 'productos', 'mis', 'rentabilidad'],
  },
  {
    plantilla: 'cita',
    frases: ['cita', 'reunion con mi gestora', 'reunion con mi gestor', 'quedar con mi gestora', 'quedar con mi gestor', 'me puede atender', 'horas libres', 'hueco'],
    admite: ['pedir', 'pideme', 'pedirle', 'quiero', 'querria', 'gestora', 'gestor', 'reunion', 'quedar', 'concertar', 'agendar', 'semana', 'proxima', 'cuando', 'atender', 'puede', 'tiene', 'libre', 'libres', 'horas', 'hueco', 'huecos', 'marta'],
  },
  {
    plantilla: 'costes',
    frases: ['comisiones', 'costes', 'gastos', 'cuanto me cuestan', 'cuanto me cuesta', 'cuanto pago', 'que me cobran', 'cuanto me cobran'],
    admite: ['pago', 'pagando', 'cobran', 'cobra', 'cobrando', 'cuestan', 'cuesta', 'fondos', 'fondo', 'productos', 'anual', 'anuales', 'gestion', 'mis'],
  },
  {
    plantilla: 'informe',
    frases: ['informe', 'informe del trimestre', 'informe trimestral', 'trimestre', 'en pdf'],
    admite: ['trimestre', 'trimestral', 'pdf', 'descargar', 'descargarme', 'bajar', 'bajarme', 'preparas', 'prepara', 'preparame', 'mandame', 'manda', 'ultimo', 'ha', 'ido', 'mio', 'periodo'],
  },
  // Lo que trae el informe de cartera del banco (solo valen para clientes con informe).
  {
    plantilla: 'idoneidad',
    frases: ['test de idoneidad', 'idoneidad', 'mi test', 'test mifid', 'mifid', 'perfil de riesgo', 'volatilidad'],
    admite: ['test', 'cumple', 'cumplo', 'encaja', 'encajo', 'dentro', 'estoy', 'perfil', 'riesgo', 'mifid', 'volatilidad', 'liquidez', 'paso', 'supero', 'mio'],
  },
  {
    plantilla: 'mi_anio',
    frases: ['mi ano', 'este ano', 'en el ano', 'ano en curso', 'mes a mes', 'cada mes', 'en lo que va de ano'],
    admite: ['ido', 'ha', 'va', 'mes', 'meses', 'evolucion', 'rentabilidad', 'ganado', 'he', 'llevo', 'lleva', 'cada', 'que', 'tal'],
  },
  {
    plantilla: 'mercado',
    frases: ['los mercados', 'el mercado', 'mercados', 'indices', 'indice', 'ibex', 'frente al mercado', 'mejor que el mercado', 'las bolsas', 'la bolsa'],
    admite: ['ido', 'ha', 'han', 'van', 'mercado', 'mercados', 'frente', 'comparado', 'comparada', 'mejor', 'peor', 'bolsa', 'bolsas', 'yo', 'referencia', 'que'],
  },
  {
    plantilla: 'divisas',
    frases: ['divisas', 'divisa', 'monedas', 'dolares', 'dolar', 'otras monedas', 'fuera del euro', 'tipo de cambio', 'yenes', 'libras'],
    admite: ['otras', 'otra', 'moneda', 'monedas', 'divisa', 'divisas', 'euros', 'euro', 'fuera', 'expuesto', 'exposicion', 'cambio', 'tipo', 'en', 'afecta', 'si', 'baja', 'sube', 'bajara', 'subiera', 'cae'],
  },
  {
    plantilla: 'escenarios',
    frases: ['escenarios', 'escenario', 'una crisis', 'cuanto podria perder', 'cuanto puedo perder', 'que espera el banco', 'el ano que viene', 'el proximo ano', 'en 2027'],
    admite: ['que', 'pasaria', 'pasa', 'pasar', 've', 'ves', 'tiene', 'podria', 'puede', 'pueda', 'mi', 'cartera', 'con', 'banco', 'espera', 'perder', 'ganar', 'crisis', 'si', 'hay', 'ano', 'proximo', 'viene', 'el', 'en', 'para', 'mis', 'carteras', 'peor', 'caso', 'del', 'los'],
  },
  {
    plantilla: 'renta',
    frases: ['la renta', 'declaracion de la renta', 'la declaracion', 'mi declaracion', 'borrador de la renta', 'que declaro', 'que tengo que declarar'],
    admite: ['pongo', 'poner', 'meto', 'declaro', 'declarar', 'tengo', 'borrador', 'mis', 'inversiones', 'sale', 'saldra'],
  },
  {
    plantilla: 'cierre_fiscal',
    frases: ['antes de fin de ano', 'antes de final de ano', 'antes de que acabe el ano', 'antes del 31 de diciembre', 'antes del 31', 'cierre fiscal', 'plan de pensiones', 'planes de pensiones', 'pagar menos impuestos', 'ahorrar impuestos', 'ahorrar en impuestos', 'compensar perdidas'],
    admite: ['puedo', 'hacer', 'impuestos', 'hacienda', 'mis', 'algo', 'aportar', 'fiscal', 'pagar', 'menos'],
  },
  {
    plantilla: 'objetivos',
    frases: ['objetivos', 'mi objetivo', 'mis objetivos', 'mis metas', 'mi meta', 'que recuerdas de mi', 'que sabes de mi', 'que guardas de mi', 'que tienes apuntado', 'que me prometio mi gestora', 'que me prometio mi gestor', 'compromisos'],
    admite: ['recuerdas', 'sabes', 'guardas', 'apuntado', 'apuntados', 'prometio', 'gestora', 'gestor', 'objetivo', 'meta', 'metas', 'cumpliendo', 'cumplo', 'llevo', 'van', 'voy'],
  },
  {
    plantilla: 'depositos',
    frases: ['deposito', 'depositos', 'plazo fijo', 'imposicion a plazo'],
    admite: ['vence', 'vencen', 'vencimiento', 'cuando', 'interes', 'intereses', 'tae', 'plazo', 'fijo', 'da', 'paga', 'rinde', 'cobro'],
  },
  // Datos de fuera y en el tiempo (decisión 67).
  {
    plantilla: 'real',
    frases: ['rentabilidad real', 'descontando la inflacion', 'quitando la inflacion', 'con la inflacion', 'la inflacion', 'inflacion', 'poder de compra', 'gano de verdad', 'he ganado de verdad', 'gano en realidad', 'ipc'],
    admite: ['gano', 'ganado', 'he', 'de', 'verdad', 'realidad', 'descontando', 'quitando', 'come', 'comido', 'comiendo', 'afecta', 'rentabilidad', 'real', 'pierdo', 'perdido', 'mi', 'si', 'se'],
  },
  {
    plantilla: 'rentas',
    frases: ['dividendos', 'cupones', 'que dinero me llega', 'dinero me llega', 'que me pagan', 'cuando cobro', 'que cobro', 'calendario de cobros', 'calendario de pagos', 'me pagan algo', 'reparten', 'reparte', 'acumulan', 'acumula', 'intereses', 'cobros'],
    admite: ['cuando', 'cobro', 'cobrare', 'pagan', 'paga', 'pagara', 'llega', 'llegan', 'llegara', 'mis', 'fondos', 'productos', 'acciones', 'deposito', 'algun', 'algo', 'si', 'o', 'dividendo', 'cupon', 'intereses'],
  },
  {
    plantilla: 'costes_tiempo',
    frases: ['en 10 anos', 'en 20 anos', 'en diez anos', 'en veinte anos', 'a largo plazo', 'con los anos', 'con el tiempo', 'a la larga'],
    admite: ['costes', 'comisiones', 'gastos', 'se', 'llevan', 'comen', 'cuestan', 'cuesta', 'costaran', 'costara', 'costarian', 'mis', 'fondos', 'productos', 'inversiones', 'cartera', 'pago', 'pagare', 'pagaria'],
  },
  {
    plantilla: 'frente_indice',
    frases: ['frente a su indice', 'contra su indice', 'a su indice', 'su indice de referencia', 'frente al indice', 'que su indice', 'que el indice', 'bate al indice'],
    admite: ['fondo', 'este', 'ese', 'le', 'ha', 'ido', 'bate', 'batido', 'gana', 'ganado', 'mejor', 'peor', 'que', 'he', 'subido', 'el', 'lo'],
  },
  {
    plantilla: 'solapamiento',
    frases: ['se pisan', 'se solapan', 'solapamiento', 'se parecen', 'en comun', 'las mismas empresas', 'las mismas acciones'],
    admite: ['fondos', 'dos', 'estos', 'esos', 'he', 'subido', 'que', 'empresas', 'acciones', 'tienen', 'entre', 'mucho', 'si', 'se', 'parecidos'],
  },
  // «Antes de firmar» (decisión 72): la última propuesta que ha subido.
  {
    plantilla: 'firmar',
    frases: ['antes de firmar', 'si firmo', 'firmar la propuesta', 'la propuesta de mi banco', 'la propuesta que he subido', 'la propuesta del banco', 'lo que me propone mi banco', 'lo que me proponen'],
    admite: ['que', 'cambia', 'pasa', 'pasaria', 'cuesta', 'costaria', 'me', 'firmo', 'firmar', 'firme', 'debo', 'saber', 'mirar', 'analiza', 'analizame', 'revisa', 'revisame', 'he', 'subido', 'propuesta', 'banco', 'gestora', 'gestor', 'lo', 'supone', 'implica'],
  },
  // Los vigías del cliente (decisión 73): «¿ha saltado algún aviso?». Poner uno nuevo lleva un número y va al modelo.
  {
    plantilla: 'vigias',
    frases: ['mis avisos', 'mis vigias', 'algun aviso', 'alguno de mis avisos', 'que avisos tengo', 'avisos tengo puestos', 'mis alertas', 'alguna alerta'],
    admite: ['ha', 'han', 'saltado', 'salta', 'que', 'tengo', 'puestos', 'puestas', 'como', 'van', 'estan', 'hay', 'cuales', 'son', 'dime', 'ensename', 'tienes'],
  },
  // El acta de la reunión con la gestora (decisión 76).
  {
    plantilla: 'acta',
    frases: ['el acta', 'acta de la reunion', 'que quedamos', 'en que quedamos', 'que acordamos', 'lo que acordamos', 'la ultima reunion', 'nuestra reunion', 'la reunion con mi gestora'],
    admite: ['que', 'en', 'de', 'la', 'reunion', 'con', 'mi', 'gestora', 'gestor', 'ultima', 'ensename', 'dime', 'quedamos', 'acordamos', 'hablamos', 'dijimos', 'paso', 'como', 'va', 'lo', 'me', 'prometio', 'tengo', 'hay', 'ver', 'quiero', 'abre', 'abreme'],
  },
  // Todas tus entidades juntas (decisión 77).
  {
    plantilla: 'entidades',
    frases: ['todas mis entidades', 'entre mis entidades', 'entre los dos bancos', 'entre mis bancos', 'todos mis bancos', 'en cada banco', 'en cada entidad', 'tengo repetido', 'productos repetidos', 'fondos repetidos', 'contando el otro banco', 'contando lo del otro banco', 'sumando el otro banco', 'sumando lo del otro banco'],
    admite: ['cuanto', 'cuanta', 'tengo', 'que', 'en', 'total', 'entre', 'dinero', 'hay', 'algo', 'algun', 'producto', 'fondo', 'todo', 'junto', 'juntas', 'sumado', 'mi', 'mis', 'es', 'lo', 'de', 'tienes', 'dime', 'ensename', 'y'],
  },
  // El semáforo de recompra (decisión 71).
  {
    plantilla: 'recompra',
    frases: ['volver a comprar', 'recomprar', 'recompra', 'regla de recompra', 'regla de los dos meses', 'semaforo de recompra', 'comprar otra vez', 'comprar de nuevo'],
    admite: ['puedo', 'podria', 'lo', 'vendi', 'vendido', 'he', 'perdidas', 'perdida', 'cuando', 'hasta', 'desde', 'regla', 'afecta', 'toca', 'si', 'se', 'sin', 'problema', 'problemas', 'semaforo', 'fiscal', 'fiscales', 'algo', 'tengo', 'esperar'],
  },
  // El detalle producto a producto del informe del banco (decisión 83).
  {
    plantilla: 'aporta',
    frases: ['que producto me ha dado mas', 'que me ha dado mas', 'que me ha ido mejor', 'que me ha ido peor', 'que producto ha ido mejor', 'que producto ha ido peor', 'que ha aportado mas', 'atribucion', 'que ha tirado de mi cartera', 'de donde viene mi rentabilidad', 'de donde sale mi rentabilidad'],
    admite: ['producto', 'productos', 'fondo', 'fondos', 'mejor', 'peor', 'mas', 'menos', 'dado', 'aportado', 'ido', 'ha', 'han', 'me', 'y', 'resultados', 'rentabilidad', 'viene', 'sale', 'donde', 'tirado'],
  },
  {
    plantilla: 'invertido',
    frases: ['cuanto puse', 'cuanto he puesto', 'cuanto he metido', 'cuanto meti', 'cuanto he invertido', 'cuanto inverti', 'cuanto he aportado a mi plan', 'cuanto he aportado a mis planes', 'cuanto llevo ganado con cada', 'cuanto he ganado con cada', 'ganancias sin vender', 'plusvalias latentes', 'cada compra', 'mis aportaciones'],
    admite: ['puse', 'puesto', 'metido', 'meti', 'invertido', 'inverti', 'aportado', 'en', 'cada', 'producto', 'productos', 'fondo', 'fondos', 'plan', 'planes', 'pensiones', 'seguros', 'acciones', 'vale', 'valen', 'hoy', 'ahora', 'y', 'cuanto', 'llevo', 'ganado', 'he', 'uno', 'ellos', 'total', 'latentes', 'plusvalias', 'compra', 'compras', 'aportaciones'],
  },
  {
    plantilla: 'gestionada',
    frases: ['cartera gestionada', 'mi gestionada', 'gestion discrecional', 'cartera discrecional', 'que ha hecho el gestor', 'que ha hecho mi gestor', 'que dice el gestor', 'que dice mi gestor', 'comentario del gestor'],
    admite: ['que', 'ha', 'hecho', 'hace', 'dice', 'gestor', 'gestora', 'gestionada', 'discrecional', 'cartera', 'esta', 'invertida', 'en', 'tiene', 'dentro', 'lleva', 'comentario', 'explica', 'explicame', 'ido', 'tal'],
  },
  {
    plantilla: 'sostenible',
    frases: ['sostenible', 'sostenibles', 'sostenibilidad', 'esg', 'sfdr', 'inversion responsable', 'articulo 8', 'articulo 9'],
    admite: ['inversion', 'inversiones', 'cuanto', 'cuanta', 'parte', 'de', 'es', 'son', 'tengo', 'mi', 'cartera', 'responsable', 'fondos', 'productos', 'articulo'],
  },
  {
    plantilla: 'calidad_renta_fija',
    frases: ['rating', 'ratings', 'calidad de mis bonos', 'calidad de mi renta fija', 'vencimientos de mis bonos', 'vencimientos de mi renta fija', 'vencimientos'],
    admite: ['renta', 'fija', 'bonos', 'bono', 'calidad', 'vencimientos', 'vencen', 'cuando', 'que', 'tienen', 'rating', 'ratings', 'emisores'],
  },
];

/** Un «sí» suelto, con o sin cortesía: «sí», «vale, gracias», «claro que sí», «venga, adelante». */
const SI = 'si|vale|claro|ok|okay|venga|dale|adelante|perfecto|de acuerdo|bueno|a ver|me interesa|ensenamelo|muestramelo|dimelo|hazlo|calculalo|que si|claro que si|por supuesto|genial';
// «Gracias» o «por favor» solo acompañan: solos no son un sí.
const AFIRMATIVO = new RegExp(`^(${SI})( (${SI}|gracias|por favor|porfa))*$`);

/** Sin tildes ni signos, en minúsculas y con un espacio entre palabras. */
export function normalizar(t: string): string {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** ¿Encaja la pregunta (normalizada) con la intención? Quita sus frases y mira que lo que queda sea relleno o palabras suyas. */
function encaja(q: string, i: Intencion): boolean {
  const frases = i.frases.filter((f) => new RegExp(`(^| )${f}( |$)`).test(q));
  if (!frases.length) return false;
  let resto = ` ${q} `;
  for (const f of frases.sort((a, b) => b.length - a.length)) resto = resto.replaceAll(` ${f} `, ' ');
  const admite = new Set(i.admite ?? []);
  return resto.trim().split(' ').filter(Boolean).every((p) => RELLENO.has(p) || admite.has(p));
}

/**
 * La plantilla que contesta la pregunta, o `null` para que vaya al modelo.
 * `vale(id)` dice si esa plantilla sirve para este cliente (servicio y canal): si no, al modelo, que sabe explicar por qué.
 */
export function reconocerPregunta(pregunta: string, vale: (plantilla: string) => boolean, conv?: Pick<Conversacion, 'carril' | 'oferta'>): string | null {
  const q = normalizar(pregunta);
  if (!q || q.length > 120) return null;
  // «Sí» a lo que Faro acaba de ofrecer («¿Quieres ver cómo va cada producto?»): eso.
  if (conv?.oferta && AFIRMATIVO.test(q)) return vale(conv.oferta) ? conv.oferta : null;
  // «¿Y en renta variable?» justo después de una simulación habla de la simulación: lo sigue el modelo.
  if (conv?.carril === 'modelo' && /^y /.test(q)) return null;
  const candidatas = INTENCIONES.filter((i) => encaja(q, i)).map((i) => i.plantilla);
  // «Cuánto vale» con varias carteras es «cada cartera»: si la general no vale para el cliente, cuenta la otra.
  const validas = [...new Set(candidatas)].filter(vale);
  return validas.length === 1 ? validas[0]! : null;
}

/** Las preguntas de los botones, escritas tal cual, también se reconocen: el mismo texto da la misma respuesta. */
export function reconocerBoton(pregunta: string, botones: { texto: string; plantilla?: string }[]): string | null {
  const q = normalizar(pregunta);
  return botones.find((b) => b.plantilla && normalizar(b.texto) === q)?.plantilla ?? null;
}

const ESTILOS_DICHOS = '(?:value|growth|quality|valor|crecimiento|calidad|indexado|de dividendos)';
const PREGUNTAS_ESTILO = [
  new RegExp(`^(?:y )?(?:que|cual es el|cual) (?:tipo de fondo|tipo|estilo|clase de fondo|estilo de inversion) (?:es|tiene|sigue|usa) (.+)$`),
  new RegExp(`^(?:y )?(?:es )?(.+?) (?:es|sigue) (?:un fondo |una gestora )?(?:de estilo |estilo )?${ESTILOS_DICHOS}(?: o ${ESTILOS_DICHOS})*$`),
  new RegExp(`^(?:y )?(?:el |cual es el )?estilo (?:de inversion )?(?:de|del) (.+)$`),
  new RegExp(`^(?:y )?(.+?) (?:es )?(?:value|growth|quality) o (?:value|growth|quality)(?: o (?:value|growth|quality))?$`),
];

/**
 * «¿Qué tipo de fondo es azValor?», «¿Cobas es value o growth?»: el fondo por el que pregunta (decisión 65). Lo busca después el
 * código en el catálogo de estilos; si no está, la pregunta va al modelo, que dirá que no lo tiene con fuente.
 */
export function reconocerEstilo(pregunta: string): string | null {
  const q = normalizar(pregunta);
  if (!q || q.length > 90) return null;
  for (const re of PREGUNTAS_ESTILO) {
    const m = re.exec(q);
    const x = m?.[1]?.replace(/^(?:el|la|los|las) /, '').replace(/^(?:fondo|fondos) /, '').replace(/ (?:fi|fondo)$/, '').trim();
    if (x && x.length >= 3 && !/^(?:mi|mis|tu|tus|su|sus|este|ese|esto|eso|que|cual|el que|lo que)\b/.test(x)) return x;
  }
  return null;
}
