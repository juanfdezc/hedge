import { beforeEach, expect, it } from 'vitest';
import type { HiloNuevo, PuertaHilos } from '../../src/herramientas';

/**
 * El contrato de los hilos cliente ↔ gestor (decisión 23): lo cumple quien los guarde, en memoria o en Postgres.
 * `crear` da una puerta vacía.
 */
export function contratoHilos(crear: () => PuertaHilos | Promise<PuertaHilos>) {
  let p: PuertaHilos;
  const consulta = (cliente = 'lucia-m', texto = 'Quiero hablar de mi fondo de deuda.'): HiloNuevo => ({ cliente, cartera: null, tipo: 'consulta', motivo: 'pide_gestor', texto });
  const cita = (cliente = 'lucia-m'): HiloNuevo => ({
    cliente, cartera: null, tipo: 'cita', motivo: 'cita', texto: 'Pide cita.',
    cita: { inicio: '2026-12-15T10:00', fin: '2026-12-15T10:30', modo: 'videollamada', tema: 'Mi plan', estado: 'pedida' },
  });
  const uno = async (id: string) => (await p.hilos()).find((h) => h.id === id)!;

  beforeEach(async () => {
    p = await crear();
  });

  it('un hilo nace nuevo, con el mensaje del cliente y su primer paso en el historial', async () => {
    const { id } = await p.abrirHilo(consulta());
    const h = await uno(id);
    expect(h).toMatchObject({ id, cliente: 'lucia-m', estado: 'nuevo', tipo: 'consulta' });
    expect(h.mensajes).toMatchObject([{ id: `${id}.1`, de: 'cliente', quien: 'lucia-m', texto: 'Quiero hablar de mi fondo de deuda.' }]);
    expect(h.historial).toMatchObject([{ estado: 'nuevo' }]);
    expect(h.creado).toBe(h.actualizado);
  });

  it('cada hilo tiene su id, también si se abren a la vez', async () => {
    const ids = (await Promise.all(Array.from({ length: 12 }, (_, i) => p.abrirHilo(consulta(i % 2 ? 'lucia-m' : 'pablo-r', `Mensaje ${i}`))))).map((x) => x.id);
    expect(new Set(ids).size).toBe(12);
    expect(await p.hilos()).toHaveLength(12);
  });

  it('nuevo → visto → respondido → confirmado, y cada paso queda en el historial con quién lo dio', async () => {
    const { id } = await p.abrirHilo(consulta());
    expect((await p.verHilo(id, 'marta-r'))?.estado).toBe('visto');
    // Verlo otra vez no añade pasos.
    expect((await p.verHilo(id, 'marta-r'))?.historial).toHaveLength(2);
    const r = await p.responderHilo(id, { quien: 'marta-r', texto: '  Lo vemos el lunes.  ' });
    expect(r?.estado).toBe('respondido');
    expect(r?.mensajes.at(-1)).toMatchObject({ id: `${id}.2`, de: 'gestor', quien: 'marta-r', texto: 'Lo vemos el lunes.' });
    const c = await p.confirmarHilo(id, { texto: 'Ya se ve en tu cartera.', fichero: 'extracto.csv', filas: [12, 13] });
    expect(c?.estado).toBe('confirmado');
    expect(c?.mensajes.at(-1)).toMatchObject({ de: 'faro', evidencia: { fichero: 'extracto.csv', filas: [12, 13] } });
    expect(c?.historial.map((x) => x.estado)).toEqual(['nuevo', 'visto', 'respondido', 'confirmado']);
    expect(c?.historial.map((x) => x.quien)).toEqual(['faro (por lucia-m)', 'marta-r', 'marta-r', 'faro (extracto extracto.csv)']);
  });

  it('contestar sin haberlo abierto pasa por visto; contestar uno confirmado no lo reabre', async () => {
    const { id } = await p.abrirHilo(consulta());
    expect((await p.responderHilo(id, { quien: 'marta-r', texto: 'Hola.' }))?.historial.map((x) => x.estado)).toEqual(['nuevo', 'visto', 'respondido']);
    await p.confirmarHilo(id, { texto: 'Hecho.', fichero: 'e.csv', filas: [1] });
    const despues = await p.responderHilo(id, { quien: 'marta-r', texto: 'Gracias.' });
    expect(despues?.estado).toBe('confirmado');
    expect(despues?.mensajes).toHaveLength(4);
  });

  it('lo que no procede devuelve null y no cambia nada', async () => {
    const { id } = await p.abrirHilo(consulta());
    expect(await p.verHilo('hilo-999', 'marta-r')).toBeNull();
    expect(await p.responderHilo('hilo-999', { quien: 'marta-r', texto: 'Hola' })).toBeNull();
    expect(await p.responderHilo(id, { quien: 'marta-r', texto: '   ' })).toBeNull();
    expect(await p.guardarBorrador('hilo-999', 'Borrador')).toBeNull();
    expect(await p.confirmarHilo('hilo-999', { texto: 'x', fichero: 'e.csv', filas: [] })).toBeNull();
    await p.confirmarHilo(id, { texto: 'Hecho.', fichero: 'e.csv', filas: [1] });
    // Confirmar dos veces: la segunda no hace nada.
    expect(await p.confirmarHilo(id, { texto: 'Otra vez.', fichero: 'e2.csv', filas: [2] })).toBeNull();
    const h = await uno(id);
    expect(h.mensajes).toHaveLength(2);
    expect(await p.hilos()).toHaveLength(1);
  });

  it('el borrador no cambia el estado ni lo ve el cliente, y se va al contestar', async () => {
    const { id } = await p.abrirHilo(consulta());
    const b = await p.guardarBorrador(id, 'Hola, Lucía: lo miramos.');
    expect(b).toMatchObject({ estado: 'nuevo', borrador: { texto: 'Hola, Lucía: lo miramos.' } });
    expect(await p.avisosCliente('lucia-m')).toEqual([]);
    expect((await p.responderHilo(id, { quien: 'marta-r', texto: 'Lo miramos.' }))?.borrador).toBeUndefined();
  });

  it('los hilos salen del más reciente al más antiguo, y de un cliente si se pide', async () => {
    const a = await p.abrirHilo(consulta('lucia-m'));
    const b = await p.abrirHilo(consulta('pablo-r'));
    await new Promise((r) => setTimeout(r, 5));
    await p.responderHilo(a.id, { quien: 'marta-r', texto: 'Hola.' });
    expect((await p.hilos()).map((h) => h.id)).toEqual([a.id, b.id]);
    expect((await p.hilos({ cliente: 'pablo-r' })).map((h) => h.id)).toEqual([b.id]);
    expect(await p.hilos({ cliente: 'nadie' })).toEqual([]);
    // Por estado, y solo los últimos abiertos: la consola no trae miles de hilos para quedarse con los que esperan.
    expect((await p.hilos({ estado: ['nuevo', 'visto'] })).map((h) => h.id)).toEqual([b.id]);
    expect((await p.hilos({ estado: ['respondido'], cliente: 'lucia-m' })).map((h) => h.id)).toEqual([a.id]);
    expect(await p.hilos({ estado: ['confirmado'] })).toEqual([]);
    expect((await p.hilos({ ultimos: 1 })).map((h) => h.id)).toEqual([b.id]);
  });

  it('al cliente le llegan los mensajes de su gestor y de Hedge, una vez; marcar los de otro no hace nada', async () => {
    const mio = await p.abrirHilo(consulta('lucia-m'));
    const suyo = await p.abrirHilo(consulta('pablo-r'));
    await p.responderHilo(mio.id, { quien: 'marta-r', texto: 'Para Lucía.' });
    await p.responderHilo(suyo.id, { quien: 'marta-r', texto: 'Para Pablo.' });
    const avisos = await p.avisosCliente('lucia-m');
    expect(avisos).toMatchObject([{ hilo: mio.id, de: 'gestor', texto: 'Para Lucía.' }]);
    // Pedirlos no los marca.
    expect(await p.avisosCliente('lucia-m')).toHaveLength(1);
    // Lucía no puede marcar el de Pablo.
    await p.marcarEntregados('lucia-m', (await p.avisosCliente('pablo-r')).map((m) => m.id));
    expect(await p.avisosCliente('pablo-r')).toHaveLength(1);
    await p.marcarEntregados('lucia-m', [...avisos.map((m) => m.id), 'no-existe', 'hilo-999.2']);
    expect(await p.avisosCliente('lucia-m')).toEqual([]);
    expect((await uno(mio.id)).mensajes.map((m) => m.entregado)).toEqual([undefined, true]);
  });

  it('un aviso de la gestora nace contestado y le llega al cliente; una respuesta compartida va dentro del mensaje', async () => {
    const a = await p.avisar({ gestor: 'marta-r', cliente: 'lucia-m', texto: 'El jueves hay comité.' });
    expect(await uno(a.id)).toMatchObject({ tipo: 'aviso', motivo: 'aviso', estado: 'respondido', cartera: null });
    const compartida = { recibo: 'r-1', pregunta: '¿Cómo voy?', texto: 'Bien.', cifras: [] } as never;
    const c = await p.compartir({ gestor: 'marta-r', cliente: 'lucia-m', texto: 'Mira esto.', compartida });
    expect(await uno(c.id)).toMatchObject({ motivo: 'compartida', mensajes: [{ de: 'gestor', compartida: { recibo: 'r-1' } }] });
    expect((await p.avisosCliente('lucia-m')).map((m) => m.texto)).toEqual(['El jueves hay comité.', 'Mira esto.']);
  });

  it('una cita pedida se confirma (con un enlace de videollamada de verdad) o se propone otra hora, una sola vez', async () => {
    const { id } = await p.abrirHilo(cita());
    // Un enlace cualquiera no confirma nada.
    expect(await p.decidirCita(id, { quien: 'marta-r', decision: 'confirmar', texto: 'Hecho.', enlace: 'https://malo.example/reunion' })).toBeNull();
    expect(await p.decidirCita(id, { quien: 'marta-r', decision: 'confirmar', texto: '  ' })).toBeNull();
    expect((await uno(id)).cita?.estado).toBe('pedida');
    const ok = await p.decidirCita(id, { quien: 'marta-r', decision: 'confirmar', texto: 'Nos vemos.', enlace: 'https://meet.google.com/abc-defg-hij' });
    expect(ok).toMatchObject({ estado: 'respondido', cita: { estado: 'confirmada', enlace: 'https://meet.google.com/abc-defg-hij' } });
    expect(ok?.mensajes.at(-1)).toMatchObject({ de: 'gestor', texto: 'Nos vemos.' });
    // Ya decidida: no se decide otra vez.
    expect(await p.decidirCita(id, { quien: 'marta-r', decision: 'otra_hora', texto: 'Mejor el martes.' })).toBeNull();
    const otra = await p.abrirHilo(cita('pablo-r'));
    expect((await p.decidirCita(otra.id, { quien: 'marta-r', decision: 'otra_hora', texto: 'Mejor el martes.' }))?.cita).toMatchObject({ estado: 'otra_hora' });
    // Un hilo que no es una cita no se decide.
    const sin = await p.abrirHilo(consulta());
    expect(await p.decidirCita(sin.id, { quien: 'marta-r', decision: 'confirmar', texto: 'Hecho.' })).toBeNull();
  });

  it('lo que se lee es una copia: cambiarla no cambia el hilo', async () => {
    const { id } = await p.abrirHilo(consulta());
    const h = await uno(id);
    h.estado = 'confirmado';
    h.mensajes.push({ id: 'x', de: 'gestor', quien: 'nadie', texto: 'colado', cuando: '' });
    const visto = (await p.verHilo(id, 'marta-r'))!;
    visto.mensajes[0]!.texto = 'cambiado';
    const ahora = await uno(id);
    expect(ahora.estado).toBe('visto');
    expect(ahora.mensajes).toHaveLength(1);
    expect(ahora.mensajes[0]!.texto).toBe('Quiero hablar de mi fondo de deuda.');
    expect(await p.avisosCliente('lucia-m')).toEqual([]);
  });

  it('dos que contestan a la vez no se pisan: quedan los dos mensajes, cada uno con su id', async () => {
    const { id } = await p.abrirHilo(consulta());
    await Promise.all([p.responderHilo(id, { quien: 'marta-r', texto: 'Uno.' }), p.responderHilo(id, { quien: 'otra-g', texto: 'Dos.' }), p.confirmarHilo(id, { texto: 'Hecho.', fichero: 'e.csv', filas: [1] })]);
    const h = await uno(id);
    expect(h.mensajes).toHaveLength(4);
    expect(new Set(h.mensajes.map((m) => m.id)).size).toBe(4);
    expect(h.estado).toBe('confirmado');
  });
}
