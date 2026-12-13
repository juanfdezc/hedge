import { z } from 'zod';
import { CLASE } from '../formato';
import { type Cifra, type Clase, CLASES, type ResultadoHerramienta } from '../herramientas';
import { bloqueGrafico, type Grafico } from './grafico';

/**
 * El catálogo de gráficos. Lo comparten las respuestas fijas y el modelo: el modelo decide si un gráfico ayuda y cuál
 * (`mostrar_grafico`), y el código lo construye con cifras del motor. Así cada gráfico sale igual lo pida quien lo pida, y
 * sumar uno nuevo es añadir una entrada aquí, no enseñarle al modelo a dibujarlo.
 *
 * Las reglas de cuándo no merece la pena también están aquí, en el código: un gráfico con un solo dato, con dos meses o con
 * una sola clase no dice nada que no diga mejor una frase, y no se dibuja.
 */

type Obj = Record<string, any>;
/** Resultados de las herramientas, por nombre (y por `nombre:cartera` si se pidieron para una cartera). */
export type Resultados = Map<string, ResultadoHerramienta>;

export const TIPOS_GRAFICO = ['evolucion', 'reparto', 'frente_al_modelo', 'plan', 'productos', 'puntos', 'costes'] as const;
export type TipoGrafico = (typeof TIPOS_GRAFICO)[number];

/** Lo que dice el gráfico, para el modelo: cuándo enseñarlo. */
export const PARA_QUE: Record<TipoGrafico, string> = {
  evolucion: 'cómo ha ido el valor frente a lo aportado, mes a mes («¿cómo voy?», «¿cómo ha ido?», «¿he ganado?»)',
  reparto: 'cuánto hay en cada clase de activo, en euros («¿en qué estoy invertido?», «¿cuánto tengo en…?»)',
  frente_al_modelo: 'su reparto frente a la cartera modelo de su perfil («¿me alejo de mi perfil?»; no en no asesoradas)',
  plan: 'su reparto hoy, con el plan para volver al perfil y en el modelo (después de plan_al_modelo)',
  productos: 'cuánto vale cada producto («¿qué tengo?», «¿cómo va cada producto?»)',
  puntos: 'su cartera en cien puntos por clase de activo, para ver qué parte toca algo (lo que viene en el calendario, un tema)',
  costes: 'cuánto le cuesta al año cada producto, en euros, según su ficha (KID) («¿cuánto me cuestan mis fondos?», «¿cuánto pago en comisiones?»)',
};

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** "2026-10-30" → "oct 2026" (el auditor lo lee como fecha, no como cifra). */
const mesAnio = (iso: string) => `${MES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

const res = (rs: Resultados, nombre: string, cartera?: string) => (cartera && rs.get(`${nombre}:${cartera}`)) || rs.get(nombre);
const ok = (rs: Resultados, nombre: string, cartera?: string): Obj | null => {
  const r = res(rs, nombre, cartera);
  return r?.ok ? (r.datos as Obj) : null;
};
/** El id si la herramienta lo devolvió; si no, null (el gráfico deja ese hueco). */
const id = (rs: Resultados, nombre: string, cifra: string, cartera?: string): string | null => {
  const r = res(rs, nombre, cartera);
  return r?.ok && r.cifras.some((c) => c.id === cifra) ? cifra : null;
};
const fallo = (rs: Resultados, nombre: string, cartera?: string) => {
  const r = res(rs, nombre, cartera);
  return r && !r.ok ? r.mensaje : `no hay datos de ${nombre}`;
};

export type Construido = { grafico: Grafico } | { motivo: string };

interface Definicion {
  /** Las herramientas que necesita (pasan por el guardián: lo que el cliente no puede ver, no se dibuja). */
  llamadas(cartera?: string): [string, Record<string, unknown>][];
  construir(rs: Resultados, cartera?: string): Construido;
}

const conCartera = (cartera?: string) => (cartera ? { cartera } : {});

const DEFINICIONES: Record<TipoGrafico, Definicion> = {
  evolucion: {
    // Sin extracto, la evolución mes a mes que da el informe del banco (sin cartera, la global).
    llamadas: (c) => [['evolucion', conCartera(c)], ['informe_del_banco', { seccion: 'evolucion', ...conCartera(c) }]],
    construir(rs, c) {
      const e = ok(rs, 'evolucion', c);
      const b = e ? null : ok(rs, 'informe_del_banco#evolucion');
      if (b) {
        const k = res(rs, 'informe_del_banco#evolucion')!;
        const ids = b.puntos.map((p: Obj) => (k.ok ? k.cifras.find((x) => x.id.endsWith(`.${p.fecha}.valor`))?.id ?? null : null));
        if (b.puntos.length < 4 || ids.some((x: string | null) => !x)) return { motivo: 'Hay muy pocos meses para que un gráfico ayude: dilo con palabras.' };
        return {
          grafico: {
            tipo: 'linea', titulo: b.cartera === 'Cartera global' ? 'Cómo ha ido tu cartera este año' : `Cómo ha ido tu ${String(b.cartera).toLowerCase()} este año`, unidad: 'EUR',
            etiquetas: b.puntos.map((p: Obj) => mesAnio(p.fecha)),
            series: [{ nombre: 'Valor', cifras: ids }],
            nota: 'A fin de cada mes, según el informe del banco. El valor incluye las entradas y salidas de dinero.',
          },
        };
      }
      if (!e) return { motivo: fallo(rs, 'evolucion', c) };
      // Con dos o tres puntos, una línea no enseña nada: mejor decirlo con palabras.
      if (e.puntos.length < 4) return { motivo: 'Hay muy pocos meses para que un gráfico ayude: dilo con palabras.' };
      return {
        grafico: {
          tipo: 'linea', titulo: 'Cómo ha ido tu cartera', unidad: 'EUR',
          etiquetas: e.puntos.map((p: Obj) => mesAnio(p.fecha)),
          series: [
            { nombre: 'Valor', cifras: e.puntos.map((p: Obj) => id(rs, 'evolucion', `evolucion.${p.fecha}.valor`, c)) },
            { nombre: 'Aportado', cifras: e.puntos.map((p: Obj) => id(rs, 'evolucion', `evolucion.${p.fecha}.aportado`, c)) },
          ],
          nota: 'A fin de cada mes. El extracto solo trae el precio de cada operación: entre una y otra, el valor no se mueve.',
        },
      };
    },
  },
  reparto: {
    llamadas: () => [['resumen_cartera', {}]],
    construir(rs, c) {
      const r = ok(rs, 'resumen_cartera');
      if (!r) return { motivo: fallo(rs, 'resumen_cartera') };
      const k = (r.carteras as Obj[]).find((x) => x.id === c) ?? (r.carteras.length === 1 ? r.carteras[0] : null);
      if (!k) return { motivo: 'Tiene varias carteras: di de cuál (cartera).' };
      if (!k.importePorClase) return { motivo: `El informe del banco de la ${k.nombre} agrupa por tipo de producto, no por clase de activo.` };
      const conDinero = CLASES.filter((x) => k.importePorClase[x] !== '0.00');
      if (conDinero.length < 2) return { motivo: 'Todo está en una sola clase: no hay reparto que dibujar.' };
      return {
        grafico: {
          tipo: 'barras', titulo: 'Cómo se reparte tu cartera', unidad: 'EUR',
          etiquetas: conDinero.map((x) => CLASE[x]),
          series: [{ nombre: 'Tu cartera', cifras: conDinero.map((x) => id(rs, 'resumen_cartera', `resumen.${k.id}.importe.${x}`)) }],
        },
      };
    },
  },
  puntos: {
    llamadas: () => [['resumen_cartera', {}]],
    construir(rs, c) {
      const r = ok(rs, 'resumen_cartera');
      if (!r) return { motivo: fallo(rs, 'resumen_cartera') };
      const k = (r.carteras as Obj[]).find((x) => x.id === c) ?? (r.carteras.length === 1 ? r.carteras[0] : null);
      if (!k) return { motivo: 'Tiene varias carteras: di de cuál (cartera).' };
      if (!k.importePorClase) return { motivo: `El informe del banco de la ${k.nombre} agrupa por tipo de producto, no por clase de activo.` };
      // De más a menos peso: los puntos de la clase que más pesa van primero.
      const conDinero = CLASES.filter((x) => k.importePorClase[x] !== '0.00').sort((a, b) => Number(k.porClase?.[b] ?? 0) - Number(k.porClase?.[a] ?? 0));
      if (conDinero.length < 2) return { motivo: 'Todo está en una sola clase: no hay reparto que dibujar.' };
      return {
        grafico: {
          // Sin cifras en el título ni en la nota: las palabras del gráfico también pasan por el auditor.
          tipo: 'puntos', titulo: 'Tu cartera, punto a punto', unidad: '%',
          etiquetas: conDinero.map((x) => CLASE[x]),
          series: [{ nombre: 'Tu cartera', cifras: conDinero.map((x) => id(rs, 'resumen_cartera', `resumen.${k.id}.peso.${x}`)) }],
          nota: 'Cada punto es una centésima parte de tu cartera.',
        },
      };
    },
  },
  frente_al_modelo: {
    llamadas: (c) => [['comparar_con_modelo', conCartera(c)]],
    construir(rs, c) {
      const m = ok(rs, 'comparar_con_modelo', c);
      if (!m) return { motivo: fallo(rs, 'comparar_con_modelo', c) };
      const clases: Clase[] = m.clases.filter((k: Obj) => k.cartera !== '0.0' || k.modelo !== '0').map((k: Obj) => k.clase);
      return {
        grafico: {
          tipo: 'barras', titulo: 'Tu reparto frente a la cartera modelo', unidad: '%',
          etiquetas: clases.map((cl) => CLASE[cl]),
          series: [
            { nombre: 'Tú', cifras: clases.map((cl) => id(rs, 'comparar_con_modelo', `modelo.${cl}.cartera`, c)) },
            { nombre: 'Modelo', cifras: clases.map((cl) => id(rs, 'comparar_con_modelo', `modelo.${cl}.modelo`, c)) },
          ],
        },
      };
    },
  },
  plan: {
    llamadas: (c) => [['plan_al_modelo', conCartera(c)], ['comparar_con_modelo', conCartera(c)]],
    construir(rs, c) {
      const p = ok(rs, 'plan_al_modelo', c);
      if (!p) return { motivo: fallo(rs, 'plan_al_modelo', c) };
      if (!p.operaciones.length) return { motivo: 'No hay plan: la cartera ya está cerca del modelo.' };
      const clases = CLASES.filter((cl) => id(rs, 'comparar_con_modelo', `modelo.${cl}.modelo`, c));
      if (!clases.length) return { motivo: fallo(rs, 'comparar_con_modelo', c) };
      return {
        grafico: {
          tipo: 'barras', titulo: 'Tu reparto: hoy, con el plan y en el modelo', unidad: '%',
          etiquetas: clases.map((cl) => CLASE[cl]),
          series: [
            { nombre: 'Hoy', cifras: clases.map((cl) => id(rs, 'plan_al_modelo', `plan.simulacion.peso.${cl}.antes`, c)) },
            { nombre: 'Con el plan', cifras: clases.map((cl) => id(rs, 'plan_al_modelo', `plan.simulacion.peso.${cl}.despues`, c)) },
            { nombre: 'Modelo', cifras: clases.map((cl) => id(rs, 'comparar_con_modelo', `modelo.${cl}.modelo`, c)) },
          ],
        },
      };
    },
  },
  productos: {
    llamadas: (c) => [['posiciones', conCartera(c)]],
    construir(rs, c) {
      const d = ok(rs, 'posiciones', c);
      if (!d) return { motivo: fallo(rs, 'posiciones', c) };
      const pos: Obj[] = d.posiciones ?? [];
      // Del extracto, por ISIN; del informe del banco, por su orden en la subcartera.
      const r = res(rs, 'posiciones', c);
      const k = c ?? (r?.ok ? r.cifras.map((x) => /^posiciones\.(.+)\.0\.valor$/.exec(x.id)?.[1]).find(Boolean) : undefined);
      const ids = pos.map((p, i) => id(rs, 'posiciones', p.isin && p.nombre !== undefined ? `posiciones.${p.isin}.valor` : `posiciones.${k}.${i}.valor`, c));
      if (pos.length < 2) return { motivo: 'Tiene un solo producto: no hay nada que comparar.' };
      if (ids.some((x) => !x)) return { motivo: 'No tengo el valor de cada producto.' };
      // Los 10 que más valen, de mayor a menor: con más, las barras no se leen.
      const orden = pos.map((p, i) => ({ nombre: String(p.nombre ?? p.producto), id: ids[i]!, v: Number(p.valor) })).sort((a, b) => b.v - a.v).slice(0, 10);
      return {
        grafico: {
          tipo: 'barras', titulo: pos.length > 10 ? 'Tus 10 productos que más valen' : 'Cuánto vale cada producto', unidad: 'EUR',
          etiquetas: orden.map((x) => (x.nombre.length > 60 ? `${x.nombre.slice(0, 57)}…` : x.nombre)),
          series: [{ nombre: 'Valor', cifras: orden.map((x) => x.id) }],
        },
      };
    },
  },
  costes: {
    llamadas: (c) => [['costes_cartera', conCartera(c)]],
    construir(rs, c) {
      const d = ok(rs, 'costes_cartera', c);
      if (!d) return { motivo: fallo(rs, 'costes_cartera', c) };
      const k = (d.carteras as Obj[]).find((x) => x.id === c) ?? (d.carteras.length === 1 ? d.carteras[0] : null);
      if (!k) return { motivo: 'Tiene varias carteras: di de cuál (cartera).' };
      if (k.sinDetalle) return { motivo: k.sinDetalle };
      const ps = [...(k.productos as Obj[])].sort((a, b) => Number(b.costeAnual) - Number(a.costeAnual));
      if (ps.length < 2) return { motivo: 'Solo hay un producto con ficha: no hay nada que comparar.' };
      return {
        grafico: {
          tipo: 'barras', titulo: 'Lo que te cuesta al año cada producto', unidad: 'EUR',
          etiquetas: ps.map((p) => (p.nombre.length > 60 ? `${p.nombre.slice(0, 57)}…` : p.nombre)),
          series: [{ nombre: 'Al año', cifras: ps.map((p) => id(rs, 'costes_cartera', `costes.${k.id}.${p.isin}.anual`, c)) }],
          nota: 'Valor de cada producto por sus costes de cada año, según su ficha oficial (KID).',
        },
      };
    },
  },
};

export const llamadasGrafico = (tipo: TipoGrafico, cartera?: string) => DEFINICIONES[tipo].llamadas(cartera);

/** Construye el gráfico con los resultados ya pedidos, o dice por qué no merece la pena. */
export const construirGrafico = (tipo: TipoGrafico, rs: Resultados, cartera?: string): Construido => DEFINICIONES[tipo].construir(rs, cartera);

/** Para las respuestas fijas: el bloque, o nada si no merece la pena. */
export function bloqueDe(tipo: TipoGrafico, rs: Resultados, cartera?: string): string | null {
  const g = construirGrafico(tipo, rs, cartera);
  return 'grafico' in g ? bloqueGrafico(g.grafico) : null;
}

/** La marca que el modelo escribe donde quiere el gráfico. Si no la escribe, el gráfico va al final. */
export const MARCA_GRAFICO = '[[grafico]]';

/** Cambia la marca por el bloque (o lo añade al final). Sin gráfico, quita las marcas sueltas. */
export function colocarGrafico(texto: string, bloque: string | null): string {
  const partes = texto.split(MARCA_GRAFICO);
  if (!bloque) return partes.join('').replace(/\n{3,}/g, '\n\n').trim();
  if (partes.length === 1) return `${texto.trimEnd()}\n\n${bloque}`;
  return [partes[0]!.trimEnd(), bloque, partes.slice(1).join('').trimStart()].filter(Boolean).join('\n\n');
}

// ——— Para el modelo ———


export const NOMBRE_HERRAMIENTA_GRAFICO = 'mostrar_grafico';

const entradaGrafico = z.object({
  tipo: z.enum(TIPOS_GRAFICO).describe(TIPOS_GRAFICO.map((t) => `${t}: ${PARA_QUE[t]}`).join('; ')),
  cartera: z.string().optional().describe('Id de la cartera, si tiene varias.'),
  repetir: z.boolean().optional().describe('Solo si el cliente pide expresamente volver a ver un gráfico que ya vio.'),
});

/** La herramienta del chat, fuera del guardián: no calcula nada, pide lo que necesita a las herramientas (con el guardián). */
export const HERRAMIENTA_GRAFICO = {
  nombre: NOMBRE_HERRAMIENTA_GRAFICO,
  descripcion:
    'Enseña un gráfico en tu respuesta. Tú decides si ayuda y cuál; el código lo dibuja con las cifras del motor (nunca escribas tú un gráfico ni sus números). ' +
    'Úsalo cuando la respuesta es ver algo en el tiempo o comparar varias partes. No para una sola cifra, un sí o un no, impuestos o lo que dice el banco. Uno por respuesta. ' +
    `Si va bien, escribe ${MARCA_GRAFICO} donde quieras que salga.`,
  esquema: z.toJSONSchema(entradaGrafico, { target: 'draft-2020-12' }) as Record<string, unknown>,
};

export interface EstadoGraficos {
  /** El bloque de esta respuesta (uno como mucho). */
  bloque: string | null;
  /** Reservado al pedirlo, antes de esperar a las herramientas: si el modelo pide dos a la vez, gana el primero. */
  pedido?: boolean;
  /** Los ya enseñados en la conversación (`tipo:cartera`), para no repetirlos sin motivo. */
  vistos: string[];
}

type Ejecutar = (nombre: string, entrada: unknown) => Promise<ResultadoHerramienta>;

/**
 * Lo que hace `mostrar_grafico` en el bucle: pide los datos a las herramientas (por el guardián), construye el gráfico con
 * el catálogo y lo guarda para colocarlo en la respuesta. Al modelo le devuelve si lo hay o por qué no merece la pena.
 */
export async function ejecutarGrafico(entrada: unknown, estado: EstadoGraficos, ejecutar: Ejecutar): Promise<ResultadoHerramienta> {
  const h = NOMBRE_HERRAMIENTA_GRAFICO;
  const e = entradaGrafico.safeParse(entrada);
  if (!e.success) return { ok: false, herramienta: h, motivo: 'entrada_invalida', mensaje: e.error.issues.map((i) => i.message).join('; ') };
  const { tipo, cartera, repetir } = e.data;
  const clave = `${tipo}:${cartera ?? ''}`;
  if (estado.bloque || estado.pedido) return { ok: false, herramienta: h, motivo: 'error', mensaje: 'Ya hay un gráfico en esta respuesta: uno basta.' };
  if (!repetir && estado.vistos.includes(clave)) {
    return { ok: false, herramienta: h, motivo: 'error', mensaje: 'Ya lo enseñaste en esta conversación y los datos no han cambiado: responde con palabras.' };
  }
  estado.pedido = true;
  const rs: Resultados = new Map();
  const cifras: Cifra[] = [];
  for (const [nombre, ent] of llamadasGrafico(tipo, cartera)) {
    const r = await ejecutar(nombre, ent);
    rs.set(nombre, r);
    if (typeof ent.cartera === 'string') rs.set(`${nombre}:${ent.cartera}`, r);
    if (typeof ent.seccion === 'string') rs.set(`${nombre}#${ent.seccion}`, r);
    if (r.ok) cifras.push(...r.cifras);
  }
  const g = construirGrafico(tipo, rs, cartera);
  if (!('grafico' in g)) estado.pedido = false;
  if (!('grafico' in g)) return { ok: false, herramienta: h, motivo: 'no_encontrada', mensaje: `Sin gráfico: ${g.motivo} Responde con palabras y no lo menciones.` };
  estado.bloque = bloqueGrafico(g.grafico);
  estado.vistos.push(clave);
  return {
    ok: true, herramienta: h,
    datos: { titulo: g.grafico.titulo, marca: MARCA_GRAFICO },
    // Las cifras que dibuja: así el auditor las conoce y el cliente puede abrir su fuente.
    cifras,
    avisos: [`Escribe ${MARCA_GRAFICO} en tu respuesta donde quieras el gráfico (si no, va al final). No repitas todas sus cifras: di en una o dos frases lo que se ve.`],
  };
}
