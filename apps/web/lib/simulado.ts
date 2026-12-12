import type { BetaMessage, BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import Decimal from 'decimal.js';
import type { Llamar } from 'faro/agente';
import { CLASE, eur, fecha, pct } from './formato';

/**
 * Claude simulado (FARO_CLAUDE=simulado): para ver la web funcionando sin API.
 * No entiende nada: elige herramientas por palabras clave y escribe con lo que devuelven.
 * Pasa por el mismo bucle, guardián y auditor que el Claude de verdad, y la interfaz lo dice en pantalla.
 */
export const llamarSimulado: Llamar = async (params, alTexto) => {
  const ultimo = params.messages.at(-1)!;
  const resultados = resultadosDe(ultimo);
  const pregunta = ultimaPregunta(params.messages).toLowerCase();
  // «Mientras no mirabas»: Faro abre la conversación con lo que dice la nota de apertura.
  const apertura = pregunta.startsWith('[acabo de abrir faro');
  if (apertura && !resultados) {
    const nota = notaSistema(params.messages);
    const h: [string, unknown][] = [];
    if (/extracto «/.test(nota)) h.push(['resumen_cartera', {}]);
    if (!/no quiere que le avises/.test(nota)) h.push(['eventos', { dias: 7 }]);
    return usar(h.length ? h : [['resumen_cartera', {}]]);
  }
  const quierePropuesta = /prop[oó]n|propuesta|prep[aá]rame/.test(pregunta);
  if (!resultados && quierePropuesta) {
    return usar([['posiciones', {}], ['comparar_con_modelo', {}]]);
  }
  // Segunda vuelta de una propuesta: traspasa del fondo de renta variable más grande al de renta fija más grande,
  // lo que falta para llegar al modelo en renta fija (sin pasarse del fondo). Las cifras de la propuesta las calcula el motor.
  const propuesta = quierePropuesta && resultados ? entradaPropuesta(resultados) : null;
  if (propuesta) return usar([['crear_propuesta', propuesta]]);
  if (!resultados && /comit[eé]|qu[eé] (piensa|opina|dice) (el|mi) banco|visi[oó]n del banco|matriz/.test(pregunta)) return usar([['vision_comite', {}]]);
  // Lo que el cliente quiere decirle a su gestor, o lo que este le ha contestado.
  if (!resultados && /contestado|respondido|me ha dicho|qu[eé] (me )?dice|en qu[eé] qued/.test(pregunta)) return usar([['mensajes_gestor', {}]]);
  if (!resultados && /qu[eé] viene|pr[oó]xim|calendario|deba saber|mientras|eventos|bce|fed\b/.test(pregunta)) return usar([['eventos', {}]]);
  if (!resultados && /d[ií]selo|dile|av[ií]sa|pregunta(le)? a mi gest|habla con mi gest|quiero hablar con|p[aá]sale/.test(pregunta)) {
    return usar([['derivar_a_gestor', { motivo: 'pide_gestor', resumen: ultimaPregunta(params.messages).slice(0, 1200).padEnd(10, '.') }]]);
  }
  if (!resultados) {
    const herramientas = ['resumen_cartera'];
    if (/hacienda|impuesto|irpf|fiscal|pagar|declaraci/.test(pregunta)) herramientas.push('fiscalidad');
    if (/modelo|perfil|riesgo|recomiend|voy bien/.test(pregunta)) herramientas.push('comparar_con_modelo');
    return usar(herramientas.map((h) => [h, {}]));
  }
  const texto = apertura ? redactar(resultados).replace('sin API.)', 'sin API.) Hola. Mientras no mirabas:') + ' ¿Quieres que lo miremos con calma?' : redactar(resultados);
  // Como el de verdad: el texto llega a trozos.
  for (const trozo of texto.match(/.{1,24}(\s|$)/gs) ?? [texto]) {
    alTexto(trozo);
    await new Promise((r) => setTimeout(r, 25));
  }
  return mensaje([{ type: 'text', text: texto, citations: null }], 'end_turn');
};

function usar(llamadas: [string, unknown][]): BetaMessage {
  return mensaje(llamadas.map(([name, input], i) => ({ type: 'tool_use', id: `sim_${Date.now()}_${i}`, name, input })), 'tool_use');
}

function entradaPropuesta(rs: Resultado[]) {
  const pos = rs.find((r) => r.ok && Array.isArray(r.datos?.posiciones))?.datos?.posiciones as { isin: string; clase: string; tipo: string; valor: string }[] | undefined;
  const rf = (rs.find((r) => r.ok && Array.isArray(r.datos?.clases))?.datos?.clases as { clase: string; importeHastaModelo: string }[] | undefined)?.find((c) => c.clase === 'renta_fija');
  if (!pos || !rf || new Decimal(rf.importeHastaModelo).lte(0)) return null;
  const mayor = (clase: string) => pos.filter((p) => p.clase === clase && p.tipo === 'fondo').sort((a, b) => new Decimal(b.valor).cmp(a.valor))[0];
  const origen = mayor('renta_variable');
  const destino = mayor('renta_fija');
  if (!origen || !destino) return null;
  const importe = Decimal.min(rf.importeHastaModelo, origen.valor).toDecimalPlaces(0, Decimal.ROUND_DOWN).toNumber();
  return {
    motivo: 'Acercar la cartera a su perfil pasando renta variable a renta fija con un traspaso, sin tributar',
    operaciones: [{ tipo: 'traspaso', isin: origen.isin, destino: destino.isin, importe }],
  };
}

function mensaje(content: unknown[], stop: string): BetaMessage {
  return {
    id: `sim_${Date.now()}`, type: 'message', role: 'assistant', model: 'simulado', content, stop_reason: stop, stop_sequence: null,
    usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  } as unknown as BetaMessage;
}

function notaSistema(m: BetaMessageParam[]): string {
  for (let i = m.length - 1; i >= 0; i--) if ((m[i]!.role as string) === 'system' && typeof m[i]!.content === 'string') return m[i]!.content as string;
  return '';
}

function ultimaPregunta(m: BetaMessageParam[]): string {
  for (let i = m.length - 1; i >= 0; i--) if (m[i]!.role === 'user' && typeof m[i]!.content === 'string') return m[i]!.content as string;
  return '';
}

type Resultado = { ok: boolean; datos?: Record<string, any>; mensaje?: string };

function resultadosDe(m: BetaMessageParam): Resultado[] | null {
  if (m.role !== 'user' || typeof m.content === 'string') return null;
  const r = m.content.flatMap((b) => (b.type === 'tool_result' && typeof b.content === 'string' ? [JSON.parse(b.content) as Resultado] : []));
  return r.length ? r : null;
}

function redactar(rs: Resultado[]): string {
  const partes = ['(Respuesta de prueba: Claude simulado, sin API.)'];
  for (const r of rs) {
    if (!r.ok) {
      partes.push(`Una de las consultas no se ha podido hacer: ${r.mensaje}`);
      continue;
    }
    const d = r.datos!;
    if (Array.isArray(d.carteras)) {
      for (const k of d.carteras) {
        let t = `${k.nombre} vale ${eur(k.valor)} con datos a ${fecha(k.fechaDatos)}`;
        if (k.resultado) t += `: has aportado ${eur(k.aportadoNeto)} y el resultado es de ${eur(k.resultado, true)}`;
        partes.push(`${t}.`);
      }
    } else if (Array.isArray(d.clases)) {
      const mayor = d.clases.find((c: any) => c.clase === d.mayorDesvio);
      if (mayor) partes.push(`Frente a la cartera modelo de tu perfil, lo que más se aleja es ${CLASE[mayor.clase as keyof typeof CLASE].toLowerCase()}: tienes un ${pct(mayor.cartera)} y el modelo lleva un ${pct(mayor.modelo)}.`);
    } else if (Array.isArray(d.vistas)) {
      partes.push(`El comité del banco del ${fecha(d.comite)} dice (p. ${d.resumen.pagina}): «${d.resumen.texto}»`);
      for (const k of d.tusProductos) {
        const con = k.productos.filter((p: any) => p.linea && p.vision !== 'neutral');
        if (con.length) partes.push(`De lo que tienes, por su nombre: ${con.map((p: any) => `${p.producto} (${pct(p.peso)} de tu cartera) cae en «${p.linea}», que el comité ${p.vision === 'sobreponderar' ? 'sobrepondera' : 'infrapondera'} (p. ${p.pagina})`).join('; ')}.`);
      }
      if (!d.tusProductos.length) partes.push('En una cartera no asesorada te cuento la visión general del comité, pero no la cruzo con tus productos.');
      partes.push(`El próximo comité es el ${fecha(d.proximo.fecha)}.`);
    } else if (Array.isArray(d.proximos)) {
      const dia = (x: any) => `${x.aproximada ? 'hacia el ' : 'el '}${fecha(x.fecha).slice(0, 5)}`;
      partes.push(d.proximos.length ? `Según el calendario del banco (p. ${d.proximos[0].fuente.pagina}), lo próximo es: ${d.proximos.slice(0, 3).map((x: any) => `${dia(x)}, ${x.evento} (${x.esperamos})`).join('; ')}. Son previsiones del comité, no certezas.` : 'No hay citas del banco en las próximas semanas.');
      for (const x of d.desvios) partes.push(`Además, en ${x.nombre} la renta variable pesa un ${pct(x.rentaVariable)} frente al ${pct(x.modelo)} de la cartera modelo de tu perfil.`);
    } else if (Array.isArray(d.hilos)) {
      const ultimo = d.hilos[0]?.mensajes.filter((m: any) => m.de === 'gestor').at(-1);
      partes.push(!d.hilos.length ? 'No le has enviado nada a tu gestor a través de Faro.' : ultimo ? `Tu gestión te contestó el ${fecha(ultimo.fecha)}: «${ultimo.texto}». Estado: ${d.hilos[0].estado}.` : `Tu mensaje está ${d.hilos[0].estado}. Cuando te conteste, lo verás aquí.`);
    } else if (d.estado === 'enviada_al_gestor' && !d.operaciones) {
      partes.push('Se lo he pasado a tu gestor. Si hay que hacer algo, lo hace él en el banco. Cuando te conteste, su respuesta aparecerá aquí.');
    } else if (d.estado === 'no_enviada' && d.idoneidad) {
      const no = d.idoneidad.comprobaciones.filter((c: any) => c.resultado === 'no_cumple');
      partes.push(`No se la he enviado a tu gestor como propuesta, porque no encaja con tu perfil: ${no.map((c: any) => c.texto.charAt(0).toLowerCase() + c.texto.slice(1)).join(' ')} Si aun así quieres hacerlo, puedo pasarle tu mensaje a tu gestor, que es quien decide.`);
    } else if (d.hilo && d.operaciones) {
      const op = d.operaciones?.[0];
      const rv = d.total?.pesos?.find((p: any) => p.clase === 'renta_variable');
      partes.push(`He enviado a tu gestor esta propuesta: un traspaso de ${eur(op.importe)} de ${op.origen} a ${op.destino}, con ${eur(op.impuestos)} de impuestos.`);
      if (rv) partes.push(`La renta variable pasaría del ${pct(rv.antes)} al ${pct(rv.despues)}.`);
      const avisos = (d.idoneidad?.comprobaciones ?? []).filter((c: any) => c.resultado === 'aviso');
      if (avisos.length) partes.push(`Encaja con tu perfil, con ${avisos.length === 1 ? 'un aviso' : 'estos avisos'}: ${avisos.map((c: any) => c.texto).join(' ')}`);
      partes.push('No se ha ejecutado nada: tu gestor la verá y, si le parece bien, la hace él en el banco. Su respuesta aparecerá aquí, y cuando el extracto la traiga te avisaré.');
    } else if (Array.isArray(d.posiciones)) {
      // Sin nada que proponer (por ejemplo, ya está en el modelo): no se inventa una operación.
    } else if (d.base !== undefined && d.cuota !== undefined) {
      partes.push(`Para la declaración de ${d.anio}, el motor calcula una base del ahorro de ${eur(d.base)} y una cuota de ${eur(d.cuota)}.`);
    }
  }
  return partes.join(' ');
}
