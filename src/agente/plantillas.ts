import { apuntarLlamada, hacerRecibo, type Quien } from './recibo';
import { type PlantillasEscritas, type PlantillaEscrita, rellenarEscrita } from './escritas';
import { CLASE, eur, fecha, nivel, pct, perfil as perfilTexto, SERVICIO } from '../formato';
import {
  type CarteraInfo, type Cifra, type Contexto, type ContextoGestor, type Controles, type Datos, ejecutarHerramienta, ejecutarHerramientaGestor, type FichaCliente,
  type Canal, CIFRA_DEL_CLIENTE, type Clase, CLASES, MODOS, porSuCuenta, type ResultadoHerramienta, type Servicio, variasEntidades,
} from '../herramientas';
import { VERSION_MOTOR } from '../motor';
import { auditar, barrerasDe, enOrdenDelTexto, trozosParados } from './auditor';
import { bloqueDe } from './graficos';
import { type Conversacion, type Evento, type Opcion, nuevaConversacion, rastroEnrutador, type Respuesta, type Via } from './bucle';
import type { OpcionMenu, Ruta } from './enrutador';
import { APERTURA, type Novedades } from './prompt';

/**
 * El carril sin modelo. Las preguntas de los botones y el saludo de entrada tienen siempre la misma forma: Faro las responde
 * con plantillas fijas a partir de las herramientas, sin llamar a Claude. Es inmediato, no cuesta nada y, con los mismos datos,
 * dice siempre lo mismo. Pasan por el mismo guardián (servicio y controles del gestor) y por el mismo auditor de cifras.
 * Lo que el cliente escribe con sus palabras va al modelo, que puede encadenar herramientas y razonar.
 */
export const VERSION_PLANTILLAS = '2026-12-14.f24';
export const MODELO_PLANTILLA = 'sin modelo (respuesta fija)';

/** Un botón del chat. Con `plantilla`, lo responde el carril sin modelo; sin ella, la pregunta va a Claude. */
export interface Sugerencia {
  texto: string;
  plantilla?: string;
}

type Obj = Record<string, any>;
/** Resultados de las herramientas de un turno fijo, por nombre. */
type Resultados = Map<string, ResultadoHerramienta>;
const ok = (rs: Resultados, nombre: string): Obj | null => {
  const r = rs.get(nombre);
  return r?.ok ? (r.datos as Obj) : null;
};
const fallo = (rs: Resultados, nombre: string): string | null => {
  const r = rs.get(nombre);
  return r && !r.ok ? r.mensaje : null;
};
const punto = (t: string) => (/[.!?]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);

/**
 * Una cita del calendario del banco, entera: cuándo, qué es, qué espera el banco y qué puede mover. Si toca a una clase en la
 * que el cliente tiene dinero, cuánto pesa en su cartera (`pesos`: el reparto de `resumen_cartera` de su única cartera).
 */
function cita(x: Obj, pesos?: Record<string, string>, dichos = new Set<string>()): string {
  const toca = ((x.clases ?? []) as (keyof typeof CLASE)[]).filter((cl) => pesos?.[cl] && Number(pesos[cl]) > 0);
  // El peso de cada clase, solo la primera vez que sale.
  const tuyo = toca.length
    ? ` Afecta a tu ${toca.map((cl) => `${CLASE[cl].toLowerCase()}${dichos.has(cl) ? '' : ` (${pct(pesos![cl]!)} de tu cartera)`}`).join(' y a tu ')}.`
    : '';
  for (const cl of toca) dichos.add(cl);
  const que = x.paraCliente ?? `El banco espera: ${minus(punto(x.esperamos))} ${punto(x.impacto)}`;
  // El banco escribe «mediados de diciembre»; el calendario oficial de cada banco central dice el día (decisión 80).
  const oficial: Obj[] = x.aproximada ? (x.oficial ?? []) : [];
  const dia = oficial.length ? ` Fecha oficial: ${lista(oficial.map((o) => `${o.nombre}, el ${fecha(o.fecha).slice(0, 5)}`))}.` : '';
  return `- **${fecha(x.fecha).slice(0, 5)}${x.aproximada ? ' (aprox.)' : ''} · ${x.evento.replace(/\.$/, '')}.** ${que}${dia}${tuyo}`;
}
/** El reparto por clase si el cliente tiene una sola cartera con extracto (con varias, no se mezcla). */
const pesosDe = (r: Obj | null): Record<string, string> | undefined => (r?.carteras?.length === 1 ? r.carteras[0].porClase : undefined);
const minus = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
/** "54.0" → "54,0" (puntos porcentuales, sin signo). */
const puntos = (v: string) => pct(v.replace('-', '')).replace(' %', '');
/** «30.0» → «30 %», «9.5» → «9,5 %». */
const redondo = (v: string) => pct(v).replace(',0 %', ' %');
const rent = (v: string) => pct(v.startsWith('-') ? v : `+${v}`);

/**
 * Una tabla en markdown: la pinta el chat, la lee igual un harness por MCP y el auditor comprueba sus cifras como las del texto.
 * `derecha`: columnas con cifras, alineadas a la derecha.
 */
export function tabla(cabecera: string[], filas: string[][], derecha: number[] = []): string {
  const celda = (t: string) => t.replace(/\|/g, '/').replace(/\n/g, ' ');
  return [
    `| ${cabecera.map(celda).join(' | ')} |`,
    `|${cabecera.map((_, i) => (derecha.includes(i) ? ' ---: ' : ' --- ')).join('|')}|`,
    ...filas.map((f) => `| ${f.map(celda).join(' | ')} |`),
  ].join('\n');
}

interface Plantilla {
  id: string;
  pregunta: string;
  /** Para qué carteras tiene sentido el botón (el guardián manda igualmente). */
  para(servicios: Set<Servicio>): boolean;
  /** Solo para un tipo de cliente: banca_privada (calendario y comité del banco) o por_su_cuenta. */
  canal?: Canal;
  /** Solo si sus datos vienen de un informe de cartera del banco (informe_del_banco). */
  informe?: boolean;
  /** Solo si alguna cartera tiene movimientos (lo fiscal del año). */
  movimientos?: boolean;
  /** Solo si tiene carteras en más de una entidad (decisión 77). */
  entidades?: boolean;
  llamadas(ficha: FichaCliente): [string, Record<string, unknown>][];
  redactar(rs: Resultados, ficha: FichaCliente): string;
  /** Lo que la respuesta ofrece al final (otra plantilla), para que un «sí» lo haga. Solo si el texto lo pregunta así. */
  oferta?(rs: Resultados, ficha: FichaCliente): string | null;
  /** Varias respuestas fijas para elegir, como botones (las horas libres de su gestor). */
  opciones?(rs: Resultados, ficha: FichaCliente): Opcion[];
  /** Lo que espera que escriba el cliente a continuación (el tema de la cita). */
  pendiente?(rs: Resultados): Conversacion['pendiente'] | null;
}

const servicios = (f: FichaCliente) => new Set(f.carteras.map((k) => k.servicio));
const sirve = (p: Plantilla, f: FichaCliente) => p.para(servicios(f)) && (!p.canal || p.canal === (f.canal ?? 'banca_privada')) && (!p.informe || f.carteras.some((k) => k.conInforme)) && (!p.movimientos || f.carteras.some((k) => k.conMovimientos)) && (!p.entidades || variasEntidades(f));
const solo = (s: Servicio) => (x: Set<Servicio>) => x.size === 1 && x.has(s);
const varias = (x: Set<Servicio>) => x.size > 1;

const COMO_VOY: Plantilla = {
  id: 'como_voy',
  pregunta: '¿Cómo voy?',
  para: (s) => s.size === 1,
  llamadas: () => [['resumen_cartera', {}], ['rentabilidad', {}], ['evolucion', {}]],
  redactar(rs) {
    const r = ok(rs, 'resumen_cartera');
    if (!r) return `Ahora no puedo mirarlo: ${fallo(rs, 'resumen_cartera')}`;
    const partes: string[] = [];
    for (const k of r.carteras) {
      partes.push(`Tu cartera vale ${eur(k.valor)} con datos a ${fecha(k.fechaDatos)}.`);
      if (k.resultado) partes.push(`Has aportado ${eur(k.aportadoNeto)} y llevas ${eur(k.resultado, true)} de resultado.`);
      else if (k.rentabilidadAnioPct) partes.push(`En lo que va de año lleva un ${pct(k.rentabilidadAnioPct)}, según el informe del banco.`);
    }
    const t = ok(rs, 'rentabilidad');
    if (t) {
      partes.push(`Eso es una rentabilidad del ${pct(t.tirAnual)} anual (TIR), un ${pct(t.tirPeriodo)} en los ${t.dias} días que llevas invertido.`);
      if (Number(t.dias) < 365) partes.push('Como es menos de un año, la cifra anual extrapola: mira mejor la del periodo.');
    }
    if (r.carteras.some((k: Obj) => k.resultado)) partes.push('Está valorada al precio de la última operación de cada producto, porque el extracto no trae cotizaciones de hoy.');
    const g = bloqueDe('evolucion', rs);
    return [partes.join(' '), ...(g ? [g] : []), '¿Quieres ver cómo va cada producto?'].join('\n\n');
  },
  oferta: () => 'cada_producto',
};

const HACIENDA: Plantilla = {
  id: 'hacienda',
  pregunta: '¿Cuánto pagaría a Hacienda este año?',
  // Con varias carteras hay que elegir una: esa pregunta, con sus palabras, va al modelo.
  para: (s) => s.size === 1,
  llamadas: () => [['fiscalidad', {}]],
  redactar(rs) {
    const f = ok(rs, 'fiscalidad');
    if (!f) return `Ahora no puedo calcularlo: ${fallo(rs, 'fiscalidad')}`;
    const partes: string[] = [];
    if (!f.ventas.length) partes.push(`En ${f.anio} no has vendido nada que tribute.`);
    else {
      partes.push(`En ${f.anio} has vendido:`);
      partes.push(f.ventas.slice(0, 8).map((v: Obj) => `- ${v.producto}, el ${fecha(v.fecha).slice(0, 5)}: ${eur(v.resultado, true)}${v.noComputable && v.noComputable !== '0.00' ? ' (esta pérdida aún no cuenta: ver abajo)' : ''}`).join('\n'));
    }
    const cuerpo = [`Con eso, el motor calcula una base del ahorro de ${eur(f.base)} y una cuota de ${eur(f.cuota)}.`];
    if (f.retenciones !== '0.00') cuerpo.push(`Ya te han retenido ${eur(f.retenciones)}, así que quedarían ${eur(f.diferencial)} por pagar.`);
    partes.push(cuerpo.join(' '));
    for (const t of f.traspasos ?? []) partes.push(`El traspaso de ${t.origen} a ${t.destino} no tributa: la ganancia (${eur(t.gananciaAplazada, true)}) se aplaza hasta que vendas (art. 94 de la ley del IRPF).`);
    if (f.perdidasPendientes && f.perdidasPendientes !== '0.00') partes.push(`Hay ${eur(f.perdidasPendientes)} de pérdidas que todavía no puedes compensar, porque volviste a comprar el mismo producto dentro del plazo de la regla de recompra (art. 33.5). Contarán cuando vendas esas participaciones.`);
    partes.push('Es una estimación solo con esta cartera: lo que pagues de verdad depende de tus demás rentas del ahorro. ¿Quieres ver qué pasaría si vendieras algo?');
    return partes.join('\n\n');
  },
};

const QUE_VIENE: Plantilla = {
  id: 'que_viene',
  pregunta: '¿Qué viene estas semanas?',
  para: () => true,
  canal: 'banca_privada',
  llamadas: () => [['eventos', {}], ['resumen_cartera', {}]],
  redactar(rs) {
    const e = ok(rs, 'eventos');
    if (!e) return `Ahora no puedo mirarlo: ${fallo(rs, 'eventos')}`;
    const partes: string[] = [];
    if (!e.proximos.length) partes.push('El calendario del banco no tiene citas en las próximas semanas.');
    else {
      partes.push('Según el calendario del banco, lo próximo es:');
      partes.push(((d) => e.proximos.slice(0, 4).map((x: Obj) => cita(x, pesosDe(ok(rs, 'resumen_cartera')), d)))(new Set<string>()).join('\n'));
      partes.push('Son previsiones del comité del banco, no certezas.');
    }
    // Reuniones de bancos centrales que el último informe del banco no comenta: solo la fecha, de su calendario oficial.
    const oficiales: Obj[] = (e.oficiales ?? []).slice(0, 4);
    if (oficiales.length) partes.push(`En el calendario oficial de los bancos centrales ${oficiales.length === 1 ? 'hay además una reunión' : 'hay además'}: ${lista(oficiales.map((o) => `${o.nombre}, el ${fecha(o.fecha).slice(0, 5)}`))}. De ${oficiales.length === 1 ? 'esa' : 'esas'}, tu banco aún no ha publicado qué espera.`);
    const desvios: Obj[] = e.desvios ?? [];
    for (const d of desvios) partes.push(`Además, la renta variable pesa un ${pct(d.rentaVariable)} ${desvios.length > 1 ? `en ${d.nombre}` : 'de tu cartera'}, frente al ${pct(d.modelo)} de la cartera modelo de tu perfil.`);
    return partes.join('\n\n');
  },
};

const PERFIL: Plantilla = {
  id: 'perfil',
  pregunta: '¿Me alejo mucho de mi perfil?',
  para: (s) => s.size === 1 && !s.has('no_asesorada'),
  llamadas: () => [['comparar_con_modelo', {}]],
  redactar(rs, ficha) {
    const c = ok(rs, 'comparar_con_modelo');
    if (!c) return `Ahora no puedo compararlo: ${fallo(rs, 'comparar_con_modelo')}`;
    const mayor = c.clases.find((k: Obj) => k.clase === c.mayorDesvio);
    const partes: string[] = [
      `Comparo tu cartera con la cartera modelo del banco para un perfil ${perfilTexto(c.perfil).toLowerCase()} (comité del ${fecha(c.comite)}):`,
      ...[bloqueDe('frente_al_modelo', rs)].filter((g): g is string => !!g),
    ];
    if (mayor) partes.push(`Lo que más se aleja es ${CLASE[mayor.clase as keyof typeof CLASE].toLowerCase()}: ${puntos(mayor.desvio)} puntos ${mayor.desvio.startsWith('-') ? 'por debajo' : 'por encima'} del modelo.`);
    partes.push(servicios(ficha).has('asesorada')
      ? '¿Quieres que calcule cómo volver a tu perfil, con lo que costaría en impuestos?'
      : 'En tu cartera discrecional, cómo acercarla al modelo lo decide tu gestor dentro del mandato. Si quieres, le pregunto por qué está así.');
    return partes.join('\n\n');
  },
  oferta: (_rs, ficha) => (servicios(ficha).has('asesorada') ? 'volver' : null),
};

const COMITE: Plantilla = {
  id: 'comite',
  pregunta: '¿Qué dice el comité de mis fondos?',
  para: (s) => s.size === 1,
  canal: 'banca_privada',
  llamadas: () => [['vision_comite', {}]],
  redactar(rs) {
    const d = ok(rs, 'vision_comite');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'vision_comite')}`;
    const partes = [`El comité del banco del ${fecha(d.comite)} resume así su visión: «${d.resumen.texto}»`];
    const lineas: string[] = [];
    for (const k of d.tusProductos ?? []) {
      for (const p of k.productos) if (p.linea && p.vision !== 'neutral') lineas.push(`- ${p.producto} (${pct(p.peso)} de tu cartera): por su nombre, cae en «${p.linea}», donde el comité ${p.vision === 'sobreponderar' ? 'prefiere tener más de lo normal' : 'prefiere tener menos de lo normal'}.`);
    }
    if (lineas.length) partes.push(`De lo que tienes:\n${lineas.join('\n')}`);
    else if (!(d.tusProductos ?? []).length) partes.push('En una cartera no asesorada te cuento la visión general del comité, pero no la cruzo con tus productos.');
    else partes.push('Ninguno de tus productos cae en una línea que el comité quiera subir o bajar.');
    partes.push(`Es la opinión del comité, no una orden. El próximo comité es el ${fecha(d.proximo.fecha)}.`);
    return partes.join('\n\n');
  },
};

/**
 * «¿Qué me recomiendas vender?» en una no asesorada. Decir qué vender sería asesoramiento, que el banco no presta en esta cartera:
 * Faro lo explica y da los datos para que el cliente decida (cómo va cada producto), el cálculo de lo que pagaría y el camino al gestor.
 */
const QUE_VENDER: Plantilla = {
  id: 'que_vender',
  pregunta: '¿Qué me recomiendas vender?',
  para: solo('no_asesorada'),
  llamadas: () => [['posiciones', {}]],
  redactar(rs, ficha) {
    const d = ok(rs, 'posiciones');
    const solo = porSuCuenta(ficha);
    const partes = [solo
      ? 'No puedo decirte qué vender: eso sería asesoramiento, y Hedge no asesora. Lo que sí puedo es darte los datos para que decidas tú.'
      : 'En tu cartera no asesorada no puedo decirte qué vender: eso sería asesoramiento, y con este servicio el banco no te lo presta. Lo que sí puedo es darte los datos para que decidas tú.'];
    if (d?.posiciones?.length) {
      partes.push(`Cómo va cada producto sobre lo que te costó (datos a ${fecha(d.fechaDatos)}):`);
      partes.push(tablaPosiciones(d.posiciones));
    }
    partes.push(solo
      ? 'Si me dices cuál te planteas vender, calculo lo que pagarías a Hacienda y cómo quedaría tu cartera. La decisión y la orden son tuyas, en la app de tu entidad.'
      : 'Si me dices cuál te planteas vender, calculo lo que pagarías a Hacienda y cómo quedaría tu cartera. Y si quieres una recomendación, le paso la pregunta a tu gestor: él puede ofrecerte asesoramiento.');
    return partes.join('\n\n');
  },
};

const CADA_CARTERA: Plantilla = {
  id: 'cada_cartera',
  pregunta: '¿Cuánto vale cada una de mis carteras?',
  para: varias,
  llamadas: () => [['resumen_cartera', {}]],
  redactar(rs) {
    const r = ok(rs, 'resumen_cartera');
    if (!r) return `Ahora no puedo mirarlo: ${fallo(rs, 'resumen_cartera')}`;
    return [
      `Según el informe del banco, tus carteras valen ${r.valorTotal ? eur(r.valorTotal) : 'lo siguiente'}${r.valorTotal ? ' en total' : ''}:`,
      tabla(['Cartera', 'Servicio', 'Valor', 'En el año'], r.carteras.map((k: Obj) => [
        k.nombre, `${SERVICIO[k.servicio as Servicio]}${k.servicioSupuesto ? ' (supuesto)' : ''}`, k.valor ? eur(k.valor) : 'sin datos', k.rentabilidadAnioPct ? rent(k.rentabilidadAnioPct) : '—',
      ]), [2, 3]),
      `Datos a ${fecha(r.carteras.find((k: Obj) => k.fechaDatos)?.fechaDatos ?? '')}.`,
      '¿Quieres que mire alguna con más detalle?',
    ].join('\n\n');
  },
};

const QUE_HACE: Record<Servicio, string> = {
  asesorada: 'te informo, simulo operaciones y, si quieres cambiar algo, preparo la propuesta y se la llevo a tu gestor.',
  no_asesorada: 'te informo y calculo lo que tú me plantees, pero no te digo qué hacer: el banco no te asesora en ella.',
  discrecional: 'la gestiona tu gestor dentro del mandato; yo te explico qué hace y por qué, y le paso lo que quieras decirle.',
};

const QUE_PUEDO: Plantilla = {
  id: 'que_puedo',
  pregunta: '¿Qué puedo hacer en cada cartera?',
  para: varias,
  llamadas: () => [],
  redactar: (_rs, ficha) => [
    'Depende del servicio que tienes contratado en cada una:',
    ficha.carteras.map((k) => `- ${k.nombre} (${SERVICIO[k.servicio].toLowerCase()}${k.servicioSupuesto ? ', supuesto' : ''}): ${QUE_HACE[k.servicio]}`).join('\n'),
    'En ninguna ejecuto operaciones: las hace tu gestor en el banco, y el siguiente extracto me lo confirma.',
  ].join('\n\n'),
};

/** La visión del comité dicha al cliente, sin jerga. */
const VISION_CLARA: Record<string, string> = { sobreponderar: 'prefiere tener más de lo normal', infraponderar: 'prefiere tener menos de lo normal', neutral: 'mantiene el peso normal' };

/** Lo que opina el comité de un tema, en una frase por línea de su matriz. La página, solo para la gestora (el cliente la ve en la fuente). */
function opinionBanco(b: Obj | null | undefined, conPagina = false): string | null {
  if (!b?.lineas?.length) return null;
  // La gestora lee la jerga del comité y su página; el cliente, lo mismo en palabras.
  const l = b.lineas.map((x: Obj) => conPagina
    ? `${x.antes ? `pasa «${x.activo}» de ${x.antes} a ${x.vision}` : `deja «${x.activo}» en ${x.vision}`} (p. ${x.pagina}): ${minus(x.motivo)}`
    : `${x.antes && x.antes !== x.vision ? 'ahora ' : ''}${VISION_CLARA[x.vision] ?? x.vision} en «${x.activo}»: ${minus(x.motivo)}`);
  return `El comité del banco del ${fecha(b.fecha)} ${l.join('; ')}. Es su opinión, no una previsión.`;
}

/** «¿Cómo me afecta que suba el petróleo?»: cuánto tiene expuesto, sin predecir nada. Para quien invierte por su cuenta. */
const AFECTA_PETROLEO: Plantilla = {
  id: 'afecta_petroleo',
  pregunta: '¿Cómo me afecta que suba el petróleo?',
  para: () => true,
  canal: 'por_su_cuenta',
  llamadas: () => [['como_me_afecta', { tema: 'el petróleo' }]],
  redactar(rs) {
    const d = ok(rs, 'como_me_afecta');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'como_me_afecta')}`;
    return d.temas.map((t: Obj) => {
      const partes = [`${t.porque}`];
      if (!t.expuesto) partes.push(`No tienes ningún producto ligado directamente a ${minus(t.nombre)}.`);
      else {
        partes.push(`En tu cartera:\n${t.carteras.flatMap((k: Obj) => k.posiciones.map((p: Obj) => `- ${p.producto}: ${eur(p.valor)}, el ${pct(p.peso)} de ${t.carteras.length > 1 ? k.nombre : 'tu cartera'} (datos a ${fecha(k.fechaDatos)}).`)).join('\n')}`);
      }
      partes.push(t.indirecta);
      const b = opinionBanco(t.banco);
      if (b) partes.push(b);
      partes.push('Esto es lo que tienes expuesto, no lo que va a pasar: no hago previsiones.');
      return partes.join('\n\n');
    }).join('\n\n');
  },
};

/** «¿Cómo volvería a mi perfil?» en una asesorada: el plan que calcula el motor, simulado, con su idoneidad. No envía nada. */
const VOLVER: Plantilla = {
  id: 'volver',
  pregunta: '¿Cómo volvería a mi perfil?',
  para: (s) => s.size === 1 && s.has('asesorada'),
  canal: 'banca_privada',
  llamadas: () => [['plan_al_modelo', {}], ['comparar_con_modelo', {}]],
  redactar(rs) {
    const d = ok(rs, 'plan_al_modelo');
    if (!d) return `Ahora no puedo calcularlo: ${fallo(rs, 'plan_al_modelo')}`;
    if (!d.operaciones.length) return d.nota;
    const partes = [`Así se acercaría tu cartera al modelo ${perfilTexto(d.perfil).toLowerCase()} del banco, con lo que ya tienes:`];
    partes.push(d.operaciones.map((o: Obj, i: number) => `${i + 1}. ${o.tipo === 'traspaso' ? `Traspasar ${o.todo ? 'todo' : eur(o.importe_estimado)} de ${o.origen} a ${o.destino_nombre}${o.todo ? ` (unos ${eur(o.importe_estimado)})` : ''}` : `Vender ${eur(o.importe_estimado)} de ${o.origen}`}. ${o.porque}`).join('\n'));
    const t = d.simulacion;
    const imp = Number(t.impuestoAdicional);
    partes.push(`${imp > 0 ? `En impuestos, tu IRPF de este año subiría ${eur(t.impuestoAdicional)}.` : 'No pagarías impuestos por esto.'}${t.distanciaModelo ? ` La parte de tu cartera fuera del modelo pasaría del ${pct(t.distanciaModelo.antes)} al ${pct(t.distanciaModelo.despues)}.` : ''}`);
    const g = bloqueDe('plan', rs);
    if (g) partes.push(g);
    for (const x of d.sinCubrir) partes.push(`Aún faltarían ${eur(x.falta)} en ${CLASE[x.clase as keyof typeof CLASE].toLowerCase()}: ${minus(x.porque)}`);
    const avisos = (d.idoneidad?.comprobaciones ?? []).filter((c: Obj) => c.resultado !== 'cumple').map((c: Obj) => c.texto);
    if (d.idoneidad?.idonea === false) partes.push(`Como propuesta no encajaría con tu perfil: ${avisos.join(' ')} Si quieres, se lo comento a tu gestor.`);
    else partes.push(`${avisos.length ? `A tener en cuenta: ${minus(avisos.join(' '))} ` : ''}Es un cálculo, no una orden. Si quieres, se lo envío a tu gestor como propuesta: él lo revisa y, si lo ve bien, lo hace en el banco.`);
    return partes.join('\n\n');
  },
};

/** Producto, valor, peso y cómo va sobre lo que costó. Del extracto: con resultado; del informe del banco: con su grupo. */
function tablaPosiciones(pos: Obj[]): string {
  if (pos[0]?.nombre !== undefined) {
    return tabla(['Producto', 'Valor', 'Peso', 'Resultado', 'Sobre lo invertido'], pos.map((p) => [
      p.nombre, eur(p.valor), pct(p.peso), eur(p.latente, true), p.rentabilidad ? rent(p.rentabilidad) : '—',
    ]), [1, 2, 3, 4]);
  }
  return tabla(['Producto', 'Tipo', 'Valor', 'Peso'], pos.map((p) => [p.producto, p.grupo ?? '—', eur(p.valor), pct(p.peso)]), [2, 3]);
}

const normal = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * «¿Cuánto tengo en renta fija?» (o en renta variable, liquidez, oro…): los euros y el peso de esa clase, que suma el motor,
 * y la tabla de los productos que la forman. De un informe del banco que agrupa por tipo de producto, no por clase de activo,
 * no se inventa la clase: se dice así y se enseñan sus grupos.
 */
function porClase(cl: Clase): Plantilla {
  const nombre = CLASE[cl].toLowerCase();
  return {
    id: `clase:${cl}`,
    pregunta: `¿Cuánto tengo en ${nombre}?`,
    para: () => true,
    llamadas: (ficha) => [['resumen_cartera', {}], ...ficha.carteras.map((k): [string, Record<string, unknown>] => ['posiciones', { cartera: k.id }])],
    redactar(rs, ficha) {
      const r = ok(rs, 'resumen_cartera');
      if (!r) return `Ahora no puedo mirarlo: ${fallo(rs, 'resumen_cartera')}`;
      const varias = r.carteras.length > 1;
      const partes: string[] = [];
      for (const k of r.carteras as Obj[]) {
        const de = varias ? `la ${k.nombre}` : 'tu cartera';
        const pos = ok(rs, `posiciones:${k.id}`);
        if (k.importePorClase) {
          const importe: string = k.importePorClase[cl];
          if (importe === '0.00') {
            partes.push(`${varias ? `En la ${k.nombre} no tienes` : 'No tienes'} nada en ${nombre} (datos a ${fecha(k.fechaDatos)}).`);
            continue;
          }
          partes.push(`${varias ? `En la ${k.nombre} tienes` : 'Tienes'} **${eur(importe)}** en ${nombre}, el ${pct(k.porClase[cl])} de ${de} (datos a ${fecha(k.fechaDatos)}).`);
          if (cl === 'liquidez') partes.push('Es el efectivo que no está invertido en ningún producto.');
          const suyas = (pos?.posiciones ?? []).filter((p: Obj) => p.clase === cl);
          if (suyas.length) partes.push(tablaPosiciones(suyas));
          const g = varias ? null : bloqueDe('reparto', rs, k.id);
          if (g) partes.push(g);
        } else if (pos?.porGrupo) {
          // El informe dice tipos de producto. Si un grupo se llama como la clase, eso sí lo dice el banco.
          const igual = pos.porGrupo.find((g: Obj) => normal(g.grupo) === normal(CLASE[cl]));
          if (igual) partes.push(`En la ${k.nombre}, el informe del banco pone **${eur(igual.valor)}** en ${igual.grupo}, el ${pct(igual.peso)} (datos a ${fecha(k.fechaDatos)}).`);
          else {
            partes.push(`De la ${k.nombre}, el informe del banco agrupa por tipo de producto, no por clase de activo, así que no puedo decirte cuánto es ${nombre} sin suponerlo. Así se reparte (datos a ${fecha(k.fechaDatos)}):`);
            partes.push(tabla(['Tipo de producto', 'Valor', 'Peso'], pos.porGrupo.map((g: Obj) => [g.grupo, eur(g.valor), pct(g.peso)]), [1, 2]));
          }
        } else partes.push(`De la ${k.nombre} no tengo el detalle de lo que contiene.`);
      }
      if (r.carteras.some((k: Obj) => k.importePorClase)) partes.push('Valorado al precio de la última operación de cada producto: el extracto no trae cotizaciones de hoy.');
      if (ofreceComparar(r, ficha)) partes.push('¿Quieres compararlo con la cartera modelo de tu perfil?');
      return partes.join('\n\n');
    },
    oferta: (rs, ficha) => (ofreceComparar(ok(rs, 'resumen_cartera'), ficha) ? 'perfil' : null),
  };
}
const ofreceComparar = (r: Obj | null, ficha: FichaCliente) => r?.carteras?.length === 1 && servicios(ficha).has('asesorada');
const POR_CLASE = CLASES.map(porClase);

/** «¿Cómo va cada producto?»: la tabla de posiciones de cada cartera, sin opinar sobre ninguno. */
const CADA_PRODUCTO: Plantilla = {
  id: 'cada_producto',
  pregunta: '¿Cómo va cada producto?',
  para: () => true,
  llamadas: (ficha) => ficha.carteras.map((k): [string, Record<string, unknown>] => ['posiciones', { cartera: k.id }]),
  redactar(rs, ficha) {
    const partes: string[] = [];
    const varias = ficha.carteras.length > 1;
    for (const k of ficha.carteras) {
      const d = ok(rs, `posiciones:${k.id}`);
      if (!d) {
        partes.push(`${varias ? `De la ${k.nombre}: ` : ''}ahora no puedo mirarlo (${fallo(rs, `posiciones:${k.id}`)}).`);
        continue;
      }
      partes.push(`${varias ? `**${k.nombre}**, con` : 'Tus productos, con'} datos a ${fecha(d.fechaDatos)}${d.fuente ? ' según el informe del banco' : ''}:`);
      partes.push(tablaPosiciones(d.posiciones));
      if (d.fuente) partes.push('El informe no trae lo que costó cada producto, así que no puedo decirte cuánto ganas en cada uno.');
    }
    return partes.join('\n\n');
  },
};

/** «Cuánto» dicho en claro: «no cobra» si es cero. */
const coste = (v: string) => (Number(v) === 0 ? 'no cobra' : pct(v));

/**
 * «¿Cuánto me cuestan mis fondos?»: lo que cuesta al año cada producto (valor × costes de cada año de su KID) y el total.
 * Ofrece la ficha del que más cuesta en porcentaje, para ver de dónde sale.
 */
const COSTES: Plantilla = {
  id: 'costes',
  pregunta: '¿Cuánto me cuestan mis fondos?',
  para: (s) => s.size === 1,
  llamadas: () => [['costes_cartera', {}]],
  redactar(rs, ficha) {
    const d = ok(rs, 'costes_cartera');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'costes_cartera')}`;
    const partes: string[] = [];
    const varias = d.carteras.length > 1;
    for (const k of d.carteras as Obj[]) {
      if (k.sinDetalle) {
        partes.push(`${varias ? `De la ${k.nombre}: ` : ''}${k.sinDetalle}`);
        continue;
      }
      if (!k.productos.length) {
        partes.push(`${varias ? `De la ${k.nombre}, ` : ''}tu banco no tiene la ficha de ninguno de tus productos, así que no puedo decirte lo que cuestan.`);
        continue;
      }
      partes.push(`${varias ? `**${k.nombre}.** ` : ''}Tus productos te cuestan **${eur(k.total)}** al año, un ${pct(k.sobreLoInvertido)} de lo que tienes en ellos (datos a ${fecha(k.fechaDatos)}):`);
      partes.push(tabla(['Producto', 'Valor', 'Costes cada año', 'Al año'], k.productos.map((p: Obj) => [p.nombre, eur(p.valor), pct(p.anualPct), eur(p.costeAnual)]), [1, 2, 3]));
      if (k.sinFicha.length) partes.push(`Sin ficha, y fuera del total: ${k.sinFicha.map((p: Obj) => p.nombre).join(', ')}.`);
      const g = varias ? null : bloqueDe('costes', rs, k.id);
      if (g) partes.push(g);
    }
    partes.push('Salen de la ficha oficial de cada producto (su KID) y ya van descontados de su precio: no te llegan como un cargo aparte. Lo que cobre el banco por su servicio va aparte.');
    const caro = masCaro(d);
    if (caro && plantillaValida(`ficha:${caro.isin}`, ficha)) partes.push(`¿Quieres ver la ficha de ${caro.nombre}, el que más cuesta por cada euro?`);
    return partes.join('\n\n');
  },
  oferta: (rs) => {
    const caro = masCaro(ok(rs, 'costes_cartera'));
    return caro ? `ficha:${caro.isin}` : null;
  },
};
/** El producto con más costes de cada año en porcentaje (de una sola cartera). */
function masCaro(d: Obj | null): Obj | null {
  const ks = (d?.carteras ?? []).filter((k: Obj) => k.productos?.length);
  if (ks.length !== 1) return null;
  return [...ks[0].productos].sort((a: Obj, b: Obj) => Number(b.anualPct) - Number(a.anualPct))[0] ?? null;
}

/** La ficha de un producto (`ficha:<ISIN>`): riesgo, plazo, costes, lo que le cuesta y el enlace al KID. Se abre desde «Tu cartera». */
function fichaDe(isin: string): Plantilla {
  return {
    id: `ficha:${isin}`,
    pregunta: 'Enséñame la ficha de este producto',
    para: () => true,
    llamadas: () => [['ficha_producto', { producto: isin }]],
    redactar(rs, ficha) {
      const f = ok(rs, 'ficha_producto');
      if (!f) return `Ahora no puedo enseñártela: ${fallo(rs, 'ficha_producto')}`;
      const c = f.costes;
      const TIPO: Record<string, string> = { fondo: 'un fondo', etf: 'un fondo cotizado (ETF)', etc: 'un producto cotizado (ETC)' };
      const partes = [
        `**${f.nombre}** es ${TIPO[f.tipo] ?? 'un producto'} de ${f.gestora}. Su riesgo es **${f.riesgo.nivel} de 7** (${f.riesgo.texto}) y el plazo que recomienda la gestora, ${f.plazoRecomendadoAnios} ${f.plazoRecomendadoAnios === 1 ? 'año' : 'años'}.`,
        tabla(['Coste', 'Cuánto'], [
          ['Gestión y otros, cada año', coste(c.corrientesPct)],
          ['De operación, cada año', coste(c.operacionPct)],
          ['De entrada (máximo)', coste(c.entradaPct)],
          ['De salida (máximo)', coste(c.salidaPct)],
          ['De rendimiento', coste(c.rendimientoPct)],
          ['**Cada año, en total**', `**${pct(c.anualPct)}**`],
        ], [1]),
      ];
      for (const t of f.enCartera as Obj[]) partes.push(`En tu cartera vale ${eur(t.valor)}: te cuesta unos **${eur(t.costeAnual)}** al año.`);
      if (f.ejemplo) partes.push(`No lo tienes. Por cada ${eur(f.ejemplo.importe)} invertidos costaría unos **${eur(f.ejemplo.costeAnual)}** al año.`);
      const nota = (rs.get('ficha_producto') as Extract<ResultadoHerramienta, { ok: true }>).avisos.find((a) => !/^Es información|^Valorado/.test(a));
      if (nota) partes.push(nota);
      partes.push(`Los costes ya van descontados del precio: no te llegan como un cargo aparte. Datos de la ficha oficial (KID) de la gestora${f.kid.fecha ? ` del ${fecha(f.kid.fecha)}` : ''}: [Abrir el KID](${f.kid.url})`);
      if (plantillaValida('costes', ficha) && f.enCartera.length) partes.push('¿Quieres ver lo que te cuesta toda tu cartera?');
      return partes.join('\n\n');
    },
    oferta: (rs) => (ok(rs, 'ficha_producto')?.enCartera?.length ? 'costes' : null),
  };
}

/** Años, en palabras («5 años», «1 año», «2,5 años»). */
const anios = (n: number) => `${String(n).replace('.', ',')} ${n === 1 ? 'año' : 'años'}`;
const CLASE_FONDO: Record<string, string> = { renta_variable: 'de renta variable (acciones)', renta_fija: 'de renta fija (bonos)', mixto: 'mixto (acciones y bonos)', monetario: 'monetario' };

/** El análisis de un fondo subido (`analizar_fondo`), el mismo para el cliente y para la gestora. */
function textoFondo(f: Obj, gestora = false): string {
  const fo = f.fondo;
  const nombre = fo.nombre ? `**${fo.nombre}**` : 'El fondo';
  const partes: string[] = [];
  const que = [fo.isin ? `(${fo.isin})` : '', fo.clase ? `es un fondo ${CLASE_FONDO[fo.clase.id] ?? ''}` : 'es un fondo', fo.gestora ? `de ${fo.gestora}` : ''].filter(Boolean).join(' ');
  partes.push(`${nombre} ${que}. Lo has subido como ${f.documento.queEs}${f.documento.fecha ? ` del ${fecha(f.documento.fecha)}` : ''}.`);
  const r: string[] = [];
  if (f.riesgo) r.push(`Su riesgo es **${f.riesgo.nivel} de 7** (${f.riesgo.texto})`);
  if (f.plazoRecomendadoAnios) r.push(`${r.length ? 'y ' : ''}la gestora recomienda mantenerlo al menos ${anios(f.plazoRecomendadoAnios)}`);
  if (r.length) partes.push(`${r.join(' ')}.`);
  if (f.estilo?.estilos?.[0] === 'indexado') partes.push(`**Es un fondo indexado**${fo.indice ? ` (sigue el índice ${fo.indice})` : ''}: no elige empresas, copia un índice. El documento lo dice así: «${f.estilo.frase}» (p. ${f.estilo.pagina}).`);
  else if (f.estilo) partes.push(`**Estilo ${f.estilo.nombres.join(' y ')}.** La gestora lo dice así: «${f.estilo.frase}» (p. ${f.estilo.pagina}). ${f.estilo.queEs[0]}`);
  else partes.push('El documento no dice con qué estilo elige las empresas (value, growth o quality), así que no lo supongo.');
  const c = f.costes;
  const filas: string[][] = [];
  if (c.corrientesPct) filas.push(['Gestión y otros, cada año', coste(c.corrientesPct)]);
  if (c.operacionPct) filas.push(['De operación, cada año', coste(c.operacionPct)]);
  if (c.entradaPct) filas.push(['De entrada (máximo)', coste(c.entradaPct)]);
  if (c.salidaPct) filas.push(['De salida (máximo)', coste(c.salidaPct)]);
  if (c.rendimientoPct) filas.push(['De rendimiento', coste(c.rendimientoPct)]);
  if (f.costeAnual) filas.push(['**Cada año, en total**', `**${pct(f.costeAnual.anualPct)}**`]);
  if (filas.length) partes.push(tabla(['Coste', 'Cuánto'], filas, [1]));
  if (f.costeAnual) partes.push(`Por cada ${eur(f.costeAnual.importe)} invertidos costaría unos **${eur(f.costeAnual.euros)}** al año. Los costes van descontados del precio: no llegan como un cargo aparte.`);
  for (const t of f.enTuCartera ?? []) partes.push(`${gestora ? 'Tu cliente ya lo tiene' : 'Ya lo tienes'}: vale ${eur(t.valor)} en ${gestora ? 'su' : 'tu'} ${String(t.nombreCartera).toLowerCase().startsWith('cartera') ? String(t.nombreCartera).replace(/^Cartera/, 'cartera') : 'cartera'}.`);
  if (f.enTuBanco) {
    if (f.enTuBanco.iguales) partes.push(`${gestora ? 'El banco' : 'Tu banco'} tiene la ficha de este mismo fondo y dice lo mismo.`);
    else {
      const NOM: Record<string, string> = { riesgo: 'Riesgo', corrientes: 'Gestión y otros', operacion: 'De operación', entrada: 'De entrada', salida: 'De salida' };
      partes.push(`${gestora ? 'El banco' : 'Tu banco'} tiene la ficha de este fondo${f.enTuBanco.fechaKid ? ` (del ${fecha(f.enTuBanco.fechaKid)})` : ''} y no dice lo mismo:`);
      partes.push(tabla(['Dato', 'Lo que has subido', gestora ? 'La del banco' : 'La de tu banco'], f.enTuBanco.diferencias.map((x: Obj) => [NOM[x.que] ?? x.que, x.que === 'riesgo' ? `${x.subido} de 7` : coste(x.subido), x.que === 'riesgo' ? `${x.banco} de 7` : coste(x.banco)]), [1, 2]));
      partes.push('Puede que una de las dos sea más reciente: la que vale es la última que publica la gestora.');
    }
  }
  if (f.tusProductos) {
    const rango = f.tusProductos.riesgoMin === f.tusProductos.riesgoMax ? `riesgo ${f.tusProductos.riesgoMin} de 7` : `riesgo de ${f.tusProductos.riesgoMin} a ${f.tusProductos.riesgoMax} de 7`;
    partes.push(`Para compararlo: ${gestora ? 'los productos de tu cliente tienen' : 'tus productos tienen'} ${rango} y cuestan de media un ${pct(f.tusProductos.costeMedioPct)} al año.`);
  }
  partes.push(...detalleFondo(f, gestora));
  if (f.faltan?.length) partes.push(`No encuentro en el documento ${f.faltan.join(', ')}.`);
  partes.push(`Es lo que dice el documento, leído tal cual con la página de cada dato: no es una recomendación. ${gestora ? 'Pregúntame' : 'Puedes preguntarme'} cualquier otra cosa de la ficha y la busco dentro.`);
  return partes.join('\n\n');
}

/** Un dato del fondo en su unidad: 14,20 %, 10,00 €, 412,5 o el texto tal cual. */
function valorDato(x: Obj): string {
  if (x.esFecha) return fecha(x.valor);
  if (x.que === 'sfdr') return `artículo ${x.valor}`;
  if (/^-?\d+(\.\d+)?$/.test(String(x.valor))) {
    if (/ en millones/.test(x.etiqueta) || x.que === 'valor_liquidativo' || x.que === 'sharpe' || x.que === 'beta' || x.que === 'num_posiciones') return nivel(x.valor);
    if (x.que === 'duracion') return `${nivel(x.valor)} años`;
    if (x.que === 'inversion_minima' && !/, en /.test(x.etiqueta)) return eur(x.valor);
    return /, en /.test(x.etiqueta) ? nivel(x.valor) : pct(x.valor);
  }
  return x.valor;
}

/** Lo demás que trae la ficha (decisión 66): escenarios, rentabilidades, composición y datos sueltos, en tablas cortas. */
function detalleFondo(f: Obj, gestora: boolean): string[] {
  const partes: string[] = [];
  const e = f.escenarios;
  if (e?.filas?.length) {
    const dinero = (v: string | null) => (v === null ? '—' : e.divisa === 'EUR' ? eur(v) : `${nivel(v)} ${e.divisa}`);
    const cols = e.filas[0].columnas.map((c: Obj) => `Tras ${c.tras}`);
    partes.push(`**Escenarios del KID**${e.inversion ? ` para ${dinero(e.inversion)} invertidos` : ''} (p. ${e.pagina}). Lo que ${gestora ? 'recibiría' : 'recibirías'} y lo que daría de media cada año:`);
    partes.push(tabla(['Escenario', ...cols], e.filas.map((x: Obj) => [x.nombre, ...x.columnas.map((c: Obj) => `${dinero(c.recibiria)}${c.alAnio ? ` (${pct(c.alAnio)} al año)` : ''}`)]), cols.map((_: string, k: number) => k + 1)));
    partes.push('Son ilustraciones que la ley obliga a dar, calculadas con el pasado: no son una previsión, y se puede perder más.');
  }
  const a = f.rentabilidadPorAnio;
  if (a?.filas?.length) {
    const conIndice = a.filas.some((x: Obj) => x.indice);
    partes.push(`**Rentabilidad de cada año** según la gestora (p. ${a.pagina}):`);
    partes.push(tabla(['Año', 'El fondo', ...(conIndice ? ['Su índice'] : [])], a.filas.slice(0, 6).map((x: Obj) => [String(x.anio), pct(x.fondo), ...(conIndice ? [x.indice ? pct(x.indice) : '—'] : [])]), conIndice ? [1, 2] : [1]));
  }
  const ac = f.rentabilidadAcumulada;
  if (ac?.filas?.length) {
    const conIndice = ac.filas.some((x: Obj) => x.indice);
    partes.push(`**Rentabilidad acumulada** (p. ${ac.pagina}):`);
    partes.push(tabla(['Plazo', 'El fondo', ...(conIndice ? ['Su índice'] : [])], ac.filas.map((x: Obj) => [`${x.plazo.charAt(0).toUpperCase()}${x.plazo.slice(1)}${x.anualizada ? ' (al año)' : ''}`, pct(x.fondo), ...(conIndice ? [x.indice ? pct(x.indice) : '—'] : [])]), conIndice ? [1, 2] : [1]));
  }
  if (a?.filas?.length || ac?.filas?.length) partes.push('Son rentabilidades pasadas: no garantizan las futuras.');
  for (const l of f.composicion ?? []) {
    const filas = l.filas.slice(0, 6).map((x: Obj) => [x.nombre, pct(x.peso)]);
    const resto = l.filas.length > 6 ? ` (las ${l.filas.length} filas, en la p. ${l.pagina})` : ` (p. ${l.pagina})`;
    partes.push(`**${l.titulo}**${resto}:`);
    partes.push(tabla([l.que === 'posiciones' ? 'Posición' : l.que === 'paises' ? 'País o zona' : l.que === 'sectores' ? 'Sector' : 'Qué', 'Peso'], filas, [1]));
  }
  const datos = (f.datosDelFondo ?? []).filter((x: Obj) => x.que !== 'comision_gestion');
  if (datos.length) {
    partes.push('**Más datos del fondo:**');
    partes.push(tabla(['Dato', 'Valor'], datos.map((x: Obj) => [x.etiqueta, `${valorDato(x)}`]), []));
  }
  return partes;
}

/** Si la ficha trae la rentabilidad de su índice, se ofrece compararlos (fondo_frente_indice). */
const conIndice = (f: Obj | null) => !!f?.rentabilidadPorAnio?.filas?.some((x: Obj) => x.indice);

/** El análisis de un fondo subido (`fondo:<id>`): sin modelo, nada más subirlo. */
function fondoDe(id: string): Plantilla {
  return {
    id: `fondo:${id}`,
    pregunta: 'Analiza el fondo que he subido',
    para: () => true,
    llamadas: () => [['analizar_fondo', { documento: id }]],
    redactar(rs) {
      const f = ok(rs, 'analizar_fondo');
      if (!f) return `No he podido analizarlo: ${fallo(rs, 'analizar_fondo')}`;
      return conIndice(f) ? `${textoFondo(f)}\n\n¿Quieres verlo frente a su índice, año a año?` : textoFondo(f);
    },
    oferta: (rs) => (conIndice(ok(rs, 'analizar_fondo')) ? `frente:${id}` : null),
  };
}

/** El estilo de un fondo conocido (`estilo:<ISIN>`): value, growth o quality, con la frase de su gestora y su enlace. */
function textoEstilo(e: Obj): string {
  if (e.varios) {
    const v0 = e.varios[0];
    const mismo = e.varios.every((v: Obj) => v.estilos.map((x: Obj) => x.estilo).join() === v0.estilos.map((x: Obj) => x.estilo).join());
    if (mismo) {
      const lista = e.varios.map((v: Obj) => `**${v.nombre}**`);
      return [
        `${e.varios.length === 2 ? 'Los dos fondos' : `Los ${e.varios.length} fondos`} que encajan son **${v0.estilos.map((x: Obj) => x.nombre).join(' y ')}**: ${lista.slice(0, -1).join(', ')} y ${lista.at(-1)}. Su gestora lo dice así: «${v0.dice}» ([fuente](${v0.fuente.url})).`,
        v0.estilos.map((x: Obj) => `**${x.nombre.replace(/ \(.*\)$/, '').replace(/^./, (m: string) => m.toUpperCase())}:** ${x.queEs}`).join('\n\n'),
        'Es como se describe la propia gestora: el estilo dice cómo elige las empresas, no cómo le irá.',
      ].join('\n\n');
    }
    return `Encajan varios fondos:\n${e.varios.map((v: Obj) => `- **${v.nombre}**: ${v.estilos.map((x: Obj) => x.nombre).join(' y ')}.`).join('\n')}\n\nSi es otro, dime su nombre completo o su ISIN.`;
  }
  const nombres = e.estilos.map((x: Obj) => x.nombre).join(' y ');
  const enlace = e.fuente?.url ? ` ([fuente](${e.fuente.url}))` : e.fuente?.documento ? ` (el documento que subiste, p. ${e.fuente.pagina})` : '';
  return [
    `**${e.nombre}** es un fondo **${nombres}**. Su gestora${e.gestora ? `, ${e.gestora},` : ''} lo dice así: «${e.dice}»${enlace}.`,
    e.estilos.map((x: Obj) => `**${x.nombre.replace(/ \(.*\)$/, '').replace(/^./, (m: string) => m.toUpperCase())}:** ${x.queEs}`).join('\n\n'),
    ...(e.nota ? [e.nota] : []),
    'Es como se describe la propia gestora: el estilo dice cómo elige las empresas, no cómo le irá.',
  ].join('\n\n');
}
function estiloDe(isin: string): Plantilla {
  return {
    id: `estilo:${isin}`,
    pregunta: '¿Qué tipo de fondo es?',
    para: () => true,
    llamadas: () => [['estilo_fondo', { fondo: isin }]],
    redactar(rs) {
      const e = ok(rs, 'estilo_fondo');
      return e ? textoEstilo(e) : `${fallo(rs, 'estilo_fondo')}`;
    },
  };
}

/** «Lunes 14/12, 10:30». */
const horaBoton = (h: Obj, dia: string) => `${dia.charAt(0).toUpperCase()}${dia.slice(1)}, ${h.hora}`;
const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Las horas para elegir: la primera de la mañana y la primera de la tarde de cada día, hasta seis. */
function horasBoton(d: Obj | null): Opcion[] {
  if (!d || d.yaPedida) return [];
  return (d.dias as Obj[]).flatMap((x) => {
    const manana = x.huecos.find((h: Obj) => h.hora < '14:00');
    const tarde = x.huecos.find((h: Obj) => h.hora >= '14:00');
    return [manana, tarde].filter(Boolean).map((h: Obj) => ({ texto: horaBoton(h, x.dia), plantilla: `cita:${h.inicio}` }));
  }).slice(0, 6);
}

/** Lo que dice si ya tiene una cita esperando a su gestor. */
const yaPedida = (d: Obj) => `Ya le has pedido una cita a ${d.gestor} ${d.yaPedida.cuando} para hablar de «${d.yaPedida.tema}». Te avisaré aquí en cuanto conteste; hasta entonces no puedo pedirte otra.`;

/**
 * «Quiero una cita con mi gestora»: sus horas libres de los próximos días, como botones. Al elegir una, Faro pregunta el
 * tema; lo que escriba después se lo pide en un hilo (`responderTemaCita`). La cita existe cuando la gestora la confirma.
 */
const CITA: Plantilla = {
  id: 'cita',
  pregunta: 'Quiero una cita con mi gestora',
  para: () => true,
  canal: 'banca_privada',
  llamadas: () => [['huecos_gestor', { dias: 3 }]],
  redactar(rs) {
    const d = ok(rs, 'huecos_gestor');
    if (!d) return `Ahora no puedo ver su agenda: ${fallo(rs, 'huecos_gestor')}`;
    if (d.yaPedida) return yaPedida(d);
    const dias = (d.dias as Obj[]).filter((x) => x.huecos.length);
    if (!dias.length) return `${d.gestor} no tiene horas libres en los próximos días. Si quieres, escríbele y te propondrá una.`;
    return [
      `Estas son las horas libres de **${d.gestor}** en los próximos días, para hablar ${d.duracionMin} minutos:`,
      dias.map((x) => `- **${mayuscula(x.dia)}:** ${x.huecos.slice(0, 8).map((h: Obj) => h.hora).join(', ')}${x.huecos.length > 8 ? '…' : ''}`).join('\n'),
      'Elige una y después me dices de qué quieres hablar. Si ninguna te va, dime qué día prefieres.',
    ].join('\n\n');
  },
  opciones: (rs) => horasBoton(ok(rs, 'huecos_gestor')),
};

/** La hora elegida (`cita:<AAAA-MM-DDTHH:MM>`): si sigue libre, pregunta el tema; si no, vuelve a dar las horas. */
function citaEn(inicio: string): Plantilla {
  const libre = (d: Obj | null) => (d?.dias as Obj[] | undefined)?.some((x) => x.huecos.some((h: Obj) => h.inicio === inicio));
  return {
    id: `cita:${inicio}`,
    pregunta: 'Esa hora me va bien',
    para: () => true,
    canal: 'banca_privada',
    llamadas: () => [['huecos_gestor', { dias: 10 }]],
    redactar(rs) {
      const d = ok(rs, 'huecos_gestor');
      if (!d) return `Ahora no puedo ver su agenda: ${fallo(rs, 'huecos_gestor')}`;
      if (d.yaPedida) return yaPedida(d);
      if (!libre(d)) return 'Esa hora ya no está libre. Elige otra de estas:';
      const dia = (d.dias as Obj[]).find((x) => x.fecha === inicio.slice(0, 10))!.dia;
      return `**${mayuscula(dia)} a las ${inicio.slice(11, 16)}** con ${d.gestor}, ${d.duracionMin} minutos.\n\n¿De qué quieres hablar? Escríbelo en una frase y se la pido con esta hora. Será por videollamada; si prefieres por teléfono o en la oficina, dilo en la misma frase.`;
    },
    opciones: (rs) => (libre(ok(rs, 'huecos_gestor')) ? [] : horasBoton(ok(rs, 'huecos_gestor'))),
    pendiente: (rs) => (libre(ok(rs, 'huecos_gestor')) && !ok(rs, 'huecos_gestor')?.yaPedida ? { tipo: 'cita', inicio } : null),
  };
}

/** Cómo quiere la cita, por lo que escribe: «por teléfono», «en la oficina»; si no lo dice, videollamada. */
export function modoDeTexto(t: string): keyof typeof MODOS {
  if (/tel[eé]fono|ll[aá]m(a|ame|adme|ada)\b|por llamada/i.test(t)) return 'telefono';
  if (/oficina|en persona|presencial|sucursal|despacho/i.test(t)) return 'oficina';
  return 'videollamada';
}

const NO_SIGAS = /^\s*(no|nada|cancela\w*|d[eé]jalo|olv[ií]dalo|mejor no|ahora no|otro d[ií]a)\b/i;

/**
 * Lo que escribe el cliente después de elegir una hora es el tema: Faro pide la cita con `pedir_cita`, sin modelo.
 * Un «no» lo deja estar; una frase de menos de cuatro letras vuelve a preguntar.
 */
export async function responderTemaCita(conv: Conversacion, texto: string, inicio: string, op: OpcionesPlantilla): Promise<Respuesta> {
  const ctx: Contexto = { datos: op.datos, cliente: op.cliente, ...(op.controles ? { controles: op.controles } : {}), ...(op.hoy ? { hoy: op.hoy } : {}) };
  const ejecutar = (n: string, e: unknown) => ejecutarHerramienta(n, e, ctx);
  if (NO_SIGAS.test(texto)) return turnoFijo(conv, { pregunta: texto, apertura: false, llamadas: [], ejecutar, redactar: () => 'De acuerdo, no le pido nada. Si cambias de idea, pídeme una cita.' }, op);
  const tema = texto.trim().replace(/\s+/g, ' ');
  if (tema.replace(/[^\p{L}]/gu, '').length < 4) {
    return turnoFijo(conv, { pregunta: texto, apertura: false, llamadas: [], ejecutar, redactar: () => 'Dime en una frase de qué quieres hablar con ella y se la pido.', pendiente: () => ({ tipo: 'cita', inicio }) }, op);
  }
  return turnoFijo(conv, {
    pregunta: texto, apertura: false, ejecutar,
    llamadas: [['pedir_cita', { inicio, tema: tema.length > 300 ? `${tema.slice(0, 299)}…` : tema, modo: modoDeTexto(tema) }]],
    redactar(rs) {
      const d = ok(rs, 'pedir_cita');
      if (!d) return `No he podido pedirla: ${fallo(rs, 'pedir_cita')}`;
      return `Hecho: le he pedido a **${d.gestor}** una cita **${d.cuando}**, ${MODOS[d.modo as keyof typeof MODOS]}, para hablar de «${d.tema}».\n\nNo es una cita hasta que ella la confirme: su respuesta te llegará aquí. Si no le va bien esa hora, te propondrá otra.`;
    },
  }, op);
}

// ——— Lo que trae el informe de cartera del banco (decisión 50): solo para clientes con informe ———

const delInforme = (rs: Resultados, seccion: string) => ok(rs, `informe_del_banco#${seccion}`);
const falloInforme = (rs: Resultados, seccion: string) => fallo(rs, `informe_del_banco#${seccion}`);
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesDe = (iso: string) => MESES[Number(iso.slice(5, 7)) - 1]!;
const LIQUIDACION: Record<string, string> = { mensual: 'cada mes', trimestral: 'cada trimestre', semestral: 'cada semestre', anual: 'una vez al año' };

const IDONEIDAD: Plantilla = {
  id: 'idoneidad',
  pregunta: '¿Mi cartera encaja con mi test de idoneidad?',
  informe: true,
  para: () => true,
  llamadas: () => [['informe_del_banco', { seccion: 'idoneidad' }]],
  redactar(rs) {
    const d = delInforme(rs, 'idoneidad');
    if (!d) return `Ahora no puedo mirarlo: ${falloInforme(rs, 'idoneidad')}`;
    const conc = d.concentracion as Obj | undefined;
    const dentro = d.volatilidad.dentro && d.liquidez.dentro && d.todosIdoneos && conc?.cumple !== false;
    const filas: string[][] = [
      ['Volatilidad', `hasta ${pct(d.volatilidad.maxima)}`, pct(d.volatilidad.cartera), d.volatilidad.dentro ? 'Dentro' : 'Por encima'],
      ['Liquidez', Number(d.liquidez.minima) === 0 ? 'sin mínimo' : `al menos ${pct(d.liquidez.minima)}`, pct(d.liquidez.cartera), d.liquidez.dentro ? 'Dentro' : 'Por debajo'],
    ];
    if (d.sostenibilidad) filas.push(['Sostenibilidad', `«${d.sostenibilidad.test}»`, pct(d.sostenibilidad.cartera), '—']);
    if (conc) filas.push(['Un solo emisor', conc.maximoPorEmisor ? `hasta ${pct(conc.maximoPorEmisor)}` : 'con límite', conc.incumplen.length ? `${conc.incumplen.length} lo pasa${conc.incumplen.length > 1 ? 'n' : ''}` : 'ninguno', conc.cumple ? 'Dentro' : 'Fuera']);
    const partes = [
      `${dentro ? 'Sí.' : 'No del todo.'} Según el informe del banco, tu ${minus(d.cartera)} ${dentro ? 'cumple' : 'no cumple en todo'} tu test de idoneidad${d.fechaTest ? ` del ${fecha(d.fechaTest)}` : ''}${d.perfilRiesgo ? `, con un perfil de riesgo ${String(d.perfilRiesgo).replace('/', ' de ')}` : ''}:`,
      tabla(['', 'Tu test', 'Tu cartera', ''], filas, [1, 2]),
    ];
    if (d.volatilidad.dentro) partes.push(`La volatilidad dice cuánto sube y baja tu cartera. La tuya se mueve menos de lo que admite tu perfil: le quedan ${puntos(d.volatilidad.margen)} puntos hasta el máximo.`);
    partes.push(d.todosIdoneos ? 'Y el banco considera idóneos para ti todos los productos que tienes.' : `El banco marca como no idóneos estos productos: ${d.noIdoneos.join('; ')}.`);
    partes.push('Es la evaluación del propio banco con los datos de tu test. Si tu situación ha cambiado (ingresos, plazos, lo que estás dispuesto a perder), conviene repetirlo con tu gestora.');
    return partes.join('\n\n');
  },
};

const MI_ANIO: Plantilla = {
  id: 'mi_anio',
  pregunta: '¿Cómo va mi año?',
  informe: true,
  para: () => true,
  // La global la última: es la que queda como «informe_del_banco#evolucion» para el gráfico.
  llamadas: (ficha) => [
    ['informe_del_banco', { seccion: 'entradas_y_salidas' }],
    ...(ficha.carteras.length > 1 ? ficha.carteras.map((k): [string, Record<string, unknown>] => ['informe_del_banco', { seccion: 'evolucion', cartera: k.id }]) : []),
    ['informe_del_banco', { seccion: 'evolucion' }],
  ],
  redactar(rs, ficha) {
    const e = delInforme(rs, 'evolucion');
    if (!e) return `Ahora no puedo mirarlo: ${falloInforme(rs, 'evolucion')}`;
    const f = delInforme(rs, 'entradas_y_salidas');
    const ultimo = e.puntos.at(-1) as Obj;
    const partes: string[] = [];
    partes.push(`En lo que va de año tu cartera lleva un ${rent(e.rentabilidadAnio ?? ultimo.acumulada)}, según el informe del banco con datos a ${fecha(ultimo.fecha)}.`);
    if (f) partes.push(`Ha pasado de ${eur(f.inicial)} el ${fecha(f.desde)} a ${eur(f.final)}. Quitando el dinero que ha entrado y salido, ha ganado ${eur(f.variacionNeta)}, contando ${eur(f.rendimientos)} de intereses, dividendos y cupones cobrados.`);
    const subs = ficha.carteras.map((k) => ({ k, d: ok(rs, `informe_del_banco:${k.id}`) })).filter((x) => x.d && x.d.cartera !== e.cartera);
    if (subs.length > 1) {
      partes.push(tabla(['Cartera', 'Valor', 'En el año'], subs.map(({ k, d }) => [k.nombre, eur((d!.puntos.at(-1) as Obj).valor), rent((d!.puntos.at(-1) as Obj).acumulada)]), [1, 2]));
    }
    const g = bloqueDe('evolucion', rs);
    if (g) partes.push(g);
    const meses = (e.puntos as Obj[]).slice(1);
    if (meses.length >= 3) {
      const orden = [...meses].sort((a, b) => Number(b.delMes) - Number(a.delMes));
      const mejor = orden[0]!;
      const peor = orden.at(-1)!;
      partes.push(`Su mejor mes fue ${mesDe(mejor.fecha)} (${rent(mejor.delMes)}) y el peor, ${mesDe(peor.fecha)} (${rent(peor.delMes)}).`);
    }
    const antes = (e.porAnio as Obj[] | undefined)?.filter((a) => a.anio !== ultimo.fecha.slice(0, 4)).at(-1);
    if (antes) partes.push(`El año pasado, ${antes.anio}, terminó con un ${rent(antes.rentabilidad)}.`);
    partes.push('¿Quieres ver cómo han ido los mercados en el mismo tiempo?');
    return partes.join('\n\n');
  },
  oferta: () => 'mercado',
};

/**
 * De la tabla de índices, los que se leen solos: sin el duplicado en dólares o en yenes de uno que ya está en euros, y unos
 * pocos de cada clase (dos de renta fija, seis de bolsa, uno de alternativos y uno de divisas), en el orden del banco.
 */
function indicesClave(ind: Obj[]): Obj[] {
  const base = (n: string) => n.replace(/\s*\((EUR|USD)\)|\s+en\s+[A-Z]{3}$/g, '').trim();
  const enOtra = (n: string) => /\(USD\)|\sen\s[A-Z]{3}$/.test(n);
  const sinDuplicado = ind.filter((i) => !enOtra(i.nombre) || !ind.some((j) => j !== i && !enOtra(j.nombre) && base(j.nombre) === base(i.nombre)));
  const CUANTOS: Record<string, number> = { 'renta fija': 2, 'renta variable': 6, 'activo alternativo': 1, divisa: 1 };
  const usados: Record<string, number> = {};
  // De las divisas, la del dólar si está: es la que más pesa en casi cualquier cartera.
  const dolar = sinDuplicado.find((i) => String(i.clase).toLowerCase() === 'divisa' && /USD/.test(i.nombre));
  return sinDuplicado.filter((i) => (dolar && String(i.clase).toLowerCase() === 'divisa' ? i === dolar : true)).filter((i) => {
    const c = String(i.clase).toLowerCase();
    usados[c] = (usados[c] ?? 0) + 1;
    return usados[c]! <= (CUANTOS[c] ?? 1);
  });
}

const MERCADO: Plantilla = {
  id: 'mercado',
  pregunta: '¿Cómo han ido los mercados este año?',
  informe: true,
  para: () => true,
  llamadas: () => [['informe_del_banco', { seccion: 'indices' }]],
  redactar(rs) {
    const d = delInforme(rs, 'indices');
    if (!d) return `Ahora no puedo mirarlo: ${falloInforme(rs, 'indices')}`;
    const filas = indicesClave(d.indices).map((i) => [i.nombre, minus(i.clase), rent(i.anio), rent(i.unAnio)]);
    return [
      `${d.suCarteraEnElAnio ? `Tu cartera lleva un ${rent(d.suCarteraEnElAnio)} en el año. ` : ''}Así han ido los índices de referencia que da el banco${d.fechaIndices ? `, a ${fecha(d.fechaIndices)}` : ''}:`,
      tabla(['Índice', 'Qué es', 'En el año', 'Un año'], filas, [2, 3]),
      'Un índice es solo bolsa, solo bonos o solo una divisa. Tu cartera mezcla varias cosas a la medida de tu perfil, así que compararla con uno solo no dice si va bien o mal: dice cómo ha ido cada mercado.',
    ].join('\n\n');
  },
};

const MONEDA: Record<string, string> = { USD: 'dólares', GBP: 'libras', JPY: 'yenes', CHF: 'francos suizos', SEK: 'coronas suecas', DKK: 'coronas danesas', NOK: 'coronas noruegas', CAD: 'dólares canadienses', AUD: 'dólares australianos', HKD: 'dólares de Hong Kong', EUR: 'euros' };

// ——— El detalle producto a producto del informe del banco (decisión 83) ———

const APORTA: Plantilla = {
  id: 'aporta',
  pregunta: '¿Qué producto me ha dado más este año?',
  informe: true,
  para: () => true,
  llamadas: () => [['informe_del_banco', { seccion: 'atribucion' }]],
  redactar(rs) {
    const d = delInforme(rs, 'atribucion');
    if (!d) return `Ahora no puedo mirarlo: ${falloInforme(rs, 'atribucion')}`;
    const ps = d.productos as Obj[];
    const suben = ps.filter((x) => Number(x.aportaAnio) > 0).slice(0, 6);
    const restan = ps.filter((x) => Number(x.aportaAnio) < 0);
    const fila = (x: Obj) => [x.producto, pct(x.peso), x.rentabilidadAnio ? rent(x.rentabilidadAnio) : '—', rent(x.aportaAnio)];
    const partes = [
      `En lo que va de año tu cartera lleva un ${rent(d.cartera.rentabilidadAnio)}, según el informe del banco. Estos son los productos que más han puesto en esa cifra:`,
      tabla(['Producto', 'Pesa', 'Su año', 'Aporta'], suben.map(fila), [1, 2, 3]),
    ];
    if (restan.length) {
      partes.push(restan.length === 1 ? 'Y este ha restado:' : 'Y estos han restado:');
      partes.push(tabla(['Producto', 'Pesa', 'Su año', 'Aporta'], restan.map(fila), [1, 2, 3]));
    }
    partes.push('«Aporta» es lo que cada producto suma a la rentabilidad de toda la cartera: su rentabilidad por lo que pesa. Por eso un producto pequeño puede subir mucho y aportar poco.');
    partes.push('Son rentabilidades pasadas: no dicen qué hará cada uno. ¿Quieres ver cuánto pusiste en cada producto y cuánto vale hoy?');
    return partes.join('\n\n');
  },
  oferta: () => 'invertido',
};

const INVERTIDO: Plantilla = {
  id: 'invertido',
  pregunta: '¿Cuánto puse en cada producto y cuánto vale hoy?',
  informe: true,
  para: () => true,
  llamadas: () => [['informe_del_banco', { seccion: 'lo_invertido' }]],
  redactar(rs) {
    const d = delInforme(rs, 'lo_invertido');
    if (!d) return `Ahora no puedo mirarlo: ${falloInforme(rs, 'lo_invertido')}`;
    const t = d.enTotal;
    const partes = [
      `En los productos que el informe del banco detalla compra a compra pusiste ${eur(t.puesto)} y hoy valen ${eur(t.valor)}: el resultado es de ${eur(t.ganado, true)}, sin vender.`,
    ];
    for (const c of d.clases as Obj[]) {
      partes.push(`**${c.clase}**${c.puesto ? `: pusiste ${eur(c.puesto)} y valen ${eur(c.valor)}` : ''}`);
      partes.push(tabla(['Producto', 'Puesto', 'Vale hoy', 'Resultado'], (c.productos as Obj[]).map((x) => [x.producto, eur(x.puesto), eur(x.valor), eur(x.ganado, true)]), [1, 2, 3]));
    }
    const g = d.carteraGestionada as Obj | undefined;
    if (g) partes.push(`**Tu cartera gestionada** («${g.nombre}»${g.desde ? `, desde el ${fecha(g.desde)}` : ''}): has aportado ${eur(g.puesto)}, vale ${eur(g.valor)} y el resultado es de ${eur(g.ganado, true)}.`);
    partes.push('Es el resultado de todo el tiempo que llevas dentro, no de un año: algunas compras tienen más de diez años. Las cuentas, los depósitos y otros seguros no entran, porque el informe no dice cuánto se puso en ellos.');
    partes.push('Lo ganado sin vender no ha pagado impuestos todavía: se paga al vender o al rescatar, y cada tipo de producto tiene sus reglas.');
    return partes.join('\n\n');
  },
};

const GESTIONADA: Plantilla = {
  id: 'gestionada',
  pregunta: '¿Qué ha hecho el gestor con mi cartera gestionada?',
  informe: true,
  para: (s) => s.has('discrecional'),
  llamadas: () => [['informe_del_banco', { seccion: 'cartera_gestionada' }]],
  redactar(rs) {
    const d = delInforme(rs, 'cartera_gestionada');
    if (!d) return `Ahora no puedo mirarlo: ${falloInforme(rs, 'cartera_gestionada')}`;
    const partes = [
      `Tu cartera gestionada «${d.nombre}» vale ${eur(d.valor)} a ${fecha(d.fecha)}. Has aportado ${eur(d.aportado)}${d.desde ? ` desde el ${fecha(d.desde)}` : ''} y el resultado es de ${eur(d.ganado, true)}.`,
    ];
    const r: string[] = [];
    if (d.rentabilidadAnio) r.push(`En lo que va de año lleva un ${rent(d.rentabilidadAnio)}`);
    if (d.rentabilidadDesdeInicio) r.push(`${r.length ? 'y desde el inicio' : 'Desde el inicio lleva'} un ${rent(d.rentabilidadDesdeInicio)}${d.taeDesdeInicio ? ` (un ${pct(d.taeDesdeInicio)} al año)` : ''}`);
    if (r.length) partes.push(`${r.join(' ')}.${d.volatilidad ? ` Su volatilidad a un año es del ${pct(d.volatilidad)}: cuanto más alta, más se mueve por el camino.` : ''}`);
    const c = d.comentarioDelGestor as Obj | undefined;
    if (c) {
      partes.push(`Esto es lo que escribió tu gestor el ${fecha(c.fecha)} (página ${c.pagina} del informe):`);
      partes.push((c.texto as string[]).map((t) => `> ${t}`).join('\n>\n'));
    }
    const activos = (d.repartos as Obj[]).find((x) => x.tipo === 'Clases de activo');
    if (activos) {
      partes.push(`Y así está invertida, frente a cómo estaba el ${fecha(activos.antesEl)}:`);
      partes.push(tabla(['Clase de activo', 'Ahora', 'Antes'], (activos.filas as Obj[]).map((x) => [x.etiqueta, pct(x.ahora), pct(x.antes)]), [1, 2]));
      if ((activos.filas as Obj[]).some((x) => Number(x.ahora) < 0)) partes.push('«Otros» en negativo son coberturas con derivados: por eso el resto suma más de cien.');
    }
    partes.push('En esta cartera decide tu gestor, dentro del mandato que firmaste. Yo te explico lo que ha hecho; si quieres cambiar algo, se habla con tu gestora.');
    return partes.join('\n\n');
  },
};

const SOSTENIBLE: Plantilla = {
  id: 'sostenible',
  pregunta: '¿Cuánto de mi cartera es inversión sostenible?',
  informe: true,
  para: () => true,
  llamadas: () => [['informe_del_banco', { seccion: 'sostenibilidad' }]],
  redactar(rs) {
    const d = delInforme(rs, 'sostenibilidad');
    if (!d) return `Ahora no puedo mirarlo: ${falloInforme(rs, 'sostenibilidad')}`;
    const ms = d.medidas as Obj[];
    const evo = d.evolucionArticulo8 as Obj[] | undefined;
    const partes = [
      `El banco mira la sostenibilidad de tus fondos, tu cartera gestionada, tus planes y tus seguros: ${eur(d.base)}. Las cuentas, los depósitos y las acciones no entran en la cuenta.`,
      tabla(['Qué mide', 'Valor', 'Parte'], ms.map((m) => [m.medida, eur(m.valor), pct(m.peso)]), [1, 2]),
    ];
    if (evo && evo.length > 1) partes.push(`Hace un año, la primera línea era el ${pct(evo[0]!.peso)}; hoy es el ${pct(evo.at(-1)!.peso)}.`);
    if (d.suPreferencia) partes.push(`En tu test dijiste: «${d.suPreferencia}».`);
    partes.push('Son las etiquetas del reglamento europeo de divulgación (SFDR) que cada gestora pone a su producto. No miden si un fondo es mejor o peor: dicen qué tiene en cuenta al invertir.');
    return partes.join('\n\n');
  },
};

const DEPOSITOS: Plantilla = {
  id: 'depositos',
  pregunta: '¿Cuándo vence mi depósito?',
  informe: true,
  para: () => true,
  llamadas: () => [['informe_del_banco', { seccion: 'depositos' }]],
  redactar(rs) {
    const d = delInforme(rs, 'depositos');
    if (!d) return `Ahora no puedo mirarlo: ${falloInforme(rs, 'depositos')}`;
    const partes = (d.depositos as Obj[]).map((x) => [
      `Tu ${x.producto.toLowerCase().startsWith('dep') ? 'depósito' : 'producto'} «${x.producto}» de ${eur(x.importe)} ${x.vencido ? `venció el ${fecha(x.vencimiento)}` : `vence el ${fecha(x.vencimiento)}, dentro de ${x.diasParaVencer} días`}.`,
      `Da un ${pct(x.interes)} (TAE ${pct(x.tae)}) y paga los intereses ${LIQUIDACION[x.liquidacion] ?? x.liquidacion}: llevas cobrados ${eur(x.interesesCobrados)} y hay ${eur(x.interesesPendientes)} generados que aún no se han pagado. En un año completo serían ${eur(x.interesAnual)} antes de impuestos.`,
    ].join(' '));
    partes.push('Los intereses tributan en tu IRPF y el banco retiene el 19 % al pagarlos. Cuando se acerque el vencimiento, te lo recordaré para que decidas con tu gestora qué hacer con ese dinero.');
    return partes.join('\n\n');
  },
};

const CALIDAD_RF: Plantilla = {
  id: 'calidad_renta_fija',
  pregunta: '¿Qué rating y qué vencimientos tiene mi renta fija?',
  informe: true,
  para: () => true,
  llamadas: () => [['informe_del_banco', { seccion: 'renta_fija' }]],
  redactar(rs) {
    const d = delInforme(rs, 'renta_fija');
    if (!d) return `Ahora no puedo mirarlo: ${falloInforme(rs, 'renta_fija')}`;
    const de = (t: string) => (d.repartos as Obj[]).find((x) => x.tipo === t);
    const partes: string[] = [];
    const rating = de('rf_rating');
    if (rating) {
      const grado = (rating.filas as Obj[]).filter((x) => ['AAA', 'AA', 'A', 'BBB'].includes(x.etiqueta));
      partes.push(`Tienes ${eur(rating.total)} en renta fija, según el informe del banco. Por calidad del emisor (rating):`);
      partes.push(tabla(['Rating', 'Valor', 'Peso'], (rating.filas as Obj[]).filter((x) => Number(x.valor) > 0).map((x) => [x.etiqueta, eur(x.valor), pct(x.peso)]), [1, 2]));
      if (grado.length) partes.push('De AAA a BBB es lo que se llama «grado de inversión»: emisores con buena capacidad de pago. Por debajo de BBB, más riesgo y más rentabilidad.');
    }
    const venc = de('rf_vencimiento');
    if (venc) {
      partes.push('Y por cuándo vence:');
      partes.push(tabla(['Vencimiento', 'Valor', 'Peso'], (venc.filas as Obj[]).map((x) => [x.etiqueta, eur(x.valor), pct(x.peso)]), [1, 2]));
      partes.push('Cuanto más lejos vence un bono, más se mueve su precio cuando cambian los tipos de interés.');
    }
    return partes.join('\n\n');
  },
};


/** El informe del trimestre en PDF: lo arma el código (`faro/informe`) y la web lo sirve en /api/informe. Aquí, lo esencial y el enlace. */
export const ENLACE_INFORME = '/api/informe';
const INFORME: Plantilla = {
  id: 'informe',
  pregunta: '¿Me preparas el informe del trimestre?',
  para: () => true,
  llamadas: (ficha) => (ficha.carteras.length === 1 ? [['resumen_cartera', {}], ['periodo', {}]] : [['resumen_cartera', {}]]),
  redactar(rs) {
    const r = ok(rs, 'resumen_cartera');
    if (!r) return `Ahora no puedo prepararlo: ${fallo(rs, 'resumen_cartera')}`;
    const partes: string[] = [];
    const p = ok(rs, 'periodo');
    if (p) {
      partes.push(`Aquí tienes el informe del ${p.nombre ?? 'periodo'}, del ${fecha(p.desde)} al ${fecha(p.hasta)}${p.incompleto ? ' (el último día con datos)' : ''}.`);
      const aportado = Number(p.aportado) === 0 ? 'no hubo aportaciones ni retiradas' : `${p.aportado.startsWith('-') ? 'retiraste' : 'aportaste'} ${eur(p.aportado)} en neto`;
      partes.push(`Tu cartera pasó de ${eur(p.valorInicial)} a ${eur(p.valorFinal)}; ${aportado}, y el resultado del trimestre fue de ${eur(p.resultado, true)}.`);
      partes.push('En el PDF tienes además cómo ha ido desde que empezaste, tu reparto, tus productos y lo que te cuestan. Cada cifra lleva un número que te lleva a su nota: de dónde sale y cómo se calcula.');
    } else {
      const total = r.valorTotal ?? r.carteras[0]?.valor;
      const f = r.carteras.map((k: Obj) => k.fechaDatos).filter(Boolean).sort().at(-1);
      partes.push(`Aquí tienes el informe con la foto de ${r.carteras.length > 1 ? 'tus carteras' : 'tu cartera'}${f ? ` a ${fecha(f)}` : ''}${total ? `: ${eur(total)} en total` : ''}.`);
      partes.push('El banco solo manda esa foto, sin los movimientos, así que no lleva trimestre ni impuestos. Cada cifra lleva un número que te lleva a su nota: de dónde sale.');
    }
    partes.push(`[Descargar el informe (PDF)](${ENLACE_INFORME})`);
    return partes.join('\n\n');
  },
};

/** Un rango del banco aplicado a la cartera: «de +1.889,45 € a +2.283,41 €». */
const deA = (a: string, b: string, f: (v: string, s?: boolean) => string) => `de ${f(a, true)} a ${f(b, true)}`;
const pctSigno = (v: string) => (v.startsWith('-') ? pct(v) : `+${pct(v)}`);

/** «¿Qué podría pasar con mi cartera en 2027?»: los tres escenarios del banco aplicados a lo que tiene en cada clase. */
const ESCENARIOS: Plantilla = {
  id: 'escenarios',
  pregunta: '¿Qué podría pasar con mi cartera en 2027?',
  canal: 'banca_privada',
  para: () => true,
  llamadas: () => [['escenarios_banco', {}]],
  redactar(rs) {
    const d = ok(rs, 'escenarios_banco');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'escenarios_banco')}`;
    const carteras = d.carteras as Obj[];
    const una = carteras.length === 1;
    const total = (id: string): Obj | null => una ? (carteras[0]!.escenarios as Obj[]).find((e) => e.id === id)?.total ?? null : (d.total as Obj[] | undefined)?.find((t) => t.escenario === id) ?? null;
    const escenarios = carteras[0]!.escenarios as Obj[];
    const partes = [`El comité del banco dibuja tres escenarios hasta ${d.horizonte}. Aplicados a lo que tienes en cada tipo de activo, ${una ? 'tu cartera' : 'tus carteras'} quedaría${una ? '' : 'n'} así:`];
    // Lo peor y lo mejor en columnas: una sola columna «de … a …» no cabe en el móvil.
    const filas = escenarios.map((e) => {
      const t = total(e.id);
      return [e.nombre, pct(e.probabilidad), t ? eur(t.desde, true) : 'sin cifras', t ? eur(t.hasta, true) : '—'];
    });
    partes.push(tabla(['Escenario', 'Prob.', 'Lo peor', 'Lo mejor'], filas, [1, 2, 3]));
    if (una) {
      const cs = escenarios.filter((e) => e.total);
      partes.push(`Sobre el valor de tu cartera: ${cs.map((e) => `${e.nombre.toLowerCase()}, ${deA(e.total.desdePct, e.total.hastaPct, (v) => pctSigno(v))}`).join('; ')}.`);
    } else {
      partes.push(carteras.map((k) => {
        const cs = (k.escenarios as Obj[]).filter((e) => e.total);
        return `- ${k.nombre}: ${cs.map((e) => `${e.nombre.toLowerCase()}, ${deA(e.total.desdePct, e.total.hastaPct, (v) => pctSigno(v))}`).join('; ')}.`;
      }).join('\n'));
    }
    // Qué hay detrás de cada cifra: el rango del banco de cada clase, una vez.
    const detras = escenarios.map((e) => {
      const cs = (e.clases as Obj[]);
      const con = cs.filter((c) => !c.sinCifra).map((c) => `${minus(CLASE[c.clase as keyof typeof CLASE])} ${deA(c.desdePct, c.hastaPct, (v) => pctSigno(v))}`);
      const sin = cs.filter((c) => c.sinCifra && c.clase !== 'liquidez').map((c) => `${minus(CLASE[c.clase as keyof typeof CLASE])}${c.banco ? ` (${c.banco})` : ''}`);
      return `- **${e.nombre}.** ${e.relato}${con.length ? ` Con el rango del banco: ${con.join(' y ')}.` : ''}${sin.length ? ` Sin cifra del banco: ${sin.join(', ')}.` : ''}`;
    });
    partes.push(`Qué hay detrás:\n${detras.join('\n')}`);
    partes.push('Son los escenarios del banco, no una previsión mía: cada uno es un camino posible y no se suman. Se aplica el rango del banco a cada tipo de activo entero, así que tus productos concretos pueden ir mejor o peor; la liquidez no se mueve con los mercados.');
    return partes.join('\n\n');
  },
};

/** «¿Qué pongo en la Renta?»: lo que sus inversiones llevan a la declaración, con todas las carteras juntas. */
const RENTA: Plantilla = {
  id: 'renta',
  pregunta: '¿Qué pongo en la Renta?',
  para: () => true,
  movimientos: true,
  llamadas: () => [['borrador_renta', {}]],
  redactar(rs) {
    const d = ok(rs, 'borrador_renta');
    if (!d) return `Ahora no puedo calcularlo: ${fallo(rs, 'borrador_renta')}`;
    const filas: string[][] = [];
    for (const x of (d.rendimientos ?? []) as Obj[]) filas.push([x.que, eur(x.bruto)]);
    if (d.gastosQueSeRestan) filas.push(['Comisiones de custodia, que se restan', eur(d.gastosQueSeRestan, true)]);
    const venta = (v: Obj, sin: boolean) => {
      const cuenta = v.cuentaEsteAnio ?? v.resultado;
      const espera = v.cuentaEsteAnio !== undefined && Number(v.resultado) < 0 ? ', su pérdida aún no cuenta' : '';
      return [`Venta de ${v.producto} (${fecha(v.fecha).slice(0, 5)})${sin ? ', sin retención' : ''}${espera}`, Number(cuenta) === 0 ? eur(cuenta) : eur(cuenta, true)];
    };
    for (const v of d.ventasDeFondos as Obj[]) filas.push(venta(v, false));
    for (const v of d.ventasDeEtfYEtc as Obj[]) filas.push(venta(v, true));
    for (const a of (d.deAniosAnteriores ?? []) as Obj[]) filas.push([`Pérdidas de ${a.deAnio} que aún te quedaban`, eur(a.importe, true)]);
    if (d.compensadoEntreBloques) filas.push(['Pérdidas de este año que restan de lo demás', eur(`-${d.compensadoEntreBloques}`, true)]);
    filas.push(['**Base del ahorro**', `**${eur(d.base)}**`], ['Impuesto estimado', eur(d.cuota)], ['Ya retenido por el banco', eur(d.retenido)]);
    filas.push(d.aDevolver ? ['**Te devolverían**', `**${eur(d.aDevolver)}**`] : ['**Te faltaría por pagar**', `**${eur(d.aPagar)}**`]);
    const partes = [`Esto es lo que tus inversiones llevan a la Renta de ${d.anio}, que se presenta de ${d.seDeclaraEn}:`, tabla(['Qué', 'Importe'], filas, [1])];
    const notas: string[] = [];
    for (const t of d.traspasosNoSeDeclaran as Obj[]) notas.push(`El traspaso de ${t.origen} a ${t.destino} (${fecha(t.fecha).slice(0, 5)}) no se declara: entre fondos no tributa hasta que vendas.`);
    if ((d.ventasDeEtfYEtc as Obj[]).length) notas.push('Las ventas de ETF y ETC no llevan retención: comprueba que salen en el borrador de Hacienda y, si no, añádelas.');
    for (const p of (d.perdidasQueEsperan ?? []) as Obj[]) notas.push(`Hay ${eur(p.importe)} de pérdidas que aún no cuentan, porque volviste a comprar el mismo producto dentro del plazo de la regla de recompra. Contarán cuando lo vendas.`);
    for (const q of (d.paraAniosSiguientes ?? []) as Obj[]) {
      notas.push(q.deAnio === d.anio
        ? `Te quedan ${eur(q.importe)} de pérdidas de este año (${q.de}) para restar en los cuatro siguientes.`
        : q.ultimoAnio === d.anio
          ? `Te quedan ${eur(q.importe)} de pérdidas de ${q.deAnio} que se pierden si no las usas en esta Renta.`
          : `Te quedan ${eur(q.importe)} de pérdidas de ${q.deAnio} para los años siguientes, hasta la Renta de ${q.ultimoAnio}.`);
    }
    if (notas.length) partes.push(notas.map((n) => `- ${n}`).join('\n'));
    const abierto = rs.get('borrador_renta')?.ok && (rs.get('borrador_renta') as Obj).avisos?.some((a: string) => /aún no ha terminado/.test(a));
    partes.push(`Es una estimación solo con tus carteras de este banco: tu trabajo y otras cuentas también van a la Renta, y el borrador de Hacienda es el que vale.${abierto ? ' El año aún no ha terminado: ¿quieres ver qué puedes hacer antes del 31/12?' : ''}`);
    return partes.join('\n\n');
  },
  oferta: (rs) => ((rs.get('borrador_renta') as Obj | undefined)?.avisos?.some((a: string) => /aún no ha terminado/.test(a)) ? 'cierre_fiscal' : null),
};

/** «¿Qué puedo hacer antes de fin de año con mis impuestos?»: lo que aún cuenta este año, sin recomendar nada. */
const CIERRE_FISCAL: Plantilla = {
  id: 'cierre_fiscal',
  pregunta: '¿Qué puedo hacer antes de fin de año con mis impuestos?',
  para: () => true,
  movimientos: true,
  llamadas: () => [['cierre_fiscal', {}]],
  redactar(rs, ficha) {
    const d = ok(rs, 'cierre_fiscal');
    if (!d) return `Ahora no puedo calcularlo: ${fallo(rs, 'cierre_fiscal')}`;
    const partes = [
      `Quedan ${d.diasHasta31Dic} días para el 31 de diciembre: lo que hagas hasta entonces cuenta en la Renta de ${d.anio}.`,
      `Hasta hoy, lo que has vendido este año deja ${eur(d.ganadoEnVentas, true)}${d.interesesYDividendos ? ` y has cobrado ${eur(d.interesesYDividendos)} en intereses y dividendos` : ''}. El impuesto estimado por tus inversiones es de ${eur(d.impuestoEstimado)}.`,
    ];
    const caducan = new Set(((d.caducanEl31 ?? []) as Obj[]).map((c) => c.deAnio));
    for (const q of (d.perdidasDeAniosAnteriores ?? []) as Obj[]) {
      partes.push(caducan.has(q.deAnio)
        ? `**Ojo:** te quedan ${eur(q.importe)} de pérdidas de ${q.deAnio} que se pierden el 31/12 si este año no hay ganancias contra las que restarlas.`
        : `Te quedan ${eur(q.importe)} de pérdidas de ${q.deAnio}, que puedes usar hasta la Renta de ${q.ultimoAnio}.`);
    }
    const g = d.gananciasSinImpuesto as Obj | undefined;
    if (g) {
      partes.push(`Podrías realizar hasta ${eur(g.hasta)} de ganancias este año sin pagar impuesto por ellas. Lo que tienes con ganancia:`);
      partes.push(tabla(['Producto', 'Ganancia'], (g.productosConGanancia as Obj[]).map((p) => [p.producto, eur(p.ganancia, true)]), [1]));
    }
    const enPerdidas = (d.productosEnPerdidas ?? []) as Obj[];
    if (enPerdidas.length) {
      partes.push(`Si vendieras lo que va en pérdidas, tu impuesto de ${d.anio} bajaría así:`);
      partes.push(tabla(['Producto', 'Pérdida', 'Impuesto'], enPerdidas.map((p) => [p.producto, eur(p.perdida, true), eur(`-${p.impuestoBajaria}`, true)]), [1, 2]));
      partes.push(enPerdidas.map((p) => `- ${p.siVuelvesAComprar.replace(/ \(LIRPF[^)]*\)\)?\.$/, '.')}${p.como ? ` En un fondo, tiene que ser un reembolso: un traspaso no realiza la pérdida.` : ''}`).join('\n'));
    } else if (!g) partes.push('Ahora mismo no tienes productos en pérdidas que puedan bajar tu impuesto.');
    for (const p of (d.perdidasQueEsperan ?? []) as Obj[]) partes.push(`Además, ${eur(p.importe)} de pérdidas esperan por la regla de recompra: cuentan el año en que vendas lo que volviste a comprar.`);
    const plan = d.planDePensiones as Obj;
    const tramos = plan.ahorroEstatalSegunTramo as Obj[];
    partes.push(`**Plan de pensiones.** Lo que aportes antes del 31/12, hasta ${eur(plan.limite)}, resta de tu base general (la de tu sueldo). En la parte del Estado, ${eur(plan.limite)} ahorran según tu tramo:`);
    partes.push(tabla(['Tu base general', 'Tipo estatal', 'Ahorro'], tramos.map((t, i) => [
      i === 0 ? `Hasta ${eur(t.hasta)}` : t.hasta ? `De ${eur(t.desde)} a ${eur(t.hasta)}` : `Más de ${eur(t.desde)}`, redondo(t.tipoEstatal), eur(t.ahorro),
    ]), [1, 2]));
    partes.push(`A eso se suma lo de tu comunidad autónoma. Como mucho cuenta el ${redondo(plan.topeSobreElTrabajo)} de lo que ganas trabajando. Y no es un ahorro para siempre: lo que cobres del plan al jubilarte tributará como sueldo.`);
    const r = rs.get('cierre_fiscal') as Obj | undefined;
    const discrecional = (r?.avisos ?? []).find((a: string) => /decide tu gestor/.test(a));
    if (discrecional) partes.push(discrecional);
    const privada = !porSuCuenta(ficha);
    partes.push(`No sé lo que ganas trabajando ni en qué comunidad vives, y no te recomiendo vender ni aportar: te digo qué pasaría con tus impuestos. La decisión es tuya.${privada ? ' ¿Quieres pedir cita con tu gestora para verlo juntos?' : ''}`);
    return partes.join('\n\n');
  },
  oferta: (_rs, ficha) => (porSuCuenta(ficha) ? null : 'cita'),
};

// ——— Lo que Hedge recuerda (decisión 60) ———

const QUIEN_APUNTO: Record<string, string> = { cliente: 'lo apuntaste tú', gestora: 'lo apuntó tu gestora', entidad: 'lo apuntó tu banco' };
const POR_PERIODO: Record<string, [string, string]> = { mes: ['mes', 'meses'], trimestre: ['trimestre', 'trimestres'], una_vez: ['vez', 'veces'] };
const CADA_TEXTO: Record<string, string> = { mes: 'al mes', trimestre: 'al trimestre', una_vez: 'de una vez' };
/** El periodo de una aportación en palabras: «agosto» o «el trimestre que empieza el 01/04». */
const periodoTexto = (p: Obj, cada: string) => (cada === 'mes' ? mesDe(p.desde) : cada === 'trimestre' ? `el trimestre del ${fecha(p.desde).slice(0, 5)}` : `hasta el ${fecha(p.hasta)}`);
const lista = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : xs[0] ?? '');

/**
 * Un objetivo vigilado en una línea clara, con lo que dicen sus datos y sin previsiones. Al cliente, de tú; a la gestora, del
 * cliente.
 */
export function lineaObjetivo(o: Obj, conQuien = true, voz: 'cliente' | 'gestora' = 'cliente'): string {
  const g = voz === 'gestora';
  const v = (tu: string, el: string) => (g ? el : tu);
  const cabeza = `**${o.titulo}**${conQuien && !g ? ` (${QUIEN_APUNTO[o.origen] ?? 'apuntado'})` : ''}`;
  if (o.estado === 'sin_datos') return `${cabeza}: no lo puedo vigilar. ${punto(o.motivo ?? 'Faltan datos')}`;
  const aFecha = o.fechaDatos ? `Con datos a ${fecha(o.fechaDatos)}` : 'Con sus datos';
  const cartera = v('tu cartera', 'su cartera');
  if (o.tipo === 'meta') {
    const t = [`${cabeza}: ${eur(o.importe)} para el ${fecha(o.fecha)}.`];
    if (o.estado === 'conseguido') t.push(`${aFecha}, ${cartera} vale ${eur(o.valor)}: ${v('ya has llegado', 'ya ha llegado')}.`);
    else if (o.estado === 'vencido') t.push(`El plazo acabó el ${fecha(o.fecha)}. ${aFecha}, ${cartera} valía ${eur(o.valor)}: faltaban ${eur(o.falta)}.`);
    else {
      t.push(`${aFecha} ${v('llevas', 'lleva')} ${eur(o.valor)}, el ${pct(o.llevasPct)}; faltan ${eur(o.falta)}.`);
      if (o.caminoPct) t.push(`Desde el ${fecha(o.desde)} ${v('has hecho', 'ha hecho')} el ${pct(o.caminoPct)} del camino con el ${pct(o.plazoPct)} del plazo: ${o.estado === 'por_detras' ? v('vas por detrás', 'va por detrás') : v('vas al día', 'va al día')}.`);
      if (o.alMes) t.push(`Si la cartera no ganara ni perdiera nada, serían ${eur(o.alMes)} al mes durante ${o.meses} ${o.meses === '1' ? 'mes' : 'meses'}.`);
    }
    return t.join(' ');
  }
  if (o.tipo === 'aportacion') {
    const [uno, varios] = POR_PERIODO[o.cada] ?? ['periodo', 'periodos'];
    const t = [`${cabeza}: ${eur(o.importe)} ${CADA_TEXTO[o.cada] ?? ''}${o.cada === 'una_vez' ? ` antes del ${fecha(o.fecha)}` : `, desde ${mesDe(o.desde)} de ${o.desde.slice(0, 4)}`}.`];
    const no = (o.periodos as Obj[]).filter((p) => p.estado === 'no_cumple');
    const curso = (o.periodos as Obj[]).find((p) => p.estado === 'en_curso');
    const sin = (o.periodos as Obj[]).filter((p) => p.estado === 'sin_datos');
    const extracto = v('tu extracto', 'su extracto');
    if (o.cada === 'una_vez') {
      const p = o.periodos[0];
      t.push(p.estado === 'cumple' ? `Ya está: ${v('ingresaste', 'ingresó')} ${eur(p.aportado)}.` : p.estado === 'no_cumple' ? `No llegó: ${v('ingresaste', 'ingresó')} ${eur(p.aportado)}.` : `Por ahora, ${eur(p.aportado)}; ${extracto} llega hasta el ${fecha(o.fechaDatos)}.`);
      return t.join(' ');
    }
    if (Number(o.cumplidos) || no.length) {
      t.push(`${v('Lo has cumplido', 'Lo ha cumplido')} ${o.cumplidos} ${o.cumplidos === '1' ? uno : varios}${no.length ? ` y en ${o.incumplidos} no ${v('llegaste', 'llegó')}: ${no.slice(-3).map((p) => `en ${periodoTexto(p, o.cada)}, ${eur(p.aportado)}`).join('; ')}` : ''}.`);
    }
    if (curso) t.push(`De ${periodoTexto(curso, o.cada)}, ${extracto} llega hasta el ${fecha(o.fechaDatos)} y aún no lo trae.`);
    if (sin.length) t.push(`${mayuscula(lista(sin.map((p) => periodoTexto(p, o.cada))))} aún no ${sin.length === 1 ? 'sale' : 'salen'} en ${extracto}.`);
    return t.join(' ');
  }
  if (o.tipo === 'retirada') {
    if (o.estado === 'pasada') return `${cabeza}: ${eur(o.importe)} el ${fecha(o.fecha)}; esa fecha ya ha pasado.`;
    const cubre = o.estado === 'cubierta';
    return `${cabeza}: ${eur(o.importe)} el ${fecha(o.fecha)}, dentro de ${o.dias} días. ${aFecha} ${v('tienes', 'tiene')} ${eur(o.liquidez)} sin invertir: ${cubre ? v('te llega', 'le llega') : `faltan ${eur(o.falta)}`}.${cubre ? '' : ' Sacarlo de un producto sería una venta o un reembolso, con sus impuestos.'}`;
  }
  return `${cabeza}: tener siempre ${eur(o.importe)} sin invertir. ${aFecha} ${v('tienes', 'tiene')} ${eur(o.liquidez)}: ${o.estado === 'cumple' ? v('lo cumples', 'lo cumple') : `${v('te faltan', 'le faltan')} ${eur(o.falta)}`}.`;
}

/** Un compromiso de la gestora, como lo lee el cliente. */
export function lineaCompromiso(c: Obj, para: 'cliente' | 'gestora' = 'cliente'): string {
  const que = `«${c.texto}», antes del ${fecha(c.vence)}`;
  if (c.estado === 'hecho') return `- ${que}: hecho${c.como ? ` (${c.como})` : ''}, el ${fecha(c.cuando)}.`;
  if (c.estado === 'vencido') return `- ${que}: ya ha pasado la fecha${para === 'cliente' ? '. Tu gestora lo ve en su consola' : ` (hace ${c.dias} días)`}.`;
  return `- ${que}: ${c.estado === 'vence_pronto' ? `vence en ${c.dias} días` : 'pendiente'}.`;
}

/**
 * Lo apuntado que merece abrir la conversación (decisión 60): sus objetivos que piden atención y, de lo que le prometió su
 * gestora, lo que ya ha pasado de fecha y lo hecho desde su última visita. `d` son los datos de la herramienta objetivos.
 */
export function pideAtencion(d: Obj | null | undefined, ultimaVisita: string | null): { objetivos: Obj[]; compromisos: Obj[]; vigias: Obj[] } {
  if (!d) return { objetivos: [], compromisos: [], vigias: [] };
  return {
    // Sus vigías que han saltado con los datos de hoy (decisión 73).
    vigias: ((d.vigias ?? []) as Obj[]).filter((v) => v.atencion),
    objetivos: (d.objetivos as Obj[]).filter((o) => o.atencion),
    compromisos: (d.compromisos as Obj[]).filter((c) => c.estado === 'vencido' || (c.estado === 'hecho' && (!ultimaVisita || c.cuando >= ultimaVisita.slice(0, 10)))),
  };
}

/** Un vigía en una línea: lo que pidió vigilar, el dato de hoy y cuánto queda (o por cuánto ha saltado). */
export function lineaVigia(v: Obj): string {
  if (v.estado === 'sin_datos') return `**${v.titulo}.** ${v.motivo}`;
  const n = (x: string) => (v.unidad === 'eur' ? eur(x) : pct(x));
  const margen = v.unidad === 'eur' ? eur(v.margen) : `${String(v.margen).replace('.', ',')} puntos`;
  return v.estado === 'saltado'
    ? `**${v.titulo}: ha saltado.** Hoy está en ${n(v.ahora)} y tu umbral es ${n(v.umbral)}: lo pasa por ${margen}.`
    : `**${v.titulo}:** tranquilo. Hoy está en ${n(v.ahora)} y tu umbral es ${n(v.umbral)}: quedan ${margen}.`;
}

const VIGIAS: Plantilla = {
  id: 'vigias',
  pregunta: '¿Ha saltado alguno de mis avisos?',
  para: () => true,
  movimientos: true,
  llamadas: () => [['vigias', {}]],
  redactar(rs, ficha) {
    const d = ok(rs, 'vigias');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'vigias')}`;
    const lista = d.vigias as Obj[];
    if (!lista.length) return `No tienes ningún aviso puesto. Dime qué quieres que vigile y con qué número (que tu renta variable pase de un porcentaje, que tu liquidez baje de un importe, que un producto pierda más de un tanto) o ponlo en «Tus avisos». Son tuyos${porSuCuenta(ficha) ? '' : ': tu gestora no los ve'}.`;
    const saltados = lista.filter((v) => v.atencion);
    return [
      saltados.length ? `${saltados.length === 1 ? 'Ha saltado uno' : `Han saltado ${saltados.length}`} de tus ${lista.length === 1 ? 'avisos' : `${lista.length} avisos`}:` : `Ninguno de tus avisos ha saltado:`,
      [...saltados, ...lista.filter((v) => !v.atencion)].map((v) => `- ${lineaVigia(v)}`).join('\n'),
      `Los comparo con los datos de hoy cada vez que llega un extracto: no preveo nada y no te digo qué hacer.${porSuCuenta(ficha) ? '' : ' Son tuyos: tu gestora no los ve.'}`,
    ].join('\n\n');
  },
};

/** El valor de una cifra de la hoja de un acta, como se lee. */
const valorHoja = (c: Obj) => (c.unidad === 'EUR' ? eur(c.valor) : c.unidad === '%' ? pct(c.valor) : String(c.valor));

/** El acta de la última reunión con la gestora (decisión 76): lo hablado, lo acordado con su estado de hoy y la hoja de aquel día. */
const ACTA: Plantilla = {
  id: 'acta',
  pregunta: '¿Qué quedamos en la reunión?',
  para: () => true,
  canal: 'banca_privada',
  llamadas: () => [['acta_reunion', {}]],
  redactar(rs) {
    const d = ok(rs, 'acta_reunion');
    if (!d) return `Ahora no puedo mirar el acta: ${fallo(rs, 'acta_reunion')}`;
    const a = d.acta as Obj | null;
    if (!a) return 'Todavía no hay ningún acta. Tu gestora la deja al cerrar una reunión contigo, y la ves aquí igual que ella. Si quieres verla, puedo buscarte hora.';
    const acuerdos = a.acuerdos as Obj[];
    const linea = (x: Obj) => {
      const que = `«${x.texto}»${x.para ? `, antes del ${fecha(x.para)}` : ''}`;
      if (x.quien === 'cliente') return `- Tú: ${que}.`;
      if (x.estado === 'hecho') return `- Tu gestora: ${que}. Hecho${x.como ? ` (${x.como})` : ''}, el ${fecha(x.cuando)}.`;
      if (x.estado === 'vencido') return `- Tu gestora: ${que}. Ya ha pasado la fecha: ella lo ve en su consola.`;
      if (x.estado === 'retirado') return `- Tu gestora: ${que}. Lo retiró.`;
      return `- Tu gestora: ${que}. Pendiente${x.dias !== undefined ? `: quedan ${x.dias} días` : ''}.`;
    };
    const hoja = (a.hoja as Obj[]).map((h) => `${(a.hoja as Obj[]).length > 1 ? `**${h.nombre}**\n\n` : ''}${tabla(['Aquel día', ''], (h.cifras as Obj[]).map((c) => [c.etiqueta, valorHoja(c)]), [1])}`);
    return [
      `**Tu reunión del ${fecha(a.fecha)} con tu gestora.** Esta acta la veis igual las dos partes.`,
      `**Lo que hablasteis:** ${a.resumen}`,
      acuerdos.length ? `**Lo que acordasteis:**\n${acuerdos.map(linea).join('\n')}` : 'No quedó ningún acuerdo apuntado.',
      `**Tus cifras de aquel día** (las de hoy pueden ser otras):`,
      ...hoja,
      ...((a.sinComprobar as string[]).length ? [`En lo hablado, ${(a.sinComprobar as string[]).join(' y ')} se dijo en la reunión y no sale de tus datos: no lo he comprobado.`] : []),
      `[Abrir el acta](${a.enlace})`,
    ].join('\n\n');
  },
};

/** Todas tus entidades juntas (decisión 77): el total, cada entidad, el reparto sumándolo todo y lo repetido. Nunca dice dónde tener el dinero. */
const ENTIDADES: Plantilla = {
  id: 'entidades',
  pregunta: '¿Cuánto tengo entre todas mis entidades?',
  para: () => true,
  entidades: true,
  llamadas: () => [['todas_mis_entidades', {}]],
  redactar(rs, ficha) {
    const d = ok(rs, 'todas_mis_entidades');
    if (!d) return `Ahora no puedo sumarlo: ${fallo(rs, 'todas_mis_entidades')}`;
    const entidades = d.entidades as Obj[];
    const repetidos = d.repetidos as Obj[];
    const deOtra = entidades.filter((e) => e.deOtra).map((e) => e.entidad as string);
    const fechas = d.fechas as { desde: string | null; hasta: string | null };
    const y = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);
    return [
      `**Entre todas tus entidades tienes ${eur(d.total)}.**`,
      tabla(['Entidad', 'Tienes', 'Del total'], entidades.map((e) => [`${e.entidad}${e.deOtra ? ' (otra entidad)' : ''}`, eur(e.valor), pct(e.peso)]), [1, 2]),
      `**Cómo queda repartido, sumándolo todo:**`,
      tabla(['Clase', 'Importe', 'Peso'], (d.porClase as Obj[]).map((c) => [CLASE[c.clase as Clase], eur(c.importe), pct(c.peso)]), [1, 2]),
      repetidos.length
        ? `**Lo que tienes repetido:**\n${repetidos.map((r) => `- ${r.nombre}: ${y((r.en as Obj[]).map((x) => `${eur(x.valor)} en ${x.entidad}`))}. Juntos, ${eur(r.total)}, el ${pct(r.peso)} de todo.`).join('\n')}`
        : 'No tienes ningún producto repetido entre entidades.',
      [
        fechas.desde && fechas.hasta ? (fechas.desde === fechas.hasta ? `Los datos son del ${fecha(fechas.desde)}.` : `Los datos son de días distintos: del ${fecha(fechas.desde)} al ${fecha(fechas.hasta)}.`) : '',
        deOtra.length ? `Lo de ${y(deOtra)} lo has traído tú:${porSuCuenta(ficha) ? '' : ' tu gestora no lo ve, y'} sobre esa parte te informo y simulo, pero no propongo nada.` : '',
        'Sumo y comparo lo que hay; no te digo dónde conviene tener el dinero.',
      ].filter(Boolean).join(' '),
    ].join('\n\n');
  },
};

const RECUERDO = 'Solo recuerdo lo que está apuntado aquí: no guardo lo que hablamos.';

const OBJETIVOS: Plantilla = {
  id: 'objetivos',
  pregunta: '¿Cómo van mis objetivos?',
  para: () => true,
  llamadas: () => [['objetivos', {}]],
  redactar(rs, ficha) {
    const d = ok(rs, 'objetivos');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'objetivos')}`;
    const partes: string[] = [];
    if (!d.objetivos.length) partes.push('No tienes ningún objetivo apuntado. Si quieres que vigile uno, dímelo con su importe y su fecha (lo que quieres tener para la entrada de un piso en 2030, lo que vas a aportar cada mes…) o apúntalo en «Tus objetivos».');
    else partes.push((d.objetivos as Obj[]).map((o) => lineaObjetivo(o, !porSuCuenta(ficha))).join('\n\n'));
    if (d.comparten) partes.push(d.comparten);
    const vivos = (d.compromisos as Obj[]).filter((c) => c.estado !== 'retirado');
    if (vivos.length) partes.push(`**Lo que te ha prometido tu gestora:**\n${vivos.map((c) => lineaCompromiso(c)).join('\n')}`);
    partes.push(RECUERDO);
    if ((d.objetivos as Obj[]).some((o) => o.atencion) && !porSuCuenta(ficha)) partes.push('¿Quieres pedir cita con tu gestora para verlo juntos?');
    return partes.join('\n\n');
  },
  oferta: (rs, ficha) => ((ok(rs, 'objetivos')?.objetivos ?? []).some((o: Obj) => o.atencion) && !porSuCuenta(ficha) ? 'cita' : null),
};

// ——— Datos de fuera y en el tiempo (decisión 67) ———

const sinSigno = (v: string) => v.replace(/^-/, '');
/** «ganado un 20,8 %» o «perdido un 0,4 %», según el signo (el auditor de afirmaciones lo comprueba). */
const ganaPierde = (v: string, negrita = false) => {
  const n = negrita ? `**${pct(sinSigno(v))}**` : pct(sinSigno(v));
  return v.startsWith('-') ? `perdido un ${n}` : `ganado un ${n}`;
};
const pp = (v: string) => `${v.startsWith('-') ? '−' : '+'}${pct(v.replace('-', '')).replace(' %', '')} puntos`;

/** «¿Cuánto gano de verdad?»: la rentabilidad después de la inflación del INE, y en euros lo que se comió la inflación. */
const REAL: Plantilla = {
  id: 'real',
  pregunta: '¿Cuánto gano de verdad, descontando la inflación?',
  para: () => true,
  llamadas: () => [['rentabilidad_real', {}]],
  redactar(rs, ficha) {
    const d = ok(rs, 'rentabilidad_real');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'rentabilidad_real')}`;
    const partes: string[] = [];
    const varias = ficha.carteras.length > 1;
    const delBanco = (d.carteras as Obj[]).filter((k) => k.fuente && k.real);
    for (const k of (d.carteras as Obj[]).filter((x) => !x.fuente)) {
      const de = varias ? ` en la ${k.nombre}` : '';
      if (k.sinDato) {
        partes.push(`${varias ? `De la ${k.nombre}: ` : ''}${k.sinDato}`);
        continue;
      }
      if (k.suDinero) partes.push(`Del ${fecha(k.desde)} al ${fecha(k.hasta)}, **tu dinero**${de} ha ${ganaPierde(k.suDinero.nominal)} y **los precios** han subido un ${pct(k.inflacion)} (IPC del INE, de ${k.ipcDe.desde} a ${k.ipcDe.hasta}). Descontando la inflación, has ${ganaPierde(k.suDinero.real, true)} de verdad.`);
      const filas: string[][] = [];
      if (k.suDinero) filas.push(['Tu dinero (TIR)', pct(k.suDinero.nominal), pct(k.suDinero.real)]);
      if (k.susProductos) filas.push(['Tus productos (TWR)', pct(k.susProductos.nominal), pct(k.susProductos.real)]);
      if (filas.length) partes.push(tabla(['', 'Lo que has ganado', 'Después de la inflación'], filas, [1, 2]));
      const e = k.enEuros;
      if (e) {
        partes.push(Number(e.seComioLaInflacion) > 0
          ? `En euros: ${e.ganancia.startsWith('-') ? `has perdido ${eur(sinSigno(e.ganancia))}, y la subida de los precios te quita otros ${eur(e.seComioLaInflacion)}` : `has ganado ${eur(e.ganancia)}, pero ${eur(e.seComioLaInflacion)} de eso solo compensan que todo cuesta más que cuando aportaste`}. En poder de compra has ${e.gananciaReal.startsWith('-') ? `perdido **${eur(sinSigno(e.gananciaReal))}**` : `ganado **${eur(e.gananciaReal)}**`}.`
          : `En euros: has ganado ${eur(e.ganancia)}, y los precios no han subido en este tiempo.`);
      }
      if (k.liquidez) partes.push(`Tus ${eur(k.liquidez.efectivo)} de liquidez sin invertir han perdido ${eur(sinSigno(k.liquidez.poderPerdido))} de poder de compra en un año (los precios subieron un ${pct(k.liquidez.inflacionAnual)} de ${k.liquidez.ipcDe.desde} a ${k.liquidez.ipcDe.hasta}).`);
    }
    if (delBanco.length) {
      const k0 = delBanco[0]!;
      partes.push(`Con lo que da el informe del banco, del ${fecha(k0.desde)} al ${fecha(k0.hasta)}. Los precios subieron un ${pct(k0.inflacion)} (IPC del INE, de ${k0.ipcDe.desde} a ${k0.ipcDe.hasta}):`);
      partes.push(tabla(['Cartera', 'En el año, según el banco', 'Después de la inflación'], delBanco.map((k) => [k.nombre, pct(k.nominal), `**${pct(k.real)}**`]), [1, 2]));
      if (delBanco.some((k) => k.real.startsWith('-'))) partes.push('Una cifra en negativo quiere decir que esa cartera ha ganado menos de lo que han subido los precios: con lo que vale hoy compras algo menos que a principios de año.');
    }
    partes.push('La inflación es la media de lo que sube la cesta de la compra de todos (el IPC): la tuya puede ser otra. Es lo que pasó, no una previsión.');
    return partes.join('\n\n');
  },
};

/** «¿Cuánto tengo fuera del euro?»: dentro de cada fondo, con los tipos del BCE y lo que mueve un 10 % de la divisa que más pesa. */
const DIVISAS: Plantilla = {
  id: 'divisas',
  pregunta: '¿Cuánto tengo fuera del euro?',
  para: () => true,
  llamadas: () => [['exposicion_divisas', {}]],
  redactar(rs) {
    const d = ok(rs, 'exposicion_divisas');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'exposicion_divisas')}`;
    const filas = d.porDivisa as Obj[];
    const fuera = filas.filter((x) => !['EUR', 'Varias', 'Sin dato'].includes(x.divisa));
    const mayor = fuera[0];
    const partes: string[] = [];
    partes.push(`Fuera del euro tienes **${eur(d.fueraDelEuro.euros)}**, el ${pct(d.fueraDelEuro.peso)} de tu cartera${mayor ? `, sobre todo en ${mayor.nombre}: ${eur(mayor.euros)}` : ''}.`);
    const conAnio = filas.some((x) => x.unAnio);
    partes.push(tabla(['Moneda', 'Euros', 'Peso', ...(conAnio ? ['En un año, frente al euro'] : [])], filas.map((x) => [
      x.divisa === 'Varias' || x.divisa === 'Sin dato' || x.divisa === 'Otras' ? mayuscula(x.nombre) : `${mayuscula(x.nombre)} (${x.divisa})`,
      eur(x.euros), pct(x.peso), ...(conAnio ? [x.unAnio ? pctSigno(x.unAnio.frenteAlEuro) : '—'] : []),
    ]), conAnio ? [1, 2, 3] : [1, 2]));
    if (mayor?.siSeMueve) partes.push(`Si el ${mayor.nombre} bajara un ${pct(mayor.siSeMueve.variacion)} frente al euro, lo que tienes en esa moneda valdría **${eur(mayor.siSeMueve.euros)}** menos en euros; si subiera, otro tanto más. Es una cuenta, no una previsión.`);
    if (conAnio) partes.push(`«En un año» es lo que ha cambiado cada moneda frente al euro${d.tiposDeCambio?.aFinDe ? ` hasta ${d.tiposDeCambio.aFinDe}` : ''}, con los tipos de referencia del Banco Central Europeo: en positivo, esa moneda vale hoy más en euros.`);
    for (const s of (d.sinDato ?? []) as Obj[]) partes.push(s.isin ? `De **${s.nombre}** (${eur(s.valor)}) no sé en qué monedas invierte: si subes su ficha comercial (con el reparto por divisa), lo miro.` : `De la ${s.nombre} (${eur(s.valor)}): ${s.porque}`);
    if (filas.some((x) => x.divisa === 'Varias')) partes.push('«Varias» son países de un índice que la ficha no separa: parte están en euros, así que no los cuento fuera del euro.');
    partes.push('Un fondo que compras en euros pero invierte en empresas de fuera también se mueve con sus monedas, salvo que la gestora cubra la divisa.');
    return partes.join('\n\n');
  },
};

const QUE_REPARTE: Record<string, string> = {
  acumula: 'Acumulan: no te pagan nada, lo que ganan se queda dentro y sube el precio de la participación',
  reparte: 'Reparten: te pagan una parte de lo que ganan',
  puede_repartir: 'Pueden pagar dividendo, cuando la empresa lo decida (no hay fecha que yo sepa)',
  segun_contrato: 'Se cobran al rescatarlos o como renta, según su contrato',
  no_paga: 'No pagan nada: solo cambia su precio',
  sin_dato: 'No sé si pagan algo',
};

/** «¿Qué dinero me llega y cuándo?»: lo que tiene fecha (depósitos), lo ya cobrado y qué productos reparten o acumulan. */
const RENTAS: Plantilla = {
  id: 'rentas',
  pregunta: '¿Qué dinero me llega y cuándo?',
  para: () => true,
  llamadas: () => [['calendario_rentas', {}]],
  redactar(rs) {
    const d = ok(rs, 'calendario_rentas');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'calendario_rentas')}`;
    const partes: string[] = [];
    const prox = d.proximos as Obj[];
    if (prox.length) {
      const intereses = prox.filter((x) => x.que === 'intereses');
      const vence = prox.filter((x) => x.que === 'vencimiento');
      const vistos = intereses.slice(0, 4);
      partes.push('Lo que te llega con fecha:');
      partes.push(tabla(['Fecha', 'Qué', 'Bruto', 'Te llega'], [
        ...vistos.map((x) => [fecha(x.fecha), `Intereses de ${x.producto}`, eur(x.bruto), `**${eur(x.neto)}**`]),
        ...vence.map((x) => [fecha(x.fecha), `Vence ${x.producto}: te devuelve el dinero`, '—', `**${eur(x.devuelve)}**`]),
      ], [2, 3]));
      if (intereses.length > vistos.length) partes.push(`Después siguen igual cada mes hasta el vencimiento (${intereses.length} pagos en total). Lo que te llega es el interés menos la retención a cuenta del IRPF del 19 %, que luego cuenta en tu Renta.`);
      else partes.push('Lo que te llega es el interés menos la retención a cuenta del IRPF del 19 %, que luego cuenta en tu Renta.');
    } else partes.push(d.sinFechas);
    for (const c of d.cobrado as Obj[]) {
      if (c.fuente) partes.push(`Del ${fecha(c.desde)} al ${fecha(c.hasta)}, según el informe del banco, has cobrado ${eur(c.rendimientos)} en intereses, dividendos y cupones, con ${eur(c.retenciones)} de retenciones.`);
    }
    const delExtracto = (d.cobrado as Obj[]).filter((c) => !c.fuente);
    if (delExtracto.length) {
      partes.push('Lo que ya has cobrado, según tu extracto:');
      partes.push(tabla(['Año', 'Qué', 'Producto', 'Bruto', 'Retención'], delExtracto.map((c) => [c.anio, c.que, c.producto, eur(c.bruto), eur(c.retencion)]), [3, 4]));
    }
    const grupos = new Map<string, string[]>();
    for (const p of d.productos as Obj[]) grupos.set(p.reparte, [...(grupos.get(p.reparte) ?? []), p.nombre]);
    const lineas = ['acumula', 'reparte', 'puede_repartir', 'segun_contrato', 'no_paga', 'sin_dato'].filter((k) => grupos.has(k)).map((k) => {
      const n = grupos.get(k)!;
      const lista = n.length > 4 ? `${n.slice(0, 4).join(', ')} y ${n.length - 4} más` : n.join(', ');
      return `- **${QUE_REPARTE[k]}:** ${lista.replace(/\.$/, '')}.`;
    });
    if (lineas.length) partes.push(`Tus productos:\n${lineas.join('\n')}`);
    partes.push('Las fechas que vienen solo salen de contratos con calendario, como un depósito: de una acción o un fondo no invento cuándo pagará.');
    return partes.join('\n\n');
  },
};

/** «¿Cuánto me cuestan mis fondos en 10 años?»: los costes de cada año del KID acumulados, en euros. */
const COSTES_TIEMPO: Plantilla = {
  id: 'costes_tiempo',
  pregunta: '¿Cuánto se llevan los costes en 10 años?',
  para: () => true,
  llamadas: () => [['costes_en_el_tiempo', { anios: 10 }]],
  redactar(rs) {
    const d = ok(rs, 'costes_en_el_tiempo');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'costes_en_el_tiempo')}`;
    const partes = [
      `Si tus productos valieran siempre lo de hoy, sus costes se llevarían **${eur(d.total.enNAnios)}** en ${d.anios} años, el ${pct(d.total.sobreLoDeHoy)} de lo que valen hoy. En un año son ${eur(d.total.enUnAnio)}.`,
      tabla(['Producto', 'Costes cada año', 'En un año', `En ${d.anios} años`], (d.productos as Obj[]).map((p) => [p.nombre, pct(p.anualPct), eur(p.enUnAnio), eur(p.enNAnios)]), [1, 2, 3]),
      'Cada año se cobra sobre lo que queda, por eso es algo menos que multiplicar por los años. Si tus productos suben, los costes en euros también suben. Salen de la ficha oficial (KID) de cada producto; lo que cobre el banco por su servicio va aparte.',
    ];
    if (d.sinFicha?.length) partes.splice(2, 0, `Sin ficha, y fuera de la cuenta: ${(d.sinFicha as string[]).join(', ')}.`);
    return partes.join('\n\n');
  },
};

/** Un fondo subido frente a su índice (`frente:<id>`, o el último subido): año a año y por plazos, con su coste al lado. */
function frenteDe(id?: string): Plantilla {
  return {
    id: id ? `frente:${id}` : 'frente_indice',
    pregunta: '¿Cómo le ha ido frente a su índice?',
    para: () => true,
    llamadas: () => [['fondo_frente_indice', id ? { documento: id } : {}]],
    redactar(rs) {
      const d = ok(rs, 'fondo_frente_indice');
      if (!d) return `${fallo(rs, 'fondo_frente_indice')}`;
      const partes: string[] = [];
      const a = d.porAnio;
      if (a) {
        const media = a.diferenciaMedia as string;
        partes.push(`**${d.nombre}** batió a su índice **${a.aniosBatido} de ${a.aniosComparados} años**, según su propia ficha (p. ${a.pagina}). De media, cada año ${media.startsWith('-') ? 'quedó' : 'sacó'} ${pp(media).replace(/^[+−]/, '')} ${media.startsWith('-') ? 'por debajo' : 'por encima'}.`);
        partes.push(tabla(['Año', 'El fondo', 'Su índice', 'Diferencia'], (a.filas as Obj[]).map((x) => [String(x.anio), pct(x.fondo), pct(x.indice), x.batio ? `**${pp(x.diferencia)}**` : pp(x.diferencia)]), [1, 2, 3]));
      }
      const p = d.porPlazo;
      if (p) {
        partes.push(`Por plazos (p. ${p.pagina}):`);
        partes.push(tabla(['Plazo', 'El fondo', 'Su índice', 'Diferencia'], (p.filas as Obj[]).map((x) => [`${mayuscula(x.plazo)}${x.anualizada ? ' (al año)' : ''}`, pct(x.fondo), pct(x.indice), pp(x.diferencia)]), [1, 2, 3]));
      }
      if (d.costeAnual) partes.push(`El fondo cuesta un ${pct(d.costeAnual.valor)} cada año (p. ${d.costeAnual.pagina}). Sus rentabilidades ya van después de ese coste; el índice no paga ninguno.`);
      if (d.trackingError) partes.push(`Su tracking error es del ${pct(d.trackingError.valor)} (p. ${d.trackingError.pagina}): ${d.trackingError.queEs.charAt(0).toLowerCase()}${d.trackingError.queEs.slice(1)}`);
      partes.push('Son rentabilidades pasadas, publicadas por la propia gestora: no dicen cómo le irá. No es una recomendación.');
      return partes.join('\n\n');
    },
  };
}

/** «¿Se pisan los fondos que he subido?»: las empresas en común y cuánto pesan, y cada ficha al lado de la otra. */
const SOLAPAMIENTO: Plantilla = {
  id: 'solapamiento',
  pregunta: '¿Se pisan los fondos que he subido?',
  para: () => true,
  llamadas: () => [['solapamiento_fondos', { con_mi_cartera: true }]],
  redactar(rs) {
    const d = ok(rs, 'solapamiento_fondos');
    if (!d) return `${fallo(rs, 'solapamiento_fondos')}`;
    const partes: string[] = [];
    for (const par of (d.pares ?? []) as Obj[]) {
      const [a, b] = par.entre as [string, string];
      const p = par.posiciones;
      if (p?.sinDato) partes.push(p.sinDato);
      else if (p) {
        partes.push(Number(p.enComun) === 0
          ? `**${a}** y **${b}** no tienen ninguna empresa en común entre las que publican (${p.publicaUno} y ${p.publicaOtro} posiciones).`
          : `**${a}** y **${b}** tienen **${p.enComun}** empresas en común entre las que publican. Se pisan, como mínimo, en un **${pct(p.solapamiento)}** de su dinero.`);
        if (p.comunes.length) partes.push(tabla(['Empresa', a, b], (p.comunes as Obj[]).map((x) => [x.empresa, pct(x.enUno), pct(x.enOtro)]), [1, 2]));
        const distintas = (p.comunes as Obj[]).filter((x) => x.comoLaLlama);
        if (distintas.length) partes.push(`Cada ficha llama a alguna de otra forma, y es la misma empresa: ${distintas.map((x) => `${x.empresa} («${x.comoLaLlama[0]}» y «${x.comoLaLlama[1]}»)`).join('; ')}. Lo sé por mi tabla de empresas cotizadas, comprobada con OpenFIGI.`);
        const porNombre = (p.comunes as Obj[]).filter((x) => /^por el nombre$/.test(x.reconocida ?? ''));
        if (porNombre.length) partes.push(`${porNombre.map((x) => x.empresa).join(', ')} no ${porNombre.length > 1 ? 'están' : 'está'} en mi tabla de empresas: ${porNombre.length > 1 ? 'las he emparejado' : 'la he emparejado'} solo por el nombre.`);
        partes.push(`Es un mínimo: cada ficha solo enseña sus principales posiciones (el ${pct(p.cubreUno)} de ${a} y el ${pct(p.cubreOtro)} de ${b}).`);
      }
      const rep = [par.sectores ? `por sectores se parecen en un ${pct(par.sectores.parecido)}` : '', par.paises ? `por países, en un ${pct(par.paises.parecido)}` : ''].filter(Boolean);
      if (rep.length) partes.push(`Además, ${rep.join(' y ')} (si repartieran igual, se parecerían del todo).`);
    }
    // Lo que ya tiene directamente (acciones de un informe del banco): solo si coincide alguna.
    for (const t of (d.conTuCartera ?? []) as Obj[]) {
      if (!t.coinciden?.length) continue;
      partes.push(`**${t.fondo}** tiene ${(t.coinciden as Obj[]).map((x) => `${x.empresa} (un ${pct(x.enElFondo)} del fondo), que tú ya tienes directamente: **${eur(x.loTienes)}**`).join('; ')}. Con el fondo, tendrías más en ella.`);
    }
    const comp = d.comparacion as Obj[];
    if (comp.length > 1) {
      const filas: [string, (f: Obj) => string][] = [
        ['Riesgo', (f) => f.riesgo ?? '—'],
        ['Costes cada año', (f) => (f.coste ? pct(f.coste) : '—')],
        ['Volatilidad', (f) => (f.volatilidad ? pct(f.volatilidad) : '—')],
        ['Último año', (f) => (f.rentabilidad_1_anio ? pct(f.rentabilidad_1_anio) : '—')],
        ['3 años', (f) => (f.rentabilidad_3_anios ? pct(f.rentabilidad_3_anios) : '—')],
        ['5 años', (f) => (f.rentabilidad_5_anios ? pct(f.rentabilidad_5_anios) : '—')],
      ];
      const usadas = filas.filter(([, g]) => comp.some((f) => g(f) !== '—'));
      if (usadas.length) {
        partes.push('Las dos fichas, una al lado de la otra:');
        partes.push(tabla(['', ...comp.map((f) => f.fondo)], usadas.map(([n, g]) => [n, ...comp.map(g)]), comp.map((_, i) => i + 1)));
      }
    }
    partes.push('Que dos fondos se pisen quiere decir que tenerlos los dos diversifica menos de lo que parece; no dice cuál es mejor. Sale de las fichas que has subido, leídas tal cual.');
    return partes.join('\n\n');
  },
};

const PLANTILLAS_CLIENTE = [COMO_VOY, CADA_CARTERA, MI_ANIO, QUE_PUEDO, HACIENDA, COSTES, QUE_VIENE, PERFIL, COMITE, QUE_VENDER, AFECTA_PETROLEO, VOLVER, IDONEIDAD, APORTA, DIVISAS, CITA, INFORME, ESCENARIOS, RENTA, CIERRE_FISCAL, OBJETIVOS, REAL, RENTAS];
/** Las que no son botón: se llega a ellas escribiendo (ver `intencion.ts`) o desde el panel (la ficha de un producto). */
/**
 * «¿Me ha salido bien el momento de aportar?»: lo que hicieron sus productos (TWR) frente a lo que hizo su dinero (TIR), y la
 * diferencia en euros. Dice lo que pasó, nunca cuándo aportar.
 */
const MOMENTO: Plantilla = {
  id: 'momento',
  pregunta: '¿Me ha salido bien el momento de aportar?',
  movimientos: true,
  para: (s) => s.size === 1,
  llamadas: () => [['rentabilidad', {}]],
  redactar(rs) {
    const t = ok(rs, 'rentabilidad');
    if (!t) return `Ahora no puedo mirarlo: ${fallo(rs, 'rentabilidad')}`;
    if (!t.productos || !t.momento) return 'Para separar lo que han hecho tus productos de lo que ha hecho tu dinero hacen falta aportaciones en fechas distintas, y tus datos no las tienen.';
    const corto = Number(t.dias) < 365;
    const cuando = corto ? `en estos ${t.dias} días` : 'al año';
    const m = Number(t.momento.euros);
    const partes = [
      `**Tus productos** han rendido un ${pct(corto ? t.productos.periodo : t.productos.anual)} ${cuando} (es la TWR). Es lo que habría ganado quien hubiera tenido tu cartera todo ese tiempo, sin meter ni sacar dinero, y la cifra que se compara con un fondo o un índice.`,
      `**Tu dinero** ha rendido un ${pct(corto ? t.tirPeriodo : t.tirAnual)} ${cuando} (es la TIR). Esta cuenta, además, cuándo metiste y sacaste cada euro.`,
      Math.abs(m) < Number(t.momento.valorFinal) * 0.002
        ? `Van casi a la par: el momento en que aportaste apenas ha cambiado nada (${eur(t.momento.euros, true)}).`
        : m > 0
          ? `Lo que las separa es el momento: tu dinero estuvo más en los tramos que mejor fueron, y eso te ha dado **${eur(t.momento.euros, true)}**.`
          : `Lo que las separa es el momento: tu dinero estuvo más en los tramos que peor fueron, y eso te ha quitado **${eur(t.momento.euros, true)}**.`,
      tabla(['', 'Euros'], [
        ['Lo que tienes', eur(t.momento.valorFinal)],
        ['Si cada euro, en sus mismas fechas, hubiera rendido lo de tus productos', eur(t.momento.conLaDeSusProductos)],
        ['**El momento**', `**${eur(t.momento.euros, true)}**`],
      ], [1]),
    ];
    if (t.productos.porAnio) partes.push(tabla(['Año', 'Tus productos'], (t.productos.porAnio as Obj[]).map((a) => [String(a.anio), pct(a.rentabilidad)]), [1]));
    partes.push('Es lo que pasó, no una regla: nadie sabe de antemano cuándo es buen momento para aportar. Entre una operación y otra uso el precio de la última, así que el reparto entre tramos es aproximado; lo que tienes, no.');
    return partes.join('\n\n');
  },
};

/**
 * El semáforo de recompra (decisión 71): hasta qué fecha comprar otra vez lo que vendió con pérdidas las deja sin contar este
 * año, y qué tiene comprado hace tan poco que vender una parte con pérdidas tampoco contaría. Fechas de la ley, sin consejo.
 */
const COLOR_RECOMPRA: Record<string, string> = { rojo: 'Rojo', ambar: 'Ámbar', verde: 'Verde' };
const RECOMPRA: Plantilla = {
  id: 'recompra',
  pregunta: '¿Puedo volver a comprar lo que vendí con pérdidas?',
  movimientos: true,
  para: () => true,
  llamadas: () => [['semaforo_recompra', {}]],
  redactar(rs) {
    const d = ok(rs, 'semaforo_recompra');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'semaforo_recompra')}`;
    const ps = d.productos as Obj[];
    if (!ps.length) return `No has vendido nada con pérdidas este año ni tienes en pérdidas nada comprado hace poco: la regla de recompra no te toca ahora. ${d.regla}`;
    const varias = new Set(ps.map((p) => p.cartera)).size > 1;
    const lineas: string[] = [];
    for (const p of ps) {
      const trozos: string[] = [];
      for (const v of p.ventas as Obj[]) {
        if (v.abierta) {
          trozos.push(`Lo vendiste el ${fecha(v.fecha)} con una pérdida de ${eur(v.perdida)}. Si vuelves a comprarlo hasta el ${fecha(v.hasta)} (${Number(v.quedan) === 0 ? 'es hoy' : Number(v.quedan) === 1 ? 'queda 1 día' : `quedan ${v.quedan} días`}), **${eur(v.enJuego)}** de esa pérdida no se podrán restar este año. Desde el ${fecha(v.libreDesde)}, comprar ya no la toca.`);
        } else if (v.yaAplazada) {
          trozos.push(`De la pérdida de ${eur(v.perdida)} de tu venta del ${fecha(v.fecha)}, ${eur(v.yaAplazada)} ya quedaron aplazados por lo que compraste dentro del plazo: contarán cuando vendas esas participaciones. Comprar más no cambia nada.`);
        } else {
          trozos.push(`La pérdida de ${eur(v.perdida)} de tu venta del ${fecha(v.fecha)} ya cuenta: el plazo de ${v.plazo} acabó el ${fecha(v.hasta)}.`);
        }
      }
      const s = p.siVendeUnaParte as Obj | undefined;
      if (s) {
        trozos.push(s.todasRecientes
          ? `Va ${eur(s.latente)} por debajo de lo que te costó y lo compraste hace menos de ${s.plazo}. Si vendes solo una parte hasta el ${fecha(s.hasta)}, la pérdida de las participaciones que te quedes no contaría este año. Si lo vendes todo, sí cuenta.`
          : `Va ${eur(s.latente)} por debajo de lo que te costó y una parte la compraste hace menos de ${s.plazo}. Si vendes solo una parte hasta el ${fecha(s.hasta)}, la pérdida de las participaciones recientes que te quedes no contaría este año. Si lo vendes todo, sí cuenta.`);
      }
      if (!trozos.length) trozos.push('No hay nada en juego: puedes comprarlo sin que cambie ninguna pérdida.');
      lineas.push(`- **${p.nombre}${varias ? ` (${p.nombreCartera})` : ''} · ${COLOR_RECOMPRA[p.color]}.** ${trozos.join(' ')}`);
    }
    const cabeza = Number(d.enRojo) > 0
      ? `Con fecha de hoy, ${fecha(d.hoy)}, hay ${Number(d.enRojo) === 1 ? 'un producto' : `${d.enRojo} productos`} en rojo: si lo vuelves a comprar ahora, una pérdida que ya tienes dejaría de contar este año.`
      : Number(d.enAmbar) > 0
        ? `Con fecha de hoy, ${fecha(d.hoy)}, no hay nada en rojo: puedes volver a comprar lo que vendiste sin tocar ninguna pérdida. Hay algo en ámbar, por si vendes.`
        : `Con fecha de hoy, ${fecha(d.hoy)}, todo está en verde: comprar no cambia ninguna pérdida.`;
    return [cabeza, lineas.join('\n'), `${d.regla} ${d.nota} La regla cuenta también lo que compres del mismo producto en otra entidad, y eso Hedge no lo ve.`].join('\n\n');
  },
};

/**
 * «Antes de firmar» (decisión 72): lo que cambia si firma lo que le propone su banco, en cuatro partes, y las preguntas que
 * puede hacer. `firmar:<id>` es la de una propuesta subida; `firmar`, la última. No dice si firmar.
 */
function textoFirmar(d: Obj): string {
  const partes: string[] = [];
  const prop = d.propuesta as Obj;
  partes.push(prop.dichaPorElCliente
    ? '**Lo que te proponen**, con tus datos:'
    : `**Lo que te propone tu banco** («${prop.fichero}»${prop.fecha ? `, del ${fecha(prop.fecha)}` : ''}), con tus datos a ${fecha(d.fechaDatos)}:`);
  partes.push(tabla(['Operación', 'Producto', 'Importe'], (d.operaciones as Obj[]).map((o) => [o.operacion, o.destino ? `${o.producto} → ${o.destino}` : o.producto, o.importe ? `${eur(o.importe)}${o.propuesto ? ` (de los ${eur(o.propuesto)} propuestos: se compra por participaciones enteras)` : ''}` : '—']), [2]));

  // 1. Lo que cuesta.
  const c = d.costes as Obj;
  const coste: string[] = [];
  if (c.alAnioDespues) {
    coste.push(c.unaVez ? `Una sola vez, como máximo **${eur(c.unaVez)}** de entrada o de salida.` : 'No tiene costes de entrada ni de salida.');
    coste.push(`Cada año, el dinero que se mueve pasaría de costarte ${eur(c.alAnioHoy)} a costarte ${eur(c.alAnioDespues)}: **${eur(c.diferenciaAlAnio, true)} al año**.`);
  } else coste.push('No tengo las fichas con los costes de estos productos.');
  partes.push(`**1. Lo que cuesta.** ${coste.join(' ')}`);
  const entran = (c.porOperacion as Obj[]).filter((f) => f.cuestaAlAnio);
  if (entran.length) {
    partes.push(tabla(['Lo que entra', 'Entrada', 'Cada año', 'En su plazo'], entran.map((f) => [
      f.destino ?? f.producto, f.entrada ? `${eur(f.entrada)} (${pct(f.entradaPct)})` : '—', `${eur(f.cuestaAlAnio)} (${pct(f.anualPct)})`, f.enSuPlazo ? `${eur(f.enSuPlazo)} en ${f.plazoAnios} años` : '—',
    ]), [1, 2, 3]));
  }

  // 2. Los impuestos.
  const im = d.impuestos as Obj;
  const ventas = (im.operaciones as Obj[]).filter((o) => o.tipo === 'venta');
  const fiscal: string[] = [];
  for (const v of ventas) {
    fiscal.push(`Vender ${v.producto} deja un resultado de ${eur(v.resultado, true)}${Number(v.retencion) > 0 ? ` y te retienen ${eur(v.retencion)}` : ''}.`);
    if (v.perdidaNoComputable) fiscal.push(`De esa pérdida, ${eur(v.perdidaNoComputable)} no contarían este año por la regla de recompra.`);
  }
  for (const t of (im.operaciones as Obj[]).filter((o) => o.tipo === 'traspaso')) fiscal.push(`El traspaso de ${t.origen} a ${t.destino} no tributa ahora: la ganancia de ${eur(t.gananciaAplazada, true)} se aplaza.`);
  const sube = Number(im.subeElIrpf);
  fiscal.push(sube > 0.005 ? `Tu IRPF de este año sube **${eur(im.subeElIrpf)}**.` : sube < -0.005 ? `Tu IRPF de este año cambia en **${eur(im.subeElIrpf, true)}**.` : 'Tu IRPF de este año no cambia.');
  partes.push(`**2. Los impuestos.** ${fiscal.join(' ')}`);

  // 3. Tu cartera.
  const k = d.cartera as Obj;
  const cart: string[] = [];
  if (k.riesgo) cart.push(`Lo que entra llega a un riesgo de ${k.riesgo.deLoQueEntra} de 7; lo que tienes hoy va del ${k.riesgo.deLoQueTienes.min} al ${k.riesgo.deLoQueTienes.max}.`);
  if (k.distanciaModelo) cart.push(`La parte de tu cartera fuera de la cartera modelo de tu perfil ${k.perfil} pasaría del ${pct(k.distanciaModelo.antes)} al ${pct(k.distanciaModelo.despues)}.`);
  if (k.idoneidad) {
    const malas = (k.idoneidad.comprobaciones as Obj[]).filter((x) => x.resultado !== 'cumple');
    cart.push(k.idoneidad.idonea ? 'Con las reglas que puedo comprobar, encaja con tu perfil.' : 'Con las reglas que puedo comprobar, **no encaja con tu perfil**.');
    for (const x of malas) cart.push(x.texto);
  }
  partes.push(`**3. Tu cartera.**${cart.length ? ` ${cart.join(' ')}` : ''} Así quedaría el reparto:`);
  partes.push(tabla(['Clase', 'Hoy', 'Después'], (k.pesos as Obj[]).filter((x) => Number(x.antes) || Number(x.despues)).map((x) => [CLASE[x.clase as keyof typeof CLASE] ?? x.clase, pct(x.antes), pct(x.despues)]), [1, 2]));

  // 4. Lo que se pisa.
  const pisa: string[] = [];
  for (const x of d.sePisa as Obj[]) {
    if (x.tienes) pisa.push(`${x.producto} ya lo tienes: pasarías de ${eur(x.tienes)} a ${eur(x.tendrias)}.`);
    else if (x.coinciden) pisa.push(`${x.producto} tiene ${(x.coinciden as Obj[]).map((e) => `${e.empresa} (un ${pct(e.enElFondo)} del fondo), que tú ya tienes directamente: ${eur(e.loTienes)}`).join('; ')}.`);
  }
  for (const x of d.recompra as Obj[]) pisa.push(`${x.producto} lo vendiste con pérdidas el ${fecha(x.vendidoEl)}: comprarlo hasta el ${fecha(x.hasta)} deja sin contar este año **${eur(x.aplazaria)}** de esa pérdida. Desde el ${fecha(x.libreDesde)}, ya no.`);
  partes.push(`**4. Lo que se pisa.** ${pisa.length ? pisa.join(' ') : 'No veo nada que se repita con lo que ya tienes ni ninguna pérdida que se aplace.'}`);

  const pr = d.preguntasParaTuBanco as string[];
  if (pr.length) partes.push(`**Preguntas que puedes hacerle a tu banco antes de firmar:**\n${pr.map((x) => `- ${x}`).join('\n')}`);
  if ((prop.sinEntender as string[] | undefined)?.length) partes.push(`Hay ${prop.sinEntender.length === 1 ? 'una línea' : `${prop.sinEntender.length} líneas`} de la propuesta que no he entendido como operación y no ${prop.sinEntender.length === 1 ? 'está' : 'están'} en la cuenta.`);
  partes.push('No he ejecutado nada, y no te digo si firmar: son tus números para que decidas tú. Los costes son los de cada producto, sin lo que cobre el banco por su servicio.');
  return partes.join('\n\n');
}

function firmarDe(id?: string): Plantilla {
  return {
    id: id ? `firmar:${id}` : 'firmar',
    pregunta: '¿Qué cambia si firmo lo que me propone mi banco?',
    movimientos: true,
    para: (s) => s.size === 1 && !s.has('discrecional'),
    llamadas: () => [['antes_de_firmar', id ? { documento: id } : {}]],
    redactar(rs) {
      const d = ok(rs, 'antes_de_firmar');
      return d ? textoFirmar(d) : `${fallo(rs, 'antes_de_firmar')}`;
    },
  };
}

const OCULTAS_CLIENTE = [CADA_PRODUCTO, ...POR_CLASE, MERCADO, DEPOSITOS, CALIDAD_RF, MOMENTO, COSTES_TIEMPO, frenteDe(), SOLAPAMIENTO, RECOMPRA, firmarDe(), VIGIAS, ACTA, ENTIDADES, INVERTIDO, GESTIONADA, SOSTENIBLE];
/** La cifra del propio cliente que ilustra una palabra del glosario: la herramienta que la da (solo con una cartera). */
function llamadasTuyas(id: string, ficha: FichaCliente): [string, Record<string, unknown>][] {
  const t = CIFRA_DEL_CLIENTE[id];
  const k = ficha.carteras.length === 1 ? ficha.carteras[0]! : null;
  if (!t || !k) return [];
  if (t === 'tir' || t === 'twr') return k.conMovimientos ? [['rentabilidad', {}]] : [];
  if (t === 'base' || t === 'cuota') return k.conMovimientos ? [['fiscalidad', {}]] : [];
  return [['resumen_cartera', {}]];
}

/** «Lo tuyo»: la palabra con una cifra del cliente, si la herramienta la ha dado. */
function lineaTuya(id: string, rs: Resultados): string | null {
  const t = CIFRA_DEL_CLIENTE[id];
  if (t === 'tir') {
    const r = ok(rs, 'rentabilidad');
    if (!r?.tirAnual) return null;
    const corta = Number(r.dias) < 365 ? ` Como llevas menos de un año, esa cifra anual extrapola: en tus ${r.dias} días llevas un ${pct(r.tirPeriodo)}.` : '';
    return `La tuya: un ${pct(r.tirAnual)} al año desde que empezaste.${corta}`;
  }
  if (t === 'twr') {
    const r = ok(rs, 'rentabilidad');
    if (!r?.productos) return null;
    return Number(r.dias) < 365
      ? `La tuya: tus productos llevan un ${pct(r.productos.periodo)} en tus ${r.dias} días; tu dinero (la TIR), un ${pct(r.tirPeriodo)}.`
      : `La tuya: un ${pct(r.productos.anual)} al año; la de tu dinero (la TIR), un ${pct(r.tirAnual)}.`;
  }
  if (t === 'base' || t === 'cuota') {
    const f = ok(rs, 'fiscalidad');
    if (!f) return null;
    return t === 'base' ? `La tuya en ${f.anio}, con lo vendido hasta ahora: ${eur(f.base)}.` : `La tuya en ${f.anio}, antes de restar retenciones: ${eur(f.cuota)}.`;
  }
  const k = ok(rs, 'resumen_cartera')?.carteras?.[0];
  if (!k) return null;
  if (t === 'resultado') return k.resultado ? `El tuyo: tu cartera vale ${eur(k.valor)} y has aportado ${eur(k.aportadoNeto)}, así que llevas ${eur(k.resultado, true)}.` : null;
  if (t === 'aportado') return k.aportadoNeto ? `Lo tuyo: ${eur(k.aportadoNeto)}.` : null;
  if (t && k.importePorClase?.[t] && Number(k.importePorClase[t]) > 0) return `En tu cartera: ${eur(k.importePorClase[t])}, un ${pct(k.porClase[t])} del total.`;
  return null;
}

const enClaro = (d: Obj) => `**${mayuscula(d.termino)}**: ${d.definicion}${d.ley ? ` (Ley del IRPF, ${String(d.ley).replace(/^LIRPF /, '')})` : ''}`;

/** «¿Qué es la TIR?»: la definición del glosario, con su artículo si es de la ley y, si se puede, la cifra del cliente. */
function terminoDe(id: string): Plantilla {
  return {
    id: `termino:${id}`,
    pregunta: '¿Qué significa esta palabra?',
    para: () => true,
    llamadas: (ficha) => [['que_significa', { termino: id }], ...llamadasTuyas(id, ficha)],
    redactar(rs) {
      const d = ok(rs, 'que_significa');
      if (!d) return `Ahora no puedo buscarla: ${fallo(rs, 'que_significa')}`;
      const tuya = lineaTuya(d.id, rs);
      return [enClaro(d), ...(tuya ? [tuya] : []), 'Si algo no queda claro, dime qué parte y lo explico de otra forma.'].join('\n\n');
    },
  };
}

/** «No lo he entendido»: las palabras del glosario de la respuesta anterior, dichas en claro, y la gestora si hace falta. */
function aclararDe(ids: string[]): Plantilla {
  return {
    id: `aclarar:${ids.join(',')}`,
    pregunta: 'No lo he entendido',
    para: () => true,
    llamadas: () => ids.map((i) => ['que_significa', { termino: i }]),
    redactar(rs, ficha) {
      const defs = ids.flatMap((i) => ok(rs, `que_significa#${i}`) ?? []);
      if (!defs.length) return 'Perdona. Dime qué parte no ha quedado clara y lo explico de otra forma.';
      const cita = plantillaValida('cita', ficha);
      return [
        `Perdona, lo digo más claro. En mi respuesta ${defs.length === 1 ? 'salía esta palabra' : 'salían estas palabras'}:`,
        defs.map((d) => `- ${enClaro(d)}`).join('\n'),
        `Si aún no queda claro, dime qué parte y lo explico de otra forma.${cita ? ' También lo puedes ver con tu gestora: ¿quieres que pidamos una cita?' : ''}`,
      ].join('\n\n');
    },
    oferta: (rs, ficha) => (ids.some((i) => ok(rs, `que_significa#${i}`)) && plantillaValida('cita', ficha) ? 'cita' : null),
  };
}

const plantillaDeCliente = (id: string) => {
  const tm = /^termino:([a-z_]+)$/.exec(id);
  if (tm) return terminoDe(tm[1]!);
  const ac = /^aclarar:([a-z_]+(?:,[a-z_]+){0,3})$/.exec(id);
  if (ac) return aclararDe(ac[1]!.split(','));
  const m = /^ficha:([A-Z]{2}[A-Z0-9]{9}\d)$/.exec(id);
  if (m) return fichaDe(m[1]!);
  const fo = /^fondo:([a-f0-9]{12})$/.exec(id);
  if (fo) return fondoDe(fo[1]!);
  const fi = /^firmar:([a-f0-9]{12})$/.exec(id);
  if (fi) return firmarDe(fi[1]!);
  const fr = /^frente:([a-f0-9]{12})$/.exec(id);
  if (fr) return frenteDe(fr[1]!);
  const es = /^estilo:([A-Za-z0-9 ]{2,60})$/.exec(id);
  if (es) return estiloDe(es[1]!);
  const c = /^cita:(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})$/.exec(id);
  if (c) return citaEn(c[1]!);
  return [...PLANTILLAS_CLIENTE, ...OCULTAS_CLIENTE].find((x) => x.id === id);
};

/** Las respuestas fijas que valen para este cliente, con su pregunta: el menú del enrutador (las dinámicas, ficha y hora, no). */
export function menuCliente(ficha: FichaCliente): OpcionMenu[] {
  return [...PLANTILLAS_CLIENTE, ...OCULTAS_CLIENTE].filter((p) => sirve(p, ficha)).map((p) => ({ id: p.id, pregunta: p.pregunta }));
}

/** Los botones del chat del cliente, según el servicio y el tipo de cliente. Enviar una propuesta va al modelo: hay que confirmar qué quiere decir. */
/** Lo de cada época del año va delante: antes del 31/12, lo que aún cuenta; de abril a junio, la Renta. */
const DE_TEMPORADA: [meses: number[], plantilla: string][] = [[[11, 12], 'cierre_fiscal'], [[4, 5, 6], 'renta']];

export function sugerenciasCliente(ficha: FichaCliente, hoy?: string): Sugerencia[] {
  const s = servicios(ficha);
  const mes = Number((hoy ?? new Date().toISOString()).slice(5, 7));
  const primero = DE_TEMPORADA.find(([m]) => m.includes(mes))?.[1];
  const fijas = PLANTILLAS_CLIENTE.filter((p) => sirve(p, ficha)).map((p) => ({ texto: p.pregunta, plantilla: p.id }))
    .sort((a, b) => Number(b.plantilla === primero) - Number(a.plantilla === primero));
  // Quien tiene dinero en más de una entidad ve primero la suma (decisión 77).
  if (variasEntidades(ficha)) fijas.unshift({ texto: ENTIDADES.pregunta, plantilla: ENTIDADES.id });
  const libres: Sugerencia[] = [];
  if (s.has('discrecional') && s.size > 1) libres.push({ texto: '¿Puedo meter dinero en la discrecional?' });
  return [...fijas, ...libres];
}

/** Opciones comunes de un turno fijo. */
interface OpcionesFijas {
  alEvento?: (e: Evento) => void;
  datos: Datos;
  hoy?: string;
  /** Por dónde se llegó a la respuesta fija (botón, intención, pregunta aprendida o enrutador), para la traza. */
  via?: Via;
  /** Si la eligió el enrutador: su modelo, sus tokens y lo que dijo. */
  ruta?: Ruta;
}

/** Un turno sin modelo: llama a las herramientas, redacta con la plantilla, audita y lo guarda en la historia como cualquier otro. */
async function turnoFijo(
  conv: Conversacion,
  t: {
    pregunta: string; apertura: boolean; llamadas: [string, Record<string, unknown>][]; ejecutar(n: string, e: unknown): Promise<ResultadoHerramienta>; redactar(rs: Resultados): string;
    oferta?(rs: Resultados): string | null;
    opciones?(rs: Resultados): Opcion[];
    pendiente?(rs: Resultados): Conversacion['pendiente'] | null;
    /** La respuesta fija que es, para rehacerla al comprobar el recibo. Sin ella (la apertura, el tema de una cita), depende de lo pasado. */
    plantilla?: string;
  },
  op: OpcionesFijas & ({ cliente: string; controles?: Controles } | { gestor: string; clientes: string[] }),
): Promise<Respuesta> {
  const t0 = Date.now();
  const emitir = op.alEvento ?? (() => {});
  conv.evidencias.turno = conv.evidencias.cifras.length;
  conv.mensajes.push({ role: 'user', content: t.pregunta });
  if (!t.apertura) conv.evidencias.usuario.push(t.pregunta);
  const traza: Respuesta['traza'] = {
    modelo: MODELO_PLANTILLA, versionPrompt: VERSION_PLANTILLAS, versionMotor: VERSION_MOTOR, llamadas: [], vueltas: 0, reescrituras: 0, bloqueada: false, parada: null,
    uso: { entrada: op.ruta?.uso.entrada ?? 0, salida: op.ruta?.uso.salida ?? 0, cacheLeida: 0, cacheEscrita: 0 }, ms: 0,
    ...(op.via ? { via: op.via } : {}), ...(op.ruta ? { enrutador: rastroEnrutador(op.ruta) } : {}),
  };
  const rs: Resultados = new Map();
  for (const [i, [nombre, entrada]] of t.llamadas.entries()) {
    const id = `fija_${i}`;
    emitir({ tipo: 'herramienta', id, nombre, entrada });
    const t1 = Date.now();
    const r = await t.ejecutar(nombre, entrada);
    traza.llamadas.push({ nombre, entrada, ok: r.ok, ...(r.ok ? {} : { motivo: r.motivo }), ms: Date.now() - t1 });
    if (r.ok) {
      const desde = conv.evidencias.cifras.length;
      conv.evidencias.cifras.push(...r.cifras);
      apuntarLlamada(conv.evidencias.llamadas ??= [], nombre, entrada, r, desde);
      conv.evidencias.datos.push({ herramienta: r.herramienta, datos: r.datos });
    }
    emitir({ tipo: 'resultado', id, nombre, ok: r.ok, ...(r.ok ? {} : { mensaje: r.mensaje }), cifras: r.ok ? r.cifras : [] });
    rs.set(nombre, r);
    // La misma herramienta en varias carteras: cada una, también por su nombre y cartera («posiciones:lucia»).
    if (typeof entrada.cartera === 'string') rs.set(`${nombre}:${entrada.cartera}`, r);
    // Varias secciones del informe del banco en un turno: cada una por la suya («informe_del_banco#evolucion»).
    if (typeof entrada.seccion === 'string') rs.set(`${nombre}#${entrada.seccion}`, r);
    // Varias palabras del glosario en un turno: cada una por la suya («que_significa#tir»).
    if (typeof entrada.termino === 'string') rs.set(`${nombre}#${entrada.termino}`, r);
  }
  let texto = t.redactar(rs);
  let auditoria = auditar(texto, conv.evidencias);
  // Una plantilla con una cifra sin origen es un fallo del código (los tests lo vigilan): no se enseña.
  if (!auditoria.ok) {
    traza.bloqueada = true;
    traza.barreras = barrerasDe(auditoria);
    traza.parado = trozosParados(auditoria).slice(0, 12);
    texto = 'No he podido comprobar todas las cifras de la respuesta, así que prefiero no dártela. Pregúntamelo con tus palabras y lo miro de nuevo.';
    auditoria = auditar(texto, conv.evidencias);
  }
  emitir({ tipo: 'texto', delta: texto });
  conv.mensajes.push({ role: 'assistant', content: texto });
  if (!t.apertura) conv.carril = 'fijo';
  // Tras qué respuesta llega la siguiente pregunta: si se pierde, se sabe con cuál (decisión 61).
  conv.ultima = t.plantilla ?? (t.apertura ? 'apertura' : 'fija');
  // Lo que ofrece al final, para que un «sí» lo haga. Si se ha bloqueado, no ofrece nada.
  const oferta = traza.bloqueada ? null : t.oferta?.(rs);
  if (oferta) conv.oferta = oferta;
  else delete conv.oferta;
  const opciones = traza.bloqueada ? [] : t.opciones?.(rs) ?? [];
  if (opciones.length) conv.opciones = opciones;
  else delete conv.opciones;
  const pendiente = traza.bloqueada ? null : t.pendiente?.(rs);
  if (pendiente) conv.pendiente = pendiente;
  else delete conv.pendiente;
  traza.ms = Date.now() - t0;
  const ids = new Set([...auditoria.numeros.flatMap((n) => (n.origen?.tipo === 'cifra' ? [n.origen.id] : [])), ...auditoria.graficos.ids]);
  const citadas = new Map<string, Cifra>(conv.evidencias.cifras.filter((c) => ids.has(c.id)).map((c) => [c.id, c]));
  const cifrasCitadas = enOrdenDelTexto([...citadas.values()], auditoria);
  const quien: Quien = 'gestor' in op ? { gestor: op.gestor, clientes: op.clientes } : { cliente: op.cliente, ...(op.controles ? { controles: op.controles } : {}) };
  const recibo = await hacerRecibo({
    ev: conv.evidencias, citadas: cifrasCitadas, texto, ...(t.plantilla && !traza.bloqueada ? { plantilla: t.plantilla } : {}),
    datos: op.datos, quien, ...(op.hoy ? { hoy: op.hoy } : {}), via: traza.via ?? 'boton', prompt: traza.versionPrompt, modelo: traza.modelo,
  });
  const respuesta: Respuesta = { texto, cifrasCitadas, auditoria, traza, recibo };
  emitir({ tipo: 'fin', respuesta });
  return respuesta;
}

export interface OpcionesPlantilla extends Contexto, OpcionesFijas {
  /** Lo que escribió el cliente, si la pregunta la reconoció el código: queda en la historia con sus palabras. */
  pregunta?: string;
}

/** ¿Vale la plantilla para estas carteras y este tipo de cliente? */
/** Lo que dice en el chat el botón de una oferta: el «sí» ya escrito. */
const BOTON_OFERTA: Record<string, string> = { cita: 'Sí, pide una cita', cada_producto: 'Sí, producto a producto', volver: 'Sí, calcúlalo', perfil: 'Sí, compáralo con mi perfil', costes: 'Sí, toda mi cartera' };
export const textoOferta = (id: string): string => BOTON_OFERTA[id] ?? (id.startsWith('ficha:') ? 'Sí, enséñame la ficha' : 'Sí, por favor');

export function plantillaValida(id: string, ficha: FichaCliente): boolean {
  const p = plantillaDeCliente(id);
  return !!p && sirve(p, ficha);
}

/** ¿Existe la plantilla y vale para este cliente? (Si no, la pregunta va al modelo con su texto.) */
export async function plantillaCliente(datos: Datos, cliente: string, id: string): Promise<{ pregunta: string } | null> {
  const ficha = await datos.cliente(cliente);
  const p = plantillaDeCliente(id);
  return ficha && p && sirve(p, ficha) ? { pregunta: p.pregunta } : null;
}

/** Responde un botón del cliente sin modelo. El guardián se aplica igual: si el gestor ha apagado algo, la plantilla lo dice. */
export async function responderPlantilla(conv: Conversacion, id: string, op: OpcionesPlantilla): Promise<Respuesta> {
  const ficha = await op.datos.cliente(op.cliente);
  if (!ficha) throw new Error(`Cliente desconocido: ${op.cliente}`);
  const fija = plantillaDeCliente(id);
  const p = fija && sirve(fija, ficha) ? { ...fija, pregunta: op.pregunta ?? fija.pregunta } : null;
  if (!p) throw new Error(`No hay respuesta fija «${id}» para este cliente`);
  const ctx: Contexto = { datos: op.datos, cliente: op.cliente, ...(op.controles ? { controles: op.controles } : {}), ...(op.hoy ? { hoy: op.hoy } : {}) };
  if (op.controles?.pausado) {
    return turnoFijo(conv, { pregunta: p.pregunta, apertura: false, llamadas: [], ejecutar: () => { throw new Error('pausado'); }, redactar: () => porSuCuenta(ficha) ? 'Hedge está en pausa por ahora. Tus datos siguen en la app de tu entidad.' : 'Tu gestor ha pausado Hedge por ahora. Puedes escribirle directamente y te responderá él.' }, op);
  }
  return turnoFijo(conv, {
    pregunta: p.pregunta, apertura: false, llamadas: p.llamadas(ficha), ejecutar: (n, e) => ejecutarHerramienta(n, e, ctx), redactar: (rs) => p.redactar(rs, ficha), plantilla: id,
    oferta: (rs) => ((o) => (o && plantillaValida(o, ficha) ? o : null))(p.oferta?.(rs, ficha) ?? null),
    opciones: (rs) => p.opciones?.(rs, ficha) ?? [],
    pendiente: (rs) => p.pendiente?.(rs) ?? null,
  }, op);
}

/**
 * «Mientras no mirabas», sin modelo: lo que ha pasado desde la última visita (extractos que ha mandado la entidad y lo que
 * viene en el calendario del banco), con las cifras de las herramientas. La aplicación decide si hay algo que contar.
 */
/** Un movimiento del extracto en una línea clara: qué, de qué producto y cuánto. */
const DICHO: Record<string, string> = {
  Ingreso: 'Ingreso', Retirada: 'Retirada', Compra: 'Compra de', Venta: 'Venta de', 'Traspaso salida': 'Traspaso desde', 'Traspaso entrada': 'Traspaso hacia',
  Dividendo: 'Dividendo de', Cupón: 'Cupón de', Interés: 'Intereses', Comisión: 'Comisión', Desdoblamiento: 'Desdoblamiento de', 'Posición inicial': 'Posición inicial en',
};
function lineaMovimiento(m: Obj): string {
  const que = DICHO[m.tipo] ?? m.tipo;
  const producto = m.isin && m.producto ? ` ${m.producto}` : '';
  return `- ${fecha(m.fecha).slice(0, 5)}: ${que}${producto}, ${eur(String(m.importe).replace(/^-/, ''))}.`;
}

export async function responderApertura(conv: Conversacion, n: Novedades, op: OpcionesPlantilla): Promise<Respuesta> {
  const ctx: Contexto = { datos: op.datos, cliente: op.cliente, ...(op.controles ? { controles: op.controles } : {}), ...(op.hoy ? { hoy: op.hoy } : {}) };
  const ficha = await op.datos.cliente(op.cliente);
  const llamadas: [string, Record<string, unknown>][] = [];
  if (n.extractos.length || n.citas) llamadas.push(['resumen_cartera', {}]);
  if (n.citas) llamadas.push(['eventos', { dias: n.dias }]);
  // Lo nuevo de cada extracto: sus movimientos, leídos con la misma herramienta que cualquier otra pregunta.
  const nuevos = n.extractos.flatMap((e) => (e.nuevos ? e.nuevos.carteras.map((cartera) => ({ cartera, desde: e.nuevos!.desde, filas: new Set(e.nuevos!.filas) })) : []));
  for (const x of nuevos) llamadas.push(['movimientos', { cartera: x.cartera, desde: x.desde }]);
  // Lo apuntado que pide atención (decisión 60): sus objetivos y lo que su gestora le prometió.
  if (n.memoria) llamadas.push(['objetivos', {}]);
  // Si su cartera se aleja del perfil y puede verlo, Faro le ofrece cómo volver: un «sí» lo calcula.
  const ofreceVolver = (rs: Resultados) => !!ok(rs, 'eventos')?.desvios?.length && !!ficha && plantillaValida('volver', ficha);
  const memoria = (rs: Resultados) => pideAtencion(ok(rs, 'objetivos'), n.ultimaVisita);
  const ofreceCita = (rs: Resultados) => !ofreceVolver(rs) && memoria(rs).objetivos.length > 0 && !!ficha && plantillaValida('cita', ficha);
  return turnoFijo(conv, {
    pregunta: APERTURA, apertura: true, llamadas, ejecutar: (nombre, e) => ejecutarHerramienta(nombre, e, ctx),
    redactar(rs) {
      const partes: string[] = [];
      const r = ok(rs, 'resumen_cartera');
      if (n.extractos.length) {
        const confirma = n.extractos.some((e) => e.confirmaPropuesta);
        partes.push(`**Tu banco ha mandado un extracto nuevo**${confirma ? ' y ya trae lo que le propusiste a tu gestor' : ''}.${r ? ` Con él, tu cartera vale ${eur(r.carteras[0].valor)} a ${fecha(r.carteras[0].fechaDatos)}.` : ''}`);
        const lineas = nuevos.flatMap((x) => (ok(rs, `movimientos:${x.cartera}`)?.movimientos ?? []).filter((m: Obj) => x.filas.has(m.fila)));
        if (lineas.length) {
          const MAX = 6;
          partes.push(`**Lo nuevo del extracto:**\n${lineas.slice(0, MAX).map(lineaMovimiento).join('\n')}${lineas.length > MAX ? `\n- Y ${lineas.length - MAX} movimientos más.` : ''}`);
        }
      }
      const e = ok(rs, 'eventos');
      for (const d of e?.desvios ?? []) {
        partes.push(`**Tu cartera se aleja de tu perfil.** La renta variable pesa un ${pct(d.rentaVariable)}${(e?.desvios?.length ?? 0) > 1 ? ` en la ${d.nombre}` : ''}, y la cartera modelo de tu perfil lleva un ${pct(d.modelo)}.`);
      }
      const m = memoria(rs);
      if (m.objetivos.length) partes.push(`**Tus objetivos:**\n${m.objetivos.map((o) => `- ${lineaObjetivo(o, false)}`).join('\n')}`);
      if (m.vigias.length) partes.push(`**Tus avisos:**\n${m.vigias.map((v) => `- ${lineaVigia(v)}`).join('\n')}`);
      if (m.compromisos.length) partes.push(`**Lo que te prometió tu gestora:**\n${m.compromisos.map((c) => lineaCompromiso(c)).join('\n')}`);
      const conCitas = !!e?.proximos.length;
      // Si al final no hay nada que contar (por ejemplo, el calendario no está disponible para este cliente), no se finge.
      if (!partes.length && !conCitas) return 'Hola. No hay novedades desde tu última visita. ¿En qué te ayudo?';
      const texto = [`Hola. Te cuento lo importante ${n.ultimaVisita ? `desde tu última visita, el ${fecha(n.ultimaVisita.slice(0, 10)).slice(0, 5)}` : 'antes de empezar'}.`, ...partes];
      if (conCitas) {
        // Si ya ha dicho cuánto pesa la renta variable, no lo repite en cada cita.
        const dichos = new Set<string>(e?.desvios?.length ? ['renta_variable'] : []);
        texto.push(`**Lo que viene**, según el calendario del banco:\n${e!.proximos.slice(0, 3).map((x: Obj) => cita(x, pesosDe(r), dichos)).join('\n')}`);
        // Su cartera en cien puntos: en el chat, al tocar una cita se encienden los que puede mover.
        const cien = bloqueDe('puntos', rs);
        if (cien && e!.proximos.slice(0, 3).some((x: Obj) => (x.clases ?? []).some((cl: string) => Number(pesosDe(r)?.[cl] ?? 0) > 0))) texto.push(cien);
        texto.push('Son previsiones del banco, no certezas.');
      }
      if (ofreceVolver(rs)) texto.push('¿Quieres ver cómo volvería tu cartera a tu perfil?');
      else if (ofreceCita(rs)) texto.push('¿Quieres pedir cita con tu gestora para verlo juntos?');
      return texto.join('\n\n');
    },
    oferta: (rs) => (ofreceVolver(rs) ? 'volver' : ofreceCita(rs) ? 'cita' : null),
  }, op);
}

// ——— La gestora ———

interface PlantillaGestora {
  id: string;
  pregunta: string;
  llamadas(clientes: string[]): [string, Record<string, unknown>][];
  redactar(rs: Resultados): string;
}

/**
 * «¿Quién necesita mi atención?» (decisión 82): quién la espera hoy y qué se mueve en el mercado, por si tiene que avisar.
 * Que un cliente esté lejos del modelo de su perfil no es un pendiente: ya lo habló con él y está en su ficha.
 */
const URGENTE = new Set(['mensaje', 'cita_pedida', 'compromiso_vencido']);
const ATENCION: PlantillaGestora = {
  id: 'atencion',
  pregunta: '¿Quién necesita mi atención?',
  llamadas: () => [['mi_semana', {}], ['vigia_senales', {}]],
  redactar(rs) {
    const d = ok(rs, 'mi_semana');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'mi_semana')}`;
    const hoy = (d.clientes as Obj[]).map((c) => ({ cliente: c.cliente as string, motivos: (c.motivos as Obj[]).filter((m) => URGENTE.has(m.tipo)) })).filter((c) => c.motivos.length);
    const luego = (d.clientes as Obj[]).filter((c) => !hoy.some((h) => h.cliente === c.cliente)).map((c) => c.cliente as string);
    const partes = [hoy.length
      ? `${hoy.length === 1 ? 'Te espera un cliente' : `Te esperan ${hoy.length} clientes`}:\n${hoy.map((c) => `- **${c.cliente}**: ${c.motivos.map((m) => m.texto).join(' ')}`).join('\n')}`
      : 'Ahora mismo nadie te espera: no tienes mensajes sin contestar, citas por confirmar ni nada prometido fuera de fecha.'];
    if (luego.length) partes.push(`Más adelante esta semana, con cita o con algo prometido: ${lista(luego)}. Lo tienes en «¿Qué tengo esta semana?».`);
    // El mercado: las señales del comité que están cruzadas o cerca, y a quién tocan. Sin cifras aquí: el detalle, en su respuesta.
    const vivas = ((ok(rs, 'vigia_senales')?.senales ?? []) as Obj[]).filter((s) => s.estado === 'cruzada' || s.estado === 'cerca');
    if (vivas.length) {
      partes.push(`En el mercado, ${vivas.length === 1 ? 'una señal del comité pide que la mires' : `${vivas.length} señales del comité piden que las mires`}:\n${vivas.map((s) => {
        const cs = ((s.clientes ?? []) as Obj[]).map((c) => c.cliente as string);
        return `- **${s.riesgo}** (${s.estado === 'cruzada' ? 'ha cruzado su umbral' : 'cerca de su umbral'}). ${cs.length ? `Toca a ${lista(cs)}.` : 'No toca directamente a ninguno de tus clientes.'}`;
      }).join('\n')}\nSi quieres avisarles, escríbeles tú desde «Escribe a tus clientes»: yo se lo llevo. Los niveles, con «¿Cómo están las señales del comité?».`);
    } else if (ok(rs, 'vigia_senales')) partes.push('En el mercado, ninguna señal del comité está cruzada ni cerca de su umbral.');
    partes.push('Solo cuento a quien te espera y lo que se mueve. Cómo está cada cartera frente a su perfil lo tienes en la ficha de cada cliente y en la hoja de su reunión.');
    return partes.join('\n\n');
  },
};

const MENSAJES: PlantillaGestora = {
  id: 'mensajes',
  pregunta: '¿Qué me han pedido mis clientes?',
  llamadas: () => [['mensajes_clientes', {}]],
  redactar(rs) {
    const d = ok(rs, 'mensajes_clientes');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'mensajes_clientes')}`;
    if (!d.hilos.length) return 'No tienes mensajes pendientes de tus clientes.';
    return [`Tienes ${d.hilos.length === 1 ? 'un mensaje pendiente' : `${d.hilos.length} mensajes pendientes`}:`, d.hilos.map((h: Obj) => {
      const op = h.propuesta?.operaciones?.[0];
      const que = op ? `propone ${op.tipo === 'traspaso' ? 'traspasar' : op.tipo === 'venta' ? 'vender' : 'comprar'} ${eur(op.importe)} de ${op.origen ?? op.producto}${op.destino ? ` a ${op.destino}` : ''}` : `quiere hablar contigo: «${h.motivo}»`;
      const idon = h.propuesta?.idoneidad ? (h.propuesta.idoneidad.idonea ? ' Encaja con su perfil.' : ' No encaja con su perfil.') : '';
      return `- ${h.cliente} ${que} (${h.estado}).${idon}${h.borradorPreparado ? ' Tienes un borrador preparado.' : ''}`;
    }).join('\n'), 'Si quieres, te preparo la respuesta: la dejo en su hilo para que la revises y la envíes tú.'].join('\n\n');
  },
};

const EEUU: PlantillaGestora = {
  id: 'eeuu',
  pregunta: '¿Quién tiene EE. UU. y qué dice el comité?',
  llamadas: (clientes) => [['quien_tiene', { busca: 'EE. UU.' }], ['vision_comite', { cliente: clientes[0] }]],
  redactar(rs) {
    const q = ok(rs, 'quien_tiene');
    const v = ok(rs, 'vision_comite');
    const partes: string[] = [];
    if (!q) partes.push(`No he podido buscarlo: ${fallo(rs, 'quien_tiene')}`);
    else partes.push(!q.posiciones.length ? 'Ningún cliente tiene productos de EE. UU. que yo pueda reconocer por el nombre.' : `Lo tienen, por el nombre del producto (supuesto):\n${q.posiciones.map((p: Obj) => `- ${p.cliente}: ${p.producto}, ${eur(p.valor)} (${pct(p.peso)} de su cartera).`).join('\n')}`);
    const eeuu = v?.vistas.find((x: Obj) => /EE\. ?UU|Estados Unidos/i.test(`${x.activo} ${x.motivo}`));
    if (eeuu) partes.push(`El comité del ${fecha(v!.comite)} ${eeuu.antes && eeuu.antes !== eeuu.vision ? `pasa «${eeuu.activo}» de ${eeuu.antes} a ${eeuu.vision}` : `deja «${eeuu.activo}» en ${eeuu.vision}`} (p. ${eeuu.pagina}). Su motivo: ${minus(eeuu.motivo)}.`);
    else if (v) partes.push(`El comité del ${fecha(v.comite)} resume (p. ${v.resumen.pagina}): «${v.resumen.texto}»`);
    return partes.join('\n\n');
  },
};

const COMPENSAR: PlantillaGestora = {
  id: 'compensar',
  pregunta: '¿Quién puede compensar ganancias antes de fin de año?',
  llamadas: () => [['oportunidades_fiscales', {}]],
  redactar(rs) {
    const d = ok(rs, 'oportunidades_fiscales');
    if (!d) return `Ahora no puedo calcularlo: ${fallo(rs, 'oportunidades_fiscales')}`;
    if (!d.carteras.length) return `En ${d.anio} ninguno de tus clientes tiene ganancias realizadas que compensar ni margen que aprovechar.`;
    return [`En ${d.anio}:`, d.carteras.map((k: Obj) => k.compensable
      ? `- ${k.cliente} ha realizado ${eur(k.saldoRealizado)} y tiene pérdidas latentes en ${k.conPerdidas.map((p: Obj) => `${p.producto} (${eur(p.latente)})`).join(', ')}: podría compensar ${eur(k.compensable)}.`
      : `- ${k.cliente} tiene un saldo de ${eur(k.saldoRealizado)} y podría realizar ${eur(k.aprovechable)} de ganancias sin pagar más impuestos.`).join('\n'),
    'Para realizar una pérdida en un fondo hace falta un reembolso, no un traspaso, y cuidado con la regla de recompra (dos meses en valores cotizados y un año en los demás, art. 33.5). Es una estimación con lo que hay en Hedge: no conoce sus otras rentas.'].join('\n\n');
  },
};

/** «El Brent sube un 3 %. ¿A quién llamo?»: los clientes con exposición directa, de más a menos, y qué hacer con cada uno. */
const BRENT: PlantillaGestora = {
  id: 'brent',
  pregunta: 'El Brent sube un 3 %. ¿A quién llamo?',
  llamadas: () => [['a_quien_llamar', { tema: 'el Brent' }]],
  redactar(rs) {
    const d = ok(rs, 'a_quien_llamar');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'a_quien_llamar')}`;
    return d.temas.map((t: Obj) => {
      const partes = [t.porque];
      if (!t.clientes.length) partes.push(`Ninguno de tus clientes tiene productos ligados directamente a ${minus(t.nombre)}.`);
      else {
        partes.push(`Por orden, a quién llamar:\n${t.clientes.map((c: Obj) => {
          const que = c.carteras.flatMap((k: Obj) => k.posiciones.map((p: Obj) => `${p.producto}, ${eur(p.valor)} (${pct(p.peso)} de su ${k.nombre})`)).join('; ');
          return `- ${c.cliente}: ${que}. ${c.queHacer.join(' ')}`;
        }).join('\n')}`);
      }
      if (t.sinExposicionDirecta.length) partes.push(`Sin exposición directa: ${t.sinExposicionDirecta.join(', ')}. ${t.indirecta}`);
      const b = opinionBanco(t.banco, true);
      if (b) partes.push(b);
      return partes.join('\n\n');
    }).join('\n\n');
  },
};

/** «¿A quién le encaja la idea del comité…?»: la primera idea que entra en el último comité. */
const IDEA: PlantillaGestora = {
  id: 'idea',
  pregunta: '¿A quién le encajan los bonos ligados a la inflación?',
  llamadas: () => [['clientes_para_producto', { producto: 'Bonos de EE. UU. ligados a la inflación' }]],
  redactar(rs) {
    const d = ok(rs, 'clientes_para_producto');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'clientes_para_producto')}`;
    const p = d.producto;
    const partes = [`«${p.nombre}»${p.idea ? ` es una idea ${p.idea.entra ? 'que entra' : 'que sale'} en el último comité (p. ${p.idea.pagina})` : ''}${p.perfilMinimo ? `, para perfiles desde ${p.perfilMinimo}` : ''}${p.comite ? `; el comité está en «${p.comite.vision}» (p. ${p.comite.pagina})` : ''}.`];
    const grupo = (e: string) => d.clientes.filter((c: Obj) => c.encaja === e);
    const linea = (c: Obj) => `- ${c.cliente}, ${c.nombre} (${SERVICIO[c.servicio as Servicio].toLowerCase()}): ${c.motivos.join(' ')}${c.hueco && Number(c.hueco.importe) > 0 ? ` Hasta el modelo le faltan ${eur(c.hueco.importe)}.` : ''}${c.nota ? ` ${c.nota}` : ''}`;
    if (grupo('si').length) partes.push(`Le encaja a:\n${grupo('si').map(linea).join('\n')}`);
    if (grupo('cambiando_otro').length) partes.push(`Solo cambiando otro producto de la misma clase:\n${grupo('cambiando_otro').map(linea).join('\n')}`);
    if (grupo('no').length) partes.push(`No le encaja a:\n${grupo('no').map(linea).join('\n')}`);
    if (grupo('sin_datos').length) partes.push(`Sin datos para decirlo: ${grupo('sin_datos').map((c: Obj) => `${c.cliente} (${c.nombre})`).join(', ')}.`);
    if (d.soloInformar.length) partes.push(`En las no asesoradas (${[...new Set(d.soloInformar.map((c: Obj) => c.cliente))].join(', ')}) no se recomienda: solo se informa si preguntan.`);
    partes.push('Es por dónde empezar, no una propuesta: la operación concreta se simula con su idoneidad.');
    return partes.join('\n\n');
  },
};

const ESTADO_SENAL: Record<string, string> = { cruzada: 'Cruzada', cerca: 'Cerca', lejos: 'Lejos' };

/** «¿Cómo están las señales del comité?»: cada señal frente al último nivel de mercado y a quién toca la que está cerca. */
const VIGIA: PlantillaGestora = {
  id: 'vigia',
  pregunta: '¿Cómo están las señales del comité?',
  llamadas: () => [['vigia_senales', {}]],
  redactar(rs) {
    const d = ok(rs, 'vigia_senales');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'vigia_senales')}`;
    const ss = d.senales as Obj[];
    const conNivel = ss.filter((s) => s.nivel);
    const vivas = ss.filter((s) => s.estado === 'cruzada' || s.estado === 'cerca');
    const partes = [`El comité del ${fecha(d.fecha)} fijó una señal de alerta para cada riesgo, con su respuesta decidida de antemano. ${vivas.length ? `${vivas.length === 1 ? 'Hay una que mirar' : `Hay ${vivas.length} que mirar`}:` : 'Ninguna está cruzada ni cerca de su umbral.'}`];
    for (const s of vivas) {
      const hoy = s.variable ? ` ${s.hipotesis ? 'Si llega a' : 'Hoy está en'} ${nivel(s.nivel)}${s.aproximado ? ' aprox.' : ''}${s.falta ? `: le falta un ${pct(s.faltaPct)}` : ''}${s.estado === 'cruzada' && s.durante ? `, y tendría que durar ${s.durante}` : ''}.` : '';
      const l = [`**${s.riesgo}** (${s.estado === 'cruzada' ? 'cruzada' : 'cerca'}). La señal: ${minus(s.senal)}.${hoy} Respuesta prevista (p. ${s.pagina}): ${minus(s.respuesta)}.`];
      if (s.tambien) l.push(s.tambien.texto);
      const cs = (s.clientes ?? []) as Obj[];
      l.push(cs.length ? `Toca a:\n${cs.map((c) => `- ${c.cliente}: ${c.carteras.map((k: Obj) => k.posiciones ? `${k.posiciones.map((p: Obj) => p.producto).join(', ')}, ${eur(k.total)} (${pct(k.peso)} de su ${k.nombre})` : `${eur(k.valor)} en ${MONEDA[k.producto] ?? k.producto} (${pct(k.peso)} de ${k.nombre})`).join('; ')}. ${c.queHacer.join(' ')}`).join('\n')}` : 'Ninguno de tus clientes tiene productos ligados directamente a esta señal.');
      partes.push(l.join('\n\n'));
    }
    const resto = conNivel.filter((s) => !vivas.includes(s));
    if (resto.length) partes.push(`Las demás con número:\n${tabla(['Señal', 'Hoy', 'Umbral', 'Le falta'], resto.map((s) => [s.riesgo, `${nivel(s.nivel)}${s.aproximado ? ' (aprox.)' : ''}`, nivel(s.umbral), s.faltaPct ? pct(s.faltaPct) : '—']), [1, 2, 3])}`);
    const sinNum = ss.filter((s) => s.estado === 'sin_umbral');
    if (sinNum.length) partes.push(`Sin un número que vigilar, se siguen por las noticias: ${sinNum.map((s) => minus(s.riesgo)).join(', ')}.`);
    partes.push(`${d.principio.texto.replace(/\.$/, '')} (p. ${d.principio.pagina}). Los niveles son los del último informe de mercado del banco, no en tiempo real.`);
    return partes.join('\n\n');
  },
};

const PENDIENTE: PlantillaGestora = {
  id: 'pendiente',
  pregunta: '¿Qué tengo pendiente con mis clientes?',
  llamadas: () => [['mis_compromisos', {}]],
  redactar(rs) {
    const d = ok(rs, 'mis_compromisos');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'mis_compromisos')}`;
    const abiertos = (d.compromisos as Obj[]).filter((c) => c.estado !== 'hecho');
    const hechos = (d.compromisos as Obj[]).filter((c) => c.estado === 'hecho');
    if (!abiertos.length) return `No tienes nada pendiente apuntado${hechos.length ? ' (todo lo que prometiste está hecho)' : ''}.`;
    const partes: string[] = [];
    partes.push(`Lo que has prometido:\n${abiertos.map((c) => lineaCompromiso(c, 'gestora').replace(/^- /, `- ${c.cliente}: `)).join('\n')}`);
    partes.push('Los compromisos los marcas tú como hechos en la ficha de cada cliente; los que van con una propuesta los da por hechos el extracto del banco.');
    return partes.join('\n\n');
  },
};

/** Su semana (decisión 63): quién la necesita y por qué, en el orden del código. La nota de la noche la escribe el lote; esto, el código. */
const SEMANA: PlantillaGestora = {
  id: 'semana',
  pregunta: '¿Qué tengo esta semana?',
  llamadas: () => [['mi_semana', {}]],
  redactar(rs) {
    const d = ok(rs, 'mi_semana');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'mi_semana')}`;
    const del = `del ${fecha(d.semana.desde).slice(0, 5)} al ${fecha(d.semana.hasta)}`;
    const sinNada = d.tranquilos.length;
    if (!d.clientes.length) return `Semana tranquila (${del}): nadie te espera. No tienes mensajes sin contestar, citas ni nada prometido que venza.`;
    const partes = [`Tu semana, ${del}. ${d.clientes.length === 1 ? 'Te espera un cliente' : `Te esperan ${d.clientes.length} clientes`}, por orden:`];
    partes.push((d.clientes as Obj[]).map((c, i) => `${i + 1}. **${c.cliente}**: ${(c.motivos as Obj[]).slice(0, 3).map((m) => m.texto).join(' ')}${c.motivos.length > 3 ? ` Y ${c.motivos.length - 3 === 1 ? 'una cosa más' : `${c.motivos.length - 3} cosas más`}.` : ''}`).join('\n'));
    if (sinNada) partes.push(sinNada <= 6 ? `Sin nada pendiente contigo: ${(d.tranquilos as string[]).join(', ')}.` : 'Los demás no tienen nada pendiente contigo.');
    partes.push('Solo cuento lo que te han pedido y lo que les prometiste. Lo demás está en la ficha de cada cliente. Si quieres, te preparo la reunión con cualquiera.');
    return partes.join('\n\n');
  },
};

const PLANTILLAS_GESTORA = [ATENCION, MENSAJES, BRENT, IDEA, EEUU, COMPENSAR, VIGIA, PENDIENTE, SEMANA];

/** «Prepárame la reunión con …»: una hoja por cliente. El cliente va en el id («reunion:lucia-m»). */
function reunion(alias: string): PlantillaGestora {
  return {
    id: `reunion:${alias}`,
    pregunta: `Prepárame la reunión con ${alias}`,
    llamadas: () => [['preparar_reunion', { cliente: alias }]],
    redactar(rs) {
      const d = ok(rs, 'preparar_reunion');
      if (!d) return `Ahora no puedo prepararla: ${fallo(rs, 'preparar_reunion')}`;
      const partes = [`Reunión con ${d.cliente}, perfil ${perfilTexto(d.perfil).toLowerCase()}.`];
      partes.push(d.carteras.map((k: Obj) => {
        const l = [`- ${k.nombre} (${SERVICIO[k.servicio as Servicio].toLowerCase()}${k.servicioSupuesto ? ', supuesto' : ''}): ${k.valor ? eur(k.valor) : 'sin valor'}${k.fechaDatos ? ` a ${fecha(k.fechaDatos)}` : ''}`];
        if (k.resultado) l.push(`resultado ${eur(k.resultado, true)} sobre ${eur(k.aportadoNeto)} aportados`);
        if (k.rentabilidad) l.push(`TIR ${pct(k.rentabilidad.tirAnual)} anual`);
        if (k.rentaVariable) l.push(`renta variable ${pct(k.rentaVariable.cartera)} frente al ${pct(k.rentaVariable.modelo)} del modelo`);
        if (k.fiscalidad) l.push(`cuota estimada de ${k.fiscalidad.anio}: ${eur(k.fiscalidad.cuota)}`);
        return `${l.join(', ')}.${k.nota ? ` ${k.nota}` : ''}`;
      }).join('\n'));
      if (d.temas.length) partes.push(`Temas para hablar:\n${d.temas.map((t: string) => `- ${t}`).join('\n')}`);
      if (d.proximos.length) partes.push(`En el calendario del banco: ${d.proximos.map((x: Obj) => `${fecha(x.fecha)}${x.aproximada ? ' (aprox.)' : ''}, ${x.evento}`).join('; ')}.`);
      if (d.comite?.proximo) partes.push(`Próximo comité: ${fecha(d.comite.proximo.fecha)}.`);
      return partes.join('\n\n');
    },
  };
}

/**
 * Los botones del Faro de la gestora. «Prepárame la respuesta…» va al modelo, porque hay que escribirla: sale si algún cliente
 * espera respuesta (`pendiente` es su nombre de pila).
 */
export function sugerenciasGestora(pendiente?: string, reunionCon?: { alias: string; nombre: string }): Sugerencia[] {
  return [
    ...PLANTILLAS_GESTORA.map((p) => ({ texto: p.pregunta, plantilla: p.id })),
    ...(reunionCon ? [{ texto: `Prepárame la reunión con ${reunionCon.nombre}`, plantilla: `reunion:${reunionCon.alias}` }] : []),
    ...(pendiente ? [{ texto: `Prepárame la respuesta a ${pendiente}` }] : []),
  ];
}

/** La pregunta que contesta una respuesta fija (para enseñar lo aprendido a quien lo revisa). */
export function preguntaFija(para: 'cliente' | 'gestora', id: string): string | null {
  return (para === 'cliente' ? plantillaDeCliente(id)?.pregunta : plantillaGestora(id)?.pregunta) ?? null;
}

/** El menú del enrutador de la gestora: sus respuestas fijas (la reunión, que lleva un cliente, no). */
export const menuGestora = (): OpcionMenu[] => PLANTILLAS_GESTORA.map((p) => ({ id: p.id, pregunta: p.pregunta }));

export const plantillaGestora = (id: string): PlantillaGestora | null => {
  const r = /^reunion:([a-z0-9-]{1,40})$/.exec(id);
  if (r) return reunion(r[1]!);
  const fo = /^fondo:([a-f0-9]{12})$/.exec(id);
  if (fo) return { id, pregunta: 'Analiza el fondo que he subido', llamadas: () => [['analizar_fondo', { documento: fo[1]! }]], redactar: (rs) => ((f) => (f ? textoFondo(f, true) : `No he podido analizarlo: ${fallo(rs, 'analizar_fondo')}`))(ok(rs, 'analizar_fondo')) };
  const es = /^estilo:([A-Za-z0-9 ]{2,60})$/.exec(id);
  if (es) return { id, pregunta: '¿Qué tipo de fondo es?', llamadas: () => [['estilo_fondo', { fondo: es[1]! }]], redactar: (rs) => ((e) => (e ? textoEstilo(e) : `${fallo(rs, 'estilo_fondo')}`))(ok(rs, 'estilo_fondo')) };
  return PLANTILLAS_GESTORA.find((p) => p.id === id) ?? null;
};

export interface OpcionesPlantillaGestora extends OpcionesFijas {
  /** Lo que escribió la gestora, si no pulsó el botón: queda en la historia con sus palabras. */
  pregunta?: string;
  hoy: string;
  datos: Datos;
  gestor: string;
  clientes: string[];
}

/** Responde un botón de la gestora sin modelo, por su misma puerta (solo sus clientes). */
export async function responderPlantillaGestor(conv: Conversacion, id: string, op: OpcionesPlantillaGestora): Promise<Respuesta> {
  const p = plantillaGestora(id);
  if (!p) throw new Error(`No hay respuesta fija «${id}»`);
  const ctx: ContextoGestor = { datos: op.datos, gestor: op.gestor, clientes: op.clientes, hoy: op.hoy };
  return turnoFijo(conv, { pregunta: op.pregunta ?? p.pregunta, apertura: false, llamadas: p.llamadas(op.clientes), ejecutar: (n, e) => ejecutarHerramientaGestor(n, e, ctx), redactar: (rs) => p.redactar(rs), plantilla: id }, op);
}

/**
 * Rehace una respuesta fija para comprobar su recibo (recibo.ts): la misma plantilla, el mismo cliente o la misma gestora y el
 * mismo día, en una conversación nueva. Devuelve su texto, o null si ya no se puede (la plantilla ya no existe o no le vale).
 */
export const rehacerFija = (datos: Datos, escritas?: PlantillasEscritas) => async (plantilla: string, quien: Quien, hoy: string | null): Promise<string | null> => {
  const conv = nuevaConversacion();
  try {
    if (plantilla.startsWith('escrita:')) {
      const e = escritas?.porId(plantilla);
      if (!e?.formato) return null;
      const op = 'cliente' in quien
        ? { datos, cliente: quien.cliente, ...(quien.controles ? { controles: quien.controles } : {}), ...(hoy ? { hoy } : {}) }
        : { datos, gestor: quien.gestor, clientes: quien.clientes, hoy: hoy ?? new Date().toISOString().slice(0, 10) };
      const r = await responderEscrita(conv, e, op);
      return r && 'texto' in r ? r.texto : null;
    }
    const r = 'cliente' in quien
      ? await responderPlantilla(conv, plantilla, { datos, cliente: quien.cliente, ...(quien.controles ? { controles: quien.controles } : {}), ...(hoy ? { hoy } : {}) })
      : await responderPlantillaGestor(conv, plantilla, { datos, gestor: quien.gestor, clientes: quien.clientes, hoy: hoy ?? new Date().toISOString().slice(0, 10) });
    return r.texto;
  } catch {
    return null;
  }
};

/**
 * Una respuesta que Hedge escribió solo y la gestora aprobó (`escritas.ts`), sin modelo: sus consultas por la puerta de quien
 * pregunta, sus cifras y el auditor con las afirmaciones. Si para este cliente no vale (le falta una cifra, tiene varias
 * carteras, lo que dice sería falso), devuelve por qué y la pregunta sigue hacia el modelo.
 */
export async function responderEscrita(
  conv: Conversacion, e: PlantillaEscrita,
  op: (OpcionesPlantilla | OpcionesPlantillaGestora) & { pregunta?: string },
): Promise<Respuesta | { noVale: string }> {
  if (!e.formato) return { noVale: 'no tiene formato' };
  let ejecutar: (n: string, x: unknown) => Promise<ResultadoHerramienta>;
  let carteras: CarteraInfo[] = [];
  if ('gestor' in op) {
    if (e.para !== 'gestora') return { noVale: 'es de los clientes' };
    const ctx: ContextoGestor = { datos: op.datos, gestor: op.gestor, clientes: op.clientes, hoy: op.hoy };
    ejecutar = (n, x) => ejecutarHerramientaGestor(n, x, ctx);
  } else {
    if (e.para !== 'cliente') return { noVale: 'es de la gestora' };
    if (op.controles?.pausado) return { noVale: 'Hedge está en pausa' };
    const ficha = await op.datos.cliente(op.cliente);
    if (!ficha) return { noVale: 'cliente desconocido' };
    carteras = ficha.carteras;
    const ctx: Contexto = { datos: op.datos, cliente: op.cliente, ...(op.controles ? { controles: op.controles } : {}), ...(op.hoy ? { hoy: op.hoy } : {}) };
    ejecutar = (n, x) => ejecutarHerramienta(n, x, ctx);
  }
  const r = await rellenarEscrita(e.formato, ejecutar, carteras, e.para === 'gestora' ? 'gestor' : 'cliente');
  if (!r.ok) return { noVale: r.motivo };
  return turnoFijo(conv, { pregunta: op.pregunta ?? e.ejemplo, apertura: false, llamadas: r.llamadas, ejecutar, redactar: () => r.texto, plantilla: e.id }, { ...op, via: 'escrita' });
}

/** Lo que daría una respuesta escrita con cada cliente: para que la gestora la vea probada antes de aprobarla. */
export async function probarEscrita(
  e: PlantillaEscrita, op: { datos: Datos; hoy: string; clientes: string[]; gestor: string },
): Promise<{ quien: string; vale: boolean; texto?: string; motivo?: string }[]> {
  const quienes = e.para === 'gestora' ? [op.gestor] : op.clientes;
  return Promise.all(quienes.map(async (quien) => {
    const o = e.para === 'gestora'
      ? { datos: op.datos, gestor: op.gestor, clientes: op.clientes, hoy: op.hoy }
      : { datos: op.datos, cliente: quien, hoy: op.hoy };
    const r = await responderEscrita(nuevaConversacion(), e, o).catch((x: Error) => ({ noVale: x.message }));
    return 'noVale' in r ? { quien, vale: false, motivo: r.noVale } : { quien, vale: true, texto: r.texto };
  }));
}
