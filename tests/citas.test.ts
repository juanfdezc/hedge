import { beforeEach, describe, expect, it } from 'vitest';
import { type Llamar, nuevaConversacion, responderCliente, responderPlantilla } from '../src/agente';
import { auditar } from '../src/agente/auditor';
import { agendaDeFichero, aUtc, citaIcs, DatosLocales, diasDeAtencion, ejecutarHerramienta, ejecutarHerramientaGestor, huecosLibres } from '../src/herramientas';

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const sinModelo: Llamar = async () => {
  throw new Error('ha llamado al modelo');
};
const HOY = '2026-12-12'; // sábado
const op = (cliente: string) => ({ datos, cliente, hoy: HOY, llamar: sinModelo });

describe('la agenda', () => {
  const a = { horario: { 1: ['09:00-11:00'], 2: ['16:00-17:00'], 5: ['09:00-10:00'] }, festivos: ['2026-12-15'], duracionMin: 30 };
  it('salta fines de semana, días sin horario y festivos', () => {
    expect(diasDeAtencion(a, '2026-12-12', 3)).toEqual(['2026-12-14', '2026-12-18', '2026-12-21']);
  });
  it('trocea el horario y quita lo que pisa algo ocupado', () => {
    const [d] = huecosLibres(a, ['2026-12-14'], [{ inicio: '2026-12-14T09:15', fin: '2026-12-14T10:00' }]);
    expect(d!.huecos.map((h) => h.inicio.slice(11))).toEqual(['10:00', '10:30']);
  });
  it('lo semanal se repite cada semana y las horas pasan a UTC con el cambio de hora', async () => {
    const ag = agendaDeFichero({ fuente: '', gestor: 'g', nombre: 'G', zona: 'Europe/Madrid', duracionMin: 30, horario: {}, festivos: [], semanal: [{ dia: 1, de: '09:00', a: '10:00' }], fechas: [] });
    expect(await ag.ocupado('2026-12-14', '2026-12-21')).toEqual([{ inicio: '2026-12-14T09:00', fin: '2026-12-14T10:00' }, { inicio: '2026-12-21T09:00', fin: '2026-12-21T10:00' }]);
    expect(aUtc('2026-12-14T10:30', 'Europe/Madrid').toISOString()).toBe('2026-12-14T09:30:00.000Z');
    expect(aUtc('2027-07-05T10:30', 'Europe/Madrid').toISOString()).toBe('2027-07-05T08:30:00.000Z');
  });
});

describe('citas con la gestora', () => {
  const ctx = (cliente: string) => ({ datos, cliente, hoy: HOY });

  it('huecos_gestor: desde el lunes, sin las horas ocupadas y sin decir qué hay en ellas', async () => {
    const r = await ejecutarHerramienta('huecos_gestor', {}, ctx('lucia-m'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const d = r.datos as any;
    expect(d.gestor).toBe('Marta R.');
    expect(d.dias.map((x: any) => x.dia)).toEqual(['lunes 14/12', 'martes 15/12', 'miércoles 16/12']);
    // El lunes, la reunión de equipo de 9:00 a 10:30 y la visita de 12:00 a 13:00 están ocupadas.
    expect(d.dias[0].huecos.map((h: any) => h.hora)).toEqual(['10:30', '11:00', '11:30', '13:00', '13:30', '16:00', '16:30', '17:00', '17:30']);
    // El 16/12 hay comité por la mañana.
    expect(d.dias[2].huecos.every((h: any) => h.hora >= '14:00')).toBe(true);
    expect(JSON.stringify(d)).not.toMatch(/Reunión de equipo|Visita|Comité/);
  });

  it('Diego invierte por su cuenta: no tiene gestor ni agenda', async () => {
    const r = await ejecutarHerramienta('huecos_gestor', {}, ctx('diego-s'));
    expect(r.ok).toBe(false);
  });

  it('elegir una hora, decir el tema y la gestora confirma: sin modelo de principio a fin', async () => {
    const conv = nuevaConversacion();
    const horas = await responderPlantilla(conv, 'cita', op('lucia-m'));
    expect(horas.auditoria.ok, horas.texto).toBe(true);
    expect(horas.texto).toContain('**Lunes 14/12:** 10:30, 11:00, 11:30, 13:00, 13:30, 16:00, 16:30, 17:00…');
    expect(conv.opciones?.slice(0, 2)).toEqual([{ texto: 'Lunes 14/12, 10:30', plantilla: 'cita:2026-12-14T10:30' }, { texto: 'Lunes 14/12, 16:00', plantilla: 'cita:2026-12-14T16:00' }]);

    const hora = await responderPlantilla(conv, 'cita:2026-12-14T10:30', { ...op('lucia-m'), pregunta: 'Lunes 14/12, 10:30' });
    expect(hora.texto).toMatch(/^\*\*Lunes 14\/12 a las 10:30\*\* con Marta R\., 30 minutos\./);
    expect(conv.pendiente).toEqual({ tipo: 'cita', inicio: '2026-12-14T10:30' });

    const pedida = await responderCliente(conv, 'Quiero hablar de mis comisiones, mejor por teléfono', op('lucia-m'));
    expect(pedida.auditoria.ok, pedida.texto).toBe(true);
    expect(pedida.texto).toContain('una cita **el lunes 14/12 a las 10:30**, por teléfono, para hablar de «Quiero hablar de mis comisiones, mejor por teléfono»');
    expect(conv.pendiente).toBeUndefined();
    const [h] = await datos.hilos({ cliente: 'lucia-m' });
    expect(h).toMatchObject({ tipo: 'cita', estado: 'nuevo', cita: { inicio: '2026-12-14T10:30', fin: '2026-12-14T11:00', modo: 'telefono', estado: 'pedida' } });

    // La hora ya no está libre para nadie, y Lucía no puede pedir otra mientras espera.
    const otra = await ejecutarHerramienta('huecos_gestor', {}, ctx('pablo-r'));
    expect(otra.ok && (otra.datos as any).dias[0].huecos.map((x: any) => x.hora)).not.toContain('10:30');
    const repite = await responderPlantilla(nuevaConversacion(), 'cita', op('lucia-m'));
    expect(repite.texto).toMatch(/Ya le has pedido una cita a Marta R\. el lunes 14\/12 a las 10:30/);

    // La gestora la ve en sus citas y la confirma; la respuesta le llega a Lucía y se puede añadir al calendario.
    const citas = await ejecutarHerramientaGestor('mis_citas', {}, { datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r'], hoy: HOY });
    expect(citas.ok && (citas.datos as any).citas).toEqual([expect.objectContaining({ cliente: 'lucia-m', cuando: 'el lunes 14/12 a las 10:30', modo: 'por teléfono', estado: 'por confirmar' })]);
    const hecho = await datos.decidirCita(h!.id, { quien: 'marta-r', decision: 'confirmar', texto: 'Confirmada. Te llamo el lunes a las 10:30.' });
    expect(hecho?.cita?.estado).toBe('confirmada');
    expect(hecho?.estado).toBe('respondido');
    expect((await datos.avisosCliente('lucia-m')).map((m) => m.texto)).toEqual(['Confirmada. Te llamo el lunes a las 10:30.']);
    const ics = citaIcs(hecho!, { nombre: 'Marta R.', zona: 'Europe/Madrid' });
    expect(ics).toContain('DTSTART:20261214T093000Z');
    expect(ics).toContain('DTEND:20261214T100000Z');
    expect(ics).toContain('SUMMARY:Cita con Marta R. (por teléfono)');
  });

  it('si la gestora propone otra hora, la hora queda libre y Lucía puede pedir otra', async () => {
    const r = await ejecutarHerramienta('pedir_cita', { inicio: '2026-12-15T09:00', tema: 'El traspaso al fondo de deuda' }, ctx('lucia-m'));
    expect(r.ok).toBe(true);
    const [h] = await datos.hilos({ cliente: 'lucia-m' });
    await datos.decidirCita(h!.id, { quien: 'marta-r', decision: 'otra_hora', texto: '¿Te va bien el martes a las 12:00?' });
    const libre = await ejecutarHerramienta('huecos_gestor', {}, ctx('lucia-m'));
    expect(libre.ok && (libre.datos as any).dias[1].huecos.map((x: any) => x.hora)).toContain('09:00');
    expect(libre.ok && (libre.datos as any).yaPedida).toBeUndefined();
  });

  it('pedir_cita no acepta una hora ocupada, pasada o inventada', async () => {
    for (const inicio of ['2026-12-14T09:00', '2026-12-11T10:30', '2026-12-14T10:10']) {
      const r = await ejecutarHerramienta('pedir_cita', { inicio, tema: 'Revisar mi cartera' }, ctx('lucia-m'));
      expect(r.ok, inicio).toBe(false);
    }
  });

  it('un «no» después de elegir la hora no pide nada; otro botón tampoco', async () => {
    const conv = nuevaConversacion();
    await responderPlantilla(conv, 'cita:2026-12-14T10:30', op('lucia-m'));
    const no = await responderCliente(conv, 'No, déjalo', op('lucia-m'));
    expect(no.texto).toMatch(/no le pido nada/);
    expect(await datos.hilos({ cliente: 'lucia-m' })).toEqual([]);
    await responderPlantilla(conv, 'cita:2026-12-14T10:30', op('lucia-m'));
    const otra = await responderCliente(conv, '¿Cómo voy?', op('lucia-m'));
    expect(otra.texto).toContain('28.910,04 €');
    expect(await datos.hilos({ cliente: 'lucia-m' })).toEqual([]);
  });

  it('«quiero una cita» escrito se reconoce sin modelo; el auditor deja pasar horas y minutos', async () => {
    const r = await responderCliente(nuevaConversacion(), '¿Cuándo me puede atender mi gestora?', op('lucia-m'));
    expect(r.texto).toMatch(/horas libres de \*\*Marta R\.\*\*/);
    expect(auditar('A las 10:30 durante 30 minutos.', { cifras: [], datos: [], usuario: [] }).ok).toBe(true);
  });
});

describe('el enlace de la videollamada (decisión 81)', () => {
  it('solo https, sin credenciales y de un servicio de videollamada', async () => {
    const { enlaceVideollamada } = await import('../src/herramientas');
    expect(enlaceVideollamada(' https://meet.google.com/abc-defg-hij ')).toEqual({ enlace: 'https://meet.google.com/abc-defg-hij', servicio: 'meet.google.com' });
    expect(enlaceVideollamada('https://empresa.zoom.us/j/123456')).toMatchObject({ servicio: 'empresa.zoom.us' });
    expect(enlaceVideollamada('https://teams.microsoft.com/l/meetup-join/x')).toMatchObject({ servicio: 'teams.microsoft.com' });
    for (const malo of ['http://meet.google.com/abc', 'https://meet.google.com.malo.example/abc', 'https://malo.example/meet.google.com', 'https://usuario:clave@meet.google.com/abc', 'javascript:alert(1)', 'meet.google.com/abc', 'https://meet.google.com/a b', '']) {
      expect('error' in enlaceVideollamada(malo), malo).toBe(true);
    }
    // La entidad puede dar sus servicios.
    expect(enlaceVideollamada('https://video.banco.example/sala/1', ['video.banco.example'])).toMatchObject({ servicio: 'video.banco.example' });
  });

  it('la gestora confirma con el enlace: el cliente lo recibe en sus mensajes y en el fichero de calendario', async () => {
    const d = await DatosLocales.crear();
    const c = { datos: d, cliente: 'lucia-m', hoy: HOY };
    const r = await ejecutarHerramienta('pedir_cita', { inicio: '2026-12-14T10:30', modo: 'videollamada', tema: 'Revisar mi cartera' }, c);
    expect(r.ok).toBe(true);
    const id = (await d.hilos({ cliente: 'lucia-m' }))[0]!.id;
    // Un enlace cualquiera no confirma nada: la cita sigue pedida.
    expect(await d.decidirCita(id, { quien: 'marta-r', decision: 'confirmar', texto: 'Hecho.', enlace: 'https://malo.example/entra' })).toBeNull();
    expect((await d.hilos({ cliente: 'lucia-m' }))[0]!.cita).toMatchObject({ estado: 'pedida' });
    const h = await d.decidirCita(id, { quien: 'marta-r', decision: 'confirmar', texto: 'Confirmada. Te dejo el enlace.', enlace: 'https://meet.google.com/abc-defg-hij' });
    expect(h?.cita).toMatchObject({ estado: 'confirmada', enlace: 'https://meet.google.com/abc-defg-hij' });
    const m = await ejecutarHerramienta('mensajes_gestor', {}, c);
    expect((m as any).datos.hilos[0].cita).toMatchObject({ estado: 'confirmada', modo: 'por videollamada', enlace: 'https://meet.google.com/abc-defg-hij' });
    const ics = citaIcs(h!, (await d.agendaGestor('lucia-m'))!);
    expect(ics).toContain('URL:https://meet.google.com/abc-defg-hij');
    expect(ics).toContain('LOCATION:https://meet.google.com/abc-defg-hij');
    // La gestora lo ve en sus citas.
    const mias = await ejecutarHerramientaGestor('mis_citas', {}, { datos: d, gestor: 'marta-r', clientes: ['lucia-m'], hoy: HOY });
    expect((mias as any).datos.citas[0].enlace).toBe('https://meet.google.com/abc-defg-hij');
    // Sin enlace, la cita se confirma igual y el .ics no inventa ninguno.
    const d2 = await DatosLocales.crear();
    await ejecutarHerramienta('pedir_cita', { inicio: '2026-12-14T10:30', modo: 'videollamada', tema: 'Revisar mi cartera' }, { ...c, datos: d2 });
    const h2 = await d2.decidirCita((await d2.hilos({ cliente: 'lucia-m' }))[0]!.id, { quien: 'marta-r', decision: 'confirmar', texto: 'Confirmada.' });
    expect(h2?.cita?.enlace).toBeUndefined();
    expect(citaIcs(h2!, (await d2.agendaGestor('lucia-m'))!)).not.toMatch(/URL:|LOCATION:/);
  });
});
