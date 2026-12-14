import type { Llamar } from '../agente/bucle';
import type { Enrutar } from '../agente/enrutador';
import type { Escribir } from '../agente/escritas';
import { COSTE_ESTIMADO, type Topes } from './topes';

/**
 * Apunta en los topes lo que cuesta cada llamada a un modelo, justo cuando vuelve: así cuenta también lo gastado en una
 * pregunta que después falla. El dinero sale de los tokens que dice la API y del modelo que contestó de verdad (con los
 * `fallbacks`, puede no ser el pedido). Si apuntar falla, la respuesta sigue: se avisa por el registro.
 */
export function contarGasto(topes: Topes, alFallar: (e: unknown) => void = (e) => console.error('Topes: no se pudo apuntar el gasto.', e)) {
  const apuntar = async (f: () => Promise<void>) => {
    try {
      await f();
    } catch (e) {
      alFallar(e);
    }
  };
  return {
    /** El modelo grande: cada vuelta, con sus tokens. */
    llamar: (llamar: Llamar): Llamar => async (params, alTexto) => {
      const msg = await llamar(params, alTexto);
      await apuntar(() => topes.gastarUso({
        entrada: msg.usage.input_tokens, salida: msg.usage.output_tokens,
        cacheLeida: msg.usage.cache_read_input_tokens ?? 0, cacheEscrita: msg.usage.cache_creation_input_tokens ?? 0,
      }, msg.model || params.model));
      return msg;
    },
    /** El enrutador: sus tokens, salvo que la elección saliera de lo ya apuntado (no llamó a nadie). */
    enrutar: (enrutar: Enrutar): Enrutar => async (pregunta, menu) => {
      const ruta = await enrutar(pregunta, menu);
      if (!ruta.memoria) await apuntar(() => topes.gastarUso(ruta.uso, ruta.modelo));
      return ruta;
    },
    /** El escritor no dice sus tokens: se apunta un coste por lo alto, antes de llamarlo. */
    escribir: (escribir: Escribir): Escribir => async (m, motivo) => {
      await apuntar(() => topes.gastar(COSTE_ESTIMADO.escritor ?? 0));
      return escribir(m, motivo);
    },
  };
}
