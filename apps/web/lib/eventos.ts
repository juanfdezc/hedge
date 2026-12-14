import { fecha } from './formato';

/** Lo que devuelve la herramienta `eventos`, para la consola del gestor. */
export interface Oficial { banco: string; nombre: string; fecha: string; url: string }
export interface Cita { fecha: string; aproximada?: boolean; evento: string; esperamos: string; impacto: string; tipo: string; oficial?: Oficial[]; fuente: { fichero: string; pagina: number; publicado: string } }
export interface Desvio { cartera: string; nombre: string; servicio: string; rentaVariable: string; modelo: string; desvio: string; comite: string; fuenteModelo: { fichero: string; pagina: number } | null }
export interface DatosEventos { hoy: string; proximos: Cita[]; oficiales?: Oficial[]; desvios: Desvio[] }
export const diaCita = (c: Cita) => (c.aproximada ? `hacia el ${fecha(c.fecha).slice(0, 5)}` : fecha(c.fecha).slice(0, 5));
