/** Lo que devuelven las herramientas en `datos`, solo lo que pinta la web. */
export interface CarteraResumen {
  id: string;
  nombre: string;
  servicio: 'asesorada' | 'no_asesorada' | 'discrecional';
  servicioSupuesto: boolean;
  fechaDatos: string;
  valor: string;
  aportadoNeto?: string;
  resultado?: string;
  efectivo?: string;
  invertido?: string;
  porClase?: Record<string, string>;
  rentabilidadAnioPct?: string;
  fuente: string;
}
export interface Resumen {
  perfil: string;
  perfilEscala?: string;
  carteras: CarteraResumen[];
  valorTotal?: string;
}
export interface Comparacion {
  perfil: string;
  comite: string;
  clases: { clase: string; cartera: string; modelo: string; desvio: string }[];
}
export interface Posicion {
  isin: string;
  nombre: string;
  /** De un informe del banco: su nombre en el informe y el grupo en que lo pone. */
  producto?: string;
  grupo?: string | null;
  clase: string;
  tipo: string;
  valor: string;
  latente: string;
  peso: string;
  /** Plusvalía latente ÷ coste FIFO, en %; null si no hay coste. */
  rentabilidad?: string | null;
}
