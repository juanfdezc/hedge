/**
 * Hedge sobre Postgres (docs/plataforma.md §7): lo que hace falta para poner la base detrás de las puertas. Va aparte
 * de `faro/plataforma` porque trae el cliente de Postgres: quien solo usa ficheros (los tests, los evals, la CLI) no lo carga.
 */
export { cajonEnPostgres, diarioEnPostgres, DocumentoNoGuardable, type OpcionesCajonPostgres, SinPermiso } from './almacen-postgres';
export { abrirCompartida, almacenesEn, type AlmacenesPostgres, TABLAS, topesEn } from './almacenes-postgres';
export { BASE_LOCAL, baseContesta, conectar, direccionApp, direccionBase, entraComo, esLocal, sinClave, type Sql } from './base';
export { DatosPostgres, escrituraEn, type Llamar, type OpcionesDatosPostgres, type PuertaEscritura } from './datos-postgres';
export { comprobarRol, type Entrada, entradaA, entradaDePlataforma, entradaEn, type Quien, type Tx } from './entrada';
export {
  huellaDe, OriginalCambiado, type Originales, originalesDeEntorno, originalesEnCarpeta, originalesEnMemoria, originalesEnStorage, type OpcionesStorage, rutaDeOriginal,
} from './originales';
export { colaDeServicio, encolarEn } from './cola-postgres';
export { cerrarTurnoEnPostgres } from './turno-postgres';
export { type OpcionesTrabajos, trabajosDeHedge } from './trabajos-de-hedge';
export { type OpcionesPostgres, plataformaEnPostgres } from './hedge-postgres';
export { type Caducados, caducarEspacios } from './espacios';
