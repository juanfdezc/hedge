/**
 * Lo que sabe hacer el trabajador de Hedge sobre Postgres (`pnpm trabajos`). Cada trabajo se hace dentro de su espacio y
 * como la persona que lo dejó: lo que vea al hacerlo es lo que ella puede ver (las políticas de la base), nada más.
 */
import { type Escribir, TRABAJO_ESCRIBIR, type TrabajoEscribir } from '../agente/escritas';
import { ejecutarHerramienta, ejecutarHerramientaGestor } from '../herramientas';
import { aliasDe } from '../ingesta/comun';
import { esFallo, leerAislado, type OpcionesAislado } from '../ingesta/aislado';
import type { Leer } from '../ingesta/servicio-lectura';
import type { FormatoGuardado } from '../ingesta/mapeo-asistido';
import { cajonEnPostgres } from './almacen-postgres';
import type { Sql } from './base';
import { almacenesEn, TABLAS } from './almacenes-postgres';
import { DatosPostgres, escrituraEn } from './datos-postgres';
import { type Ejemplo, TRABAJO_INGERIR } from './ejemplos';
import { entradaA } from './entrada';
import { inicialesDe } from './personas';
import type { Originales } from './originales';
import type { Hacer } from './trabajos';

export interface OpcionesTrabajos {
  /** La web: el rol `faro_app`, que entra como la persona. */
  app: Sql;
  originales?: Originales;
  /** El modelo que escribe una fija cuando el código no sabe generalizarla. Sin él, solo el código. */
  escribir?: Escribir;
  /** Quien escribe lo que llega (la puerta de la ingesta): sin él, no se pueden dar de alta los clientes de ejemplo. */
  servicio?: Sql;
  /** La gestora de los clientes de ejemplo de banca privada. */
  gestora?: string;
  /** Los límites del proceso que lee cada fichero subido. */
  lector?: OpcionesAislado;
  /** Quién lee cada fichero subido: por defecto, otro proceso de esta máquina; desplegado, el servicio de ingesta (D3). */
  leer?: Leer;
  hoy?: () => string;
  ahora?: () => Date;
}

export function trabajosDeHedge(op: OpcionesTrabajos): Record<string, Hacer> {
  const hoy = op.hoy ?? (() => new Date().toISOString().slice(0, 10));
  return {
    // Escribir como fija lo que el modelo contestó dos veces (decisión 58): repite sus consultas como quien preguntó.
    async [TRABAJO_ESCRIBIR](w) {
      if (!w.espacio) throw new Error('Un trabajo de plantilla sin espacio.');
      const { clave, para, quien } = w.carga as TrabajoEscribir['carga'];
      const e = entradaA(op.app, { espacio: w.espacio, persona: quien });
      const a = almacenesEn(e);
      const datos = new DatosPostgres({ entrada: e, sistema: entradaA(op.app, { espacio: w.espacio, persona: null }), ...(op.originales ? { originales: op.originales } : {}) });
      const escribir = op.escribir ? { escribir: op.escribir } : {};
      if (para === 'gestora') {
        const clientes = (await a.personas().directorio()).clientesDe(quien);
        const ctx = { datos, gestor: quien, clientes, hoy: hoy() };
        await a.escritas().escribirAhora(clave, { ejecutar: (n, x) => ejecutarHerramientaGestor(n, x, ctx), ...escribir });
      } else {
        const ficha = await datos.cliente(quien);
        if (!ficha) throw new Error(`No hay datos de «${quien}» en este espacio.`);
        const ctx = { datos, cliente: quien, controles: await a.controles().de(quien), hoy: hoy() };
        await a.escritas().escribirAhora(clave, { ejecutar: (n, x) => ejecutarHerramienta(n, x, ctx), ficha, ...escribir });
      }
    },
    // Un cliente de ejemplo que ha subido un visitante: se lee en otro proceso y, si entra, se da de alta en su espacio.
    async [TRABAJO_INGERIR](w) {
      if (!w.espacio) throw new Error('Un ejemplo sin espacio.');
      if (!op.servicio || !op.originales) throw new Error('El trabajador no tiene la puerta de la ingesta ni los originales.');
      const ahora = () => (op.ahora?.() ?? new Date()).toISOString();
      const sistema = entradaA(op.app, { espacio: w.espacio, persona: null });
      const a = almacenesEn(sistema);
      const ejemplos = a.ejemplos();
      const { id } = w.carga as { id: string };
      const ej = await ejemplos.uno(id);
      // Ya leído (un trabajo repetido tras una caída): no se vuelve a dar de alta.
      if (!ej || ej.estado === 'listo' || ej.estado === 'no_entra') return;
      await ejemplos.cambiar(id, (e) => ({ ...e, estado: 'leyendo' }));
      const fin = (cambios: Partial<Ejemplo>) => ejemplos.cambiar(id, (e) => ({ ...e, ...cambios, leido: ahora() }));

      const bytes = await op.originales.leer(ej.sha256);
      if (!bytes) return void (await fin({ estado: 'no_entra', errores: ['El fichero ya no está guardado. Súbelo otra vez.'] }));
      const datos = new DatosPostgres({ entrada: sistema, sistema, originales: op.originales, escritura: escrituraEn(op.servicio) });
      const dir = await a.personas().directorio();
      // Un documento para un cliente que ya está (decisión 95): sus datos pasan a ser los de este documento, con su alias.
      const previo = ej.para ? await datos.cliente(ej.para) : null;
      if (ej.para && (!previo || dir.usuario(ej.para)?.rol !== 'cliente')) return void (await fin({ estado: 'no_entra', errores: ['El cliente para el que era este documento ya no está en este espacio.'] }));
      // Si no, su alias, sin chocar con nadie del espacio (otra «Lucía M.» sería «lucia-m-2»).
      const base = aliasDe(ej.ficha.nombre).slice(0, 40).replace(/-+$/, '') || 'cliente';
      let alias = ej.para ?? base;
      if (!ej.para) for (let n = 2; dir.usuario(alias) || (await datos.cliente(alias)); n++) alias = `${base}-${n}`;
      const porSuCuenta = previo ? previo.canal === 'por_su_cuenta' : ej.ficha.tipo === 'por_su_cuenta';
      const formatos = await cajonEnPostgres<FormatoGuardado>(sistema, TABLAS.formatos).todos();
      const r = await (op.leer ?? leerAislado)({
        fichero: ej.fichero, contenido: Buffer.from(bytes).toString('base64'), alias, nombre: ej.ficha.nombre, perfil: ej.ficha.perfil,
        servicio: ej.ficha.tipo === 'por_su_cuenta' ? 'no_asesorada' : ej.ficha.tipo, catalogo: await datos.productos(), formatos,
      }, op.lector);
      if (esFallo(r)) return void (await fin({ estado: 'no_entra', errores: [r.mensaje] }));
      const { informe } = r;
      const leido = { contenido: informe.contenido, filas: informe.filas, via: informe.via, avisos: informe.avisos.slice(0, 20) };
      if (!r.alta) {
        const falta = informe.falta.map((f) => (f === 'perfil' ? 'Falta su perfil de riesgo.' : 'Falta su nombre.'));
        const errores = [...informe.errores, ...falta].slice(0, 20);
        return void (await fin({ ...leido, estado: 'no_entra', errores: errores.length ? errores : ['No se ha podido leer entero.'] }));
      }
      // Por su cuenta, todo es no asesorado (lo que no lo sea no se da de alta así).
      if (porSuCuenta && r.alta.cliente.carteras.some((k) => k.servicio !== 'no_asesorada')) {
        return void (await fin({ ...leido, estado: 'no_entra', errores: [previo ? 'El informe trae carteras con gestor (asesorada o discrecional), y en Hedge inviertes por tu cuenta: para probarlo, empieza con tus datos en la web como cliente con gestor.' : 'El informe trae carteras con gestor (asesorada o discrecional): súbelo como cliente con gestora.'] }));
      }
      await datos.guardarDocumento(r.alta.fichero, bytes);
      await datos.agregarCliente({ ...r.alta.cliente, canal: porSuCuenta ? 'por_su_cuenta' : 'banca_privada' }, r.alta.productos);
      if (!previo) {
        await a.personas().alta(alias, {
          rol: 'cliente', nombre: ej.ficha.nombre, iniciales: inicialesDe(ej.ficha.nombre), detalle: `Cliente de ejemplo · ${ej.fichero}`,
          ...(porSuCuenta ? {} : { gestor: op.gestora ?? 'marta-r' }),
        });
      }
      await a.novedades().anadir(() => ({
        alias, nombre: ej.ficha.nombre, fichero: r.alta!.fichero, nuevo: !previo, movimientos: [], confirmados: [], carteras: r.alta!.cliente.carteras.map((k) => k.id), cuando: ahora(),
      }));
      await fin({ ...leido, estado: 'listo', alias, errores: [] });
    },
  };
}
