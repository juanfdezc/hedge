import type { BetaMessage, BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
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
  if (!resultados) {
    const pregunta = ultimaPregunta(params.messages).toLowerCase();
    const herramientas = ['resumen_cartera'];
    if (/hacienda|impuesto|irpf|fiscal|pagar|declaraci/.test(pregunta)) herramientas.push('fiscalidad');
    if (/modelo|perfil|riesgo|comit|recomiend|voy bien/.test(pregunta)) herramientas.push('comparar_con_modelo');
    return mensaje(herramientas.map((name, i) => ({ type: 'tool_use', id: `sim_${Date.now()}_${i}`, name, input: {} })), 'tool_use');
  }
  const texto = redactar(resultados);
  // Como el de verdad: el texto llega a trozos.
  for (const trozo of texto.match(/.{1,24}(\s|$)/gs) ?? [texto]) {
    alTexto(trozo);
    await new Promise((r) => setTimeout(r, 25));
  }
  return mensaje([{ type: 'text', text: texto, citations: null }], 'end_turn');
};

function mensaje(content: unknown[], stop: string): BetaMessage {
  return {
    id: `sim_${Date.now()}`, type: 'message', role: 'assistant', model: 'simulado', content, stop_reason: stop, stop_sequence: null,
    usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  } as unknown as BetaMessage;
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
    } else if (d.base !== undefined && d.cuota !== undefined) {
      partes.push(`Para la declaración de ${d.anio}, el motor calcula una base del ahorro de ${eur(d.base)} y una cuota de ${eur(d.cuota)}.`);
    }
  }
  return partes.join(' ');
}
