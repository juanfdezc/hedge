import { z } from 'zod';
import { type AgendaGestor, type CitaHilo, type ContextoResuelto, definir, ErrorHerramienta, type Franja, type Hilo, type ModoCita } from './tipos';

/**
 * Citas con el gestor (decisión 47). Faro enseña las horas libres de su agenda y, cuando el cliente elige una y dice el tema,
 * se la pide en un hilo. No reserva nada: la cita existe cuando el gestor la confirma. Las horas van en hora local de la
 * agenda («AAAA-MM-DDTHH:MM»), que se comparan como texto.
 */

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const MODOS: Record<ModoCita, string> = { videollamada: 'por videollamada', telefono: 'por teléfono', oficina: 'en la oficina' };

const diaSemana = (fecha: string) => new Date(`${fecha}T12:00:00Z`).getUTCDay();
const sumarDias = (fecha: string, n: number) => new Date(Date.parse(`${fecha}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const aMin = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const aHora = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** «lunes 14/12». */
export const diaTexto = (fecha: string) => `${DIAS[diaSemana(fecha)]} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
/** «el lunes 14/12 a las 10:30». */
export const cuandoTexto = (inicio: string) => `el ${diaTexto(inicio.slice(0, 10))} a las ${inicio.slice(11, 16)}`;

/** Los días de atención a partir de `desde` (incluido): ni fines de semana sin horario ni festivos. */
export function diasDeAtencion(a: Pick<AgendaGestor, 'horario' | 'festivos'>, desde: string, cuantos: number): string[] {
  const dias: string[] = [];
  for (let i = 0, f = desde; dias.length < cuantos && i < 60; i++, f = sumarDias(f, 1)) {
    const dia = String(diaSemana(f) || 7);
    if (a.horario[dia]?.length && !a.festivos.includes(f)) dias.push(f);
  }
  return dias;
}

/** Las horas libres de cada día: tramos de su duración dentro del horario que no pisan nada ocupado. */
export function huecosLibres(a: Pick<AgendaGestor, 'horario' | 'festivos' | 'duracionMin'>, dias: string[], ocupado: Franja[]): { fecha: string; huecos: Franja[] }[] {
  return dias.map((fecha) => {
    const huecos: Franja[] = [];
    for (const tramo of a.horario[String(diaSemana(fecha) || 7)] ?? []) {
      const [de, hasta] = tramo.split('-') as [string, string];
      for (let m = aMin(de); m + a.duracionMin <= aMin(hasta); m += a.duracionMin) {
        const h = { inicio: `${fecha}T${aHora(m)}`, fin: `${fecha}T${aHora(m + a.duracionMin)}` };
        if (!ocupado.some((o) => o.inicio < h.fin && h.inicio < o.fin)) huecos.push(h);
      }
    }
    return { fecha, huecos };
  });
}

const hoyDe = (ctx: { hoy?: string }) => ctx.hoy ?? new Date().toISOString().slice(0, 10);

/** Las citas pedidas o confirmadas de cualquier cliente ocupan la hora (sin decir de quién son). */
const citasVivas = (hilos: Hilo[]): (CitaHilo & { hilo: Hilo })[] =>
  hilos.flatMap((h) => (h.cita && h.cita.estado !== 'otra_hora' ? [{ ...h.cita, hilo: h }] : []));

async function agendaDe(ctx: ContextoResuelto): Promise<AgendaGestor> {
  const a = await ctx.datos.agendaGestor?.(ctx.ficha.alias);
  if (!a) throw new ErrorHerramienta('no_encontrada', 'La entidad no comparte la agenda de tu gestor, así que no puedo ver sus horas libres. Puedo pasarle un mensaje para que te proponga una.');
  return a;
}

/** Las horas libres de los próximos días de atención, a partir de mañana (o de `desde`, si es más tarde). */
async function libres(ctx: ContextoResuelto, a: AgendaGestor, dias: number, desde?: string) {
  const manana = sumarDias(hoyDe(ctx), 1);
  const lista = diasDeAtencion(a, desde && desde > manana ? desde : manana, dias);
  if (!lista.length) return [];
  const ocupado = [...await a.ocupado(lista[0]!, lista.at(-1)!), ...citasVivas(await ctx.datos.hilos())];
  return huecosLibres(a, lista, ocupado);
}

export const huecosGestor = definir({
  nombre: 'huecos_gestor',
  descripcion:
    'Las horas libres de la agenda de su gestor en los próximos días de atención, a partir de mañana, para pedirle una cita (citas de duración fija). Para "quiero hablar con mi gestora", "¿cuándo me puede atender?" o "¿tiene hueco la semana que viene?". Solo dice si una hora está libre; nunca qué tiene el gestor.',
  entrada: z.object({
    dias: z.number().int().min(1).max(10).optional().describe('Días de atención que mirar (3 si no se dice)'),
    desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Primer día que mirar (AAAA-MM-DD), por ejemplo el lunes de la semana que viene'),
  }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  soloBancaPrivada: true,
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const a = await agendaDe(ctx);
    const dias = await libres(ctx, a, e.dias ?? 3, e.desde);
    const pendiente = citasVivas(await ctx.datos.hilos({ cliente: ctx.ficha.alias })).find((c) => c.estado === 'pedida');
    return {
      datos: {
        gestor: a.nombre, duracionMin: a.duracionMin, zona: a.zona, modos: Object.keys(MODOS),
        dias: dias.map((d) => ({ fecha: d.fecha, dia: diaTexto(d.fecha), huecos: d.huecos.map((h) => ({ inicio: h.inicio, hora: h.inicio.slice(11, 16) })) })),
        ...(pendiente ? { yaPedida: { inicio: pendiente.inicio, cuando: cuandoTexto(pendiente.inicio), tema: pendiente.tema } } : {}),
        fuente: a.fuente,
      },
      cifras: [],
      avisos: [
        'Son las horas libres de su agenda ahora mismo. Pedir una no la reserva: la cita existe cuando el gestor la confirma, y su respuesta llega al chat.',
        ...(pendiente ? [`Ya tiene una cita pedida ${cuandoTexto(pendiente.inicio)} que el gestor aún no ha confirmado: no se puede pedir otra hasta que conteste.`] : []),
      ],
    };
  },
});

export const pedirCita = definir({
  nombre: 'pedir_cita',
  descripcion:
    'Pide al gestor una cita en una hora libre que haya dado huecos_gestor, con el tema que el cliente quiere hablar y cómo (videollamada, teléfono u oficina). Abre un hilo con el gestor: no reserva nada hasta que él la confirme. Úsala solo cuando el cliente haya elegido la hora y dicho el tema.',
  entrada: z.object({
    inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).describe('La hora elegida, tal como la da huecos_gestor (AAAA-MM-DDTHH:MM)'),
    tema: z.string().min(3).max(300).describe('De qué quiere hablar, con sus palabras, sin datos personales'),
    modo: z.enum(['videollamada', 'telefono', 'oficina']).optional().describe('Videollamada si no lo dice'),
  }),
  servicios: ['asesorada', 'no_asesorada', 'discrecional'],
  soloBancaPrivada: true,
  porCartera: 'opcional',
  async ejecutar(e, ctx) {
    const a = await agendaDe(ctx);
    const ya = citasVivas(await ctx.datos.hilos({ cliente: ctx.ficha.alias })).find((c) => c.estado === 'pedida');
    if (ya) throw new ErrorHerramienta('entrada_invalida', `Ya tienes una cita pedida ${cuandoTexto(ya.inicio)} que ${a.nombre} aún no ha confirmado. Cuando conteste, podrás pedir otra.`);
    const dias = await libres(ctx, a, 15);
    const hueco = dias.flatMap((d) => d.huecos).find((h) => h.inicio === e.inicio);
    if (!hueco) throw new ErrorHerramienta('entrada_invalida', `${e.inicio.replace('T', ' ')} no es una hora libre de ${a.nombre}. Mira sus horas libres con huecos_gestor.`);
    const modo = e.modo ?? 'videollamada';
    const cita: CitaHilo = { inicio: hueco.inicio, fin: hueco.fin, modo, tema: e.tema.trim(), estado: 'pedida' };
    const texto = `Quiere una cita ${cuandoTexto(cita.inicio)} (${a.duracionMin} minutos, ${MODOS[modo]}). Tema: «${cita.tema}».`;
    const { id } = await ctx.datos.abrirHilo({ cliente: ctx.ficha.alias, cartera: null, tipo: 'cita', motivo: 'cita', texto, cita });
    return {
      datos: { hilo: id, estado: 'pedida', gestor: a.nombre, inicio: cita.inicio, fin: cita.fin, cuando: cuandoTexto(cita.inicio), duracionMin: a.duracionMin, modo, tema: cita.tema },
      cifras: [],
      avisos: [`No es una cita hasta que ${a.nombre} la confirme. Su respuesta le llegará al chat; si no le va bien, le propondrá otra hora.`],
    };
  },
});

/** La agenda en un fichero (la demo): un horario, lo que se repite cada semana y fechas sueltas. */
export interface AgendaFichero {
  fuente: string;
  gestor: string;
  nombre: string;
  zona: string;
  duracionMin: number;
  horario: Record<string, string[]>;
  festivos: string[];
  semanal: { dia: number; de: string; a: string; que?: string }[];
  fechas: { inicio: string; fin: string; que?: string }[];
}

export function agendaDeFichero(f: AgendaFichero): AgendaGestor {
  return {
    gestor: f.gestor, nombre: f.nombre, fuente: f.fuente, zona: f.zona, duracionMin: f.duracionMin, horario: f.horario, festivos: f.festivos,
    async ocupado(desde, hasta) {
      const fuera: Franja[] = f.fechas.filter((x) => x.fin.slice(0, 10) >= desde && x.inicio.slice(0, 10) <= hasta).map((x) => ({ inicio: x.inicio, fin: x.fin }));
      for (let d = desde; d <= hasta; d = sumarDias(d, 1)) {
        for (const s of f.semanal.filter((x) => x.dia === (diaSemana(d) || 7))) fuera.push({ inicio: `${d}T${s.de}`, fin: `${d}T${s.a}` });
      }
      return fuera;
    },
  };
}

/** Una hora local de una zona («2026-12-14T10:30», «Europe/Madrid») en UTC, para el fichero de calendario. */
export function aUtc(local: string, zona: string): Date {
  const comoUtc = Date.parse(`${local}:00Z`);
  const desfase = (t: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`) - t;
  };
  // Dos pasadas: el desfase de la hora estimada corrige el cambio de hora.
  const t1 = comoUtc - desfase(comoUtc);
  return new Date(comoUtc - desfase(t1));
}

/** Los servicios de videollamada cuyo enlace puede llevar una cita. La entidad puede dar los suyos. */
export const SERVICIOS_VIDEOLLAMADA = ['meet.google.com', 'teams.microsoft.com', 'teams.live.com', 'zoom.us', 'webex.com', 'whereby.com'];

/**
 * El enlace de la videollamada de una cita (decisión 81). Lo pone la gestora o el calendario de la entidad, nunca Hedge
 * ni el modelo. Solo https, sin usuario ni contraseña dentro, y de un servicio de videollamada: así un enlace cualquiera
 * no llega al cliente con la firma de su gestora.
 */
export function enlaceVideollamada(texto: string, servicios: string[] = SERVICIOS_VIDEOLLAMADA): { enlace: string; servicio: string } | { error: string } {
  const t = texto.trim();
  if (!t || t.length > 300 || /\s/.test(t)) return { error: 'El enlace de la videollamada no vale: pega solo la dirección, sin espacios.' };
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return { error: 'El enlace de la videollamada no es una dirección web.' };
  }
  if (u.protocol !== 'https:' || u.username || u.password) return { error: 'El enlace de la videollamada tiene que empezar por https:// y no llevar usuario ni contraseña.' };
  const servicio = servicios.find((s) => u.hostname === s || u.hostname.endsWith(`.${s}`));
  if (!servicio) return { error: `El enlace tiene que ser de un servicio de videollamada (${servicios.slice(0, 3).join(', ')}…).` };
  return { enlace: u.toString(), servicio: u.hostname };
}

/** La cita como fichero de calendario (.ics), para añadirla a cualquier calendario. `con`: con quién es, según quién la descarga. Si la gestora puso el enlace de la videollamada, va dentro. */
export function citaIcs(h: Hilo, a: Pick<AgendaGestor, 'nombre' | 'zona'>, con: string = a.nombre): string {
  const c = h.cita!;
  const ics = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const escapar = (t: string) => t.replace(/[\\;,]/g, (x) => `\\${x}`).replace(/\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hedge//Citas//ES', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${h.id}@faro`,
    `DTSTAMP:${ics(new Date(h.actualizado))}`,
    `DTSTART:${ics(aUtc(c.inicio, a.zona))}`,
    `DTEND:${ics(aUtc(c.fin, a.zona))}`,
    `SUMMARY:${escapar(`Cita con ${con} (${MODOS[c.modo]})`)}`,
    `DESCRIPTION:${escapar(`Tema: ${c.tema}${c.enlace ? `\nVideollamada: ${c.enlace}` : ''}`)}`,
    ...(c.enlace ? [`LOCATION:${escapar(c.enlace)}`, `URL:${c.enlace}`] : []),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
