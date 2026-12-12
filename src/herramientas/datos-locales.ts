import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { type Perfil } from '../ingesta/comun';
import { leerExcel } from '../ingesta/excel';
import { type InformeCartera, leerInformeCartera, type SubcarteraInforme } from '../ingesta/informe-pdf';
import { leerPdf } from '../ingesta/pdf';
import { prepararExtracto } from '../ingesta/preparar';
import type { Catalogo } from '../ingesta/productos';
import type { Movimiento } from '../motor';
import type { CarteraModelo, Consulta, ConsultaGestor, Datos, FichaCliente, Propuesta, PropuestaNueva, ValoracionInforme } from './tipos';

interface CarteraJson {
  id: string;
  nombre: string;
  servicio: FichaCliente['carteras'][number]['servicio'];
  servicioSupuesto: boolean;
  movimientos?: string;
  /** Informe de cartera en PDF y la subcartera que le toca (por su nombre en el informe o su tipo de servicio). */
  informe?: { fichero: string; subcartera?: string };
  valoraciones?: ValoracionInforme[];
}
interface ClienteJson {
  alias: string;
  perfil: Perfil;
  perfilEscala?: string;
  carteras: CarteraJson[];
}

export interface AltaCliente {
  alias: string;
  perfil: Perfil;
  carteras: {
    id: string;
    nombre: string;
    servicio: FichaCliente['carteras'][number]['servicio'];
    servicioSupuesto: boolean;
    movimientos?: { fichero: string; movimientos: Movimiento[] };
    valoraciones?: ValoracionInforme[];
  }[];
}

/** La valoración de una subcartera de un informe en PDF, con sus posiciones y la página de cada una. */
export function valoracionDeInforme(inf: InformeCartera, sub: SubcarteraInforme, fichero: string): ValoracionInforme {
  return {
    fecha: inf.fecha ?? sub.posiciones[0]?.fecha ?? '', valor: sub.valor, rentAnioPct: sub.rentabilidades.anio ?? null, fichero, pagina: sub.paginas.at(-1)!,
    posiciones: sub.posiciones.map((p) => ({
      producto: p.producto, ...(p.nombreSupuesto ? { nombreSupuesto: true } : {}), grupo: p.grupo, fecha: p.fecha, divisa: p.divisa,
      valor: p.valor, pesoPct: p.pesoPct, rentAnioPct: p.rentabilidades.anio ?? null, pagina: p.pagina,
    })),
  };
}

/** Un informe en PDF se lee una vez por proceso, y solo cuando se pide. Sus cifras solo se usan si cuadran con sus totales. */
const informes = new Map<string, ReturnType<typeof leerInformeCartera> extends infer T ? Promise<T> : never>();
function informe(ruta: string) {
  let p = informes.get(ruta);
  if (!p) {
    p = leerPdf(new Uint8Array(readFileSync(ruta))).then((doc) => {
      const inf = leerInformeCartera(doc);
      if (!inf.cuadra) throw new Error(`${basename(ruta)}: ${inf.errores.map((e) => e.mensaje).join('; ')}`);
      return inf;
    });
    informes.set(ruta, p);
  }
  return p;
}

/**
 * Datos desde los ficheros del repo (datos/): los mismos que hay en Supabase.
 * Sirve para los tests y para probar el agente sin red. Las propuestas se guardan en memoria.
 */
export class DatosLocales implements Datos {
  private readonly bandeja: Propuesta[] = [];
  private readonly avisos: Consulta[] = [];

  private constructor(
    private clientes: ClienteJson[],
    private movs: Map<string, { fichero: string; movimientos: Movimiento[] }>,
    private catalogo: Catalogo,
    private modelo: { comite: string; fichero: string; pagina: number; perfiles: Record<Perfil, CarteraModelo['pesos']> },
    private raiz: string,
  ) {}

  static async crear(raiz = process.cwd()): Promise<DatosLocales> {
    const leer = (ruta: string) => JSON.parse(readFileSync(join(raiz, ruta), 'utf8'));
    const clientes = (leer('datos/clientes.json') as { clientes: ClienteJson[] }).clientes;
    const catalogo: Catalogo = { ...(leer('datos/productos.json') as { productos: Catalogo }).productos };
    const movs = new Map<string, { fichero: string; movimientos: Movimiento[] }>();
    for (const c of clientes) {
      for (const k of c.carteras) {
        if (!k.movimientos) continue;
        const contenido = new Uint8Array(readFileSync(join(raiz, k.movimientos)));
        const ex = await leerExcel(contenido, { catalogo });
        // Igual que el importador: lo que no está en el catálogo se clasifica por el nombre y queda marcado.
        const prep = prepararExtracto(contenido, ex, catalogo, { nombreFichero: basename(k.movimientos), servicio: k.servicio });
        if (!prep.payload) throw new Error(`${k.movimientos}: ${prep.errores.map((e) => e.mensaje).join('; ')}`);
        for (const p of prep.payload.productos) {
          const { isin, ...ficha } = p;
          catalogo[isin] = ficha;
        }
        movs.set(k.id, { fichero: basename(k.movimientos), movimientos: ex.movimientos });
      }
    }
    return new DatosLocales(clientes, movs, catalogo, leer('datos/ref/cartera_modelo.json'), raiz);
  }

  async cliente(alias: string): Promise<FichaCliente | null> {
    const c = this.clientes.find((x) => x.alias === alias);
    if (!c) return null;
    return {
      alias: c.alias, perfil: c.perfil, ...(c.perfilEscala ? { perfilEscala: c.perfilEscala } : {}),
      carteras: c.carteras.map(({ id, nombre, servicio, servicioSupuesto }) => ({ id, nombre, servicio, servicioSupuesto })),
    };
  }

  async movimientos(cartera: string) {
    return this.movs.get(cartera) ?? null;
  }

  async productos() {
    return this.catalogo;
  }

  async valoraciones(cartera: string): Promise<ValoracionInforme[]> {
    const k = this.clientes.flatMap((c) => c.carteras).find((x) => x.id === cartera);
    if (!k) return [];
    if (!k.informe) return k.valoraciones ?? [];
    const inf = await informe(join(this.raiz, k.informe.fichero));
    const sub = inf.subcarteras.find((s) => s.nombre === k.informe!.subcartera) ?? inf.subcarteras.find((s) => s.servicio === k.servicio);
    if (!sub) throw new Error(`${k.informe.fichero}: no hay subcartera para ${k.id}.`);
    return [valoracionDeInforme(inf, sub, basename(k.informe.fichero))];
  }

  /**
   * Alta en caliente de un cliente importado desde la web del gestor (en memoria, como las propuestas).
   * Las carteras traen sus movimientos ya leídos y validados, o la valoración de un informe que cuadra.
   */
  agregarCliente(c: AltaCliente, productos: Catalogo = {}) {
    Object.assign(this.catalogo, productos);
    this.clientes = [...this.clientes.filter((x) => x.alias !== c.alias), {
      alias: c.alias, perfil: c.perfil,
      carteras: c.carteras.map((k) => {
        if (k.movimientos) this.movs.set(k.id, k.movimientos);
        return { id: k.id, nombre: k.nombre, servicio: k.servicio, servicioSupuesto: k.servicioSupuesto, ...(k.valoraciones ? { valoraciones: k.valoraciones } : {}) };
      }),
    }];
  }

  async carteraModelo(perfil: Perfil): Promise<CarteraModelo | null> {
    const pesos = this.modelo.perfiles[perfil];
    return pesos ? { comite: this.modelo.comite, fichero: this.modelo.fichero, pagina: this.modelo.pagina, pesos } : null;
  }

  async guardarPropuesta(p: PropuestaNueva) {
    const id = `prop-${this.bandeja.length + 1}`;
    this.bandeja.push({ ...p, id, estado: 'pendiente_gestor', historial: [{ estado: 'pendiente_gestor', quien: `faro (para ${p.cliente})`, cuando: new Date().toISOString() }] });
    return { id };
  }

  async guardarConsulta(c: ConsultaGestor) {
    const id = `cons-${this.avisos.length + 1}`;
    this.avisos.push({ ...c, id, cuando: new Date().toISOString() });
    return { id };
  }

  async propuestas() {
    return [...this.bandeja].reverse();
  }

  async consultas() {
    return [...this.avisos].reverse();
  }

  async decidirPropuesta(id: string, d: { estado: 'aprobada' | 'rechazada'; quien: string; nota?: string }) {
    const p = this.bandeja.find((x) => x.id === id);
    if (!p || p.estado !== 'pendiente_gestor') return null;
    p.estado = d.estado;
    p.historial.push({ estado: d.estado, quien: d.quien, cuando: new Date().toISOString(), ...(d.nota ? { nota: d.nota } : {}) });
    return p;
  }
}
