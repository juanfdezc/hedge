/**
 * Lo que sabe hacer el trabajador de Hedge sobre Postgres (`pnpm trabajos`). Cada trabajo se hace dentro de su espacio y
 * como la persona que lo dejó: lo que vea al hacerlo es lo que ella puede ver (las políticas de la base), nada más.
 */
import { type Escribir, TRABAJO_ESCRIBIR, type TrabajoEscribir } from '../agente/escritas';
import { ejecutarHerramienta, ejecutarHerramientaGestor } from '../herramientas';
import type { Sql } from './base';
import { almacenesEn } from './almacenes-postgres';
import { DatosPostgres } from './datos-postgres';
import { entradaA } from './entrada';
import type { Originales } from './originales';
import type { Hacer } from './trabajos';

export interface OpcionesTrabajos {
  /** La web: el rol `faro_app`, que entra como la persona. */
  app: Sql;
  originales?: Originales;
  /** El modelo que escribe una fija cuando el código no sabe generalizarla. Sin él, solo el código. */
  escribir?: Escribir;
  hoy?: () => string;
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
  };
}
