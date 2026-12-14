import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { type Perfil } from '../ingesta/comun';
import { leerExcel } from '../ingesta/excel';
import { type InformeCartera, leerInformeCartera, type SubcarteraInforme } from '../ingesta/informe-pdf';
import { leerSeccionesInforme, type SeccionesInforme } from '../ingesta/informe-secciones';
import { leerPdf } from '../ingesta/pdf';
import { prepararExtracto } from '../ingesta/preparar';
import type { Catalogo } from '../ingesta/productos';
import type { Movimiento } from '../motor';
import { tipoDeFichero } from '../ingesta/tabla';
import { type AgendaFichero, agendaDeFichero, enlaceVideollamada } from './agenda';
import { type CatalogoFichas, leerFichasProducto } from './fichas';
import { leerInformeBanco, quitarComunes } from './informes';
import { EmpresasAprendidas } from './empresas';
import { MemoriaLocal } from './memoria';
import { type ActaDemo, type Actas, ActasLocal, sembrarActas } from './acta';
import { DudasLocal, type Dudas } from './dudas';
import { type CatalogoEstilos, type FondosSubidos, FondosSubidosLocal, leerEstilosFondos } from './fondos';
import { type PropuestasSubidas, PropuestasSubidasLocal } from './firmar';
import type { Glosario, Memoria, Escenarios, NivelMercado, Senales, AgendaGestor, Calendario, Canal, CarteraModelo, Tema, Comite, Datos, Documento, EstadoHilo, FichaCliente, Hilo, PerdidaAnterior, HiloNuevo, InformeBanco, RespuestaCompartidaHilo, ValoracionInforme } from './tipos';

/** Las fichas de producto (KID) que pasa la entidad. */
const FICHAS_PRODUCTO = 'datos/ref/fichas-producto.csv';
const ESTILOS_FONDOS = 'datos/ref/estilos-fondos.csv';
const AGENDA_GESTORA = 'datos/ref/agenda-gestora.json';
/** Lo apuntado de partida en la demo (decisión 60): objetivos, compromisos y notas inventados. */
const MEMORIA_DEMO = 'datos/memoria/demo.json';
const ACTAS_DEMO = 'datos/reuniones/demo.json';

export interface OpcionesDatosLocales {
  /** Fichero donde guardar la memoria (objetivos, compromisos y notas). Sin él, solo en el proceso. */
  memoria?: string | null;
  /** Fichero de las empresas aprendidas (decisión 68). Sin él, solo en el proceso. */
  empresas?: string | null;
  /** Fichero donde guardar las dudas del chat (decisión 61). Sin él, solo en el proceso. */
  dudas?: string | null;
  /** Fichero donde guardar las actas de las reuniones (decisión 76). Sin él, solo en el proceso. */
  actas?: string | null;
}

interface CarteraJson {
  id: string;
  nombre: string;
  servicio: FichaCliente['carteras'][number]['servicio'];
  servicioSupuesto: boolean;
  /** En qué entidad está y si es de otra (decisión 77). */
  entidad?: string;
  externa?: boolean;
  movimientos?: string;
  /** Informe de cartera en PDF y la subcartera que le toca (por su nombre en el informe o su tipo de servicio). */
  informe?: { fichero: string; subcartera?: string };
  valoraciones?: ValoracionInforme[];
}
interface ClienteJson {
  alias: string;
  perfil: Perfil;
  perfilEscala?: string;
  canal?: Canal;
  carteras: CarteraJson[];
  perdidasAnteriores?: PerdidaAnterior[];
}

/**
 * La puerta por la que entran datos nuevos (docs/plataforma.md §9): lo que pasa la entidad por su carpeta y lo que sube un
 * visitante pasan por los mismos tres métodos. Quien la implementa decide dónde queda: en memoria (aquí) o en Postgres.
 */
export interface PuertaIngesta extends Datos {
  /** Guarda el original de un fichero que ha llegado, para poder enseñarlo y repetir las cuentas. */
  guardarDocumento(fichero: string, bytes: Uint8Array): Promise<void>;
  /** Quien guarda los originales, los devuelve. */
  documento(fichero: string): Promise<Documento | null>;
  /** Da de alta un cliente ya leído y validado, o pone al día sus carteras. `productos`: los que el catálogo no tenía. */
  agregarCliente(c: AltaCliente, productos?: Catalogo): Promise<void>;
  /** Un informe del banco que acaba de llegar; devuelve si su calendario ha quedado en uso. */
  ponerInformeBanco(fichero: string, bytes: Uint8Array, calendario: Calendario | null): Promise<boolean>;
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
export function valoracionDeInforme(inf: InformeCartera, sub: SubcarteraInforme, fichero: string, secciones?: SeccionesInforme): ValoracionInforme {
  return {
    ...(secciones ? { secciones } : {}),
    fecha: inf.fecha ?? sub.posiciones[0]?.fecha ?? '', valor: sub.valor, rentAnioPct: sub.rentabilidades.anio ?? null, fichero, pagina: sub.paginas.at(-1)!,
    posiciones: sub.posiciones.map((p) => ({
      producto: p.producto, ...(p.nombreSupuesto ? { nombreSupuesto: true } : {}), grupo: p.grupo, fecha: p.fecha, divisa: p.divisa,
      valor: p.valor, pesoPct: p.pesoPct, rentAnioPct: p.rentabilidades.anio ?? null, pagina: p.pagina,
    })),
  };
}

/** Las secciones del informe, comprobadas contra los totales de sus posiciones. */
export const seccionesDe = (doc: Parameters<typeof leerInformeCartera>[0], inf: InformeCartera) =>
  leerSeccionesInforme(doc, {
    global: inf.total?.valor ?? null,
    subcarteras: inf.subcarteras.map((s) => ({ nombre: s.nombre, valor: s.valor })),
    productos: inf.subcarteras.flatMap((s) => s.posiciones.map((p) => ({ nombre: p.producto, grupo: p.grupo, valor: p.valor }))),
  });

/** Un informe en PDF se lee una vez por proceso, y solo cuando se pide. Sus cifras solo se usan si cuadran con sus totales. */
const informes = new Map<string, Promise<{ inf: InformeCartera; secciones: SeccionesInforme }>>();
function informe(ruta: string) {
  let p = informes.get(ruta);
  if (!p) {
    p = leerPdf(new Uint8Array(readFileSync(ruta))).then((doc) => {
      const inf = leerInformeCartera(doc);
      if (!inf.cuadra) throw new Error(`${basename(ruta)}: ${inf.errores.map((e) => e.mensaje).join('; ')}`);
      return { inf, secciones: seccionesDe(doc, inf) };
    });
    informes.set(ruta, p);
  }
  return p;
}

/**
 * Datos desde los ficheros del repo (datos/): los mismos que hay en Supabase.
 * Sirve para los tests y para probar el agente sin red. Los hilos con el gestor se guardan en memoria.
 */
export class DatosLocales implements PuertaIngesta {
  private readonly bandeja: Hilo[] = [];
  /** Ficheros originales por nombre: la ruta en datos/ o los bytes de lo que ha llegado después. */
  private readonly docs = new Map<string, string | Uint8Array>();
  private readonly estrategia = new Set<string>();
  /** Lo apuntado para vigilar (decisión 60). */
  memoria: Memoria = new MemoriaLocal();
  /** Las actas de las reuniones (decisión 76). */
  actas: Actas = new ActasLocal();
  /** Los extractos de las carteras que un cliente tiene en otra entidad (decisión 77): son suyos. */
  private externos = new Set<string>();
  async deOtraEntidad(fichero: string) {
    return this.externos.has(fichero);
  }
  private aprendidasEmpresas: EmpresasAprendidas | null = null;
  private opcionesEmpresas: string | null = null;
  dudas: Dudas = new DudasLocal(null);
  /** Las fichas de fondos que sube cada persona en el chat (decisión 65); el original se guarda para el recibo. */
  fondosSubidos: FondosSubidos = new FondosSubidosLocal((f, b) => this.guardarDocumento(f, b));
  /** Las propuestas de su banco que sube cada persona (decisión 72). */
  propuestasSubidas: PropuestasSubidas = new PropuestasSubidasLocal((f, b) => this.guardarDocumento(f, b));

  private constructor(
    private clientes: ClienteJson[],
    private movs: Map<string, { fichero: string; movimientos: Movimiento[] }>,
    private catalogo: Catalogo,
    private modelo: { comite: string; fichero: string; pagina: number; perfiles: Record<Perfil, CarteraModelo['pesos']> },
    private raiz: string,
    private agenda: Calendario | null = null,
    private decisiones: Comite | null = null,
  ) {}

  static async crear(raiz = process.cwd(), op: OpcionesDatosLocales = {}): Promise<DatosLocales> {
    const leer = (ruta: string) => JSON.parse(readFileSync(join(raiz, ruta), 'utf8'));
    const clientes = (leer('datos/clientes.json') as { clientes: ClienteJson[] }).clientes;
    // Quien invierte por su cuenta no tiene a nadie que le asesore: todas sus carteras son no asesoradas.
    for (const c of clientes) {
      const mal = c.canal === 'por_su_cuenta' ? c.carteras.filter((k) => k.servicio !== 'no_asesorada') : [];
      if (mal.length) throw new Error(`datos/clientes.json: ${c.alias} invierte por su cuenta, así que sus carteras son no asesoradas (${mal.map((k) => k.id).join(', ')} no lo es).`);
    }
    // Lo que el cliente tiene en otra entidad es solo para informarle: nadie le asesora sobre ello aquí.
    for (const c of clientes) {
      const mal = c.carteras.filter((k) => k.externa && k.servicio !== 'no_asesorada');
      if (mal.length) throw new Error(`datos/clientes.json: las carteras de otra entidad son no asesoradas (${mal.map((k) => k.id).join(', ')} de ${c.alias} no lo es).`);
    }
    const catalogo: Catalogo = { ...(leer('datos/productos.json') as { productos: Catalogo }).productos };
    const movs = new Map<string, { fichero: string; movimientos: Movimiento[] }>();
    for (const c of clientes) {
      for (const k of c.carteras) {
        if (!k.movimientos) continue;
        const contenido = new Uint8Array(readFileSync(join(raiz, k.movimientos)));
        const ex = await leerExcel(contenido, { catalogo });
        // Igual que el importador: lo que no está en el catálogo se clasifica por el nombre y queda marcado.
        const prep = prepararExtracto(contenido, ex, catalogo, { nombreFichero: basename(k.movimientos), servicio: k.servicio, nombre: ex.cuenta.titular ?? c.alias, perfil: ex.cuenta.perfil ?? c.perfil });
        if (!prep.payload) throw new Error(`${k.movimientos}: ${prep.errores.map((e) => e.mensaje).join('; ')}`);
        for (const p of prep.payload.productos) {
          const { isin, ...ficha } = p;
          catalogo[isin] = ficha;
        }
        movs.set(k.id, { fichero: basename(k.movimientos), movimientos: ex.movimientos });
      }
    }
    const agenda = existsSync(join(raiz, 'datos/ref/calendario.json')) ? (leer('datos/ref/calendario.json') as Calendario) : null;
    const decisiones = existsSync(join(raiz, 'datos/ref/comite.json')) ? (leer('datos/ref/comite.json') as Comite) : null;
    const d = new DatosLocales(clientes, movs, catalogo, leer('datos/ref/cartera_modelo.json'), raiz, agenda, decisiones);
    d.dudas = new DudasLocal(op.dudas ?? null);
    d.opcionesEmpresas = op.empresas ?? null;
    d.memoria = new MemoriaLocal(op.memoria ?? null, existsSync(join(raiz, MEMORIA_DEMO)) ? leer(MEMORIA_DEMO) : undefined);
    for (const k of clientes.flatMap((c) => c.carteras)) {
      for (const r of [k.movimientos, k.informe?.fichero]) {
        if (!r) continue;
        d.docs.set(basename(r), join(raiz, r));
        if (k.externa) d.externos.add(basename(r));
      }
    }
    if (existsSync(join(raiz, FICHAS_PRODUCTO))) d.docs.set(basename(FICHAS_PRODUCTO), join(raiz, FICHAS_PRODUCTO));
    if (existsSync(join(raiz, ESTILOS_FONDOS))) d.docs.set(basename(ESTILOS_FONDOS), join(raiz, ESTILOS_FONDOS));
    const estrategia = join(raiz, 'datos/estrategia');
    if (existsSync(estrategia)) {
      for (const f of readdirSync(estrategia)) {
        if (!/\.pdf$/i.test(f)) continue;
        d.docs.set(f, join(estrategia, f));
        d.estrategia.add(f);
      }
    }
    // Las actas de las reuniones (decisión 76): si el fichero aún no tiene ninguna, parte de las de la demo.
    const actas = new ActasLocal(op.actas ?? null);
    d.actas = actas;
    if (actas.vacias && existsSync(join(raiz, ACTAS_DEMO))) await sembrarActas(d, (leer(ACTAS_DEMO) as { actas: ActaDemo[] }).actas);
    return d;
  }

  async cliente(alias: string): Promise<FichaCliente | null> {
    const c = this.clientes.find((x) => x.alias === alias);
    if (!c) return null;
    return {
      alias: c.alias, perfil: c.perfil, ...(c.perfilEscala ? { perfilEscala: c.perfilEscala } : {}), ...(c.canal ? { canal: c.canal } : {}),
      carteras: c.carteras.map(({ id, nombre, servicio, servicioSupuesto, informe: pdf, valoraciones, entidad, externa }) => ({
        id, nombre, servicio, servicioSupuesto, ...(entidad ? { entidad } : {}), ...(externa ? { externa: true } : {}), ...(pdf || valoraciones?.some((v) => v.secciones) ? { conInforme: true } : {}),
        ...(this.movs.has(id) ? { conMovimientos: true } : {}),
      })),
      ...(c.perdidasAnteriores?.length ? { perdidasAnteriores: c.perdidasAnteriores } : {}),
    };
  }

  /** Guarda el original de un fichero que ha llegado (alta o extracto nuevo), para poder enseñarlo. */
  async guardarDocumento(fichero: string, bytes: Uint8Array) {
    this.docs.set(fichero, bytes);
  }

  async documento(fichero: string): Promise<Documento | null> {
    const d = this.docs.get(fichero);
    if (!d) return null;
    const bytes = typeof d === 'string' ? new Uint8Array(readFileSync(d)) : d;
    const t = tipoDeFichero(bytes);
    return { fichero, bytes, tipo: t === 'xlsx' ? 'xlsx' : t === 'pdf' ? 'pdf' : 'csv' };
  }
  private informesBanco?: Promise<InformeBanco[]>;
  /** Los PDF de datos/estrategia, leídos una vez (unpdf) la primera vez que alguien busca en ellos. */
  informes(): Promise<InformeBanco[]> {
    this.informesBanco ??= (async () => {
      const pdfs = [...this.estrategia].sort();
      const out: InformeBanco[] = [];
      for (const f of pdfs) {
        const d = await this.documento(f);
        if (d) out.push(await leerInformeBanco(f, d.bytes));
      }
      return quitarComunes(out);
    })();
    return this.informesBanco;
  }


  private fichas?: Promise<CatalogoFichas | null>;
  /** La tabla de fichas de producto de la entidad (datos/ref/fichas-producto.csv), leída y comprobada una vez. */
  fichasProducto(): Promise<CatalogoFichas | null> {
    this.fichas ??= (async () => {
      const d = await this.documento(basename(FICHAS_PRODUCTO));
      return d ? leerFichasProducto(d.fichero, d.bytes) : null;
    })();
    return this.fichas;
  }

  private estilos?: Promise<CatalogoEstilos | null>;
  /** El catálogo de estilos de fondos (datos/ref/estilos-fondos.csv): lo que dice cada gestora de sí misma, con su enlace. */
  estilosFondos(): Promise<CatalogoEstilos | null> {
    this.estilos ??= (async () => {
      const d = await this.documento(basename(ESTILOS_FONDOS));
      return d ? leerEstilosFondos(d.fichero, d.bytes) : null;
    })();
    return this.estilos;
  }

  private agenda_?: AgendaGestor | null;
  /** La agenda de la gestora de la demo (la de todos los clientes de banca privada). Uno que invierte por su cuenta no tiene. */
  async agendaGestor(cliente: string) {
    const c = this.clientes.find((x) => x.alias === cliente);
    if (!c || c.canal === 'por_su_cuenta') return null;
    if (this.agenda_ === undefined) {
      const f = join(this.raiz, AGENDA_GESTORA);
      this.agenda_ = existsSync(f) ? agendaDeFichero(JSON.parse(readFileSync(f, 'utf8')) as AgendaFichero) : null;
    }
    return this.agenda_;
  }

  async decidirCita(id: string, d: { quien: string; decision: 'confirmar' | 'otra_hora'; texto: string; enlace?: string }) {
    const h = this.bandeja.find((x) => x.id === id);
    if (!h?.cita || h.cita.estado !== 'pedida' || !d.texto.trim()) return null;
    // El enlace solo vale si es de un servicio de videollamada y la cita se confirma: nunca un enlace cualquiera.
    const enlace = d.decision === 'confirmar' && d.enlace ? enlaceVideollamada(d.enlace) : null;
    if (enlace && 'error' in enlace) return null;
    h.cita.estado = d.decision === 'confirmar' ? 'confirmada' : 'otra_hora';
    if (enlace) h.cita.enlace = enlace.enlace;
    return this.responderHilo(id, { quien: d.quien, texto: d.texto });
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
    const { inf, secciones } = await informe(join(this.raiz, k.informe.fichero));
    const sub = inf.subcarteras.find((s) => s.nombre === k.informe!.subcartera) ?? inf.subcarteras.find((s) => s.servicio === k.servicio);
    if (!sub) throw new Error(`${k.informe.fichero}: no hay subcartera para ${k.id}.`);
    return [valoracionDeInforme(inf, sub, basename(k.informe.fichero), secciones)];
  }

  /**
   * Alta en caliente de un cliente importado desde la web del gestor (en memoria, como los hilos con el gestor).
   * Las carteras traen sus movimientos ya leídos y validados, o la valoración de un informe que cuadra.
   */
  async agregarCliente(c: AltaCliente, productos: Catalogo = {}) {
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

  async calendario() {
    return this.agenda;
  }

  async temas() {
    const f = join(this.raiz, 'datos/ref/temas.json');
    return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as { temas: Tema[] }).temas : [];
  }

  async comite() {
    return this.decisiones;
  }

  private ref<T>(nombre: string): T | null {
    const f = join(this.raiz, 'datos/ref', nombre);
    return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as T) : null;
  }

  async escenarios() {
    return this.ref<Escenarios>('escenarios.json');
  }

  async glosario() {
    return this.ref<Glosario>('glosario.json');
  }

  async senales() {
    return this.ref<Senales>('senales.json');
  }

  async ipc() {
    return this.ref<import('./publicos').SerieIpc>('ipc.json');
  }

  async tiposCambio() {
    return this.ref<import('./publicos').TiposCambio>('tipos-cambio.json');
  }

  async bancosCentrales() {
    return this.ref<import('./bancos-centrales').BancosCentrales>('bancos-centrales.json');
  }

  /**
   * Un informe del banco que acaba de pasar la entidad (decisión 80): se puede buscar en él y abrir su página y, si trae
   * un calendario más reciente que el que hay, pasa a ser «Lo que viene». Devuelve si su calendario ha quedado en uso.
   */
  async ponerInformeBanco(fichero: string, bytes: Uint8Array, calendario: Calendario | null): Promise<boolean> {
    this.docs.set(fichero, bytes);
    if (!this.estrategia.has(fichero)) {
      this.estrategia.add(fichero);
      delete this.informesBanco;
    }
    if (!calendario || (this.agenda && this.agenda.fichero !== fichero && this.agenda.publicado > calendario.publicado)) return false;
    this.agenda = calendario;
    return true;
  }

  async divisasProductos() {
    return this.ref<import('./divisas').DivisasProductos>('divisas-productos.json');
  }

  async empresas() {
    return this.ref<import('./empresas').CatalogoEmpresas>('empresas.json');
  }

  /** En memoria salvo que se pase `empresas` al crear (la web: datos/empresas/aprendidas.json). */
  empresasAprendidas() {
    return (this.aprendidasEmpresas ??= new EmpresasAprendidas(this.opcionesEmpresas ?? null));
  }

  async mercado() {
    return this.ref<{ niveles: NivelMercado[] }>('mercado.json')?.niveles ?? [];
  }

  async abrirHilo(h: HiloNuevo) {
    const id = `hilo-${this.bandeja.length + 1}`;
    const cuando = new Date().toISOString();
    const { texto, ...resto } = h;
    this.bandeja.push({
      ...resto, id, estado: 'nuevo', creado: cuando, actualizado: cuando,
      mensajes: [{ id: `${id}.1`, de: 'cliente', quien: h.cliente, texto, cuando }],
      historial: [{ estado: 'nuevo', quien: `faro (por ${h.cliente})`, cuando }],
    });
    return { id };
  }

  async avisar(a: { gestor: string; cliente: string; texto: string }) {
    const id = `hilo-${this.bandeja.length + 1}`;
    const cuando = new Date().toISOString();
    this.bandeja.push({
      cliente: a.cliente, cartera: null, tipo: 'aviso', motivo: 'aviso', id, estado: 'respondido', creado: cuando, actualizado: cuando,
      mensajes: [{ id: `${id}.1`, de: 'gestor', quien: a.gestor, texto: a.texto, cuando }],
      historial: [{ estado: 'respondido', quien: a.gestor, cuando }],
    });
    return { id };
  }

  async compartir(a: { gestor: string; cliente: string; texto: string; compartida: RespuestaCompartidaHilo }) {
    const id = `hilo-${this.bandeja.length + 1}`;
    const cuando = new Date().toISOString();
    this.bandeja.push({
      cliente: a.cliente, cartera: null, tipo: 'aviso', motivo: 'compartida', id, estado: 'respondido', creado: cuando, actualizado: cuando,
      mensajes: [{ id: `${id}.1`, de: 'gestor', quien: a.gestor, texto: a.texto, cuando, compartida: a.compartida }],
      historial: [{ estado: 'respondido', quien: a.gestor, cuando }],
    });
    return { id };
  }

  async hilos(filtro: { cliente?: string } = {}) {
    return this.bandeja.filter((h) => !filtro.cliente || h.cliente === filtro.cliente).sort((a, b) => b.actualizado.localeCompare(a.actualizado));
  }

  private paso(h: Hilo, estado: EstadoHilo, quien: string) {
    const cuando = new Date().toISOString();
    h.estado = estado;
    h.actualizado = cuando;
    h.historial.push({ estado, quien, cuando });
  }

  async verHilo(id: string, quien: string) {
    const h = this.bandeja.find((x) => x.id === id);
    if (!h) return null;
    if (h.estado === 'nuevo') this.paso(h, 'visto', quien);
    return h;
  }

  async guardarBorrador(id: string, texto: string) {
    const h = this.bandeja.find((x) => x.id === id);
    if (!h) return null;
    h.borrador = { texto, cuando: new Date().toISOString() };
    return h;
  }

  async responderHilo(id: string, m: { quien: string; texto: string }) {
    const h = this.bandeja.find((x) => x.id === id);
    const texto = m.texto.trim();
    if (!h || !texto) return null;
    h.mensajes.push({ id: `${id}.${h.mensajes.length + 1}`, de: 'gestor', quien: m.quien, texto, cuando: new Date().toISOString() });
    delete h.borrador;
    if (h.estado === 'nuevo') this.paso(h, 'visto', m.quien);
    // Contestar a un hilo ya confirmado no lo reabre.
    if (h.estado !== 'confirmado') this.paso(h, 'respondido', m.quien);
    return h;
  }

  async confirmarHilo(id: string, c: { texto: string; fichero: string; filas: number[] }) {
    const h = this.bandeja.find((x) => x.id === id);
    if (!h || h.estado === 'confirmado') return null;
    h.mensajes.push({ id: `${id}.${h.mensajes.length + 1}`, de: 'faro', quien: 'faro', texto: c.texto, cuando: new Date().toISOString(), evidencia: { fichero: c.fichero, filas: c.filas } });
    this.paso(h, 'confirmado', `faro (extracto ${c.fichero})`);
    return h;
  }

  async avisosCliente(cliente: string) {
    return this.bandeja.filter((h) => h.cliente === cliente)
      .flatMap((h) => h.mensajes.filter((x) => x.de !== 'cliente' && !x.entregado).map((x) => ({ ...x, hilo: h.id })))
      .sort((a, b) => a.cuando.localeCompare(b.cuando));
  }

  async marcarEntregados(cliente: string, ids: string[]) {
    for (const h of this.bandeja.filter((x) => x.cliente === cliente)) for (const m of h.mensajes) if (m.de !== 'cliente' && ids.includes(m.id)) m.entregado = true;
  }

}
