import type { BetaMessage, BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { type Enrutar, type Escribir, escribirCifra, lineaCompromiso, lineaObjetivo, lineaVigia, type Llamar, normalizar } from 'faro/agente';
import { CLASE, eur, fecha, pct, perfil } from './formato';

/**
 * Claude simulado (FARO_CLAUDE=simulado): para ver la web funcionando sin API.
 * No entiende nada: elige herramientas por palabras clave y escribe con lo que devuelven.
 * Pasa por el mismo bucle, guardián y auditor que el Claude de verdad, y la interfaz lo dice en pantalla.
 * Como el de verdad, no escribe números: los redacta con el formato de la web y `citar` los cambia por sus referencias.
 */
export const llamarSimulado: Llamar = async (params, alTexto) => {
  // Para probar varias instancias a la vez: cada llamada al modelo simulado tarda lo que diga FARO_SIMULADO_LENTO (ms).
  const lento = Number(process.env.FARO_SIMULADO_LENTO ?? 0);
  if (lento > 0) await new Promise((r) => setTimeout(r, Math.min(lento, 60_000)));
  if ((params.system as { text: string }[] | undefined)?.[0]?.text.startsWith('Eres Hedge, el asistente de una gestora')) return gestora(params.messages, alTexto);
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
  // ¿Lo ha entendido? (decisión 61): con la señal del código, más corto y sin jerga.
  const senal = notaDeEsteTurno(params.messages);
  if (/SEÑAL DE LA CONVERSACIÓN/.test(senal)) {
    const palabra = /qué significa «([^»]+)»/.exec(senal)?.[1];
    if (!resultados) return usar(palabra ? [['que_significa', { termino: palabra }]] : [['resumen_cartera', {}]]);
    return escribir(citar(redactarClaro(resultados, palabra), params.messages), alTexto);
  }
  // El semáforo de recompra y «Antes de firmar» (decisiones 71 y 72).
  if (!resultados && /recompra|volver a comprar|recomprar|comprar otra vez/.test(pregunta)) return usar([['semaforo_recompra', {}]]);
  if (!resultados && /antes de firmar|si firmo|me propone mi banco|me proponen|propuesta (de|que me ha dado) mi banco|propuesta que he subido/.test(pregunta)) return usar([['antes_de_firmar', {}]]);
  const quierePropuesta = /prop[oó]n|propuesta|prep[aá]rame/.test(pregunta);
  if (!resultados && quierePropuesta) return usar([['plan_al_modelo', {}]]);
  if (!resultados && /vuelv\w* a mi perfil|volver a mi perfil|acerc\w* a mi perfil|al modelo/.test(pregunta)) return usar([['plan_al_modelo', {}]]);
  // Segunda vuelta de una propuesta: envía al gestor las operaciones del plan que calculó el motor.
  const propuesta = quierePropuesta && resultados ? entradaPropuesta(resultados) : null;
  if (propuesta) return usar([['crear_propuesta', propuesta]]);
  // «¿Cómo me afecta…?» un tema de mercado: cuánto tiene expuesto.
  if (!resultados && /(c[oó]mo )?me afecta|mi exposici[oó]n|estoy expuest|\bsi (el|la|los|las) [a-zé-úñ. ]{2,20} (sube|baja|cae)/.test(pregunta)) return usar([['como_me_afecta', { tema: ultimaPregunta(params.messages).slice(0, 300) }]]);
  // Datos de fuera y en el tiempo (decisión 67): inflación del INE, divisas con el BCE, cobros, costes en años y fondos subidos.
  if (!resultados && /rentabilidad real|poder de compra|descontando (la )?inflaci|quitando (la )?inflaci|gano de verdad|me come la inflaci|despu[eé]s de (la )?inflaci/.test(pregunta)) return usar([['rentabilidad_real', {}]]);
  // Lo que dice el banco de un tema concreto: búsqueda en sus informes, con la página.
  if (!resultados && /informe|seg[uú]n el banco|(dice|opina|piensa|espera) el banco (de|del|sobre)|petr[oó]leo|\byen\b|anthropic|inflaci[oó]n/.test(pregunta)) return usar([['buscar_informes', { consulta: ultimaPregunta(params.messages).slice(0, 200) }]]);
  if (!resultados && /comit[eé]|qu[eé] (piensa|opina|dice) (el|mi) banco|visi[oó]n del banco|matriz/.test(pregunta)) return usar([['vision_comite', {}]]);
  // Lo que el cliente quiere decirle a su gestor, o lo que este le ha contestado.
  if (!resultados && /contestado|respondido|me ha dicho|qu[eé] (me )?dice|en qu[eé] qued/.test(pregunta)) return usar([['mensajes_gestor', {}]]);
  if (!resultados && /qu[eé] viene|pr[oó]xim|calendario|deba saber|mientras|eventos|bce|fed\b/.test(pregunta)) return usar([['eventos', {}]]);
  // Citas: «quiero una cita», «¿cuándo me puede atender?», «¿tiene hueco el jueves?».
  if (!resultados && /\bcita\b|reuni[oó]n con mi gest|cu[aá]ndo (me )?puede atender|\bhuecos?\b|horas? libres?/.test(pregunta)) return usar([['huecos_gestor', {}]]);
  if (!resultados && /d[ií]selo|dile|av[ií]sa|pregunta(le)? a mi gest|habla con mi gest|quiero hablar con|p[aá]sale/.test(pregunta)) {
    return usar([['derivar_a_gestor', { motivo: 'pide_gestor', resumen: ultimaPregunta(params.messages).slice(0, 1200).padEnd(10, '.') }]]);
  }
  // Lo que Hedge recuerda (decisión 60): «apúntame…» apunta un objetivo si trae su importe; «¿cómo van mis objetivos?» los mira.
  // Vigías (decisión 73): «avísame si mi renta variable pasa del 80 %» pone uno; «¿ha saltado algún aviso?» los mira.
  const vigia = !resultados ? vigiaDe(ultimaPregunta(params.messages)) : null;
  if (vigia) return usar([['apuntar_vigia', vigia]]);
  if (!resultados && /mis avisos|alg[uú]n aviso|mis vig[ií]as|mis alertas|ha saltado/.test(pregunta)) return usar([['vigias', {}]]);
  const nuevo = !resultados ? objetivoDe(ultimaPregunta(params.messages)) : null;
  if (nuevo) return usar([['apuntar_objetivo', nuevo]]);
  if (!resultados && /objetivo|\bmetas?\b|recuerdas|qu[eé] sabes de m[ií]|promet|compromis/.test(pregunta)) return usar([['objetivos', {}]]);
  // Fondos (decisión 65): el que ha subido, o el estilo de uno («¿Fundsmith es quality?»).
  // Algo concreto del fondo subido («¿el fondo que he subido usa derivados?»): se busca dentro; si no, el análisis entero.
  if (!resultados && /(frente|contra) (a )?su [ií]ndice|bat(e|ido) (a|al) (su )?[ií]ndice|que su [ií]ndice/.test(pregunta)) return usar([['fondo_frente_indice', {}]]);
  if (!resultados && /se pisan|se solapan|solapamiento|en com[uú]n|se parecen/.test(pregunta)) return usar([['solapamiento_fondos', /mi cartera|lo que (ya )?tengo/.test(pregunta) ? { con_mi_cartera: true } : {}]]);
  if (!resultados && /he subido|que te he (pasado|subido)|el (pdf|documento)|ese fondo|este fondo|la ficha/.test(pregunta) && /derivad|china|emergent|divisa|cubr|reembols|sacar|vender|quiebr|no puede pagar|depositari|sostenib|sfdr|apalanc|liquidez|gestor del|qui[eé]n lo gestiona|benchmark|[ií]ndice/.test(pregunta)) {
    return usar([['buscar_en_fondo', { consulta: ultimaPregunta(params.messages).replace(/[¿?]/g, '').slice(0, 200) }]]);
  }
  if (!resultados && /he subido|que te he (pasado|subido)|el (pdf|documento)|ese fondo|este fondo|la ficha/.test(pregunta)) return usar([['analizar_fondo', {}]]);
  const estilo = /(?:tipo de fondo|estilo(?: de inversi[oó]n)?) (?:es|tiene|de|del|sigue) (?:el |la )?(.{3,60}?)[?.!]*$|^[¿]?(.{3,60}?) (?:es|sigue) (?:un fondo )?(?:value|growth|quality)/.exec(pregunta);
  if (!resultados && estilo) return usar([['estilo_fondo', { fondo: (estilo[1] ?? estilo[2])!.replace(/^[¿]/, '') }]]);
  // Un gráfico lo pide el modelo y lo construye el código (mostrar_grafico).
  // Fichas y costes: comparar dos productos, la ficha de uno («la ficha del Carmignac», «¿qué comisiones tiene el…?») o lo que cuesta la cartera.
  const compara = /compar\w*\s+(?:el |la |los |las )?(.+?)\s+(?:con|y|frente a)\s+(?:el |la |los |las )?(.+?)[?.!]*$/.exec(pregunta);
  if (!resultados && compara) return usar([['comparar_productos', { productos: [compara[1]!, compara[2]!] }]]);
  const deUno = /(?:ficha|kid|riesgo|comisiones|costes)\s+(?:de |del |tiene )(?:el |la |los |las )?(.{3,60}?)[?.!]*$/.exec(pregunta);
  if (!resultados && deUno && !/^mis? |^tus? |^la cartera/.test(deUno[1]!)) return usar([['ficha_producto', { producto: deUno[1]! }]]);
  const enAnios = /(?:comisi|costes?\b|me cuesta|me costar|me cobra|gastos).*?(?:en (\d{1,2}) a[ñn]os|largo plazo|a la larga)/.exec(pregunta);
  if (!resultados && enAnios) return usar([['costes_en_el_tiempo', enAnios[1] ? { anios: Number(enAnios[1]) } : {}]]);
  if (!resultados && /comisi|costes?\b|me cuesta|me cobra|gastos/.test(pregunta)) return usar([['costes_cartera', {}]]);
  if (!resultados && /d[oó]lar|divisa|monedas?\b|fuera del euro|tipo de cambio|yenes|libras/.test(pregunta)) return usar([['exposicion_divisas', {}]]);
  if (!resultados && /dividend|cup[oó]n|cupones|me llega|cu[aá]ndo cobro|reparte|acumula|intereses/.test(pregunta)) return usar([['calendario_rentas', {}]]);
  // La Renta y lo que aún cuenta antes del 31/12, con todas las carteras juntas.
  if (!resultados && /fin de a[ñn]o|acabe el a[ñn]o|31 de diciembre|plan(es)? de pensiones|pagar menos/.test(pregunta)) return usar([['cierre_fiscal', {}]]);
  if (!resultados && /la renta|declaraci[oó]n/.test(pregunta)) return usar([['borrador_renta', {}]]);
  if (!resultados && /gr[aá]fic|evoluci[oó]n|c[oó]mo ha ido|hist[oó]ric/.test(pregunta)) return usar([['mostrar_grafico', { tipo: 'evolucion' }]]);
  if (!resultados && /reparto|repartid|en qu[eé] estoy invertid|distribu/.test(pregunta)) return usar([['mostrar_grafico', { tipo: 'reparto' }]]);
  if (!resultados) {
    const herramientas = ['resumen_cartera'];
    if (/hacienda|impuesto|irpf|fiscal|pagar|declaraci/.test(pregunta)) herramientas.push('fiscalidad');
    if (/modelo|perfil|riesgo|recomiend|voy bien/.test(pregunta)) herramientas.push('comparar_con_modelo');
    return usar(herramientas.map((h) => [h, {}]));
  }
  const texto = apertura ? redactar(resultados).replace('sin API.)', 'sin API.) Hola. Mientras no mirabas:') + ' ¿Quieres que lo miremos con calma?' : redactar(resultados);
  return escribir(citar(texto, params.messages), alTexto);
};

/** Como el de verdad: el texto llega a trozos. */
async function escribir(texto: string, alTexto: (d: string) => void): Promise<BetaMessage> {
  // Por palabras, de unos 24 caracteres: una referencia larga ({modelo.renta_variable.cartera}) no se parte ni se pierde.
  const trozos: string[] = [];
  for (const palabra of texto.split(/(?<=\s)/)) {
    if (trozos.length && trozos.at(-1)!.length + palabra.length <= 24) trozos[trozos.length - 1] += palabra;
    else trozos.push(palabra);
  }
  for (const trozo of trozos) {
    alTexto(trozo);
    await new Promise((r) => setTimeout(r, 25));
  }
  return mensaje([{ type: 'text', text: texto, citations: null }], 'end_turn');
}

const PRUEBA = '(Respuesta de prueba: Claude simulado, sin API.)';

/**
 * La gestora, simulada igual: herramientas por palabras clave y un texto con lo que devuelven.
 * Para «prepárame la respuesta…», primero lee los mensajes y después deja el borrador en el primer hilo pendiente.
 */
async function gestora(mensajes: BetaMessageParam[], alTexto: (d: string) => void): Promise<BetaMessage> {
  const resultados = resultadosDe(mensajes.at(-1)!);
  const pregunta = ultimaPregunta(mensajes).toLowerCase();
  const alias = pregunta.match(/\b(lucia-m|pablo-r|cliente-b)\b/)?.[1] ?? (/luc[ií]a/.test(pregunta) ? 'lucia-m' : /pablo/.test(pregunta) ? 'pablo-r' : /cliente b\b/.test(pregunta) ? 'cliente-b' : null);
  const borrador = /prepar|borrador|contest|respond|respuesta/.test(pregunta);
  if (!resultados) {
    if (borrador) return usar([['mensajes_clientes', alias ? { cliente: alias } : {}]]);
    if (/compens|p[eé]rdida|oportunidad|fiscal|hacienda|fin de a[nñ]o|impuesto/.test(pregunta)) return usar([['oportunidades_fiscales', alias ? { cliente: alias } : {}]]);
    if (/a qui[eé]n (le )?encaja|para qui[eé]n|a qu[eé] clientes/.test(pregunta)) {
      const producto = ultimaPregunta(mensajes).replace(/^.*?(encajan?|para qui[eé]n( es)?|a qu[eé] clientes( les)?( va| encaja)?)\s*/i, '').replace(/[¿?«».]/g, '').trim() || 'bonos ligados a la inflación';
      return usar([['clientes_para_producto', { producto }]]);
    }
    if (alias && /reuni[oó]n|cita con|visita/.test(pregunta)) return usar([['preparar_reunion', { cliente: alias }]]);
    const nota = /ap[uú]nta(?:me)?(?: una nota)?(?: (?:de|sobre|que|a) (?:lucia-m|pablo-r|cliente-b|luc[ií]a|pablo|cliente b))?[:,]?\s*(?:que\s+)?(.{3,})$/i.exec(ultimaPregunta(mensajes));
    if (alias && nota && /ap[uú]nta/.test(pregunta)) return usar([['apuntar_nota', { cliente: alias, texto: nota[1]!.trim() }]]);
    if (/qu[eé] (tengo|le debo|he prometido)|compromis|promet/.test(pregunta) && !alias) return usar([['mis_compromisos', {}]]);
    if (alias && /objetivo|recuerdas|apuntado|notas?\b|promet|compromis/.test(pregunta)) return usar([['memoria_cliente', { cliente: alias }]]);
    if (/a qui[eé]n (llamo|llamar|aviso|le afecta)|qui[eé]n est[aá] expuest|afecta a mis clientes/.test(pregunta)) return usar([['a_quien_llamar', { tema: ultimaPregunta(mensajes).slice(0, 300) }]]);
    if (/informe|seg[uú]n el banco|(dice|opina|piensa|espera) el banco (de|del|sobre)|petr[oó]leo|\byen\b|anthropic|inflaci[oó]n/.test(pregunta)) return usar([['buscar_informes', { consulta: ultimaPregunta(mensajes).slice(0, 200) }]]);
    if (/ee\.? ?uu|estados unidos|eeuu|am[eé]rica/.test(pregunta)) return usar([['quien_tiene', { busca: 'EE.UU.' }], ['vision_comite', { cliente: alias ?? 'lucia-m' }]]);
    const tiene = pregunta.match(/qui[eé]n(?:es)? tienen? (?:el |la |los |las |algo de |fondos? de )?(.+?)\??$/)?.[1];
    if (tiene) return usar([['quien_tiene', { busca: tiene }]]);
    if (/mensaje|pendiente|bandeja|me han (pedido|escrito)|propuesta/.test(pregunta)) return usar([['mensajes_clientes', alias ? { cliente: alias } : {}]]);
    if (alias) return usar([['resumen_cartera', { cliente: alias }], ['eventos', { cliente: alias }]]);
    return usar([['mis_clientes', {}]]);
  }
  // Segunda vuelta de un borrador: lo deja en el primer hilo pendiente, con las cifras que calculó el motor.
  const hilos = resultados.find((r) => r.ok && Array.isArray(r.datos?.hilos))?.datos?.hilos as any[] | undefined;
  if (borrador && hilos?.length && !resultados.some((r) => r.datos?.preparado)) {
    const h = hilos[0];
    const op = h.propuesta?.operaciones?.[0];
    const texto = op
      ? `Hola. He visto tu propuesta de traspasar ${eur(op.importe)} de ${op.origen} a ${op.destino}. ${h.propuesta.idoneidad?.idonea === false ? 'Tal como está no encaja con tu perfil, así que prefiero que lo hablemos antes.' : 'Encaja con tu perfil y no tendría impuestos al ser un traspaso.'} La reviso y, si seguimos adelante, la hago yo en el banco. Te aviso aquí.`
      : 'Hola. He recibido tu mensaje. Te llamo esta semana y lo vemos con calma.';
    return usar([['borrador_respuesta', { hilo: h.hilo, texto: citar(texto, mensajes) }]]);
  }
  return escribir(citar(redactarGestora(resultados), mensajes), alTexto);
}

function redactarGestora(rs: Resultado[]): string {
  const partes = [PRUEBA];
  for (const r of rs) {
    if (!r.ok) {
      partes.push(`Una consulta no se ha podido hacer: ${r.mensaje}`);
      continue;
    }
    const d = r.datos!;
    if (d.nota) {
      partes.push(`Apuntado en las notas de ${d.nota.cliente}. Solo las ves tú.`);
      continue;
    }
    if (Array.isArray(d.compromisos) && !Array.isArray(d.carteras)) {
      const quien = (x: any) => (x.cliente ? `${x.cliente}: ` : '');
      partes.push(d.compromisos.length ? `Compromisos: ${d.compromisos.map((c: any) => `${quien(c)}${lineaCompromiso(c, 'gestora').replace(/^- /, '')}`).join(' ')}` : 'No tienes compromisos apuntados.');
      if (d.notas?.length) partes.push(`Tus notas: ${d.notas.map((n: any) => `«${n.texto}»`).join(' ')}`);
      continue;
    }
    if (d.producto && Array.isArray(d.soloInformar)) {
      const si = d.clientes.filter((c: any) => c.encaja === 'si');
      partes.push(si.length ? `${d.producto.nombre} encaja con: ${si.map((c: any) => `${c.cliente} (${c.motivos.join(' ')})`).join('; ')}.` : `${d.producto.nombre} no encaja claramente con ningún cliente.`);
    } else if (d.cliente && Array.isArray(d.temas)) {
      partes.push(`Para la reunión con ${d.cliente}: ${d.carteras.map((k: any) => `${k.nombre}, ${k.valor ? eur(k.valor) : 'sin valor'}`).join('; ')}.`);
      if (d.temas.length) partes.push(`Temas: ${d.temas.join(' ')}`);
    } else if (Array.isArray(d.temas)) {
      for (const t of d.temas) {
        partes.push(!t.clientes.length ? `Nadie tiene productos ligados directamente a ${t.nombre.toLowerCase()}.` : `Con exposición directa a ${t.nombre.toLowerCase()}: ${t.clientes.map((c: any) => `${c.cliente} (${c.carteras.flatMap((k: any) => k.posiciones.map((p: any) => `${p.producto}, ${eur(p.valor)}`)).join('; ')})`).join('; ')}.`);
      }
    } else if (Array.isArray(d.clientes)) {
      partes.push(`Llevas ${eur(d.patrimonio)} entre ${d.clientes.length} clientes.`);
      const fuera = d.clientes.flatMap((c: any) => c.carteras.filter((k: any) => k.fueraDePerfil).map((k: any) => `${c.cliente}, con un ${pct(k.rentaVariable.cartera)} de renta variable frente al ${pct(k.rentaVariable.modelo)} del modelo ${perfil(c.perfil).toLowerCase()}`));
      partes.push(fuera.length ? `Fuera de perfil: ${fuera.join('; ')}.` : 'Nadie está fuera de perfil.');
      const msgs = d.clientes.filter((c: any) => c.mensajes.porContestar);
      partes.push(msgs.length ? `Te esperan: ${msgs.map((c: any) => `${c.cliente} (${c.mensajes.porContestar} por contestar)`).join(', ')}.` : 'No tienes mensajes por contestar.');
    } else if (Array.isArray(d.hilos)) {
      partes.push(!d.hilos.length ? 'No tienes mensajes pendientes de tus clientes.' : `Tienes ${d.hilos.length} pendientes: ${d.hilos.map((h: any) => {
        const op = h.propuesta?.operaciones?.[0];
        return `${h.cliente} ${op ? `propone traspasar ${eur(op.importe)} de ${op.origen} a ${op.destino}` : 'quiere hablar contigo'} (${h.estado})`;
      }).join('; ')}.`);
    } else if (d.preparado) {
      partes.push(`Te he dejado la respuesta preparada en el hilo de ${d.cliente}. No le he enviado nada: revísala en la consola y envíala tú.`);
    } else if (Array.isArray(d.posiciones) && d.busca) {
      partes.push(!d.posiciones.length ? `Ningún cliente tiene nada que case con «${d.busca}».` : `Tienen ${d.busca}: ${d.posiciones.map((p: any) => `${p.cliente}, ${p.producto}, ${eur(p.valor)} (${pct(p.peso)} de su cartera)`).join('; ')}.`);
    } else if (Array.isArray(d.vistas)) {
      const eeuu = d.vistas.find((v: any) => /EE\. ?UU|Estados Unidos/i.test(`${v.activo} ${v.motivo}`));
      partes.push(eeuu ? `El comité del ${fecha(d.comite)} pasa «${eeuu.activo}» a ${eeuu.vision} (p. ${eeuu.pagina}): ${eeuu.motivo}.` : `El comité del ${fecha(d.comite)} dice (p. ${d.resumen.pagina}): «${d.resumen.texto}»`);
    } else if (Array.isArray(d.carteras) && d.anio) {
      partes.push(!d.carteras.length ? `En ${d.anio} nadie tiene ganancias realizadas y pérdidas latentes a la vez.` : d.carteras.map((k: any) => k.compensable
        ? `${k.cliente} ha realizado ${eur(k.saldoRealizado)} en ${d.anio} y tiene pérdidas latentes en ${k.conPerdidas.map((p: any) => `${p.producto} (${eur(p.latente)})`).join(', ')}: podría compensar ${eur(k.compensable)}.`
        : `${k.cliente} tiene un saldo de ${eur(k.saldoRealizado)} en ${d.anio} y podría realizar ${eur(k.aprovechable)} de ganancias sin pagar impuestos.`).join(' '));
      partes.push('En fondos, para realizar una pérdida hace falta un reembolso, no un traspaso, y ojo a la regla de recompra de dos meses o un año.');
    } else {
      partes.push(redactar([r]).replace(`${PRUEBA} `, ''));
    }
  }
  return partes.join(' ');
}

function usar(llamadas: [string, unknown][]): BetaMessage {
  return mensaje(llamadas.map(([name, input], i) => ({ type: 'tool_use', id: `sim_${Date.now()}_${i}`, name, input })), 'tool_use');
}

function entradaPropuesta(rs: Resultado[]) {
  const plan = rs.find((r) => r.ok && Array.isArray(r.datos?.paraProponer))?.datos;
  if (!plan?.paraProponer.length || plan.idoneidad?.idonea === false) return null;
  return { motivo: 'Acercar la cartera a su perfil con el plan que calcula Hedge: traspasos entre fondos primero, sin tributar', operaciones: plan.paraProponer };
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

/** La nota de sistema de este turno (la que va detrás de la última pregunta), o nada. */
function notaDeEsteTurno(m: BetaMessageParam[]): string {
  for (let i = m.length - 1; i >= 0; i--) {
    if (m[i]!.role === 'user' && typeof m[i]!.content === 'string') return '';
    if ((m[i]!.role as string) === 'system' && typeof m[i]!.content === 'string') return m[i]!.content as string;
  }
  return '';
}

/** Lo mismo, más claro: la definición del glosario o lo esencial de su cartera en tres frases, y qué parte no queda clara. */
function redactarClaro(rs: Resultado[], palabra?: string): string {
  const r = rs[0];
  if (palabra) {
    if (!r?.ok) return `${PRUEBA} «${palabra}» no está en mi glosario, y no quiero inventarme la definición. Tu gestora te la puede explicar. ¿Te pregunto otra cosa?`;
    return `${PRUEBA} **${mayus(r.datos!.termino)}**: ${r.datos!.definicion} ¿Qué parte no queda clara?`;
  }
  const k = r?.ok ? r.datos!.carteras?.[0] : null;
  if (!k) return `${PRUEBA} Te lo digo de otra forma. ¿Qué parte no ha quedado clara?`;
  const frases = [`Te lo digo más corto. Hoy tu dinero vale ${eur(k.valor)}.`];
  if (k.resultado) frases.push(`Tú has puesto ${eur(k.aportadoNeto)}.`, `La diferencia, ${eur(k.resultado, true)}, es lo que llevas ${Number(k.resultado) >= 0 ? 'ganado' : 'perdido'}.`);
  return `${PRUEBA} ${frases.join(' ')} ¿Qué parte no queda clara?`;
}

function ultimaPregunta(m: BetaMessageParam[]): string {
  for (let i = m.length - 1; i >= 0; i--) if (m[i]!.role === 'user' && typeof m[i]!.content === 'string') return m[i]!.content as string;
  return '';
}

type Resultado = { ok: boolean; datos?: Record<string, any>; cifras?: Record<string, string>; mensaje?: string };

/**
 * Cambia cada número que sea una cifra de las herramientas por su referencia, como la escribiría el modelo de verdad.
 * Si varias cifras se escriben igual («79,0 %» de dos clientes), la primera vez que sale va a la primera que dio la
 * herramienta, la segunda a la segunda…: el simulado redacta en el orden de los datos. Un número que no es una cifra
 * (un importe tal cual de una fila) se queda como está.
 */
function citar(texto: string, mensajes: BetaMessageParam[]): string {
  const formas = new Map<string, string[]>();
  const anotar = (forma: string, ref: string) => {
    const refs = formas.get(forma) ?? [];
    if (!refs.includes(ref)) refs.push(ref);
    formas.set(forma, refs);
  };
  // Las de esta vuelta primero (los mensajes del final), cada herramienta en su orden.
  for (const m of [...mensajes].reverse()) {
    for (const r of resultadosDe(m) ?? []) {
      for (const [nombre, v] of Object.entries(r.cifras ?? {})) {
        const [valor, unidad] = v.split(' ') as [string, 'EUR'];
        anotar(escribirCifra({ valor, unidad }), `{${nombre}}`);
        anotar(escribirCifra({ valor, unidad }, '+'), `{${nombre}|+}`);
      }
    }
  }
  if (!formas.size) return texto;
  const vistas = new Map<string, number>();
  // Si justo antes se nombra a un cliente («ana-p, con un 79,0 %»), primero las cifras de ese cliente.
  const siguiente = (f: string, en: number, todo: string) => {
    const alias = [...todo.slice(Math.max(0, en - 100), en).matchAll(/\b([a-z]+-[a-z])\b/g)].at(-1)?.[1];
    const suyas = alias ? formas.get(f)!.filter((r) => r.startsWith(`{${alias}.`)) : [];
    const refs = suyas.length ? suyas : formas.get(f)!;
    const clave = `${f}|${suyas.length ? alias : ''}`;
    const n = vistas.get(clave) ?? 0;
    vistas.set(clave, n + 1);
    return refs[Math.min(n, refs.length - 1)]!;
  };
  const escapar = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const todas = [...formas.keys()].sort((a, b) => b.length - a.length).map(escapar).join('|');
  return texto.replace(new RegExp(`(?<![\\d.,])(?:${todas})(?![\\d]|[.,]\\d)`, 'g'), siguiente);
}

function resultadosDe(m: BetaMessageParam): Resultado[] | null {
  if (m.role !== 'user' || typeof m.content === 'string') return null;
  const r = m.content.flatMap((b) => (b.type === 'tool_result' && typeof b.content === 'string' ? [JSON.parse(b.content) as Resultado] : []));
  return r.length ? r : null;
}

function redactar(rs: Resultado[]): string {
  const partes = ['(Respuesta de prueba: Claude simulado, sin API.)'];
  for (const r of rs) {
    if (!r.ok) {
      // Un gráfico que no merece la pena no se menciona.
      partes.push(/^Sin gráfico/.test(r.mensaje ?? '') ? 'Eso se dice mejor con palabras que con un gráfico: pregúntame por tu cartera y te lo cuento.' : `Una de las consultas no se ha podido hacer: ${r.mensaje}`);
      continue;
    }
    const d = r.datos!;
    if (d.vigia || Array.isArray(d.vigias) && !Array.isArray(d.objetivos)) {
      const lista = d.vigia ? [d.vigia] : d.vigias;
      if (d.vigia) partes.push('Puesto. Lo comprobaré con cada extracto y lo verás en «Tus avisos»; tu gestora no lo ve.');
      partes.push(lista.length ? lista.map((v: any) => lineaVigia(v).replace(/\*\*/g, '')).join(' ') : 'No tienes ningún aviso puesto.');
      partes.push('Solo comparo con los datos de hoy: no preveo nada.');
      continue;
    }
    if (d.apuntado) {
      partes.push(`Apuntado. Lo vigilaré con tu extracto y lo verás en «Tus objetivos»; puedes olvidarlo cuando quieras. ${lineaObjetivo(d.apuntado, false).replace(/\*\*/g, '')}`);
      continue;
    }
    if (Array.isArray(d.objetivos) && Array.isArray(d.compromisos)) {
      partes.push(d.objetivos.length ? d.objetivos.map((o: any) => lineaObjetivo(o).replace(/\*\*/g, '')).join(' ') : 'No tienes objetivos apuntados.');
      const vivos = d.compromisos.filter((c: any) => c.estado !== 'retirado');
      if (vivos.length) partes.push(`Tu gestora se comprometió a: ${vivos.map((c: any) => lineaCompromiso(c).replace(/^- /, '')).join(' ')}`);
      partes.push('Solo recuerdo lo que está apuntado: no guardo lo que hablamos.');
      continue;
    }
    if (Array.isArray(d.productos) && typeof d.regla === 'string') {
      const rojos = d.productos.filter((p: any) => p.color === 'rojo');
      partes.push(rojos.length
        ? rojos.map((p: any) => { const v = p.ventas.find((x: any) => x.abierta); return `${p.nombre} está en rojo: si lo vuelves a comprar hasta el ${fecha(v.hasta)}, ${eur(v.enJuego)} de pérdida no contarán este año.`; }).join(' ')
        : 'Ahora mismo puedes volver a comprar lo que vendiste sin tocar ninguna pérdida.');
      partes.push('Son fechas de la ley, no un consejo.');
      continue;
    }
    if (Array.isArray(d.preguntasParaTuBanco) && d.costes) {
      if (d.costes.alAnioDespues) partes.push(`Si firmas, el dinero que se mueve pasaría a costarte ${eur(d.costes.alAnioDespues)} al año en vez de ${eur(d.costes.alAnioHoy)}.`);
      partes.push(`Tu IRPF de este año cambiaría en ${eur(d.impuestos.subeElIrpf, true)}.`);
      for (const x of d.recompra ?? []) partes.push(`Comprar ${x.producto} hasta el ${fecha(x.hasta)} dejaría sin contar este año ${eur(x.aplazaria)} de una pérdida que ya tienes.`);
      partes.push('No he ejecutado nada ni te digo si firmar: son tus números.');
      continue;
    }
    if (typeof d.marca === 'string') {
      partes.push(`Aquí lo tienes: ${String(d.titulo).toLowerCase()}. Toca una barra o un punto para ver de dónde sale cada cifra.\n\n${d.marca}`);
      continue;
    }
    if (Array.isArray(d.paraProponer)) {
      partes.push(`Para acercarte a tu perfil: ${d.operaciones.map((o: any) => `${o.tipo === 'traspaso' ? 'traspasar' : 'vender'} ${eur(o.importe_estimado)} de ${o.origen}${o.destino_nombre ? ` a ${o.destino_nombre}` : ''}`).join('; ')}. Pagarías ${eur(d.simulacion.impuestoAdicional)} más de IRPF${d.simulacion.distanciaModelo ? ` y la parte fuera del modelo pasaría del ${pct(d.simulacion.distanciaModelo.antes)} al ${pct(d.simulacion.distanciaModelo.despues)}` : ''}.${d.idoneidad?.idonea === false ? ' No encaja con tu perfil: no se lo envío a tu gestor como propuesta.' : ''}`);
    } else if (Array.isArray(d.temas)) {
      for (const t of d.temas) {
        partes.push(!t.expuesto ? `No tienes productos ligados directamente a ${t.nombre.toLowerCase()}. ${t.indirecta}` : `${t.porque} Tienes: ${t.carteras.flatMap((k: any) => k.posiciones.map((p: any) => `${p.producto}, ${eur(p.valor)} (${pct(p.peso)})`)).join('; ')}. No hago previsiones.`);
      }
    } else if (Array.isArray(d.dias) && d.gestor) {
      const dias = d.dias.filter((x: any) => x.huecos.length);
      partes.push(d.yaPedida ? `Ya le has pedido una cita a ${d.gestor} ${d.yaPedida.cuando}; espera su respuesta.` : dias.length ? `${d.gestor} tiene libre: ${dias.map((x: any) => `el ${x.dia} a las ${x.huecos.slice(0, 3).map((h: any) => h.hora).join(', ')}`).join('; ')}. Pulsa «Pedir cita» en su tarjeta para elegir una hora.` : `${d.gestor} no tiene horas libres en los próximos días.`);
    } else if (d.estado === 'pedida' && d.cuando) {
      partes.push(`Le he pedido a ${d.gestor} una cita ${d.cuando}. No es una cita hasta que ella la confirme.`);
    } else if (d.documento && d.fondo) {
      partes.push(`${d.fondo.nombre ?? 'El fondo que has subido'}${d.fondo.gestora ? `, de ${d.fondo.gestora}` : ''}: ${d.riesgo ? `riesgo ${d.riesgo.nivel} de 7` : 'sin indicador de riesgo'}${d.costeAnual ? ` y unos costes de cada año del ${pct(d.costeAnual.anualPct)}` : ''}.${d.estilo ? ` Su gestora lo describe como ${d.estilo.nombres.join(' y ')}: «${d.estilo.frase}».` : ''} Es lo que dice el documento, no una recomendación.`);
    } else if (Array.isArray(d.estilos) && d.dice) {
      partes.push(`${d.nombre} es un fondo ${d.estilos.map((x: any) => x.nombre).join(' y ')}. Su gestora lo dice así: «${d.dice}». ${d.estilos[0].queEs}`);
    } else if (d.riesgo && d.costes && d.kid) {
      partes.push(`${d.nombre}, de ${d.gestora}: riesgo ${d.riesgo.nivel} de 7 (${d.riesgo.texto}), plazo recomendado de ${d.plazoRecomendadoAnios} años y unos costes de cada año del ${pct(d.costes.anualPct)}.`);
      for (const t of d.enCartera) partes.push(`En tu cartera vale ${eur(t.valor)} y te cuesta unos ${eur(t.costeAnual)} al año.`);
      if (d.ejemplo) partes.push(`Por cada ${eur(d.ejemplo.importe)} costaría unos ${eur(d.ejemplo.costeAnual)} al año.`);
      partes.push(`[Abrir el KID](${d.kid.url})`);
    } else if (Array.isArray(d.productos) && d.diferencia) {
      partes.push(`Para ${eur(d.importe)}, de menos a más coste: ${d.productos.map((p: any) => `${p.nombre}, ${eur(p.costeAnual)} al año (riesgo ${p.riesgo.nivel} de 7)`).join('; ')}. La diferencia es de ${eur(d.diferencia)} al año. No es una recomendación: el riesgo y el plazo también cuentan.`);
    } else if (d.ipc && Array.isArray(d.carteras)) {
      for (const k of d.carteras) {
        if (k.sinDato) partes.push(`${k.nombre}: ${k.sinDato}`);
        else if (k.fuente) partes.push(`${k.nombre}: ${pct(k.nominal)} en el año según el banco y ${pct(k.real)} después de la inflación (los precios subieron un ${pct(k.inflacion)}, según el INE).`);
        else partes.push(`${k.nombre}: los precios han subido un ${pct(k.inflacion)} (INE).${k.suDinero ? ` Tu dinero, ${pct(k.suDinero.nominal)}; después de la inflación, ${pct(k.suDinero.real)}.` : ''}${k.enEuros ? ` La inflación se ha comido ${eur(k.enEuros.seComioLaInflacion)} de lo que has ganado.` : ''}`);
      }
    } else if (d.fueraDelEuro && Array.isArray(d.porDivisa)) {
      const fuera = d.porDivisa.filter((x: any) => !['EUR', 'Varias', 'Sin dato'].includes(x.divisa));
      partes.push(`Fuera del euro tienes ${eur(d.fueraDelEuro.euros)}, el ${pct(d.fueraDelEuro.peso)}${fuera[0] ? `, sobre todo en ${fuera[0].nombre} (${eur(fuera[0].euros)})` : ''}. Los tipos de cambio son los del BCE. No hago previsiones.`);
    } else if (Array.isArray(d.proximos) && Array.isArray(d.productos)) {
      const p0 = d.proximos[0];
      partes.push(p0 ? `Lo próximo que te llega: el ${fecha(p0.fecha)}, ${p0.que === 'intereses' ? `${eur(p0.neto)} de intereses de ${p0.producto}` : `${eur(p0.devuelve)} al vencer ${p0.producto}`}.` : d.sinFechas);
      const acumulan = d.productos.filter((x: any) => x.reparte === 'acumula');
      if (acumulan.length) partes.push(`Acumulan (no te pagan nada): ${acumulan.map((x: any) => x.nombre).join(', ')}.`);
    } else if (d.anios && d.total?.enNAnios) {
      partes.push(`En ${d.anios} años, si tus productos valieran siempre lo de hoy, sus costes se llevarían ${eur(d.total.enNAnios)}.`);
    } else if (d.nombre && (d.porAnio || d.porPlazo) && !d.documento?.queEs) {
      partes.push(d.porAnio ? `${d.nombre} batió a su índice ${d.porAnio.aniosBatido} de ${d.porAnio.aniosComparados} años, según su ficha (p. ${d.porAnio.pagina}). Son rentabilidades pasadas.` : `${d.nombre}: su ficha compara con su índice por plazos (p. ${d.porPlazo.pagina}).`);
    } else if (Array.isArray(d.comparacion) && Array.isArray(d.fondos)) {
      for (const par of d.pares ?? []) if (par.posiciones?.enComun !== undefined) partes.push(`${par.entre.join(' y ')} tienen ${par.posiciones.enComun} empresas en común entre las que publican: se pisan en un ${pct(par.posiciones.solapamiento)} como mínimo.`);
      for (const t of d.conTuCartera ?? []) if (t.coinciden?.length) partes.push(`De ${t.fondo} ya tienes directamente: ${t.coinciden.map((x: any) => x.empresa).join(', ')}.`);
    } else if (Array.isArray(d.carteras) && /^fichas/.test(d.fuente ?? '')) {
      for (const k of d.carteras) partes.push(k.sinDetalle ? `${k.nombre}: ${k.sinDetalle}` : k.total ? `Los productos de ${k.nombre} te cuestan ${eur(k.total)} al año, un ${pct(k.sobreLoInvertido)} de lo que tienes en ellos. Ya van descontados de su precio.` : `De ${k.nombre} no hay fichas.`);
    } else if (Array.isArray(d.carteras)) {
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
      partes.push(!d.hilos.length ? 'No le has enviado nada a tu gestor a través de Hedge.' : ultimo ? `Tu gestor te contestó el ${fecha(ultimo.fecha)}: «${ultimo.texto}». Estado: ${d.hilos[0].estado}.` : `Tu mensaje está ${d.hilos[0].estado}. Cuando te conteste, lo verás aquí.`);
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
    } else if (Array.isArray(d.resultados)) {
      if (d.documento) {
        partes.push(d.resultados.length ? d.resultados.slice(0, 2).map((x: any) => `La ficha que subiste lo dice en la página ${x.pagina}: «${x.extracto.replace(/^… /, '').slice(0, 320).replace(/\s\S*$/, '')}…»`).join('\n\n') : 'No encuentro nada de eso en la ficha que subiste, y no lo supongo.');
        continue;
      }
      if (!d.resultados.length) partes.push('No he encontrado nada sobre eso en los informes del banco, así que prefiero no decirte nada por mi cuenta.');
      for (const x of d.resultados.slice(0, 2)) partes.push(`Según el banco («${x.informe}», p. ${x.pagina}): «${x.extracto.replace(/^… /, '').slice(0, 320).replace(/\s\S*$/, '')}…»`);
      if (d.resultados.length) partes.push('Es la opinión del banco, no una certeza.');
    } else if (d.base !== undefined && d.cuota !== undefined) {
      partes.push(`Para la declaración de ${d.anio}, el motor calcula una base del ahorro de ${eur(d.base)} y una cuota de ${eur(d.cuota)}.`);
    }
  }
  return partes.join(' ');
}

/**
 * Enrutador simulado: unas pocas pistas por palabras para probar en la web el carril barato y las preguntas aprendidas sin
 * API. El de verdad es un modelo pequeño (`enrutarConClaude`). Como aquel, solo elige del menú, y el código lo comprueba.
 */
const PISTAS: [RegExp, string][] = [
  [/^(que tal|como) (van|va|estan|esta) (mis inversiones|mi dinero|mis ahorros|lo mio)$/, 'como_voy'],
  [/^(que|cuanto) (comisiones|gastos) (me|pago|estoy)/, 'costes'],
  [/^(quien|que cliente|a quien) (me necesita|necesita algo|tengo que llamar hoy)/, 'atencion'],
  [/(que tengo|como tengo|mi semana|por quien empiezo).*(esta semana|semana|el lunes)|^por quien empiezo/, 'semana'],
  [/^(cuanto|que) tengo en (dolares|otras monedas|otras divisas)$/, 'divisas'],
  [/^(cuanto|que) (gano|he ganado|rindo) (de verdad|en realidad)/, 'real'],
  [/^(cuando|que) (cobro|me pagan|me ingresan)/, 'rentas'],
  [/^(acerte|me equivoque|lo hice bien|lo hice mal) (al meter|metiendo|al poner|poniendo) (el|mi) dinero/, 'momento'],
  [/^(cual|que) de mis (productos|fondos) (ha|han) (tirado|aportado|subido|ganado) mas/, 'aporta'],
  [/^que (esta haciendo|hace|ha hecho) (el|mi) gestor con (la|mi) cartera/, 'gestionada'],
];
export const enrutarSimulado: Enrutar = async (pregunta, menu) => {
  const q = normalizar(pregunta);
  const id = PISTAS.find(([re, p]) => re.test(q) && menu.some((o) => o.id === p))?.[1] ?? null;
  return { plantilla: id, cubre: id ? 'toda' : 'nada', modelo: 'simulado', uso: { entrada: 0, salida: 0 }, ms: 0 };
};

/**
 * El escritor de respuestas fijas simulado (decisión 58): cambia las fechas de los datos por palabras generales, que es lo
 * que haría el modelo. Lo que devuelve pasa la misma comprobación que lo del modelo de verdad.
 */
export const escribirSimulado: Escribir = async (m) => ({
  texto: m.borrador.replace(/ con datos a \d{2}\/\d{2}\/\d{4}/g, ' con los últimos datos de tu banco').replace(/\d{2}\/\d{2}\/\d{4}/g, 'la fecha de tus últimos datos'),
});

/**
 * «Apúntame que quiero tener 40.000 € para 2030», «quiero ahorrar 300 € al mes», «necesito sacar 2.000 € el 01/06/2027»:
 * lo que entiende el simulado. Sin importe no apunta nada (como el de verdad, preguntaría).
 */
/** «Avísame si mi renta variable pasa del 80 %» o «si mi liquidez baja de 1.000 €»: el vigía que pide, o null si falta el número. */
function vigiaDe(texto: string): Record<string, unknown> | null {
  const t = texto.toLowerCase();
  if (!/av[ií]sa(me)?\b|vig[ií]la(me)?\b|alerta(me)?\b/.test(t) || !/\bsi\b|cuando/.test(t)) return null;
  const cuando = /baja|cae|menos de|por debajo|pierde/.test(t) ? 'menor' : 'mayor';
  const porc = /(\d{1,3})(?:,(\d))?\s*%/.exec(t);
  const euros = /(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s*(?:€|euros)/.exec(t);
  const clase = /renta variable|bolsa|acciones/.test(t) ? 'renta_variable' : /renta fija|bonos/.test(t) ? 'renta_fija' : /\boro\b/.test(t) ? 'oro' : null;
  if (porc && clase) return { metrica: 'peso_clase', clase, cuando, umbral: Number(`${porc[1]}.${porc[2] ?? '0'}`) };
  if (euros && /liquidez|efectivo|sin invertir/.test(t)) return { metrica: 'liquidez', cuando, umbral: Number(`${euros[1]!.replace(/\./g, '')}.${euros[2] ?? '0'}`) };
  if (euros && /cartera|inversiones|mi dinero/.test(t)) return { metrica: 'valor', cuando, umbral: Number(`${euros[1]!.replace(/\./g, '')}.${euros[2] ?? '0'}`) };
  return null;
}

function objetivoDe(texto: string): Record<string, unknown> | null {
  const t = texto.toLowerCase();
  if (!/ap[uú]nta|vig[ií]la|quiero (ahorrar|tener|juntar|aportar|sacar|retirar)|necesito (sacar|retirar|tener)|mi objetivo es/.test(t)) return null;
  const imp = /(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s*(?:€|euros)/.exec(t);
  if (!imp) return null;
  const importe = Number(`${imp[1]!.replace(/\./g, '')}.${imp[2] ?? '0'}`);
  const dia = /(\d{2})\/(\d{2})\/(\d{4})/.exec(t);
  const anio = /\b(?:para|en|antes de)\s+(?:el\s+)?(20\d{2})\b/.exec(t);
  const fecha = dia ? `${dia[3]}-${dia[2]}-${dia[1]}` : anio ? `${anio[1]}-12-31` : undefined;
  const para = /\bpara (?:la |el |un |una |mi |mis )?([a-zá-úñ ]{3,40}?)(?:\s+(?:en|para|antes|el|de)\s+\d|[.,!?]|$)/.exec(t)?.[1]?.trim();
  if (/colch[oó]n|siempre/.test(t)) return { tipo: 'colchon', titulo: 'Colchón para imprevistos', importe };
  if (/al mes|cada mes|mensual/.test(t)) return { tipo: 'aportacion', cada: 'mes', titulo: para ? mayus(para) : 'Ahorro de cada mes', importe };
  if (/trimestre/.test(t)) return { tipo: 'aportacion', cada: 'trimestre', titulo: para ? mayus(para) : 'Ahorro de cada trimestre', importe };
  if (!fecha) return null;
  if (/sacar|retirar|gastar|pagar/.test(t)) return { tipo: 'retirada', titulo: para ? mayus(para) : 'Dinero que voy a necesitar', importe, fecha };
  return { tipo: 'meta', titulo: para ? mayus(para) : 'Mi meta', importe, fecha };
}
const mayus = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
