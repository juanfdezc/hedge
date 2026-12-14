/**
 * La siembra de la plantilla: los clientes de la demo, tal como están en datos/, cargados en Postgres por la puerta de
 * la ingesta (las funciones public.faro_*, con el papel del servicio). Se puede repetir: lo que ya está no se duplica.
 *
 * Lo que se carga sale de los mismos lectores y de la misma puerta local que usa hoy la web (DatosLocales), para que
 * la base diga lo mismo que los ficheros. Las cifras no se guardan calculadas: se guardan los movimientos, y el motor
 * calcula con ellos como siempre (gold.instantaneas es solo la foto para auditar).
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { actasDe } from '../herramientas/acta';
import { DatosLocales } from '../herramientas/datos-locales';
import { type Catalogo, leerExcel, leerPdf, prepararExtracto, prepararPdf, VERSION_LECTORES } from '../ingesta';
import type { Sql } from './base';
import type { Originales } from './originales';
import { PERSONAS_DEMO } from './personas-demo';

/** Los documentos de referencia: cuáles son públicos (los lee cualquier espacio) y cuáles son de la entidad. */
export const REFERENCIA: { nombre: string; ruta: string; de: 'publico' | 'entidad'; fuente: string }[] = [
  { nombre: 'ipc', ruta: 'datos/ref/ipc.json', de: 'publico', fuente: 'INE' },
  { nombre: 'tipos-cambio', ruta: 'datos/ref/tipos-cambio.json', de: 'publico', fuente: 'BCE' },
  { nombre: 'bancos-centrales', ruta: 'datos/ref/bancos-centrales.json', de: 'publico', fuente: 'BCE, Reserva Federal, Banco de Inglaterra y Banco de Japón' },
  { nombre: 'divisas-productos', ruta: 'datos/ref/divisas-productos.json', de: 'publico', fuente: 'Las fichas públicas de cada producto' },
  { nombre: 'empresas', ruta: 'datos/ref/empresas.json', de: 'publico', fuente: 'OpenFIGI' },
  { nombre: 'glosario', ruta: 'datos/ref/glosario.json', de: 'publico', fuente: 'Hedge' },
  { nombre: 'temas', ruta: 'datos/ref/temas.json', de: 'publico', fuente: 'Hedge' },
  { nombre: 'fichas-producto', ruta: 'datos/ref/fichas-producto.csv', de: 'publico', fuente: 'Los KID públicos de cada producto' },
  { nombre: 'estilos-fondos', ruta: 'datos/ref/estilos-fondos.csv', de: 'publico', fuente: 'La web de cada gestora' },
  { nombre: 'cartera-modelo', ruta: 'datos/ref/cartera_modelo.json', de: 'entidad', fuente: 'El comité de inversiones de la entidad' },
  { nombre: 'comite', ruta: 'datos/ref/comite.json', de: 'entidad', fuente: 'El comité de inversiones de la entidad' },
  { nombre: 'calendario', ruta: 'datos/ref/calendario.json', de: 'entidad', fuente: 'El calendario de eventos de la entidad' },
  { nombre: 'escenarios', ruta: 'datos/ref/escenarios.json', de: 'entidad', fuente: 'Los informes de estrategia de la entidad' },
  { nombre: 'senales', ruta: 'datos/ref/senales.json', de: 'entidad', fuente: 'Los informes de estrategia de la entidad' },
  { nombre: 'mercado', ruta: 'datos/ref/mercado.json', de: 'entidad', fuente: 'Los informes de estrategia de la entidad' },
  { nombre: 'agenda-gestora', ruta: 'datos/ref/agenda-gestora.json', de: 'entidad', fuente: 'La agenda de la gestora' },
];

/** La memoria de partida de la demo: a qué cajón va cada lista. */
const MEMORIA: [string, string][] = [['objetivos', 'agent.objetivos'], ['vigias', 'agent.vigias'], ['compromisos', 'agent.compromisos'], ['notas', 'agent.notas']];

const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

interface ClienteJson {
  alias: string; perfil: string; perfilEscala?: string; canal?: string; perdidasAnteriores?: unknown[];
  carteras: { id: string; nombre: string; servicio: string; servicioSupuesto?: boolean; movimientos?: string; informe?: { fichero: string }; entidad?: string; externa?: boolean }[];
}

export interface OpcionesSiembra {
  /** El espacio que se siembra. Por defecto, la plantilla. */
  espacio?: string;
  /** Dónde guardar el contenido de cada fichero (para abrirlo y repetir las cuentas). Sin ellos, solo se apunta que existe. */
  originales?: Originales;
}

/** Siembra un espacio con la demo. Devuelve lo que ha hecho, en líneas para enseñar. Todo o nada. */
export async function sembrarPlantilla(sql: Sql, raiz: string, op: OpcionesSiembra = {}): Promise<string[]> {
  const leer = (ruta: string) => JSON.parse(readFileSync(join(raiz, ruta), 'utf8'));
  const bytesDe = (ruta: string) => new Uint8Array(readFileSync(join(raiz, ruta)));
  // El original, guardado por su huella antes de apuntarlo en la base: lo que la base cita, se puede abrir.
  const guardar = async (contenido: Uint8Array) => (op.originales ? (await op.originales.poner(contenido)).ruta : null);
  // Un documento, tal como se escribió: su JSON en un texto, para que la base conserve el orden de sus claves.
  const escrito = (x: unknown) => JSON.stringify(x);
  const lineas: string[] = [];
  const clientes = (leer('datos/clientes.json') as { clientes: ClienteJson[] }).clientes;
  const catalogoPublico = (leer('datos/productos.json') as { productos: Catalogo }).productos;
  // La misma puerta que usa hoy la web: de ella salen las valoraciones del informe y las actas, ya calculadas.
  const datos = await DatosLocales.crear(raiz);

  await sql.begin(async (t) => {
    const espacio = op.espacio ?? (await t<{ id: string }[]>`select plataforma.plantilla() as id`)[0]!.id;
    const en = <T extends object>(p: T) => ({ espacio, ...p });
    // Lo cargado antes de la plataforma (carteras sin la clave del código) no se mezcla con la siembra: primero se vacía.
    const claves = clientes.flatMap((c) => c.carteras.map((k) => k.id));
    const viejas = await t<{ nombre: string }[]>`select nombre from sec.carteras where espacio_id = ${espacio} and not (clave = any(${claves}))`;
    if (viejas.length) {
      throw new Error(`Ese espacio tiene ${viejas.length} ${viejas.length === 1 ? 'cartera cargada' : 'carteras cargadas'} antes de la plataforma (${viejas.map((v) => v.nombre).join(', ')}). `
        + 'La siembra no las mezcla con las de la demo: hay que vaciarlas antes (docs/plataforma.md, decisión D5).');
    }

    // Desde aquí, como el servicio de ingesta: solo puede lo que pueden las funciones public.faro_*.
    await t`set local role service_role`;
    const llamar = async <R = unknown>(funcion: string, p: unknown): Promise<R> => {
      // Como texto y convertido en la base: así el JSON llega tal cual, sin que el cliente lo vuelva a codificar.
      const [fila] = await t.unsafe<{ r: R }[]>(`select public.${funcion}(($1::text)::jsonb) as r`, [JSON.stringify(p)]);
      return fila!.r;
    };

    // 1. El catálogo público.
    for (const [isin, f] of Object.entries(catalogoPublico)) await llamar('faro_poner_producto', { isin, nombre: f.nombre, tipo: f.tipo, cotiza: f.cotiza, clase: f.clase });
    lineas.push(`Catálogo público: ${Object.keys(catalogoPublico).length} productos.`);

    // 2. Los documentos de referencia, con la huella de su contenido como versión.
    let puestos = 0;
    for (const r of REFERENCIA) {
      if (!existsSync(join(raiz, r.ruta))) continue;
      const texto = readFileSync(join(raiz, r.ruta), 'utf8');
      const contenido = r.ruta.endsWith('.json') ? { escrito: escrito(JSON.parse(texto)) } : { texto };
      const hecho = await llamar<string>('faro_poner_documento', {
        espacio: r.de === 'publico' ? 'publico' : espacio, nombre: r.nombre, version: sha256(texto).slice(0, 16), fuente: r.fuente, ...contenido,
      });
      if (hecho === 'puesto') puestos++;
    }
    lineas.push(`Referencia: ${REFERENCIA.length} documentos (${puestos} nuevos o cambiados).`);

    // 3. Las personas y los clientes con sus carteras.
    for (const [alias, p] of PERSONAS_DEMO) await llamar('faro_poner_persona', en({ alias, ...p }));
    for (const c of clientes) {
      await llamar('faro_poner_cliente', en({
        alias: c.alias, perfil: c.perfil, perfil_escala: c.perfilEscala ?? null, canal: c.canal ?? 'banca_privada', perdidas_escritas: escrito(c.perdidasAnteriores ?? []),
        carteras: c.carteras.map((k) => ({ clave: k.id, nombre: k.nombre, servicio: k.servicio, servicio_supuesto: k.servicioSupuesto ?? false, entidad: k.entidad ?? null, externa: k.externa ?? false })),
      }));
    }
    lineas.push(`Personas: ${PERSONAS_DEMO.length}. Clientes: ${clientes.length}, con ${clientes.reduce((n, c) => n + c.carteras.length, 0)} carteras.`);

    // 4. Los extractos: los mismos pasos que la puerta local (leer, clasificar lo que no está en el catálogo, pasar por el motor).
    const catalogo: Catalogo = { ...catalogoPublico };
    for (const c of clientes) {
      for (const k of c.carteras) {
        if (!k.movimientos) continue;
        const contenido = bytesDe(k.movimientos);
        const ex = await leerExcel(contenido, { catalogo });
        const prep = prepararExtracto(contenido, ex, catalogo, {
          nombreFichero: basename(k.movimientos), servicio: k.servicio as 'asesorada', nombre: ex.cuenta.titular ?? c.alias, perfil: ex.cuenta.perfil ?? c.perfil, origen: 'siembra',
        });
        if (!prep.payload) throw new Error(`${k.movimientos}: ${prep.errores.map((e) => e.mensaje).join('; ')}`);
        for (const { isin, ...ficha } of prep.payload.productos) catalogo[isin] = ficha;
        const r = await llamar<{ estado: string; movimientos?: number }>('faro_importar_extracto', en({
          fichero: { ...prep.payload.fichero, ruta_storage: await guardar(contenido), dueno: c.alias, externo: k.externa ?? false },
          cartera: k.id, productos: prep.payload.productos, filas: prep.payload.filas, movimientos: prep.payload.movimientos,
          formato: ex.formato, version_lector: VERSION_LECTORES, version_motor: prep.payload.version_motor, instantaneas: prep.payload.instantaneas,
        }));
        lineas.push(`${c.alias} · ${k.id}: ${basename(k.movimientos)}, ${r.estado}${r.movimientos === undefined ? '' : ` (${r.movimientos} movimientos)`}.`);
      }
    }

    // 5. Los informes en PDF de un cliente: sus páginas, la valoración de cada cartera y el resto de secciones (una vez).
    const informes = new Map<string, { alias: string; carteras: string[] }>();
    for (const c of clientes) {
      for (const k of c.carteras) {
        if (!k.informe) continue;
        const i = informes.get(k.informe.fichero) ?? { alias: c.alias, carteras: [] };
        i.carteras.push(k.id);
        informes.set(k.informe.fichero, i);
      }
    }
    for (const [ruta, i] of informes) {
      const contenido = bytesDe(ruta);
      const doc = await leerPdf(contenido);
      if (doc.errores.length) throw new Error(`${ruta}: ${doc.errores.map((e) => e.mensaje).join('; ')}`);
      const pdf = prepararPdf(contenido, doc.paginas, { nombreFichero: basename(ruta), categoria: 'informe_cliente', origen: 'siembra' });
      const derivados: unknown[] = [];
      const valoraciones: unknown[] = [];
      let secciones: unknown = null;
      for (const cartera of i.carteras) {
        for (const v of await datos.valoraciones(cartera)) {
          const { secciones: s, ...valoracion } = v;
          secciones ??= s ?? null;
          derivados.push({ clase: 'valoracion', cartera, version_lector: VERSION_LECTORES, escrito: escrito(valoracion) });
          valoraciones.push({ cartera, fecha: v.fecha, valor: v.valor, rent_anio_pct: v.rentAnioPct, pagina: v.pagina });
        }
      }
      if (secciones) derivados.push({ clase: 'secciones', version_lector: VERSION_LECTORES, escrito: escrito(secciones) });
      const r = await llamar<{ paginas_nuevas: number }>('faro_importar_pdf', en({ fichero: { ...pdf.fichero, ruta_storage: await guardar(contenido), dueno: i.alias }, paginas: pdf.paginas, derivados, valoraciones }));
      lineas.push(`${i.alias}: ${basename(ruta)}, ${doc.paginas.length} páginas (${r.paginas_nuevas} nuevas), ${i.carteras.length} carteras valoradas.`);
    }

    // 6. Los informes de estrategia de la entidad, por páginas (de ahí cita buscar_informes).
    const estrategia = join(raiz, 'datos/estrategia');
    const pdfs = existsSync(estrategia) ? readdirSync(estrategia).filter((f) => extname(f).toLowerCase() === '.pdf').sort() : [];
    let paginas = 0;
    for (const f of pdfs) {
      const contenido = bytesDe(join('datos/estrategia', f));
      const doc = await leerPdf(contenido);
      if (doc.errores.length) throw new Error(`${f}: ${doc.errores.map((e) => e.mensaje).join('; ')}`);
      const pdf = prepararPdf(contenido, doc.paginas, { nombreFichero: f, categoria: 'estrategia', origen: 'siembra' });
      await llamar('faro_importar_pdf', en({ fichero: { ...pdf.fichero, ruta_storage: await guardar(contenido) }, paginas: pdf.paginas }));
      paginas += doc.paginas.length;
    }
    lineas.push(`Estrategia de la entidad: ${pdfs.length} informes, ${paginas} páginas.`);

    // 7. La memoria de partida y las actas de la demo (su hoja de cifras ya la calculó el motor al cargar la puerta local).
    const memoria = existsSync(join(raiz, 'datos/memoria/demo.json')) ? (leer('datos/memoria/demo.json') as Record<string, { id: string }[]>) : {};
    const cuantos: string[] = [];
    for (const [lista, almacen] of MEMORIA) {
      const documentos = (memoria[lista] ?? []).map((x) => ({ clave: x.id, escrito: escrito(x) }));
      if (documentos.length) await llamar('faro_poner_en_cajon', en({ almacen, documentos }));
      cuantos.push(`${documentos.length} ${lista}`);
    }
    const actas = (await Promise.all(clientes.map((c) => actasDe(datos).de(c.alias)))).flat();
    if (actas.length) await llamar('faro_poner_en_cajon', en({ almacen: 'agent.actas', documentos: actas.map((a) => ({ clave: a.id, escrito: escrito(a) })) }));
    lineas.push(`Memoria de partida: ${cuantos.join(', ')} y ${actas.length} ${actas.length === 1 ? 'acta' : 'actas'}.`);
  });
  return lineas;
}
