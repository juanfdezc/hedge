export { CESION_MS, mantenerTurno, RENOVAR_MS, type Cierre, type ConversacionEnLista, type ConversacionGuardada, Conversaciones, INACTIVA_MS, sinNumeros, type Temas, temasTras, type Turno, type Visto } from './conversaciones';
export { ControlesGestora } from './controles';
export { contarGasto } from './gasto';
export { type EstadoWeb, estadoEnMemoria, MAX_NOVEDADES, type NovedadApuntada } from './estado';
export { Directorio, inicialesDe, type Persona, type PersonaGuardada, Personas, type Rol } from './personas';
export {
  type ConsumoDelDia, COSTE_ESTIMADO, costeParaTope, type Limites, LIMITES, limitesDeEntorno, mensajeTope, type Permiso, type Recurso, RECURSOS, SIN_LIMITES, Topes,
} from './topes';
export { MAX_TURNOS_EN_MEMORIA, type TurnoGuardado, Turnos } from './turnos';
export { Visitas, type VisitasCliente } from './visitas';
export { DIAS_SESION, ESPACIO_DEMO, firmarSesion, firmarVisita, leerSesionFirmada, leerVisitaFirmada, secretoDeSesion, type SesionFirmada, type VisitaFirmada } from './sesion';
export { GESTORA_DEMO, PERSONAS_DEMO } from './personas-demo';
export { type CerrarTurno, type CierreTurno, cerrarTurnoEn, type DondeCerrar } from './turno';
export { ColaEnMemoria, type FinTrabajo, type Hacer, type Trabajo, type TrabajoTomado } from './trabajos';
export { apuntarLlegados, DemasiadosEspacios, type EspacioAbierto, type Hedge, type OpcionesFicheros, type Plataforma, plataformaEnFicheros } from './hedge';
export { abrirEnlace, type EnlaceSubida, estadoDelEnlace, firmarEnlace, leerEnlace, MINUTOS_ENLACE, type OpcionesSubidaMcp, subidaMcpDe, subirConEnlace } from './subida-mcp';
export { type Ejemplo, Ejemplos, type EstadoEjemplo, type FichaEjemplo, fichaDeEjemplo, MAX_EJEMPLOS, TIPOS_EJEMPLO, TRABAJO_INGERIR } from './ejemplos';
export { type AccesoCreado, type AccesosMcp, type AccesoVisto, huellaDeToken, sinAccesos, sustituirPermisos, tokenNuevo } from './accesos';
export { accesoMcpDe } from './mcp';
