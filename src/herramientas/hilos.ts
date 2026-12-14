import { type Cajon, cajonEnMemoria } from '../almacen';
import { enlaceVideollamada } from './agenda';
import type { Datos, EstadoHilo, Hilo, HiloNuevo, MensajeHilo, RespuestaCompartidaHilo } from './tipos';

/** Lo que `Datos` ofrece de los hilos, todo obligatorio: lo que tiene que cumplir quien los guarde. */
export type PuertaHilos = Required<Pick<Datos,
  'abrirHilo' | 'avisar' | 'compartir' | 'hilos' | 'verHilo' | 'guardarBorrador' | 'responderHilo' | 'confirmarHilo' | 'decidirCita' | 'avisosCliente' | 'marcarEntregados'
>>;

const paso = (h: Hilo, estado: EstadoHilo, quien: string, cuando: string) => {
  h.estado = estado;
  h.actualizado = cuando;
  h.historial.push({ estado, quien, cuando });
};

/** El gestor contesta: su mensaje, fuera el borrador, y el hilo pasa a respondido (uno ya confirmado no se reabre). */
const contestar = (h: Hilo, m: { quien: string; texto: string }, cuando: string) => {
  h.mensajes.push({ id: `${h.id}.${h.mensajes.length + 1}`, de: 'gestor', quien: m.quien, texto: m.texto, cuando });
  delete h.borrador;
  if (h.estado === 'nuevo') paso(h, 'visto', m.quien, cuando);
  if (h.estado !== 'confirmado') paso(h, 'respondido', m.quien, cuando);
};

/**
 * Los hilos cliente ↔ gestor (decisión 23): nuevo → visto → respondido → confirmado, con cada paso en su historial.
 * Las reglas están aquí, una vez; debajo hay un cajón (src/almacen) con un hilo por clave: en memoria o en Postgres.
 * Cada paso lee, cambia y guarda de una vez: si la gestora contesta mientras un extracto confirma, no se pisan.
 * Lo que se devuelve es una copia: cambiarla no cambia el hilo.
 */
export class Hilos implements PuertaHilos {
  constructor(private readonly cajon: Cajon<Hilo> = cajonEnMemoria(), private readonly ahora: () => Date = () => new Date()) {}

  private cuando() {
    return this.ahora().toISOString();
  }

  /** Crea un hilo con el número siguiente; si otro lo ha cogido a la vez, con el de después. */
  private async crear(hacer: (id: string, cuando: string) => Hilo): Promise<{ id: string }> {
    for (let n = (await this.cajon.todos()).length + 1; ; n++) {
      const id = `hilo-${n}`;
      let mio = false;
      await this.cajon.cambiar(id, (ya) => {
        mio = !ya;
        return ya ?? hacer(id, this.cuando());
      });
      if (mio) return { id };
    }
  }

  /** Cambia un hilo que existe, de una vez. `f` dice si ha cambiado algo; si no (o no existe), null. */
  private async tocar(id: string, f: (h: Hilo, cuando: string) => boolean): Promise<Hilo | null> {
    let hecho = false;
    const queda = await this.cajon.cambiar(id, (h) => {
      hecho = !!h && f(h, this.cuando());
      return h;
    });
    return hecho ? queda : null;
  }

  abrirHilo(h: HiloNuevo) {
    const { texto, ...resto } = h;
    return this.crear((id, cuando) => ({
      ...resto, id, estado: 'nuevo', creado: cuando, actualizado: cuando,
      mensajes: [{ id: `${id}.1`, de: 'cliente', quien: h.cliente, texto, cuando }],
      historial: [{ estado: 'nuevo', quien: `faro (por ${h.cliente})`, cuando }],
    }));
  }

  private deLaGestora(a: { gestor: string; cliente: string; texto: string }, motivo: string, compartida?: RespuestaCompartidaHilo) {
    return this.crear((id, cuando) => ({
      cliente: a.cliente, cartera: null, tipo: 'aviso', motivo, id, estado: 'respondido', creado: cuando, actualizado: cuando,
      mensajes: [{ id: `${id}.1`, de: 'gestor', quien: a.gestor, texto: a.texto, cuando, ...(compartida ? { compartida } : {}) }],
      historial: [{ estado: 'respondido', quien: a.gestor, cuando }],
    }));
  }

  avisar(a: { gestor: string; cliente: string; texto: string }) {
    return this.deLaGestora(a, 'aviso');
  }

  compartir(a: { gestor: string; cliente: string; texto: string; compartida: RespuestaCompartidaHilo }) {
    return this.deLaGestora(a, 'compartida', a.compartida);
  }

  async hilos(filtro: { cliente?: string } = {}) {
    return (await this.cajon.todos()).filter((h) => !filtro.cliente || h.cliente === filtro.cliente).sort((a, b) => b.actualizado.localeCompare(a.actualizado));
  }

  verHilo(id: string, quien: string) {
    return this.cajon.cambiar(id, (h) => {
      if (h?.estado === 'nuevo') paso(h, 'visto', quien, this.cuando());
      return h;
    });
  }

  guardarBorrador(id: string, texto: string) {
    return this.tocar(id, (h, cuando) => {
      h.borrador = { texto, cuando };
      return true;
    });
  }

  async responderHilo(id: string, m: { quien: string; texto: string }) {
    const texto = m.texto.trim();
    if (!texto) return null;
    return this.tocar(id, (h, cuando) => {
      contestar(h, { quien: m.quien, texto }, cuando);
      return true;
    });
  }

  confirmarHilo(id: string, c: { texto: string; fichero: string; filas: number[] }) {
    return this.tocar(id, (h, cuando) => {
      if (h.estado === 'confirmado') return false;
      h.mensajes.push({ id: `${id}.${h.mensajes.length + 1}`, de: 'faro', quien: 'faro', texto: c.texto, cuando, evidencia: { fichero: c.fichero, filas: c.filas } });
      paso(h, 'confirmado', `faro (extracto ${c.fichero})`, cuando);
      return true;
    });
  }

  async decidirCita(id: string, d: { quien: string; decision: 'confirmar' | 'otra_hora'; texto: string; enlace?: string }) {
    const texto = d.texto.trim();
    if (!texto) return null;
    // El enlace solo vale si es de un servicio de videollamada y la cita se confirma: nunca un enlace cualquiera.
    const enlace = d.decision === 'confirmar' && d.enlace ? enlaceVideollamada(d.enlace) : null;
    if (enlace && 'error' in enlace) return null;
    return this.tocar(id, (h, cuando) => {
      if (h.cita?.estado !== 'pedida') return false;
      h.cita.estado = d.decision === 'confirmar' ? 'confirmada' : 'otra_hora';
      if (enlace) h.cita.enlace = enlace.enlace;
      contestar(h, { quien: d.quien, texto }, cuando);
      return true;
    });
  }

  async avisosCliente(cliente: string): Promise<(MensajeHilo & { hilo: string })[]> {
    return (await this.cajon.todos()).filter((h) => h.cliente === cliente)
      .flatMap((h) => h.mensajes.filter((x) => x.de !== 'cliente' && !x.entregado).map((x) => ({ ...x, hilo: h.id })))
      .sort((a, b) => a.cuando.localeCompare(b.cuando));
  }

  async marcarEntregados(cliente: string, ids: string[]) {
    // El id de un mensaje es «<hilo>.<n>»: se toca cada hilo una vez, y solo si es de ese cliente.
    for (const id of new Set(ids.map((m) => m.slice(0, Math.max(0, m.lastIndexOf('.')))))) {
      if (!id) continue;
      await this.tocar(id, (h) => {
        if (h.cliente !== cliente) return false;
        let alguno = false;
        for (const m of h.mensajes) {
          if (m.de !== 'cliente' && !m.entregado && ids.includes(m.id)) {
            m.entregado = true;
            alguno = true;
          }
        }
        return alguno;
      });
    }
  }
}
