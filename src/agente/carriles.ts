import { textoLimpio } from '../almacen';
import type { FrasesAprendidas, Para } from './aprendidas';
import { type Conversacion, type OpcionesAgente, type OpcionesGestor, type PedirTope, type Respuesta, responder, responderGestor, type Via } from './bucle';
import { enrutable, type Enrutar, type OpcionMenu, type Ruta } from './enrutador';
import { normalizar, reconocerBoton, reconocerEstilo, reconocerPregunta } from './intencion';
import {
  menuCliente, menuGestora, plantillaValida, responderEscrita, responderPlantilla, responderPlantillaGestor, responderTemaCita, sugerenciasCliente, sugerenciasGestora,
} from './plantillas';
import { autonoma, type Escribir, type PlantillaEscrita, type PlantillasEscritas } from './escritas';
import { leerSenal, notaEntendido, type Senal } from './entendido';
import { buscarEstilo, type Datos, ejecutarHerramienta, ejecutarHerramientaGestor, glosarioDe } from '../herramientas';

/**
 * Lo que el cliente escribe, por el carril que toca, del más barato al más caro. En todos, el mismo guardián y el mismo auditor.
 * 1. Un botón escrito tal cual o una pregunta que el código reconoce con sus palabras (`intencion.ts`): respuesta fija.
 * 2. Una pregunta aprendida y aprobada (`aprendidas.ts`): respuesta fija, sin ningún modelo. Una respuesta que Hedge escribió
 *    solo y la gestora aprobó (`escritas.ts`), si vale para este cliente: también sin modelo.
 * 3. El enrutador (`enrutador.ts`): un modelo pequeño elige una respuesta fija si contesta toda la pregunta, y queda apuntado.
 * 4. Lo demás, al modelo grande, que puede encadenar herramientas y razonar.
 * Antes de los carriles 1 a 3, el código mira si el cliente se ha perdido (`entendido.ts`, decisión 61): «¿qué es la TIR?» tiene
 * su definición fija; «no lo entiendo», las palabras de la respuesta anterior en claro; y si no, el modelo, con una nota.
 * Es lo que usan la web y `pnpm chat`.
 */
export async function responderCliente(conv: Conversacion, pregunta: string, op: OpcionesAgente): Promise<Respuesta> {
  // Lo que escribe alguien, sin lo que la base no guarda (un carácter nulo, medio emoji).
  pregunta = textoLimpio(pregunta);
  const ficha = await op.datos.cliente(op.cliente);
  let previo: Ruta | undefined;
  let senal: Senal | null = null;
  if (ficha) {
    // Después de elegir una hora, lo que escribe es el tema de la cita (salvo que pulse otro botón).
    const pendiente = conv.pendiente;
    delete conv.pendiente;
    const boton = reconocerBoton(pregunta, sugerenciasCliente(ficha));
    if (pendiente?.tipo === 'cita' && !boton) return responderTemaCita(conv, pregunta, pendiente.inicio, { ...op, pregunta });
    const vale = (id: string) => plantillaValida(id, ficha);
    // ¿Se ha perdido? Se apunta (sin lo que ha escrito) y, si el código puede, se aclara sin modelo.
    senal = leerSenal(pregunta, conv, await glosarioDe(op.datos));
    if (senal) {
      await op.datos.dudas?.apuntar({
        cliente: op.cliente, tipo: senal.tipo, terminos: senal.termino ? [senal.termino.id] : senal.terminos.map((t) => t.id),
        ...(senal.palabra ? { palabra: senal.palabra } : {}), ...(conv.ultima ? { tras: conv.ultima } : {}),
      });
      // Las palabras que ya se le han explicado no se repiten: si eran esas, lo dice el modelo de otra forma.
      const ya = new Set(conv.explicadas ?? []);
      const nuevas = senal.terminos.filter((t) => !ya.has(t.id)).slice(0, 4).map((t) => t.id);
      // Tras una aclaración, otro «no lo entiendo» no explica las palabras de las definiciones (sería no acabar): el modelo.
      const trasAclarar = /^(aclarar|termino):/.test(conv.ultima ?? '');
      const aclara = senal.tipo === 'que_es' && senal.termino ? [senal.termino.id]
        : (senal.tipo === 'no_entiende' || senal.tipo === 'mas_claro') && senal.sola && nuevas.length && !trasAclarar ? nuevas
          : null;
      if (aclara) {
        conv.explicadas = [...ya, ...aclara];
        return responderPlantilla(conv, aclara.length === 1 && senal.tipo === 'que_es' ? `termino:${aclara[0]}` : `aclarar:${aclara.join(',')}`, { ...op, pregunta, via: 'aclaracion' });
      }
    }
    // Un botón escrito tal cual, salvo que lo repita: entonces lo fijo no le ha servido.
    if (boton && senal?.tipo !== 'repite') return responderPlantilla(conv, boton, { ...op, pregunta, via: 'boton' });
    // La misma pregunta otra vez, o «no lo entiendo» sin palabras que aclarar: lo fijo no le ha servido; lo dice el modelo de otra forma.
    const alModelo = senal && senal.tipo !== 'que_es' && senal.sola;
    const estilo = alModelo ? null : await estiloConocido(op.datos, pregunta);
    if (estilo && vale(estilo)) return responderPlantilla(conv, estilo, { ...op, pregunta, via: 'intencion' });
    const reconocida = alModelo ? null : reconocerPregunta(pregunta, vale, conv);
    if (reconocida) return responderPlantilla(conv, reconocida, { ...op, pregunta, via: 'intencion' });
    const escrita = alModelo ? null : await usarEscrita('cliente', conv, pregunta, op.escritas, (e) => responderEscrita(conv, e, { ...op, pregunta }));
    if (escrita) return escrita;
    const fija = alModelo ? { plantilla: null } : await buscarFija('cliente', conv, pregunta, menuCliente(ficha), vale, op);
    if (fija.plantilla) return responderPlantilla(conv, fija.plantilla, { ...op, pregunta, via: fija.via!, ...(fija.ruta ? { ruta: fija.ruta } : {}) });
    previo = fija.ruta;
  }
  const r = await responder(conv, pregunta, { ...op, ...(previo ? { previo } : {}), ...(senal ? { nota: notaEntendido(senal) } : {}) });
  // Lo que contesta el modelo a una pregunta que se entiende sola se apunta: a la segunda vez, Hedge la escribe como fija.
  // «No lo entiendo» depende de lo anterior: no se escribe como fija.
  if (ficha && !senal && op.escritas && autonoma(pregunta, r, conv.evidencias)) {
    const ctx = { datos: op.datos, cliente: op.cliente, ...(op.controles ? { controles: op.controles } : {}), hoy: op.hoy };
    await op.escritas.observar('cliente', pregunta, r, op.cliente, { ejecutar: (n, e) => ejecutarHerramienta(n, e, ctx), ficha, ...escritor(op) });
  }
  conv.carril = 'modelo';
  conv.ultima = 'modelo';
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
  // Lo que escribe alguien, sin lo que la base no guarda (un carácter nulo, medio emoji).
  pregunta = textoLimpio(pregunta);
  const boton = reconocerBoton(pregunta, sugerenciasGestora());
  if (boton) return responderPlantillaGestor(conv, boton, { ...op, via: 'boton' });
  const estilo = await estiloConocido(op.datos, pregunta);
  if (estilo) return responderPlantillaGestor(conv, estilo, { ...op, pregunta, via: 'intencion' });
  const escrita = await usarEscrita('gestora', conv, pregunta, op.escritas, (e) => responderEscrita(conv, e, { ...op, pregunta }));
  if (escrita) return escrita;
  const fija = await buscarFija('gestora', conv, pregunta, menuGestora(), () => true, op);
  if (fija.plantilla) return responderPlantillaGestor(conv, fija.plantilla, { ...op, pregunta, via: fija.via!, ...(fija.ruta ? { ruta: fija.ruta } : {}) });
  const r = await responderGestor(conv, pregunta, { ...op, ...(fija.ruta ? { previo: fija.ruta } : {}) });
  if (op.escritas && autonoma(pregunta, r, conv.evidencias)) {
    const ctx = { datos: op.datos, gestor: op.gestor, clientes: op.clientes, hoy: op.hoy };
    await op.escritas.observar('gestora', pregunta, r, op.gestor, { ejecutar: (n, e) => ejecutarHerramientaGestor(n, e, ctx), ...escritor(op) });
  }
  conv.carril = 'modelo';
  return r;
}

/** El modelo que reescribe una respuesta como fija, con su tope: sin sitio, no se le llama (y el código lo intenta solo). */
function escritor(op: { escribir?: Escribir; tope?: PedirTope }): { escribir?: Escribir } {
  const escribir = op.escribir;
  if (!escribir) return {};
  return { escribir: async (m, motivo) => ((await op.tope?.('escritor')) ? null : escribir(m, motivo)) };
}

/** Una respuesta escrita y aprobada para esta pregunta, si vale para quien pregunta. Si no vale, sigue su camino. */
async function usarEscrita(
  para: Para, conv: Conversacion, pregunta: string, escritas: PlantillasEscritas | undefined,
  responder: (e: PlantillaEscrita) => Promise<Respuesta | { noVale: string }>,
): Promise<Respuesta | null> {
  if (conv.carril === 'modelo' && /^y /.test(normalizar(pregunta))) return null;
  const e = await escritas?.aprobada(para, pregunta);
  if (!e) return null;
  const r = await responder(e);
  if ('noVale' in r) return null;
  await escritas!.contar(e);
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
  op: { enrutar?: Enrutar; frases?: FrasesAprendidas; tope?: PedirTope },
): Promise<Fija> {
  // «¿Y en renta variable?» justo después de una respuesta del modelo sigue lo que se hablaba: lo sigue el modelo.
  if (conv.carril === 'modelo' && /^y /.test(normalizar(pregunta))) return { plantilla: null };
  const ya = (await op.frases?.buscar(para, pregunta)) ?? null;
  if (ya?.estado === 'aprobada' && vale(ya.plantilla)) {
    await op.frases!.contar(ya);
    return { plantilla: ya.plantilla, via: 'aprendida' };
  }
  // Alguien de la entidad dijo que esa respuesta fija no contesta esta pregunta: al modelo grande, sin preguntar al pequeño.
  if (ya?.estado === 'descartada' || !op.enrutar || !enrutable(pregunta)) return { plantilla: null };
  // Ya propuesta: la misma elección, sin volver a llamar al enrutador.
  if (ya?.estado === 'propuesta' && vale(ya.plantilla)) {
    await op.frases!.contar(ya);
    return { plantilla: ya.plantilla, via: 'enrutador', ruta: { plantilla: ya.plantilla, cubre: 'toda', modelo: ya.modelo, uso: { entrada: 0, salida: 0 }, ms: 0, memoria: true } };
  }
  const opciones = menu.filter((o) => vale(o.id));
  if (!opciones.length) return { plantilla: null };
  // El tope de gasto: sin sitio para el enrutador, la pregunta sigue hacia el modelo grande (que tiene el suyo).
  if (await op.tope?.('enrutador')) return { plantilla: null };
  let ruta: Ruta;
  try {
    ruta = await op.enrutar(pregunta, opciones);
  } catch (e) {
    // Sin enrutador (sin credenciales, red, límite…), la pregunta sigue su camino hacia el modelo grande.
    console.error('Enrutador:', (e as Error).message);
    return { plantilla: null };
  }
  const plantilla = ruta.plantilla && opciones.some((o) => o.id === ruta.plantilla) ? ruta.plantilla : null;
  if (plantilla) await op.frases?.apuntar(para, pregunta, plantilla, ruta.modelo);
  return plantilla ? { plantilla, via: 'enrutador', ruta } : { plantilla: null, ruta: { ...ruta, plantilla: null } };
}

/**
 * «¿Qué tipo de fondo es azValor?»: si el fondo está en el catálogo de estilos (uno, o varios del mismo estilo), la respuesta
 * fija `estilo:…`, sin modelo. Si no está, nada: la pregunta sigue su camino (decisión 65).
 */
async function estiloConocido(datos: Datos, pregunta: string): Promise<string | null> {
  const x = reconocerEstilo(pregunta);
  const cat = x ? await datos.estilosFondos?.() : null;
  if (!x || !cat) return null;
  const fs = buscarEstilo(cat.fondos, x);
  if (fs.length === 1) return `estilo:${fs[0]!.isin}`;
  const mismo = fs.length > 1 && fs.every((f) => f.estilos.join() === fs[0]!.estilos.join());
  return mismo && /^[a-z0-9 ]{2,60}$/.test(x) ? `estilo:${x}` : null;
}
