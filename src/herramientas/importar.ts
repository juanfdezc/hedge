import { aliasDe, perfilDe, type Perfil } from '../ingesta/comun';
import { tipoDeFichero } from '../ingesta/tabla';
import { leerInformeDeCartera } from '../ingesta/informe-pdf';
import type { CabeceraAprendida, CabeceraCandidata } from '../ingesta/informe-general';
import { type AlmacenFormatos, leerConAyuda, type ProponerMapeo } from '../ingesta/mapeo-asistido';
import { leerPdf } from '../ingesta/pdf';
import { prepararExtracto, type Servicio } from '../ingesta/preparar';
import type { Catalogo } from '../ingesta/productos';
import type { Movimiento } from '../motor';
import { type AltaCliente, type PuertaIngesta, seccionesDe, valoracionDeInforme } from './datos-locales';

/**
 * Lo que ve el gestor al subir un fichero: si se ha podido leer, cómo se ha entendido y qué hay que revisar.
 * No lleva cifras de la cartera: esas las da después resumen_cartera, como siempre.
 */
export interface InformeImportacion {
  ok: boolean;
  fichero: string;
  alias: string | null;
  nombre: string | null;
  contenido: 'movimientos' | 'posiciones' | 'informe PDF' | null;
  /** Cómo se ha entendido el formato: diccionario, formato guardado o un modelo comprobado por el código. */
  via: 'diccionario' | 'formato guardado' | 'modelo' | 'informe PDF' | null;
  formato: { tabla: string; hoja: string; filaCabecera: number; fechas: string; decimales: string; columnas: Record<string, string>; sinUsar: string[] } | null;
  filas: number;
  carteras: { id: string; nombre: string; servicio: Servicio; servicioSupuesto: boolean }[];
  /** Lo que falta para poder darlo de alta (perfil, servicio…), para pedírselo al gestor. */
  falta: ('perfil' | 'nombre')[];
  /** El cliente ya estaba en Faro: estos datos sustituyen a los anteriores. */
  reemplaza: boolean;
  /** Si ya estaba: sus movimientos de antes, para saber qué trae de nuevo este fichero (no se enseña). */
  previos?: Movimiento[];
  errores: string[];
  avisos: string[];
  /** Un informe en PDF cuyas tablas no se han entendido: sus cabeceras, para pedir ayuda (src/ingesta/informe-asistido.ts). */
  candidatas?: CabeceraCandidata[];
}

export interface OpcionesImportar {
  /** Alias del cliente en la entidad. Si no viene, sale del nombre. Las carteras toman ids estables a partir de él. */
  alias?: string;
  nombre?: string;
  perfil?: string;
  servicio?: Servicio;
  formatos?: AlmacenFormatos;
  proponer?: ProponerMapeo;
  /** Cabeceras de informes de otros bancos que ya se han aprendido (con un modelo, comprobado por el código). */
  cabeceras?: CabeceraAprendida[];
}

/** Si el cliente ya estaba: ids de sus carteras y, en el informe, sus movimientos de antes. */
async function anteriores(datos: PuertaIngesta, alias: string, inf: InformeImportacion): Promise<string[] | null> {
  const previo = await datos.cliente(alias);
  if (!previo) return null;
  inf.reemplaza = true;
  inf.previos = [];
  for (const k of previo.carteras) inf.previos.push(...((await datos.movimientos(k.id))?.movimientos ?? []));
  return previo.carteras.map((k) => k.id);
}

const donde = (i: { hoja?: string; fila?: number; pagina?: number; mensaje: string }) =>
  `${i.pagina ? `p. ${i.pagina}: ` : i.fila ? `fila ${i.fila}: ` : ''}${i.mensaje}`;

/**
 * Lee el extracto o el informe de un cliente que manda la entidad y, si se lee entero y cuadra, lo carga en `datos`.
 * Si el cliente ya existe, sus datos se sustituyen por los nuevos (mismo alias, mismas carteras).
 */
export async function importarCliente(datos: PuertaIngesta, contenido: Uint8Array, fichero: string, op: OpcionesImportar = {}): Promise<InformeImportacion> {
  const inf: InformeImportacion = {
    ok: false, fichero, alias: null, nombre: op.nombre?.trim() || null, contenido: null, via: null, formato: null, filas: 0, carteras: [], falta: [], reemplaza: false, errores: [], avisos: [],
  };

  if (tipoDeFichero(contenido) === 'pdf') {
    inf.contenido = 'informe PDF';
    inf.via = 'informe PDF';
    const doc = await leerPdf(contenido);
    inf.errores.push(...doc.errores.map(donde));
    inf.avisos.push(...doc.avisos.map(donde));
    if (doc.errores.length) return inf;
    const informe = leerInformeDeCartera(doc, { aprendidas: op.cabeceras ?? [] });
    if (informe.candidatas?.length) inf.candidatas = informe.candidatas;
    inf.errores.push(...informe.errores.map(donde));
    inf.avisos.push(...informe.avisos.map(donde));
    const perfil = perfilDe(op.perfil);
    if (!perfil) inf.falta.push('perfil');
    if (!inf.nombre) inf.falta.push('nombre');
    if (!informe.cuadra || inf.falta.length) return inf;
    const alias = op.alias ?? aliasDe(inf.nombre!);
    const multiples = informe.subcarteras.length > 1;
    const antes = await anteriores(datos, alias, inf);
    inf.carteras = informe.subcarteras.map((s, i) => ({
      id: antes?.length === informe.subcarteras.length ? antes[i]! : multiples ? `${alias}-${i + 1}` : alias, nombre: s.nombre, servicio: s.servicio ?? op.servicio ?? 'asesorada', servicioSupuesto: !s.servicio && !op.servicio,
    }));
    if (inf.carteras.some((k) => k.servicioSupuesto)) inf.avisos.push('El informe no dice el tipo de servicio de alguna subcartera: se trata como asesorada (supuesto).');
    // El resto del informe (idoneidad, evolución, repartos…), si es el de Orvenza: lo que no cuadra no se usa, pero no impide la carga.
    const secciones = informe.lector === 'orvenza' ? seccionesDe(doc, informe) : undefined;
    if (secciones) inf.avisos.push(...secciones.errores.map((e) => `${donde(e)} No se usa.`), ...secciones.avisos.map(donde));
    const alta: AltaCliente = {
      alias, perfil: perfil!,
      carteras: informe.subcarteras.map((s, i) => ({ ...inf.carteras[i]!, valoraciones: [valoracionDeInforme(informe, s, fichero, secciones)] })),
    };
    await datos.guardarDocumento(fichero, contenido);
    await datos.agregarCliente(alta);
    inf.filas = informe.subcarteras.reduce((n, s) => n + s.posiciones.length, 0);
    inf.alias = alias;
    inf.ok = true;
    if (!multiples) inf.avisos.push('El informe trae posiciones y valor, pero no movimientos: no hay coste, plusvalías ni fiscalidad.');
    return inf;
  }

  const catalogo: Catalogo = await datos.productos();
  const lectura = await leerConAyuda(contenido, { catalogo, ...(op.formatos ? { formatos: op.formatos } : {}), ...(op.proponer ? { proponer: op.proponer } : {}) });
  const ex = lectura.extracto;
  inf.via = lectura.via;
  inf.errores.push(...ex.errores.map(donde));
  inf.avisos.push(...ex.avisos.map(donde));
  if (ex.formato) {
    inf.contenido = ex.formato.contenido;
    inf.formato = {
      tabla: ex.formato.tabla, hoja: ex.formato.hoja, filaCabecera: ex.formato.filaCabecera, fechas: ex.formato.fechas, decimales: ex.formato.decimales,
      columnas: ex.formato.columnas as Record<string, string>, sinUsar: ex.formato.sinReconocer,
    };
  }
  inf.filas = ex.movimientos.length;
  inf.nombre ??= ex.cuenta.titular ?? null;
  if (ex.errores.length) return inf;

  const perfil = op.perfil ?? ex.cuenta.perfil;
  if (!perfilDe(perfil)) inf.falta.push('perfil');
  if (!inf.nombre) inf.falta.push('nombre');
  if (inf.falta.length) return inf;
  const prep = prepararExtracto(contenido, ex, catalogo, {
    nombreFichero: fichero, nombre: inf.nombre!, perfil: perfil!, ...(op.servicio ? { servicio: op.servicio } : {}), ...(op.alias ? { alias: op.alias } : {}),
  });
  inf.errores.push(...prep.errores.map(donde));
  for (const a of prep.avisos.map(donde)) if (!inf.avisos.includes(a)) inf.avisos.push(a);
  if (!prep.payload) return inf;
  const { cliente, cartera, productos } = prep.payload;
  const antes = await anteriores(datos, cliente.alias, inf);
  // Con una sola cartera antes y ahora, se conserva su id: los hilos y lo que el gestor tenga apuntado siguen valiendo.
  const id = antes?.length === 1 ? antes[0]! : cliente.alias;
  inf.carteras = [{ id, nombre: cartera.nombre, servicio: cartera.servicio, servicioSupuesto: cartera.servicio_supuesto }];
  await datos.guardarDocumento(fichero, contenido);
  await datos.agregarCliente(
    { alias: cliente.alias, perfil: cliente.perfil_riesgo as Perfil, carteras: [{ ...inf.carteras[0]!, movimientos: { fichero, movimientos: ex.movimientos } }] },
    Object.fromEntries(productos.map(({ isin, ...ficha }) => [isin, ficha])),
  );
  inf.alias = cliente.alias;
  inf.ok = true;
  return inf;
}
