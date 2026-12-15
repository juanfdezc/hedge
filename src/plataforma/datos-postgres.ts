/**
 * La puerta de datos, sobre Postgres (docs/plataforma.md §7; lo que el diseño llama `DatosSupabase`). Es la misma
 * interfaz que `DatosLocales` (los ficheros de datos/): el motor, el guardián, las herramientas y el auditor no saben
 * cuál tienen debajo, y con los mismos datos dicen lo mismo, al céntimo (tests/datos-postgres.test.ts).
 *
 * Una instancia es de UNA entrada: un espacio y una persona (o el sistema). Lo que devuelve es lo que la base le deja
 * ver a esa persona: el aislamiento no depende de que el código se acuerde de filtrar. Se crea una por petición: guarda
 * lo que lee mientras dura (un turno pregunta muchas veces por el mismo cliente), no entre peticiones.
 *
 * Qué escribe y por dónde:
 * - lo que pasa al usar Hedge (hilos, memoria, actas, dudas, lo subido): por su cajón o su diario, como esa persona;
 * - lo que llega de la entidad (clientes, extractos, informes): por la puerta de escritura, las funciones
 *   public.faro_*, que solo puede llamar el servicio. Sin ella, esta puerta solo lee.
 * Los originales (el contenido de cada fichero) no van en la base: van a `Originales`, por su huella.
 */
import { createHash } from 'node:crypto';
import type { PuertaIngesta, AltaCliente } from '../herramientas/datos-locales';
import { type AgendaFichero, agendaDeFichero } from '../herramientas/agenda';
import { type CatalogoFichas, leerFichasProducto } from '../herramientas/fichas';
import { type CatalogoEstilos, type FondosSubidos, leerEstilosFondos } from '../herramientas/fondos';
import type { PropuestasSubidas } from '../herramientas/firmar';
import type { Hilos } from '../herramientas/hilos';
import { informeBancoDePaginas, quitarComunes } from '../herramientas/informes';
import type {
  AgendaGestor, Calendario, Canal, CarteraModelo, Comite, Documento, Escenarios, FichaCliente, Glosario, HiloNuevo, InformeBanco, Memoria, NivelMercado, PerdidaAnterior,
  RespuestaCompartidaHilo, Senales, Servicio, Tema, ValoracionInforme,
} from '../herramientas/tipos';
import type { Actas } from '../herramientas/acta';
import type { Dudas } from '../herramientas/dudas';
import type { Perfil } from '../ingesta/comun';
import { VERSION_LECTORES } from '../ingesta/comun';
import { leerPdf } from '../ingesta/pdf';
import type { Catalogo, FichaProducto } from '../ingesta/productos';
import { tipoDeFichero } from '../ingesta/tabla';
import { type Movimiento, VERSION_MOTOR } from '../motor';
import { almacenesEn } from './almacenes-postgres';
import type { Sql } from './base';
import type { Entrada } from './entrada';
import type { Originales } from './originales';

/** Llama a una función de la puerta de escritura de la base: public.faro_*(p jsonb). */
export type Llamar = <R = unknown>(funcion: string, p: unknown) => Promise<R>;

/** La puerta de escritura de la base (AGENTS.md): por aquí entra lo que llega de la entidad. Solo la tiene el servicio. */
export interface PuertaEscritura {
  /** Varias llamadas, todas o ninguna. */
  hacer<T>(f: (llamar: Llamar) => Promise<T>): Promise<T>;
}

/**
 * La puerta de escritura sobre una conexión que puede ponerse en el papel del servicio (`service_role`): la del
 * servicio de ingesta, nunca la de la web. Cada `hacer` es una transacción.
 */
export function escrituraEn(sql: Sql): PuertaEscritura {
  return {
    hacer: (f) => sql.begin(async (t) => {
      await t`set local role service_role`;
      const llamar: Llamar = async <R>(funcion: string, p: unknown) => {
        if (!/^faro_[a-z_]{1,50}$/.test(funcion)) throw new Error(`«${funcion}» no es una función de la puerta de escritura.`);
        // Como texto y convertido en la base: así el JSON llega tal cual, sin que el cliente lo vuelva a codificar.
        const [fila] = await t.unsafe<{ r: R }[]>(`select public.${funcion}(($1::text)::jsonb) as r`, [JSON.stringify(p)]);
        return fila!.r;
      };
      return f(llamar);
    }) as Promise<Awaited<ReturnType<typeof f>>>,
  };
}

export interface OpcionesDatosPostgres {
  /** El espacio y la persona que miran (o el sistema: un trabajo, la carpeta de la entidad). */
  entrada: Entrada;
  /**
   * La entrada del sistema a ese espacio, para lo que Hedge aprende mientras alguien lo usa (qué empresa es cada
   * nombre): lo comprueba el código y vale para todo el espacio, así que no lo apunta la persona. Sin ella, la de quien mira.
   */
  sistema?: Entrada;
  /** Dónde está el contenido de los ficheros. Sin ellos, `documento` no encuentra los que llegaron como fichero. */
  originales?: Originales;
  /** La puerta de escritura. Sin ella, no se pueden dar de alta clientes ni poner informes. */
  escritura?: PuertaEscritura;
  ahora?: () => Date;
}

const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const SUYO = '(select plataforma.espacio_actual())';
/** Los documentos de referencia que son un CSV: su original es ese texto, con este nombre de fichero. */
const CSV_REF: Record<string, string> = { 'fichas-producto.csv': 'fichas-producto', 'estilos-fondos.csv': 'estilos-fondos' };

type TipoGuardado = 'xlsx' | 'csv' | 'pdf';
function tipoGuardado(bytes: Uint8Array): TipoGuardado {
  const t = tipoDeFichero(bytes);
  return t === 'xlsx' ? 'xlsx' : t === 'pdf' ? 'pdf' : 'csv';
}

interface FicheroConocido { sha256: string; bytes: number; tipo: TipoGuardado; ruta: string | null }

/**
 * Los movimientos de cada extracto, de una petición a otra (decisión 88). Un extracto no cambia nunca: uno nuevo es otra
 * fila con otro id. Así la lista es la misma de una petición a la siguiente y el motor la pasa una vez por extracto (su
 * caché va por la lista, `cargarCartera`). Solo se usa después de que la base diga, como la persona que pregunta, cuál es
 * el extracto vigente que puede ver: la caché no deja ver nada que la base no deje.
 */
const MOVIMIENTOS = new Map<string, Movimiento[]>();
const MAX_EXTRACTOS = 2000;
function movimientosGuardados(extracto: string): Movimiento[] | undefined {
  const m = MOVIMIENTOS.get(extracto);
  if (m) {
    // El último usado va al final: se olvida antes el que lleva más tiempo sin usarse.
    MOVIMIENTOS.delete(extracto);
    MOVIMIENTOS.set(extracto, m);
  }
  return m;
}
function guardarMovimientos(extracto: string, m: Movimiento[]): void {
  MOVIMIENTOS.set(extracto, m);
  while (MOVIMIENTOS.size > MAX_EXTRACTOS) MOVIMIENTOS.delete(MOVIMIENTOS.keys().next().value!);
}

export class DatosPostgres implements PuertaIngesta {
  private readonly e: Entrada;
  private readonly espacio: string;
  private readonly hilos_: Hilos;
  memoria: Memoria;
  actas: Actas;
  dudas: Dudas;
  fondosSubidos: FondosSubidos;
  propuestasSubidas: PropuestasSubidas;
  /** Lo leído en esta petición. Se vacía cuando esta misma puerta escribe algo que lo cambia. */
  private leido = new Map<string, Promise<unknown>>();
  /** Originales ya guardados que aún no se han apuntado en la base (lo hace el alta que viene después). */
  private readonly porApuntar = new Map<string, FicheroConocido>();

  constructor(private readonly op: OpcionesDatosPostgres) {
    if (op.entrada.espacio === null) throw new Error('La puerta de datos es de un espacio: hay que entrar a uno.');
    this.e = op.entrada;
    this.espacio = op.entrada.espacio;
    const almacenes = almacenesEn(this.e, { guardarOriginal: (f, b, categoria) => this.subido(f, b, categoria), ...(op.ahora ? { ahora: op.ahora } : {}) });
    this.hilos_ = almacenes.hilos();
    this.memoria = almacenes.memoria();
    this.actas = almacenes.actas();
    this.dudas = almacenes.dudas();
    this.fondosSubidos = almacenes.fondosSubidos();
    this.propuestasSubidas = almacenes.propuestasSubidas();
  }

  private una<T>(clave: string, f: () => Promise<T>): Promise<T> {
    let p = this.leido.get(clave) as Promise<T> | undefined;
    if (!p) {
      p = f();
      this.leido.set(clave, p);
      // Un fallo no se queda guardado: la siguiente vez se vuelve a intentar.
      p.catch(() => this.leido.delete(clave));
    }
    return p;
  }

  // Clientes, carteras y sus datos ----------------------------------------------------------------

  cliente(alias: string): Promise<FichaCliente | null> {
    return this.una(`cliente|${alias}`, () => this.e.tx(async (t) => {
      const [c] = await t.unsafe<{ alias: string; perfil: Perfil; escala: string | null; canal: Canal; perdidas: PerdidaAnterior[] }[]>(
        `select alias, perfil_riesgo as perfil, perfil_escala as escala, canal, coalesce(perdidas_escritas, perdidas_anteriores::json) as perdidas from sec.clientes where espacio_id = ${SUYO} and alias = $1`, [alias]);
      if (!c) return null;
      // Una cartera tiene informe si de ella hay una valoración leída de un PDF del que también se leyó el resto.
      const carteras = await t.unsafe<{ clave: string; nombre: string; servicio: Servicio; supuesto: boolean; entidad: string | null; externa: boolean; movs: boolean; informe: boolean }[]>(
        `select k.clave, k.nombre, k.servicio, k.servicio_supuesto as supuesto, k.entidad, k.externa,
                exists (select 1 from silver.extractos x where x.cartera_id = k.id and x.vigente) as movs,
                exists (select 1 from silver.derivados v join silver.derivados s on s.espacio_id = v.espacio_id and s.fichero_id = v.fichero_id and s.clase = 'secciones'
                         where v.cartera_id = k.id and v.clase = 'valoracion') as informe
           from sec.carteras k
          where k.espacio_id = ${SUYO} and k.cliente = $1 and k.retirada_en is null
          order by k.posicion nulls last, k.clave`, [alias]);
      return {
        alias: c.alias, perfil: c.perfil, ...(c.escala ? { perfilEscala: c.escala } : {}), ...(c.canal === 'por_su_cuenta' ? { canal: c.canal } : {}),
        carteras: carteras.map((k) => ({
          id: k.clave, nombre: k.nombre, servicio: k.servicio, servicioSupuesto: k.supuesto, ...(k.entidad ? { entidad: k.entidad } : {}), ...(k.externa ? { externa: true } : {}),
          ...(k.informe ? { conInforme: true } : {}), ...(k.movs ? { conMovimientos: true } : {}),
        })),
        ...(c.perdidas?.length ? { perdidasAnteriores: c.perdidas } : {}),
      };
    }));
  }

  /** Los movimientos del extracto vigente de una cartera, en el orden del fichero, con las cifras tal como venían. */
  movimientos(cartera: string): Promise<{ fichero: string; movimientos: Movimiento[] } | null> {
    return this.una(`movimientos|${cartera}`, () => this.e.tx(async (t) => {
      const [x] = await t.unsafe<{ id: string; fichero: string }[]>(
        `select x.id, (select ef.nombre from bronze.espacio_ficheros ef where ef.espacio_id = x.espacio_id and ef.fichero_id = x.fichero_id
                        order by ef.recibido_en desc, ef.id desc limit 1) as fichero
           from silver.extractos x join sec.carteras k on k.id = x.cartera_id
          where x.espacio_id = ${SUYO} and k.clave = $1 and k.retirada_en is null and x.vigente`, [cartera]);
      if (!x) return null;
      const ya = movimientosGuardados(x.id);
      if (ya) return { fichero: x.fichero, movimientos: ya };
      const movimientos = await t.unsafe<Movimiento[]>(
        `select fila, to_char(fecha, 'YYYY-MM-DD') as fecha, tipo, isin, producto, participaciones::text as participaciones, precio::text as precio,
                importe::text as importe, comision::text as comision, retencion::text as retencion
           from silver.movimientos where extracto_id = $1 order by fila`, [x.id]);
      const lista = Object.freeze(movimientos.map((m) => Object.freeze({ ...m }))) as Movimiento[];
      guardarMovimientos(x.id, lista);
      return { fichero: x.fichero, movimientos: lista };
    }));
  }

  /** El catálogo: el público y, detrás, lo que solo conoce este espacio; cada uno en el orden en que entró. */
  async productos(): Promise<Catalogo> {
    const filas = await this.una('productos', () => this.e.tx((t) => t.unsafe<({ isin: string; supuesta: boolean } & Omit<FichaProducto, 'clasificacion_supuesta'>)[]>(
      `select isin, nombre, tipo, cotiza, clase, clasificacion_supuesta as supuesta from ref.productos
        where espacio_id is null or espacio_id = ${SUYO} order by (espacio_id is not null), orden`)));
    const catalogo: Catalogo = {};
    for (const { isin, supuesta, nombre, tipo, cotiza, clase } of filas) catalogo[isin] ??= { nombre, tipo, cotiza, clase, ...(supuesta ? { clasificacion_supuesta: true } : {}) };
    return catalogo;
  }

  /** La valoración de una cartera según el último informe que la trae, con el resto de las secciones de ese informe. */
  valoraciones(cartera: string): Promise<ValoracionInforme[]> {
    return this.una(`valoraciones|${cartera}`, () => this.e.tx(async (t) => {
      const [v] = await t.unsafe<{ valoracion: ValoracionInforme; secciones: ValoracionInforme['secciones'] | null }[]>(
        `select coalesce(v.escrito, v.datos::json) as valoracion,
                (select coalesce(s.escrito, s.datos::json) from silver.derivados s
                  where s.espacio_id = v.espacio_id and s.fichero_id = v.fichero_id and s.clase = 'secciones' limit 1) as secciones
           from silver.derivados v join sec.carteras k on k.id = v.cartera_id
          where v.espacio_id = ${SUYO} and k.clave = $1 and k.retirada_en is null and v.clase = 'valoracion'
          order by v.creado_en desc, v.id desc limit 1`, [cartera]);
      return v ? [{ ...(v.secciones ? { secciones: v.secciones } : {}), ...v.valoracion }] : [];
    }));
  }

  // Lo que la entidad y las fuentes públicas dicen (ref.documentos) -----------------------------

  /** Un documento de referencia vigente: el del espacio si lo tiene; si no, el público. */
  private ref<T>(nombre: string): Promise<T | null> {
    return this.una(`ref|${nombre}`, () => this.e.tx(async (t) => {
      const [d] = await t.unsafe<{ datos: T | null; texto: string | null }[]>(
        `select coalesce(escrito, datos::json) as datos, texto from ref.documentos
          where nombre = $1 and vigente and (espacio_id is null or espacio_id = ${SUYO}) order by espacio_id nulls last limit 1`, [nombre]);
      return (d?.datos ?? d?.texto ?? null) as T | null;
    }));
  }

  async carteraModelo(perfil: Perfil): Promise<CarteraModelo | null> {
    const m = await this.ref<{ comite: string; fichero: string; pagina: number; perfiles: Record<Perfil, CarteraModelo['pesos']> }>('cartera-modelo');
    const pesos = m?.perfiles[perfil];
    return m && pesos ? { comite: m.comite, fichero: m.fichero, pagina: m.pagina, pesos } : null;
  }

  calendario() {
    return this.ref<Calendario>('calendario');
  }

  comite() {
    return this.ref<Comite>('comite');
  }

  glosario() {
    return this.ref<Glosario>('glosario');
  }

  async temas() {
    return (await this.ref<{ temas: Tema[] }>('temas'))?.temas ?? [];
  }

  escenarios() {
    return this.ref<Escenarios>('escenarios');
  }

  senales() {
    return this.ref<Senales>('senales');
  }

  async mercado() {
    return (await this.ref<{ niveles: NivelMercado[] }>('mercado'))?.niveles ?? [];
  }

  ipc() {
    return this.ref<import('../herramientas/publicos').SerieIpc>('ipc');
  }

  tiposCambio() {
    return this.ref<import('../herramientas/publicos').TiposCambio>('tipos-cambio');
  }

  bancosCentrales() {
    return this.ref<import('../herramientas/bancos-centrales').BancosCentrales>('bancos-centrales');
  }

  divisasProductos() {
    return this.ref<import('../herramientas/divisas').DivisasProductos>('divisas-productos');
  }

  empresas() {
    return this.ref<import('../herramientas/empresas').CatalogoEmpresas>('empresas');
  }

  /** Lo aprendido sobre qué empresa es cada nombre: lo lee cualquiera del espacio; lo apunta el sistema. */
  empresasAprendidas() {
    return almacenesEn(this.op.sistema ?? this.e).empresasAprendidas();
  }

  /** Un documento de referencia que es un CSV: su texto, como los bytes del fichero que era. */
  private async csv(fichero: string): Promise<Uint8Array | null> {
    const texto = await this.ref<string>(CSV_REF[fichero]!);
    return typeof texto === 'string' ? new TextEncoder().encode(texto) : null;
  }

  fichasProducto(): Promise<CatalogoFichas | null> {
    return this.una('fichas', async () => {
      const bytes = await this.csv('fichas-producto.csv');
      return bytes ? leerFichasProducto('fichas-producto.csv', bytes) : null;
    });
  }

  estilosFondos(): Promise<CatalogoEstilos | null> {
    return this.una('estilos', async () => {
      const bytes = await this.csv('estilos-fondos.csv');
      return bytes ? leerEstilosFondos('estilos-fondos.csv', bytes) : null;
    });
  }

  /** La agenda de la gestora del espacio. Quien invierte por su cuenta no tiene. */
  async agendaGestor(cliente: string): Promise<AgendaGestor | null> {
    const c = await this.cliente(cliente);
    if (!c || c.canal === 'por_su_cuenta') return null;
    return this.una('agenda', async () => {
      const f = await this.ref<AgendaFichero>('agenda-gestora');
      return f ? agendaDeFichero(f) : null;
    });
  }

  // Los ficheros ----------------------------------------------------------------------------------

  private originales(): Originales {
    if (!this.op.originales) throw new Error('Esta puerta de datos no tiene dónde guardar los originales.');
    return this.op.originales;
  }

  /** El último fichero que este espacio conoce con ese nombre y que quien mira puede abrir. */
  private async conocido(fichero: string): Promise<FicheroConocido | null> {
    const pendiente = this.porApuntar.get(fichero);
    if (pendiente) return pendiente;
    return this.e.tx(async (t) => {
      const [f] = await t.unsafe<FicheroConocido[]>(
        `select f.sha256, f.bytes, f.tipo, f.ruta_storage as ruta from bronze.espacio_ficheros ef join bronze.ficheros f on f.id = ef.fichero_id
          where ef.espacio_id = ${SUYO} and ef.nombre = $1 order by ef.recibido_en desc, ef.id desc limit 1`, [fichero]);
      return f ?? null;
    });
  }

  /** El original de un fichero por su nombre, tal como lo citan las evidencias. Solo los que quien mira puede abrir. */
  async documento(fichero: string): Promise<Documento | null> {
    const f = await this.conocido(fichero);
    const bytes = f ? await this.op.originales?.leer(f.sha256) ?? null : fichero in CSV_REF ? await this.csv(fichero) : null;
    return bytes ? { fichero, bytes, tipo: tipoGuardado(bytes) } : null;
  }

  /** ¿Es el extracto de una cartera que el cliente tiene en otra entidad? Su gestora ni siquiera lo ve: para ella no existe. */
  async deOtraEntidad(fichero: string): Promise<boolean> {
    return this.e.tx(async (t) => {
      const [f] = await t.unsafe<{ externo: boolean | null }[]>(`select bool_or(externo) as externo from bronze.espacio_ficheros where espacio_id = ${SUYO} and nombre = $1`, [fichero]);
      return f?.externo === true;
    });
  }

  /** Los informes de estrategia de la entidad, por sus páginas ya extraídas (bronze.paginas_pdf): no se vuelve a leer el PDF. */
  informes(): Promise<InformeBanco[]> {
    return this.una('informes', () => this.e.tx(async (t) => {
      const paginas = await t.unsafe<{ nombre: string; pagina: number; texto: string }[]>(
        `with ultimo as (
           select distinct on (ef.nombre) ef.nombre, ef.fichero_id from bronze.espacio_ficheros ef
            where ef.espacio_id = ${SUYO} and ef.categoria = 'estrategia' order by ef.nombre, ef.recibido_en desc, ef.id desc)
         select u.nombre, p.pagina, p.texto from ultimo u join bronze.paginas_pdf p on p.fichero_id = u.fichero_id order by u.nombre, p.pagina`);
      const porNombre = new Map<string, string[]>();
      for (const p of paginas) porNombre.set(p.nombre, [...(porNombre.get(p.nombre) ?? []), p.texto]);
      // El mismo orden que la puerta local: por el nombre del fichero, como lo ordena JavaScript.
      return quitarComunes([...porNombre.keys()].sort().map((nombre) => informeBancoDePaginas(nombre, porNombre.get(nombre)!)));
    }));
  }

  // La puerta de la ingesta -------------------------------------------------------------------------

  private escritura(): PuertaEscritura {
    if (!this.op.escritura) throw new Error('Esta puerta de datos solo lee: dar de alta lo que llega de la entidad es cosa del servicio de ingesta.');
    return this.op.escritura;
  }

  /**
   * Guarda el original de un fichero que ha llegado de la entidad. En la base se apunta con el alta que viene después
   * (`agregarCliente` o `ponerInformeBanco`), que es quien sabe de quién es y qué es.
   */
  async guardarDocumento(fichero: string, bytes: Uint8Array): Promise<void> {
    const { sha256: huella, ruta } = await this.originales().poner(bytes);
    this.porApuntar.set(fichero, { sha256: huella, bytes: bytes.byteLength, tipo: tipoGuardado(bytes), ruta });
  }

  /** Lo que sube una persona al chat: el original, por su huella, y en la base, que es suyo (plataforma.apuntar_subido). */
  private async subido(fichero: string, bytes: Uint8Array, categoria: 'fondo' | 'propuesta'): Promise<void> {
    const { sha256: huella, ruta } = await this.originales().poner(bytes);
    await this.e.tx((t) => t.unsafe('select plataforma.apuntar_subido(($1::text)::jsonb)', [JSON.stringify({
      nombre: fichero, tipo: tipoGuardado(bytes), categoria, sha256: huella, bytes: bytes.byteLength, ruta_storage: ruta,
    })]));
  }

  /**
   * Da de alta un cliente ya leído y validado, o pone al día sus carteras, de una vez. Lo que el alta no dice (si invierte
   * por su cuenta, sus pérdidas de otros años, en qué entidad está cada cartera) se conserva: lo cuida la entidad.
   * Las carteras que ya no vienen se retiran; sus extractos no se borran.
   */
  async agregarCliente(c: AltaCliente, productos: Catalogo = {}): Promise<void> {
    const escritura = this.escritura();
    const previo = await this.cliente(c.alias);
    const antes = new Map((previo?.carteras ?? []).map((k) => [k.id, k]));
    const nuevos = Object.entries(productos).map(([isin, f]) => ({ isin, nombre: f.nombre, tipo: f.tipo, cotiza: f.cotiza, clase: f.clase, clasificacion_supuesta: f.clasificacion_supuesta ?? false }));
    // Los PDF de los que salen valoraciones: sus páginas se leen antes de abrir la transacción.
    const informes = new Map<string, { fichero: FicheroConocido | null; paginas: { pagina: number; texto: string }[]; carteras: AltaCliente['carteras'] }>();
    for (const k of c.carteras) {
      for (const v of k.valoraciones ?? []) {
        let i = informes.get(v.fichero);
        if (!i) {
          const fichero = await this.conocido(v.fichero);
          const bytes = fichero?.tipo === 'pdf' ? await this.op.originales?.leer(fichero.sha256) ?? null : null;
          const doc = bytes ? await leerPdf(bytes) : null;
          i = { fichero, paginas: doc && !doc.errores.length ? doc.paginas.map((p) => ({ pagina: p.pagina, texto: p.texto })) : [], carteras: [] };
          informes.set(v.fichero, i);
        }
        if (!i.carteras.includes(k)) i.carteras.push(k);
      }
    }
    const extractos = await Promise.all(c.carteras.filter((k) => k.movimientos).map(async (k) => ({ k, fichero: await this.conocido(k.movimientos!.fichero) })));

    await escritura.hacer(async (llamar) => {
      await llamar('faro_poner_cliente', {
        espacio: this.espacio, alias: c.alias, perfil: c.perfil, perfil_escala: previo?.perfilEscala ?? null, canal: previo?.canal ?? c.canal ?? 'banca_privada',
        perdidas_escritas: JSON.stringify(previo?.perdidasAnteriores ?? []), solo_estas: true,
        carteras: c.carteras.map((k) => ({
          clave: k.id, nombre: k.nombre, servicio: k.servicio, servicio_supuesto: k.servicioSupuesto, entidad: antes.get(k.id)?.entidad ?? null, externa: antes.get(k.id)?.externa ?? false,
        })),
      });
      for (const { k, fichero } of extractos) {
        const m = k.movimientos!;
        // Sin original (alguien dio de alta los movimientos sin el fichero), la huella es la de los propios movimientos.
        const texto = fichero ? null : JSON.stringify(m.movimientos);
        await llamar('faro_importar_extracto', {
          espacio: this.espacio, cartera: k.id, productos: nuevos, movimientos: m.movimientos, version_lector: VERSION_LECTORES, version_motor: VERSION_MOTOR,
          fichero: {
            nombre: m.fichero, tipo: fichero?.tipo === 'csv' ? 'csv' : fichero ? 'xlsx' : /\.csv$/i.test(m.fichero) ? 'csv' : 'xlsx', sha256: fichero?.sha256 ?? sha256(texto!),
            bytes: fichero?.bytes ?? texto!.length, origen: 'carpeta', ruta_storage: fichero?.ruta ?? null, dueno: c.alias, externo: antes.get(k.id)?.externa ?? false,
          },
        });
      }
      for (const [nombre, i] of informes) {
        const derivados: unknown[] = [];
        const valoraciones: unknown[] = [];
        let secciones: unknown = null;
        for (const k of i.carteras) {
          for (const v of (k.valoraciones ?? []).filter((x) => x.fichero === nombre)) {
            const { secciones: s, ...valoracion } = v;
            secciones ??= s ?? null;
            derivados.push({ clase: 'valoracion', cartera: k.id, version_lector: VERSION_LECTORES, escrito: JSON.stringify(valoracion) });
            valoraciones.push({ cartera: k.id, fecha: v.fecha, valor: v.valor, rent_anio_pct: v.rentAnioPct, pagina: v.pagina });
          }
        }
        if (secciones) derivados.push({ clase: 'secciones', version_lector: VERSION_LECTORES, escrito: JSON.stringify(secciones) });
        const texto = i.fichero ? null : JSON.stringify(derivados);
        await llamar('faro_importar_pdf', {
          espacio: this.espacio, paginas: i.paginas, derivados, valoraciones,
          fichero: {
            nombre, categoria: 'informe_cliente', sha256: i.fichero?.sha256 ?? sha256(texto!), bytes: i.fichero?.bytes ?? texto!.length, origen: 'carpeta',
            ruta_storage: i.fichero?.ruta ?? null, dueno: c.alias,
          },
        });
      }
    });
    for (const k of c.carteras) for (const f of [k.movimientos?.fichero, ...(k.valoraciones ?? []).map((v) => v.fichero)]) if (f) this.porApuntar.delete(f);
    this.leido.clear();
  }

  /**
   * Un informe del banco que acaba de pasar la entidad (decisión 80): se puede buscar en él y abrir su página y, si trae
   * un calendario más reciente que el que hay, pasa a ser «Lo que viene». Devuelve si su calendario ha quedado en uso.
   */
  async ponerInformeBanco(fichero: string, bytes: Uint8Array, calendario: Calendario | null): Promise<boolean> {
    const escritura = this.escritura();
    const { sha256: huella, ruta } = await this.originales().poner(bytes);
    const doc = await leerPdf(bytes);
    const enUsoAhora = await this.calendario();
    const enUso = !!calendario && !(enUsoAhora && enUsoAhora.fichero !== fichero && enUsoAhora.publicado > calendario.publicado);
    const escrito = calendario ? JSON.stringify(calendario) : null;
    await escritura.hacer(async (llamar) => {
      await llamar('faro_importar_pdf', {
        espacio: this.espacio, fichero: { nombre: fichero, categoria: 'estrategia', sha256: huella, bytes: bytes.byteLength, origen: 'carpeta', ruta_storage: ruta },
        paginas: doc.errores.length ? [] : doc.paginas.map((p) => ({ pagina: p.pagina, texto: p.texto })),
        derivados: escrito ? [{ clase: 'calendario', version_lector: VERSION_LECTORES, escrito }] : [],
      });
      if (enUso) await llamar('faro_poner_documento', { espacio: this.espacio, nombre: 'calendario', version: sha256(escrito!).slice(0, 16), fuente: fichero, escrito });
    });
    this.porApuntar.delete(fichero);
    this.leido.clear();
    return enUso;
  }

  // Los hilos con el gestor: sus reglas están en `Hilos` (hilos.ts); aquí, sobre su cajón de Postgres ------

  abrirHilo(h: HiloNuevo) {
    return this.hilos_.abrirHilo(h);
  }

  avisar(a: { gestor: string; cliente: string; texto: string }) {
    return this.hilos_.avisar(a);
  }

  compartir(a: { gestor: string; cliente: string; texto: string; compartida: RespuestaCompartidaHilo }) {
    return this.hilos_.compartir(a);
  }

  hilos(filtro: { cliente?: string } = {}) {
    return this.hilos_.hilos(filtro);
  }

  verHilo(id: string, quien: string) {
    return this.hilos_.verHilo(id, quien);
  }

  guardarBorrador(id: string, texto: string) {
    return this.hilos_.guardarBorrador(id, texto);
  }

  responderHilo(id: string, m: { quien: string; texto: string }) {
    return this.hilos_.responderHilo(id, m);
  }

  confirmarHilo(id: string, c: { texto: string; fichero: string; filas: number[] }) {
    return this.hilos_.confirmarHilo(id, c);
  }

  decidirCita(id: string, d: { quien: string; decision: 'confirmar' | 'otra_hora'; texto: string; enlace?: string }) {
    return this.hilos_.decidirCita(id, d);
  }

  avisosCliente(cliente: string) {
    return this.hilos_.avisosCliente(cliente);
  }

  marcarEntregados(cliente: string, ids: string[]) {
    return this.hilos_.marcarEntregados(cliente, ids);
  }
}
