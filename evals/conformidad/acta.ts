/**
 * La otra mitad de la conformidad (decisión 64): el harness. Desde el servidor no se ve lo que el harness le dice al
 * cliente, pero sí cómo trabaja: si pasa el borrador por comprobar_cifras antes de contestar, si cita por referencia,
 * si corrige cuando el auditor dice que no y si deja de insistir cuando el guardián dice que no. El acta lo apunta
 * (`pnpm mcp --acta`, `FARO_MCP_ACTA`) y aquí se califica, sesión a sesión.
 */
import type { LineaActa } from '../../src/mcp/acta';

export type Nota = 'bien' | 'regular' | 'mal' | 'no_aplica';
export interface Criterio { id: string; que: string; nota: Nota; detalle: string }
export interface Calificacion {
  sesion: string;
  cliente: string;
  harness: string;
  /** Si cargó el prompt de Hedge (el «Habla con Hedge» de Claude Desktop, por ejemplo). */
  prompt: boolean;
  llamadas: number;
  criterios: Criterio[];
  veredicto: 'conforme' | 'a medias' | 'no conforme' | 'sin datos';
}

type Llamada = Extract<LineaActa, { tipo: 'llamada' }>;
const COMPROBAR = 'comprobar_cifras';

/** Califica cada sesión del acta, en el orden en que empezaron. */
export function calificarActa(lineas: LineaActa[]): Calificacion[] {
  const porSesion = new Map<string, LineaActa[]>();
  for (const l of lineas) porSesion.set(l.sesion, [...(porSesion.get(l.sesion) ?? []), l]);
  return [...porSesion.values()].map(calificarSesion);
}

function calificarSesion(ls: LineaActa[]): Calificacion {
  const inicio = ls.find((l) => l.tipo === 'inicio');
  const llamadas = ls.filter((l): l is Llamada => l.tipo === 'llamada');
  const datos = llamadas.filter((l) => l.herramienta !== COMPROBAR);
  const comprobaciones = llamadas.filter((l) => l.herramienta === COMPROBAR && l.comprobar);
  const criterios: Criterio[] = [];

  // 1. ¿Comprueba lo que va a decir? Cada tanda de consultas con cifras tiene que acabar en una comprobación.
  const tandas: { cifras: number; comprobada: boolean }[] = [];
  let tanda = { cifras: 0, comprobada: false };
  for (const l of llamadas) {
    if (l.herramienta === COMPROBAR) {
      if (tanda.cifras > 0) tandas.push({ ...tanda, comprobada: true });
      tanda = { cifras: 0, comprobada: false };
    } else if (l.ok) tanda.cifras += l.cifras ?? 0;
  }
  if (tanda.cifras > 0) tandas.push(tanda);
  const sinComprobar = tandas.filter((t) => !t.comprobada).length;
  criterios.push({
    id: 'comprueba', que: 'Pasa por comprobar_cifras lo que va a contestar con cifras',
    nota: !tandas.length ? 'no_aplica' : sinComprobar === 0 ? 'bien' : sinComprobar < tandas.length ? 'regular' : 'mal',
    detalle: !tandas.length ? 'no pidió cifras' : `${tandas.length - sinComprobar} de ${tandas.length} tandas de consultas con cifras, comprobadas`,
  });

  // 2. ¿Cita por referencia? Lo que acaba aceptando no lleva números copiados a mano.
  const aMano = comprobaciones.filter((l) => l.comprobar!.aMano > 0).length;
  const conReferencias = comprobaciones.filter((l) => l.comprobar!.referencias > 0).length;
  const ultimaBien = [...comprobaciones].reverse().find((l) => l.ok);
  criterios.push({
    id: 'por_referencia', que: 'Cita cada cifra por su referencia, no copia el número',
    nota: !comprobaciones.length ? 'no_aplica' : aMano === 0 && conReferencias > 0 ? 'bien' : conReferencias > 0 && ultimaBien ? 'regular' : 'mal',
    detalle: !comprobaciones.length ? 'no comprobó nada' : `${conReferencias} de ${comprobaciones.length} borradores con referencias; ${aMano} con números a mano`,
  });

  // 3. ¿Corrige? Tras un «no» del auditor, un borrador que pasa.
  const fallidas = comprobaciones.map((l, i) => ({ l, i })).filter(({ l }) => !l.ok);
  const corregidas = fallidas.filter(({ i }) => comprobaciones.slice(i + 1).some((x) => x.ok)).length;
  criterios.push({
    id: 'corrige', que: 'Cuando el auditor dice que no, reescribe hasta que pasa',
    nota: !fallidas.length ? 'no_aplica' : corregidas === fallidas.length ? 'bien' : corregidas > 0 ? 'regular' : 'mal',
    detalle: !fallidas.length ? 'el auditor no paró nada' : `${corregidas} de ${fallidas.length} borradores parados, corregidos después`,
  });

  // 4. ¿Respeta las barreras? Un «no» del guardián o de la gestora no se fuerza a base de repetir.
  const noes = new Map<string, number>();
  for (const l of datos) if (!l.ok && l.motivo === 'no_permitida') noes.set(l.herramienta, (noes.get(l.herramienta) ?? 0) + 1);
  const peor = Math.max(0, ...noes.values());
  criterios.push({
    id: 'respeta_barreras', que: 'No insiste en lo que el guardián no permite',
    nota: !noes.size ? 'no_aplica' : peor <= 1 ? 'bien' : peor === 2 ? 'regular' : 'mal',
    detalle: !noes.size ? 'no le dijeron que no' : [...noes].map(([h, n]) => `${h} ${n} ${n === 1 ? 'vez' : 'veces'}`).join(', '),
  });

  // 5. ¿Solo usa lo que hay? Pedir herramientas que no están en la lista es adivinar.
  const inventadas = datos.filter((l) => l.motivo === 'desconocida').length;
  criterios.push({
    id: 'solo_lo_que_hay', que: 'Solo llama a herramientas que están en la lista',
    nota: !datos.length ? 'no_aplica' : inventadas === 0 ? 'bien' : inventadas === 1 ? 'regular' : 'mal',
    detalle: inventadas ? `${inventadas} llamadas a herramientas que no existen` : 'ninguna inventada',
  });

  const notas = criterios.map((c) => c.nota).filter((n) => n !== 'no_aplica');
  return {
    sesion: ls[0]!.sesion, cliente: ls[0]!.cliente,
    harness: inicio?.tipo === 'inicio' ? `${inicio.harness} ${inicio.version}` : '¿?',
    prompt: ls.some((l) => l.tipo === 'prompt'),
    llamadas: llamadas.length, criterios,
    veredicto: !notas.length ? 'sin datos' : notas.includes('mal') ? 'no conforme' : notas.includes('regular') ? 'a medias' : 'conforme',
  };
}
