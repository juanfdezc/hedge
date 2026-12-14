/**
 * Un proceso aparte que hace lo que hace una instancia de la web con una pregunta de Lucía (tests/procesos.test.ts):
 * entra por la plataforma de Postgres, toma su conversación, contesta con una respuesta fija y cierra el turno entero.
 * Con `muere`, se mata a sí mismo justo antes de cerrar, como una instancia que se cae a mitad.
 *
 *   tsx tests/ayuda/proceso-turno.ts <dirección> <espacio> <cierra|muere> <ms de espera tras tomarla>
 */
import { responderPlantilla } from '../../src/agente';
import { conectar } from '../../src/plataforma/base';
import { plataformaEnPostgres } from '../../src/plataforma/hedge-postgres';
import { originalesEnMemoria } from '../../src/plataforma/originales';

const [direccion, espacio, modo, espera] = process.argv.slice(2) as [string, string, 'cierra' | 'muere', string];
const app = conectar(direccion, { max: 2, como: 'faro_app' });
const h = plataformaEnPostgres({ app, originales: originalesEnMemoria(), espacio }).para({ espacio, persona: 'lucia-m' });
const decir = (x: unknown) => process.stdout.write(`${JSON.stringify(x)}\n`);

const turno = await h.conversaciones.tomar('lucia-m');
if (!turno) {
  decir({ tomado: false });
} else {
  decir({ tomado: true, id: turno.id });
  await new Promise((r) => setTimeout(r, Number(espera)));
  const r = await responderPlantilla(turno.conv, 'costes', { datos: h.datos, cliente: 'lucia-m', hoy: '2026-12-14' });
  if (modo === 'muere') process.kill(process.pid, 'SIGKILL');
  const pregunta = '¿Cuánto me cuestan mis fondos?';
  const ok = await h.cerrarTurno(turno, {
    cierre: { visto: { cuando: new Date().toISOString(), pregunta, vista: { texto: r.texto, proceso: process.pid } }, consultas: r.traza.llamadas.map((l) => l.nombre) },
    recibo: { recibo: r.recibo!, pregunta },
    cumplimiento: { quien: { cliente: 'lucia-m' }, pregunta, respuesta: r },
  });
  decir({ cerrado: ok });
}
await app.end({ timeout: 2 });
