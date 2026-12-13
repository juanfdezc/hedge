import type { FrasesAprendidas, Para } from './aprendidas';
import { type Conversacion, type OpcionesAgente, type OpcionesGestor, type Respuesta, responder, responderGestor, type Via } from './bucle';
import { enrutable, type Enrutar, type OpcionMenu, type Ruta } from './enrutador';
import { normalizar, reconocerBoton, reconocerPregunta } from './intencion';
import {
  menuCliente, menuGestora, plantillaValida, responderEscrita, responderPlantilla, responderPlantillaGestor, responderTemaCita, sugerenciasCliente, sugerenciasGestora,
} from './plantillas';
import { autonoma, type PlantillasEscritas } from './escritas';
import { ejecutarHerramienta, ejecutarHerramientaGestor } from '../herramientas';

/**
 * Lo que el cliente escribe, por el carril que toca, del más barato al más caro. En todos, el mismo guardián y el mismo auditor.
 * 1. Un botón escrito tal cual o una pregunta que el código reconoce con sus palabras (`intencion.ts`): respuesta fija.
 * 2. Una pregunta aprendida y aprobada (`aprendidas.ts`): respuesta fija, sin ningún modelo. Una respuesta que Hedge escribió
 *    solo y la gestora aprobó (`escritas.ts`), si vale para este cliente: también sin modelo.
 * 3. El enrutador (`enrutador.ts`): un modelo pequeño elige una respuesta fija si contesta toda la pregunta, y queda apuntado.
 * 4. Lo demás, al modelo grande, que puede encadenar herramientas y razonar.
 * Es lo que usan la web y `pnpm chat`.
 */
export async function responderCliente(conv: Conversacion, pregunta: string, op: OpcionesAgente): Promise<Respuesta> {
  const ficha = await op.datos.cliente(op.cliente);
  let previo: Ruta | undefined;
  if (ficha) {
    // Después de elegir una hora, lo que escribe es el tema de la cita (salvo que pulse otro botón).
    const pendiente = conv.pendiente;
    delete conv.pendiente;
    const boton = reconocerBoton(pregunta, sugerenciasCliente(ficha));
    if (pendiente?.tipo === 'cita' && !boton) return responderTemaCita(conv, pregunta, pendiente.inicio, { ...op, pregunta });
    const vale = (id: string) => plantillaValida(id, ficha);
    if (boton) return responderPlantilla(conv, boton, { ...op, pregunta, via: 'boton' });
    const reconocida = reconocerPregunta(pregunta, vale, conv);
    if (reconocida) return responderPlantilla(conv, reconocida, { ...op, pregunta, via: 'intencion' });
    const escrita = await usarEscrita('cliente', conv, pregunta, op.escritas, (e) => responderEscrita(conv, e, { ...op, pregunta }));
    if (escrita) return escrita;
    const fija = await buscarFija('cliente', conv, pregunta, menuCliente(ficha), vale, op);
    if (fija.plantilla) return responderPlantilla(conv, fija.plantilla, { ...op, pregunta, via: fija.via!, ...(fija.ruta ? { ruta: fija.ruta } : {}) });
    previo = fija.ruta;
  }
  const r = await responder(conv, pregunta, { ...op, ...(previo ? { previo } : {}) });
  // Lo que contesta el modelo a una pregunta que se entiende sola se apunta: a la segunda vez, Hedge la escribe como fija.
  if (ficha && op.escritas && autonoma(pregunta, r, conv.evidencias)) {
    const ctx = { datos: op.datos, cliente: op.cliente, ...(op.controles ? { controles: op.controles } : {}), hoy: op.hoy };
    op.escritas.observar('cliente', pregunta, r, op.cliente, { ejecutar: (n, e) => ejecutarHerramienta(n, e, ctx), ficha, ...(op.escribir ? { escribir: op.escribir } : {}) });
  }
  conv.carril = 'modelo';
  delete conv.oferta;
  delete conv.opciones;
  delete conv.pendiente;
  return r;
}

/**
 * Lo que escribe la gestora. Si es, tal cual, la pregunta de uno de sus botones («¿Cómo están las señales del comité?»), la
 * responde la plantilla, sin modelo, como si lo hubiera pulsado. Después, como el cliente: lo aprendido, el enrutador y el modelo.
 */
export async function responderGestora(conv: Conversacion, pregunta: string, op: OpcionesGestor): Promise<Respuesta> {
  const boton = reconocerBoton(pregunta, sugerenciasGestora());
  if (boton) return responderPlantillaGestor(conv, boton, { ...op, via: 'boton' });
  const escrita = await usarEscrita('gestora', conv, pregunta, op.escritas, (e) => responderEscrita(conv, e, { ...op, pregunta }));
  if (escrita) return escrita;
  const fija = await buscarFija('gestora', conv, pregunta, menuGestora(), () => true, op);
  if (fija.plantilla) return responderPlantillaGestor(conv, fija.plantilla, { ...op, pregunta, via: fija.via!, ...(fija.ruta ? { ruta: fija.ruta } : {}) });
  const r = await responderGestor(conv, pregunta, { ...op, ...(fija.ruta ? { previo: fija.ruta } : {}) });
  if (op.escritas && autonoma(pregunta, r, conv.evidencias)) {
    const ctx = { datos: op.datos, gestor: op.gestor, clientes: op.clientes, hoy: op.hoy };
    op.escritas.observar('gestora', pregunta, r, op.gestor, { ejecutar: (n, e) => ejecutarHerramientaGestor(n, e, ctx), ...(op.escribir ? { escribir: op.escribir } : {}) });
  }
  conv.carril = 'modelo';
  return r;
}

/** Una respuesta escrita y aprobada para esta pregunta, si vale para quien pregunta. Si no vale, sigue su camino. */
async function usarEscrita(
  para: Para, conv: Conversacion, pregunta: string, escritas: PlantillasEscritas | undefined,
  responder: (e: NonNullable<ReturnType<PlantillasEscritas['aprobada']>>) => Promise<Respuesta | { noVale: string }>,
): Promise<Respuesta | null> {
  if (conv.carril === 'modelo' && /^y /.test(normalizar(pregunta))) return null;
  const e = escritas?.aprobada(para, pregunta);
  if (!e) return null;
  const r = await responder(e);
  if ('noVale' in r) return null;
  escritas!.contar(e);
  return r;
}

interface Fija {
  plantilla: string | null;
  via?: Extract<Via, 'aprendida' | 'enrutador'>;
  /** Lo que hizo el enrutador, si se le preguntó (aunque no eligiera nada). */
  ruta?: Ruta;
}

/** Los carriles 2 y 3: una pregunta aprendida o el enrutador. Ante la duda, nada (y va al modelo grande). */
async function buscarFija(
  para: Para, conv: Conversacion, pregunta: string, menu: OpcionMenu[], vale: (id: string) => boolean,
  op: { enrutar?: Enrutar; frases?: FrasesAprendidas },
): Promise<Fija> {
  // «¿Y en renta variable?» justo después de una respuesta del modelo sigue lo que se hablaba: lo sigue el modelo.
  if (conv.carril === 'modelo' && /^y /.test(normalizar(pregunta))) return { plantilla: null };
  const ya = op.frases?.buscar(para, pregunta) ?? null;
  if (ya?.estado === 'aprobada' && vale(ya.plantilla)) {
    op.frases!.contar(ya);
    return { plantilla: ya.plantilla, via: 'aprendida' };
  }
  // Alguien de la entidad dijo que esa respuesta fija no contesta esta pregunta: al modelo grande, sin preguntar al pequeño.
  if (ya?.estado === 'descartada' || !op.enrutar || !enrutable(pregunta)) return { plantilla: null };
  // Ya propuesta: la misma elección, sin volver a llamar al enrutador.
  if (ya?.estado === 'propuesta' && vale(ya.plantilla)) {
    op.frases!.contar(ya);
    return { plantilla: ya.plantilla, via: 'enrutador', ruta: { plantilla: ya.plantilla, cubre: 'toda', modelo: ya.modelo, uso: { entrada: 0, salida: 0 }, ms: 0, memoria: true } };
  }
  const opciones = menu.filter((o) => vale(o.id));
  if (!opciones.length) return { plantilla: null };
  let ruta: Ruta;
  try {
    ruta = await op.enrutar(pregunta, opciones);
  } catch (e) {
    // Sin enrutador (sin credenciales, red, límite…), la pregunta sigue su camino hacia el modelo grande.
    console.error('Enrutador:', (e as Error).message);
    return { plantilla: null };
  }
  const plantilla = ruta.plantilla && opciones.some((o) => o.id === ruta.plantilla) ? ruta.plantilla : null;
  if (plantilla) op.frases?.apuntar(para, pregunta, plantilla, ruta.modelo);
  return plantilla ? { plantilla, via: 'enrutador', ruta } : { plantilla: null, ruta: { ...ruta, plantilla: null } };
}
