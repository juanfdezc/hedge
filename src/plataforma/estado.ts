import { type Diario, diarioEnMemoria } from '../almacen';
import type { Novedad } from '../herramientas/fuentes';
import { Conversaciones } from './conversaciones';
import { ControlesGestora } from './controles';
import { type Persona, Personas } from './personas';
import { type Limites, Topes } from './topes';
import { Turnos } from './turnos';
import { Visitas } from './visitas';

/** Un fichero de la entidad que ha puesto al día a un cliente (o lo ha dado de alta), con su hora. */
export type NovedadApuntada = Novedad & { cuando: string };

/** Como mucho las últimas tantas novedades: son para «Mientras no mirabas» y la semana de la gestora, no un archivo. */
export const MAX_NOVEDADES = 500;

/**
 * Lo que la web necesita recordar entre una petición y la siguiente, y que no es de `Datos`: quién es quién, conversaciones,
 * interruptores, recibos, visitas y novedades. La web no guarda nada de esto en su proceso: lo pide aquí, y quien lo implementa decide
 * dónde vive (en memoria, para una sola instancia y los tests; en Postgres, para las que hagan falta).
 */
export interface EstadoWeb {
  personas: Personas;
  conversaciones: Conversaciones;
  controles: ControlesGestora;
  turnos: Turnos;
  visitas: Visitas;
  novedades: Diario<NovedadApuntada>;
  /** Los topes de gasto: lo que cuesta, contado por quien pide y por día. */
  topes: Topes;
}

/** Todo en la memoria del proceso: una sola instancia, y se pierde al reiniciar. */
export function estadoEnMemoria(op: { personas?: Iterable<readonly [string, Persona]>; limites?: Limites } = {}): EstadoWeb {
  return {
    personas: Personas.con(op.personas ?? []),
    conversaciones: new Conversaciones(),
    controles: new ControlesGestora(),
    turnos: new Turnos(),
    visitas: new Visitas(),
    novedades: diarioEnMemoria<NovedadApuntada>([], { max: MAX_NOVEDADES }),
    topes: new Topes(undefined, op.limites),
  };
}
