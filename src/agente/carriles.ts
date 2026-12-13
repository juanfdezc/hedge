import { type Conversacion, type OpcionesAgente, type OpcionesGestor, type Respuesta, responder, responderGestor } from './bucle';
import { reconocerBoton, reconocerPregunta } from './intencion';
import { plantillaValida, responderPlantilla, responderPlantillaGestor, responderTemaCita, sugerenciasCliente, sugerenciasGestora } from './plantillas';

/**
 * Lo que el cliente escribe, por el carril que toca. Si el código reconoce la pregunta (ver `intencion.ts`), la responde una
 * plantilla con las herramientas, sin modelo: exacta, inmediata y gratis. Si no, va a Claude. En los dos casos, el mismo
 * guardián y el mismo auditor. Es lo que usan la web y `pnpm chat`.
 */
export async function responderCliente(conv: Conversacion, pregunta: string, op: OpcionesAgente): Promise<Respuesta> {
  const ficha = await op.datos.cliente(op.cliente);
  if (ficha) {
    // Después de elegir una hora, lo que escribe es el tema de la cita (salvo que pulse otro botón).
    const pendiente = conv.pendiente;
    delete conv.pendiente;
    const boton = reconocerBoton(pregunta, sugerenciasCliente(ficha));
    if (pendiente?.tipo === 'cita' && !boton) return responderTemaCita(conv, pregunta, pendiente.inicio, { ...op, pregunta });
    const plantilla = boton ?? reconocerPregunta(pregunta, (id) => plantillaValida(id, ficha), conv);
    if (plantilla) return responderPlantilla(conv, plantilla, { ...op, pregunta });
  }
  const r = await responder(conv, pregunta, op);
  conv.carril = 'modelo';
  delete conv.oferta;
  delete conv.opciones;
  delete conv.pendiente;
  return r;
}

/**
 * Lo que escribe la gestora. Si es, tal cual, la pregunta de uno de sus botones («¿Cómo están las señales del comité?»), la
 * responde la plantilla, sin modelo, como si lo hubiera pulsado. Lo demás, al modelo.
 */
export async function responderGestora(conv: Conversacion, pregunta: string, op: OpcionesGestor): Promise<Respuesta> {
  const boton = reconocerBoton(pregunta, sugerenciasGestora());
  if (boton) return responderPlantillaGestor(conv, boton, op);
  const r = await responderGestor(conv, pregunta, op);
  conv.carril = 'modelo';
  return r;
}

