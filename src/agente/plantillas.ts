import { CLASE, eur, fecha, pct, perfil as perfilTexto, SERVICIO } from '../formato';
import {
  type Cifra, type Contexto, type ContextoGestor, type Datos, ejecutarHerramienta, ejecutarHerramientaGestor, type FichaCliente,
  type Canal, type Clase, CLASES, porSuCuenta, type ResultadoHerramienta, type Servicio,
} from '../herramientas';
import { VERSION_MOTOR } from '../motor';
import { auditar } from './auditor';
import { bloqueGrafico } from './grafico';
import type { Conversacion, Evento, Respuesta } from './bucle';
import { APERTURA, type Novedades } from './prompt';

/**
 * El carril sin modelo. Las preguntas de los botones y el saludo de entrada tienen siempre la misma forma: Faro las responde
 * con plantillas fijas a partir de las herramientas, sin llamar a Claude. Es inmediato, no cuesta nada y, con los mismos datos,
 * dice siempre lo mismo. Pasan por el mismo guardián (servicio y controles del gestor) y por el mismo auditor de cifras.
 * Lo que el cliente escribe con sus palabras va al modelo, que puede encadenar herramientas y razonar.
 */
export const VERSION_PLANTILLAS = '2026-12-12.f1';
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
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** "2026-10-30" → "oct 2026" (el auditor lo lee como fecha, no como cifra). */
const mesAnio = (iso: string) => `${MES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** El id si la herramienta lo devolvió en este turno; si no, null (el gráfico deja ese hueco). */
const idCifra = (rs: Resultados, nombre: string, id: string): string | null => {
  const r = rs.get(nombre);
  return r?.ok && r.cifras.some((c) => c.id === id) ? id : null;
};

/** «Cómo ha ido»: valor frente a lo aportado a fin de cada mes, de la herramienta `evolucion`. */
function graficoEvolucion(rs: Resultados): string | null {
  const e = ok(rs, 'evolucion');
  if (!e || e.puntos.length < 2) return null;
  return bloqueGrafico({
    tipo: 'linea', titulo: 'Cómo ha ido tu cartera', unidad: 'EUR',
    etiquetas: e.puntos.map((p: Obj) => mesAnio(p.fecha)),
    series: [
      { nombre: 'Valor', cifras: e.puntos.map((p: Obj) => idCifra(rs, 'evolucion', `evolucion.${p.fecha}.valor`)) },
      { nombre: 'Aportado', cifras: e.puntos.map((p: Obj) => idCifra(rs, 'evolucion', `evolucion.${p.fecha}.aportado`)) },
    ],
    nota: 'A fin de cada mes. El extracto solo trae el precio de cada operación: entre una y otra, el valor no se mueve.',
  });
}

const punto = (t: string) => (/[.!?]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);

/**
 * Una cita del calendario del banco, entera: cuándo, qué es, qué espera el banco y qué puede mover. Si toca a una clase en la
 * que el cliente tiene dinero, cuánto pesa en su cartera (`pesos`: el reparto de `resumen_cartera` de su única cartera).
 */
function cita(x: Obj, pesos?: Record<string, string>, dichos = new Set<string>()): string {
  const toca = ((x.clases ?? []) as (keyof typeof CLASE)[]).filter((cl) => pesos?.[cl] && Number(pesos[cl]) > 0);
  // El peso de cada clase, solo la primera vez que sale.
  const tuyo = toca.length ? ` Te toca por tu ${toca.map((cl) => `${CLASE[cl].toLowerCase()}${dichos.has(cl) ? '' : ` (${pct(pesos![cl]!)} de tu cartera)`}`).join(' y tu ')}.` : '';
  for (const cl of toca) dichos.add(cl);
  return `- **${fecha(x.fecha).slice(0, 5)}${x.aproximada ? ' (aprox.)' : ''}** · ${x.evento}. Lo que espera el banco: ${minus(punto(x.esperamos))} Qué puede mover: ${minus(punto(x.impacto))}${tuyo}`;
}
/** El reparto por clase si el cliente tiene una sola cartera con extracto (con varias, no se mezcla). */
const pesosDe = (r: Obj | null): Record<string, string> | undefined => (r?.carteras?.length === 1 ? r.carteras[0].porClase : undefined);
const minus = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
/** "54.0" → "54,0" (puntos porcentuales, sin signo). */
const puntos = (v: string) => pct(v.replace('-', '')).replace(' %', '');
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
  llamadas(ficha: FichaCliente): [string, Record<string, unknown>][];
  redactar(rs: Resultados, ficha: FichaCliente): string;
}

const servicios = (f: FichaCliente) => new Set(f.carteras.map((k) => k.servicio));
const sirve = (p: Plantilla, f: FichaCliente) => p.para(servicios(f)) && (!p.canal || p.canal === (f.canal ?? 'banca_privada'));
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
    const g = graficoEvolucion(rs);
    return [partes.join(' '), ...(g ? [g] : []), '¿Quieres ver cómo va cada producto?'].join('\n\n');
  },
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
      partes.push(`Según el calendario del banco (p. ${e.proximos[0].fuente.pagina}), lo próximo es:`);
      partes.push(((d) => e.proximos.slice(0, 4).map((x: Obj) => cita(x, pesosDe(ok(rs, 'resumen_cartera')), d)))(new Set<string>()).join('\n'));
      partes.push('Son previsiones del comité del banco, no certezas.');
    }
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
    const clases: Clase[] = c.clases.filter((k: Obj) => k.cartera !== '0.0' || k.modelo !== '0').map((k: Obj) => k.clase);
    const mayor = c.clases.find((k: Obj) => k.clase === c.mayorDesvio);
    const partes = [
      `Comparo tu cartera con la cartera modelo del banco para un perfil ${perfilTexto(c.perfil).toLowerCase()} (comité del ${fecha(c.comite)}):`,
      bloqueGrafico({
        tipo: 'barras', titulo: 'Tu reparto frente a la cartera modelo', unidad: '%',
        etiquetas: clases.map((cl) => CLASE[cl]),
        series: [
          { nombre: 'Tú', cifras: clases.map((cl) => idCifra(rs, 'comparar_con_modelo', `modelo.${cl}.cartera`)) },
          { nombre: 'Modelo', cifras: clases.map((cl) => idCifra(rs, 'comparar_con_modelo', `modelo.${cl}.modelo`)) },
        ],
      }),
    ];
    if (mayor) partes.push(`Lo que más se aleja es ${CLASE[mayor.clase as keyof typeof CLASE].toLowerCase()}: ${puntos(mayor.desvio)} puntos ${mayor.desvio.startsWith('-') ? 'por debajo' : 'por encima'} del modelo.`);
    partes.push(servicios(ficha).has('asesorada')
      ? 'Si quieres, preparo una propuesta para acercarla a tu perfil, con lo que costaría en impuestos, y se la paso a tu gestor.'
      : 'En tu cartera discrecional, cómo acercarla al modelo lo decide tu gestor dentro del mandato. Si quieres, le pregunto por qué está así.');
    return partes.join('\n\n');
  },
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
    const partes = [`El comité del banco del ${fecha(d.comite)} resume así su visión (p. ${d.resumen.pagina}): «${d.resumen.texto}»`];
    const lineas: string[] = [];
    for (const k of d.tusProductos ?? []) {
      for (const p of k.productos) if (p.linea && p.vision !== 'neutral') lineas.push(`- ${p.producto} (${pct(p.peso)} de tu cartera): por su nombre, cae en «${p.linea}», que el comité ${p.vision === 'sobreponderar' ? 'sobrepondera' : 'infrapondera'} (p. ${p.pagina}).`);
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
      ? 'No puedo decirte qué vender: eso sería asesoramiento, y Faro no asesora. Lo que sí puedo es darte los datos para que decidas tú.'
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

/** Lo que opina el comité de un tema, en una frase por línea de su matriz, con la página. */
function opinionBanco(b: Obj | null | undefined): string | null {
  if (!b?.lineas?.length) return null;
  const l = b.lineas.map((x: Obj) => `${x.antes ? `pasa «${x.activo}» de ${x.antes} a ${x.vision}` : `deja «${x.activo}» en ${x.vision}`} (p. ${x.pagina}): ${minus(x.motivo)}`);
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
    const clases = CLASES.filter((cl) => idCifra(rs, 'comparar_con_modelo', `modelo.${cl}.modelo`));
    if (clases.length) {
      partes.push(bloqueGrafico({
        tipo: 'barras', titulo: 'Tu reparto: hoy, con el plan y en el modelo', unidad: '%',
        etiquetas: clases.map((cl) => CLASE[cl]),
        series: [
          { nombre: 'Hoy', cifras: clases.map((cl) => idCifra(rs, 'plan_al_modelo', `plan.simulacion.peso.${cl}.antes`)) },
          { nombre: 'Con el plan', cifras: clases.map((cl) => idCifra(rs, 'plan_al_modelo', `plan.simulacion.peso.${cl}.despues`)) },
          { nombre: 'Modelo', cifras: clases.map((cl) => idCifra(rs, 'comparar_con_modelo', `modelo.${cl}.modelo`)) },
        ],
      }));
    }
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
          const conDinero = CLASES.filter((x) => k.importePorClase[x] !== '0.00');
          if (!varias && conDinero.length > 1) {
            partes.push(bloqueGrafico({
              tipo: 'barras', titulo: 'Cómo se reparte tu cartera', unidad: 'EUR',
              etiquetas: conDinero.map((x) => CLASE[x]),
              series: [{ nombre: 'Tu cartera', cifras: conDinero.map((x) => idCifra(rs, 'resumen_cartera', `resumen.${k.id}.importe.${x}`)) }],
            }));
          }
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
      if (!varias && servicios(ficha).has('asesorada')) partes.push('¿Quieres compararlo con lo que lleva la cartera modelo de tu perfil?');
      return partes.join('\n\n');
    },
  };
}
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
      partes.push(`${varias ? `**${k.nombre}**, ` : ''}datos a ${fecha(d.fechaDatos)}${d.fuente ? ', según el informe del banco' : ''}:`);
      partes.push(tablaPosiciones(d.posiciones));
      if (d.fuente) partes.push('El informe no trae lo que costó cada producto, así que no puedo decirte cuánto ganas en cada uno.');
    }
    return partes.join('\n\n');
  },
};

const PLANTILLAS_CLIENTE = [COMO_VOY, CADA_CARTERA, QUE_PUEDO, HACIENDA, QUE_VIENE, PERFIL, COMITE, QUE_VENDER, AFECTA_PETROLEO, VOLVER];
/** Las que no son botón: se llega a ellas escribiendo (ver `intencion.ts`). */
const OCULTAS_CLIENTE = [CADA_PRODUCTO, ...POR_CLASE];
const plantillaDeCliente = (id: string) => [...PLANTILLAS_CLIENTE, ...OCULTAS_CLIENTE].find((x) => x.id === id);

/** Los botones del chat del cliente, según el servicio y el tipo de cliente. Enviar una propuesta va al modelo: hay que confirmar qué quiere decir. */
export function sugerenciasCliente(ficha: FichaCliente): Sugerencia[] {
  const s = servicios(ficha);
  const fijas = PLANTILLAS_CLIENTE.filter((p) => sirve(p, ficha)).map((p) => ({ texto: p.pregunta, plantilla: p.id }));
  const libres: Sugerencia[] = [];
  if (s.has('discrecional') && s.size > 1) libres.push({ texto: '¿Puedo meter dinero en la discrecional?' });
  return [...fijas, ...libres];
}

/** Opciones comunes de un turno fijo. */
interface OpcionesFijas {
  alEvento?: (e: Evento) => void;
}

/** Un turno sin modelo: llama a las herramientas, redacta con la plantilla, audita y lo guarda en la historia como cualquier otro. */
async function turnoFijo(
  conv: Conversacion,
  t: { pregunta: string; apertura: boolean; llamadas: [string, Record<string, unknown>][]; ejecutar(n: string, e: unknown): Promise<ResultadoHerramienta>; redactar(rs: Resultados): string },
  op: OpcionesFijas,
): Promise<Respuesta> {
  const t0 = Date.now();
  const emitir = op.alEvento ?? (() => {});
  conv.mensajes.push({ role: 'user', content: t.pregunta });
  if (!t.apertura) conv.evidencias.usuario.push(t.pregunta);
  const traza: Respuesta['traza'] = {
    modelo: MODELO_PLANTILLA, versionPrompt: VERSION_PLANTILLAS, versionMotor: VERSION_MOTOR, llamadas: [], vueltas: 0, reescrituras: 0, bloqueada: false, parada: null,
    uso: { entrada: 0, salida: 0, cacheLeida: 0, cacheEscrita: 0 }, ms: 0,
  };
  const rs: Resultados = new Map();
  for (const [i, [nombre, entrada]] of t.llamadas.entries()) {
    const id = `fija_${i}`;
    emitir({ tipo: 'herramienta', id, nombre, entrada });
    const t1 = Date.now();
    const r = await t.ejecutar(nombre, entrada);
    traza.llamadas.push({ nombre, entrada, ok: r.ok, ...(r.ok ? {} : { motivo: r.motivo }), ms: Date.now() - t1 });
    if (r.ok) {
      conv.evidencias.cifras.push(...r.cifras);
      conv.evidencias.datos.push({ herramienta: r.herramienta, datos: r.datos });
    }
    emitir({ tipo: 'resultado', id, nombre, ok: r.ok, ...(r.ok ? {} : { mensaje: r.mensaje }), cifras: r.ok ? r.cifras : [] });
    rs.set(nombre, r);
    // La misma herramienta en varias carteras: cada una, también por su nombre y cartera («posiciones:lucia»).
    if (typeof entrada.cartera === 'string') rs.set(`${nombre}:${entrada.cartera}`, r);
  }
  let texto = t.redactar(rs);
  let auditoria = auditar(texto, conv.evidencias);
  // Una plantilla con una cifra sin origen es un fallo del código (los tests lo vigilan): no se enseña.
  if (!auditoria.ok) {
    traza.bloqueada = true;
    texto = 'No he podido comprobar todas las cifras de la respuesta, así que prefiero no dártela. Pregúntamelo con tus palabras y lo miro de nuevo.';
    auditoria = auditar(texto, conv.evidencias);
  }
  emitir({ tipo: 'texto', delta: texto });
  conv.mensajes.push({ role: 'assistant', content: texto });
  if (!t.apertura) conv.carril = 'fijo';
  traza.ms = Date.now() - t0;
  const ids = new Set([...auditoria.numeros.flatMap((n) => (n.origen?.tipo === 'cifra' ? [n.origen.id] : [])), ...auditoria.graficos.ids]);
  const citadas = new Map<string, Cifra>(conv.evidencias.cifras.filter((c) => ids.has(c.id)).map((c) => [c.id, c]));
  const respuesta: Respuesta = { texto, cifrasCitadas: [...citadas.values()], auditoria, traza };
  emitir({ tipo: 'fin', respuesta });
  return respuesta;
}

export interface OpcionesPlantilla extends Contexto, OpcionesFijas {
  /** Lo que escribió el cliente, si la pregunta la reconoció el código: queda en la historia con sus palabras. */
  pregunta?: string;
}

/** ¿Vale la plantilla para estas carteras y este tipo de cliente? */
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
  const ctx: Contexto = { datos: op.datos, cliente: op.cliente, ...(op.controles ? { controles: op.controles } : {}) };
  if (op.controles?.pausado) {
    return turnoFijo(conv, { pregunta: p.pregunta, apertura: false, llamadas: [], ejecutar: () => { throw new Error('pausado'); }, redactar: () => porSuCuenta(ficha) ? 'Faro está en pausa por ahora. Tus datos siguen en la app de tu entidad.' : 'Tu gestor ha pausado Faro por ahora. Puedes escribirle directamente y te responderá él.' }, op);
  }
  return turnoFijo(conv, { pregunta: p.pregunta, apertura: false, llamadas: p.llamadas(ficha), ejecutar: (n, e) => ejecutarHerramienta(n, e, ctx), redactar: (rs) => p.redactar(rs, ficha) }, op);
}

/**
 * «Mientras no mirabas», sin modelo: lo que ha pasado desde la última visita (extractos que ha mandado la entidad y lo que
 * viene en el calendario del banco), con las cifras de las herramientas. La aplicación decide si hay algo que contar.
 */
export async function responderApertura(conv: Conversacion, n: Novedades, op: OpcionesPlantilla): Promise<Respuesta> {
  const ctx: Contexto = { datos: op.datos, cliente: op.cliente, ...(op.controles ? { controles: op.controles } : {}) };
  const llamadas: [string, Record<string, unknown>][] = [];
  if (n.extractos.length || n.citas) llamadas.push(['resumen_cartera', {}]);
  if (n.citas) llamadas.push(['eventos', { dias: n.dias }]);
  return turnoFijo(conv, {
    pregunta: APERTURA, apertura: true, llamadas, ejecutar: (nombre, e) => ejecutarHerramienta(nombre, e, ctx),
    redactar(rs) {
      const partes = [`Hola. Te cuento lo importante ${n.ultimaVisita ? `desde tu última visita, el ${fecha(n.ultimaVisita.slice(0, 10)).slice(0, 5)}` : 'antes de empezar'}:`];
      const r = ok(rs, 'resumen_cartera');
      if (n.extractos.length) {
        const confirma = n.extractos.some((e) => e.confirmaPropuesta);
        partes.push(`- Tu banco ha mandado un extracto nuevo${confirma ? ', y ya trae lo que le propusiste a tu gestor' : ''}.${r ? ` Con él, tu cartera vale ${eur(r.carteras[0].valor)} a ${fecha(r.carteras[0].fechaDatos)}.` : ''}`);
      }
      const e = ok(rs, 'eventos');
      for (const d of e?.desvios ?? []) partes.push(`- Tu renta variable pesa un ${pct(d.rentaVariable)}, frente al ${pct(d.modelo)} de la cartera modelo de tu perfil.`);
      const conCitas = !!e?.proximos.length;
      // Si al final no hay nada que contar (por ejemplo, el calendario no está disponible para este cliente), no se finge.
      if (partes.length === 1 && !conCitas) return 'Hola. No hay novedades desde tu última visita. ¿En qué te ayudo?';
      const texto = [partes.length > 1 ? partes.join('\n') : partes[0]!];
      if (conCitas) {
        texto.push(`**Lo que viene**, según el calendario del banco (p. ${e!.proximos[0].fuente.pagina}):\n${((d) => e!.proximos.slice(0, 3).map((x: Obj) => cita(x, pesosDe(r), d)))(new Set<string>()).join('\n')}`);
        texto.push('Son previsiones del banco, no certezas. ¿Quieres que lo miremos con calma?');
      } else texto.push('¿Quieres que lo miremos con calma?');
      return texto.join('\n\n');
    },
  }, op);
}

// ——— La gestora ———

interface PlantillaGestora {
  id: string;
  pregunta: string;
  llamadas(clientes: string[]): [string, Record<string, unknown>][];
  redactar(rs: Resultados): string;
}

const ATENCION: PlantillaGestora = {
  id: 'atencion',
  pregunta: '¿Quién necesita mi atención?',
  llamadas: () => [['mis_clientes', {}]],
  redactar(rs) {
    const d = ok(rs, 'mis_clientes');
    if (!d) return `Ahora no puedo mirarlo: ${fallo(rs, 'mis_clientes')}`;
    const partes = [`Llevas ${eur(d.patrimonio)} entre ${d.clientes.length} clientes.`];
    const msgs = d.clientes.filter((c: Obj) => c.mensajes.porContestar);
    partes.push(msgs.length ? `Te esperan:\n${msgs.map((c: Obj) => `- ${c.cliente}: ${c.mensajes.porContestar === 1 ? 'un mensaje' : `${c.mensajes.porContestar} mensajes`} por contestar${c.mensajes.sinLeer ? ', sin leer' : ''}.`).join('\n')}` : 'No tienes mensajes por contestar.');
    const fuera = d.clientes.flatMap((c: Obj) => c.carteras.filter((k: Obj) => k.fueraDePerfil).map((k: Obj) =>
      `- ${c.cliente} (${SERVICIO[k.servicio as Servicio].toLowerCase()}${k.servicioSupuesto ? ', supuesto' : ''}): ${pct(k.rentaVariable.cartera)} de renta variable frente al ${pct(k.rentaVariable.modelo)} del modelo ${perfilTexto(c.perfil).toLowerCase()}.`));
    partes.push(fuera.length ? `Fuera de perfil:\n${fuera.join('\n')}` : 'Nadie está fuera de perfil.');
    const informa = d.clientes.flatMap((c: Obj) => c.carteras.filter((k: Obj) => k.servicio === 'no_asesorada' && k.rentaVariable).map(() => c.cliente));
    if (informa.length) partes.push(`En las no asesoradas (${informa.join(', ')}) el desvío es solo informativo: el banco no les recomienda acercarse al modelo.`);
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
    'Para realizar una pérdida en un fondo hace falta un reembolso, no un traspaso, y cuidado con la regla de recompra (dos meses en valores cotizados y un año en los demás, art. 33.5). Es una estimación con lo que hay en Faro: no conoce sus otras rentas.'].join('\n\n');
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
      const b = opinionBanco(t.banco);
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

const PLANTILLAS_GESTORA = [ATENCION, MENSAJES, BRENT, IDEA, EEUU, COMPENSAR];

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

export const plantillaGestora = (id: string) => {
  const r = /^reunion:([a-z0-9-]{1,40})$/.exec(id);
  return r ? reunion(r[1]!) : PLANTILLAS_GESTORA.find((p) => p.id === id) ?? null;
};

export interface OpcionesPlantillaGestora extends OpcionesFijas {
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
  return turnoFijo(conv, { pregunta: p.pregunta, apertura: false, llamadas: p.llamadas(op.clientes), ejecutar: (n, e) => ejecutarHerramientaGestor(n, e, ctx), redactar: (rs) => p.redactar(rs) }, op);
}
