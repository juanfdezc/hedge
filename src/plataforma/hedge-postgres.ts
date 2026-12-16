/**
 * La plataforma sobre Postgres: cada petición entra a su espacio como su persona, y cada operación es una transacción
 * con las políticas de la base delante. La web no guarda nada; puede haber las instancias que hagan falta.
 */
import type { CarpetaEntidad, EstadoCarpeta, Novedad } from '../herramientas/fuentes';
import { abrirCompartida, almacenesEn, topesEn } from './almacenes-postgres';
import type { Sql } from './base';
import { DatosPostgres, escrituraEn } from './datos-postgres';
import { encolarEn } from './cola-postgres';
import { comprobarSubida } from '../ingesta/seguridad';
import { cortar } from '../almacen/texto';
import { MAX_EJEMPLOS, TRABAJO_INGERIR } from './ejemplos';
import { type AccesosMcp, huellaDeToken, tokenNuevo } from './accesos';
import { entradaA, entradaEn, type Quien } from './entrada';
import { apuntarLlegados, DemasiadosEspacios, type Hedge, type Plataforma } from './hedge';
import type { Originales } from './originales';
import type { Limites } from './topes';
import type { Trabajo } from './trabajos';
import { cerrarTurnoEnPostgres } from './turno-postgres';

export interface OpcionesPostgres {
  /** La conexión de la web: el rol `faro_app`, que no puede saltarse las políticas. */
  app: Sql;
  originales?: Originales;
  limites?: Limites;
  /** El espacio de la demo. Sin él, la plantilla (lo dice la base). Con él, todos entran ahí (no hay espacios por visitante). */
  espacio?: string;
  /** Cada visitante, su espacio (por defecto, sí, salvo con `espacio`). */
  porVisitante?: boolean;
  /**
   * Cuánto vive un espacio de visitante al abrirse y cuántos puede haber a la vez (la base los acota: de 1 a 168 horas,
   * como mucho 5.000); `seguirHoras`, hasta cuándo lo alarga cada uso (de 1 a 720; por defecto, 14 días).
   */
  visitas?: { horas?: number; maximo?: number; seguirHoras?: number };
  /** La carpeta de la entidad y quien escribe lo que llega (el servicio): solo el trabajador (`pnpm trabajos`), nunca la web. */
  carpeta?: { carpeta: CarpetaEntidad; servicio: Sql; gestora: string };
  ahora?: () => Date;
}

const CLAVE_CARPETA = 'estado';

export function plataformaEnPostgres(op: OpcionesPostgres): Plataforma {
  let restaurada = false;
  let demo: Promise<string> | null = null;
  const espacioDemo = () => (demo ??= op.espacio
    ? Promise.resolve(op.espacio)
    : op.app<{ id: string | null }[]>`select plataforma.espacio_de_la_demo() as id`.then(([f]) => {
      if (!f?.id) throw new Error('La base no tiene la plantilla de la demo: siémbrala (pnpm base sembrar).');
      return f.id;
    }).catch((e: unknown) => {
      demo = null;
      throw e;
    }));
  const ahora = op.ahora ? { ahora: op.ahora } : {};
  const porVisitante = op.porVisitante ?? !op.espacio;

  function para(quien: Quien): Hedge {
    const e = entradaA(op.app, quien);
    const a = almacenesEn(e, ahora);
    // Lo que el turno deja para la cola: sale con él, en su transacción.
    const pendientes: Trabajo[] = [];
    return {
      quien,
      datos: new DatosPostgres({ entrada: e, sistema: entradaA(op.app, { espacio: quien.espacio, persona: null }), ...(op.originales ? { originales: op.originales } : {}), ...ahora }),
      personas: a.personas(), conversaciones: a.conversaciones(), controles: a.controles(), turnos: a.turnos(), visitas: a.visitas(), novedades: a.novedades(),
      frases: a.frases(), escritas: a.escritas().conCola((w) => void pendientes.push(w)), sellos: a.sellos(), lunes: a.lunes(), cumplimiento: a.cumplimiento(),
      carpeta: () => a.carpeta().leer(CLAVE_CARPETA),
      ejemplos: a.ejemplos(),
      async subirEjemplo(fichero, bytes, ficha, sub = {}) {
        if (!porVisitante) return { ok: false, motivo: 'Subir clientes de ejemplo es para los espacios de visitante.' };
        if (!op.originales) return { ok: false, motivo: 'Este servidor no tiene dónde guardar ficheros.' };
        const c = comprobarSubida(bytes);
        if (!c.ok) return { ok: false, motivo: c.motivo };
        if (sub.unaVez && (await a.ejemplos().uno(sub.unaVez))) return { ok: false, motivo: 'Este enlace ya se usó: pide otro a tu asistente.' };
        if ((await a.ejemplos().todos()).length >= MAX_EJEMPLOS) {
          return { ok: false, motivo: `Ya has subido ${MAX_EJEMPLOS} ficheros. Si quieres probar otros, borra tus datos y empieza otra vez.` };
        }
        const { sha256 } = await op.originales.poner(bytes);
        // El ejemplo, el límite MAX_EJEMPLOS y su trabajo, de una vez bajo cerrojo de espacio: evita TOCTOU en subidas simultáneas.
        const resultado = await e.tx(async (t) => {
          await t`select pg_advisory_xact_lock(hashtextextended(${quien.espacio} || '|agent.ejemplos', 0))`;
          const ejemplos = almacenesEn(entradaEn(t, quien), ahora).ejemplos();
          if ((await ejemplos.todos()).length >= MAX_EJEMPLOS) {
            return { limite: true as const };
          }
          const nuevo = {
            fichero: cortar(fichero.replace(/[\\/]/g, '_'), 120) || 'fichero', tipoFichero: c.tipo, sha256, bytes: bytes.byteLength, ficha, creado: (op.ahora?.() ?? new Date()).toISOString(),
            ...(sub.para ? { para: sub.para } : {}), ...(sub.via ? { via_mcp: sub.via } : {}),
          };
          const ej = sub.unaVez ? await ejemplos.nuevoUnaVez(sub.unaVez, nuevo) : await ejemplos.nuevo(nuevo);
          if (ej) await encolarEn(t, [{ tipo: TRABAJO_INGERIR, carga: { id: ej.id } }]);
          return { ejemplo: ej };
        });
        if ('limite' in resultado) {
          return { ok: false, motivo: `Ya has subido ${MAX_EJEMPLOS} ficheros. Si quieres probar otros, borra tus datos y empieza otra vez.` };
        }
        if (!resultado.ejemplo) return { ok: false, motivo: 'Este enlace ya se usó: pide otro a tu asistente.' };
        return { ok: true, ejemplo: resultado.ejemplo };
      },
      cerrarTurno: (turno, c) => cerrarTurnoEnPostgres(op.app, quien, turno, { ...c, trabajos: [...(c.trabajos ?? []), ...pendientes.splice(0)] }, ahora),
      accesos: accesosEn(e),
      sesionesMcp: a.sesionesMcp(),
      async seguirEspacio() {
        const [f] = await e.tx((t) => t<{ hasta: Date | string | null }[]>`select plataforma.seguir_espacio(${op.visitas?.seguirHoras ?? null}::int) as hasta`);
        if (!f?.hasta) return null;
        return f.hasta === 'infinity' || (f.hasta instanceof Date && !Number.isFinite(f.hasta.getTime())) ? 'siempre' : new Date(f.hasta).toISOString();
      },
    };
  }

  /** Los accesos de quien ha entrado, por las funciones de la base: `faro_app` no ve la tabla. */
  function accesosEn(e: ReturnType<typeof entradaA>): AccesosMcp {
    const iso = (x: Date | string | null) => (x === null ? null : new Date(x).toISOString());
    const vincular: AccesosMcp['vincular'] = async (huella, pide = {}) => {
      try {
        const [f] = await e.tx((t) => t<{ id: string; caduca_en: Date | null }[]>`
          select id, caduca_en from plataforma.crear_mi_acceso(${huella}, ${pide.nota ? cortar(pide.nota, 80) : null}, ${pide.dias ?? 30}::int)`);
        return { ok: true, id: f!.id, caduca: iso(f!.caduca_en) };
      } catch (err) {
        const c = (err as { code?: string }).code;
        if (c === '54000' || c === '42501') return { ok: false, motivo: (err as Error).message };
        throw err;
      }
    };
    return {
      disponible: true,
      async crear(pide = {}) {
        const token = tokenNuevo();
        const r = await vincular(huellaDeToken(token), pide);
        return r.ok ? { ok: true, acceso: { id: r.id, token, caduca: r.caduca } } : r;
      },
      vincular,
      async mios() {
        const filas = await e.tx((t) => t<{ id: string; nota: string | null; creado_en: Date; caduca_en: Date | null; usado_en: Date | null }[]>`
          select id, nota, creado_en, caduca_en, usado_en from plataforma.mis_accesos()`);
        return filas.map((f) => ({ id: f.id, nota: f.nota, creado: iso(f.creado_en)!, caduca: iso(f.caduca_en), usado: iso(f.usado_en) }));
      },
      async retirar(id) {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return false;
        const [f] = await e.tx((t) => t<{ ok: boolean }[]>`select plataforma.retirar_mi_acceso(${id}::uuid) as ok`);
        return !!f?.ok;
      },
    };
  }

  return {
    modo: 'postgres',
    espacios: porVisitante ? 'por_visitante' : 'uno',
    espacioDemo,
    async abrirEspacio(pide = {}) {
      if (!porVisitante) return { espacio: await espacioDemo(), hasta: null };
      const horas = pide.horas ?? op.visitas?.horas ?? 48;
      const maximo = pide.maximo ?? op.visitas?.maximo ?? 300;
      try {
        // Vacío: para quien prueba con sus datos (decisión 93); si no, una copia de la plantilla con los ejemplos.
        const [f] = pide.vacio
          ? await op.app<{ espacio: string; hasta: Date }[]>`select espacio, hasta from plataforma.abrir_espacio_vacio(${horas}::int, ${maximo}::int)`
          : await op.app<{ espacio: string; hasta: Date }[]>`select espacio, hasta from plataforma.abrir_espacio_de_visitante(${horas}::int, ${maximo}::int)`;
        return { espacio: f!.espacio, hasta: new Date(f!.hasta).toISOString() };
      } catch (e) {
        if ((e as { code?: string }).code === '54000') throw new DemasiadosEspacios();
        throw e;
      }
    },
    async cerrarEspacio(espacio) {
      if (!porVisitante || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(espacio)) return false;
      try {
        return await entradaA(op.app, { espacio, persona: null }).tx(async (t) => {
          const [f] = await t<{ ok: boolean }[]>`select plataforma.cerrar_espacio_de_visitante(${espacio}::uuid) as ok`;
          return !!f?.ok;
        });
      } catch (e) {
        if ((e as { code?: string })?.code === '42501') return false;
        throw e;
      }
    },
    async espacioVivo(espacio) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(espacio)) return null;
      const [f] = await op.app<{ hasta: Date | string | null }[]>`select plataforma.espacio_vivo(${espacio}::uuid) as hasta`;
      if (!f?.hasta) return null;
      return f.hasta === 'infinity' || (f.hasta instanceof Date && !Number.isFinite(f.hasta.getTime())) ? 'siempre' : new Date(f.hasta).toISOString();
    },
    para,
    async accesoMcp(huella) {
      if (!/^[0-9a-f]{64}$/.test(huella)) return null;
      const [f] = await op.app<{ espacio_id: string | null; persona: string | null }[]>`select espacio_id, persona from plataforma.resolver_acceso(${huella})`;
      return f?.espacio_id && f.persona ? { espacio: f.espacio_id, persona: f.persona } : null;
    },
    async abrirSello(id) {
      const hallado = await abrirCompartida(op.app, id);
      if (!hallado) return { espacio: '', estado: { estado: 'no_existe' } };
      const { espacio, sello } = hallado;
      if (sello.retirado) return { espacio, estado: { estado: 'retirado' } };
      if (sello.caduca <= (op.ahora ? op.ahora() : new Date()).toISOString()) return { espacio, estado: { estado: 'caducado' } };
      return { espacio, estado: { estado: 'vigente', sello } };
    },
    topes: topesEn(op.app, op.limites, op.ahora),
    ...(op.carpeta ? {
      async sincronizar(): Promise<Novedad[]> {
        const c = op.carpeta!;
        const espacio = await espacioDemo();
        // La carpeta la lee el sistema; lo que llega lo escribe el servicio por la puerta de la ingesta.
        const sistema = { espacio, persona: null };
        const datos = new DatosPostgres({ entrada: entradaA(op.app, sistema), escritura: escrituraEn(c.servicio), ...(op.originales ? { originales: op.originales } : {}), ...ahora });
        const guardada = almacenesEn(entradaA(op.app, sistema), ahora).carpeta();
        // Sigue donde lo dejó el trabajador anterior: lo ya leído no se vuelve a leer (ni se cuenta otra vez como novedad).
        if (!restaurada) {
          const f = await guardada.leer(CLAVE_CARPETA);
          if (f) c.carpeta.restaurar(f);
          restaurada = true;
        }
        const llegados = await c.carpeta.sincronizar(datos);
        await apuntarLlegados(para(sistema), llegados, c.gestora, op.ahora);
        const foto: EstadoCarpeta = c.carpeta.foto();
        await guardada.cambiar(CLAVE_CARPETA, () => foto);
        return llegados;
      },
    } : {}),
  };
}
