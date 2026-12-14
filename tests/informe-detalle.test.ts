import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { nuevaConversacion, reconocerPregunta, responderPlantilla } from '../src/agente';
import { type Cifra, catalogoGestor, type Contexto, DatosLocales, ejecutarHerramienta, ejecutarHerramientaGestor, type ResultadoHerramienta } from '../src/herramientas';
import { type DocumentoPdf, leerDetalleInforme, leerInformeCartera, leerPdf, leerSeccionesInforme, textosParaBuscar } from '../src/ingesta';

/**
 * El informe del banco, hasta la última tabla (decisión 83): cada tabla se lee de su página y se cuadra con sus propios
 * totales. Si un número del PDF cambia, la tabla deja de cuadrar y no se usa: nunca se da una cifra a medias.
 */

let datos: DatosLocales;
let doc: DocumentoPdf;
const leer = (d: DocumentoPdf) => {
  const inf = leerInformeCartera(d);
  const inc = { errores: [] as { pagina?: number; mensaje: string }[], avisos: [] as { pagina?: number; mensaje: string }[] };
  const conocidos = inf.subcarteras.flatMap((s) => s.posiciones.map((p) => ({ nombre: p.producto, grupo: p.grupo, valor: p.valor })));
  return { detalle: leerDetalleInforme(d, conocidos, inf.total?.valor ?? null, inc), inc, inf };
};
/** El mismo PDF con una cifra cambiada en una página: lo que pasaría con un informe que no suma. */
const cambiar = (pagina: number, de: string, a: string): DocumentoPdf => {
  const p = doc.paginas.find((x) => x.pagina === pagina)!;
  if (!p.texto.includes(de)) throw new Error(`La página ${pagina} no trae «${de}»`);
  return { ...doc, paginas: doc.paginas.map((x) => (x === p ? { ...x, texto: x.texto.replace(de, a) } : x)) };
};

beforeAll(async () => {
  datos = await DatosLocales.crear();
  doc = await leerPdf(new Uint8Array(await readFile('datos/reto/Informe de la cartera.pdf')));
});

const llamar = (entrada: Record<string, unknown>, cliente = 'cliente-b', extra: Partial<Contexto> = {}) =>
  ejecutarHerramienta('informe_del_banco', entrada, { datos, cliente, hoy: '2026-12-14', ...extra });
function ok(r: ResultadoHerramienta) {
  if (!r.ok) throw new Error(`${r.herramienta}: ${r.motivo} · ${r.mensaje}`);
  return r;
}
const cifra = (r: ResultadoHerramienta, id: string): Cifra => {
  const c = ok(r).cifras.find((x) => x.id === id);
  if (!c) throw new Error(`Falta la cifra ${id}`);
  return c;
};
const valor = (r: ResultadoHerramienta, id: string) => cifra(r, id).valor;
const pagina = (r: ResultadoHerramienta, id: string) => cifra(r, id).evidencias.map((e) => (e.tipo === 'pdf' ? e.pagina : null));

describe('el lector: las tablas de detalle del informe de 61 páginas', () => {
  it('lee todas sin errores; lo único que no cuadra (las divisas de la cartera gestionada) se dice y no se usa', () => {
    const { detalle: d, inc } = leer(doc);
    expect(inc.errores).toEqual([]);
    expect(inc.avisos).toHaveLength(1);
    expect(inc.avisos[0]!.mensaje).toMatch(/Divisas.*96\.64 %.*no se usa/);
    expect(d.gestionada!.repartos.map((x) => x.tipo)).toEqual(['activos', 'rv_region', 'rf_tipo']);
  });

  it('titulares, sostenibilidad, atribución, entre fechas y rendimientos, con los totales del banco', () => {
    const { detalle: d } = leer(doc);
    expect(d.titularidad).toMatchObject({ total: '2060258.93', grupos: [{ grupo: '1', valor: '1299888.12', pct: '63.09' }, { valor: '531980.19' }, { valor: '47151.06' }, { valor: '181239.56' }] });
    expect(d.titularidad!.contratos).toHaveLength(27);
    expect(d.sostenibilidad).toMatchObject({ base: '1517937.11', medidas: [{ valor: '891624.26', pct: '58.74' }, { valor: '0.00' }, {}, {}, { valor: '332056.79', pct: '21.88' }, {}] });
    expect(d.sostenibilidad!.evolucion).toHaveLength(12);
    expect(d.atribucionProducto!.filas).toHaveLength(32);
    expect(d.atribucionProducto!.total).toMatchObject({ rent12mPct: '5.55', rentAnioPct: '3.9', pagina: 28 });
    expect(d.atribucionTipo!.filas).toHaveLength(7);
    expect(d.entreFechas).toMatchObject({ desde: '2025-12-31', hasta: '2026-10-27', total: { inicial: '2024524.26', final: '2060258.93', inversion: '1220344.76', desinversion: '-1255840.67', rendimiento: '8123.52', revalorizacion: '79354.10', pagina: 34 } });
    expect(d.rendimientos!.total).toMatchObject({ cobrados: '6327.39', dividendos: '1741.34', retencion: '851.75', plusvaliasRealizadas: '1127.28', devengados: '54.79', latentes: '396224.72', pagina: 36 });
  });

  it('cada compra viva: los lotes suman su producto y los productos su clase', () => {
    const { detalle: d } = leer(doc);
    const de = (c: string) => d.operaciones.find((o) => o.clase === c)!;
    expect(de('fondos')).toMatchObject({ puesto: '88250.00', valor: '181694.88', rentPct: '105.89' });
    expect(de('planes_pensiones')).toMatchObject({ puesto: '286181.43', valor: '404337.05', rentPct: '41.29', rentAnioPct: '5.64' });
    expect(de('planes_pensiones').productos.map((p) => p.lotes.length)).toEqual([20, 22, 4, 2, 2]);
    expect(de('unit_linked')).toMatchObject({ puesto: '47654.63', valor: '90647.98' });
    expect(de('acciones')).toMatchObject({ puesto: '19990.61', valor: '43225.26', rentPct: '116.23' });
    // El PDF deja sin nombre la acción de la entidad: se toma del texto suelto de la página y queda supuesto.
    expect(de('acciones').productos.map((p) => [p.producto, p.nombreSupuesto ?? false, p.valor])).toEqual([['Acc Entidad Financiera', true, '25083.50'], ['Acc Repsol, S.a.', false, '18141.76']]);
  });

  it('la cartera gestionada: aportaciones − reembolsos + lo ganado = lo que vale, con el comentario del gestor y la cartera modelo', () => {
    const g = leer(doc).detalle.gestionada!;
    expect(g).toMatchObject({ nombre: 'Cartera Master Patrimonio', constitucion: '2018-09-26', aportaciones: '428888.27', latentes: '118347.94', final: '547236.21', rentInicioPct: '44.82', taePct: '4.69', rentAnioPct: '4.12', volatilidadPct: '5.83' });
    expect(g.comentario).toMatchObject({ fecha: '2026-10-22', pagina: 43 });
    expect(g.comentario!.parrafos[0]).toMatch(/^La Cartera Master Patrimonio tuvo una rentabilidad ligeramente negativa/);
    expect(g.aportacionModelo).toMatchObject({ totalPct: '4.73' });
    expect(g.aportacionModelo!.clases.find((c) => c.clase === 'Renta Variable')).toMatchObject({ pct: '3.91', partes: [{ pct: '1.88' }, { pct: '0.43' }, { pct: '0.38' }, { pct: '1.22' }] });
  });

  it('una cifra cambiada en el PDF: esa tabla deja de cuadrar y no se usa; las demás siguen', () => {
    // Los planes de pensiones: el total de la clase ya no es la suma de sus productos.
    const a = leer(cambiar(53, '404.337,05', '404.387,05'));
    expect(a.detalle.operaciones.map((o) => o.clase)).not.toContain('planes_pensiones');
    expect(a.detalle.operaciones.map((o) => o.clase)).toContain('fondos');
    expect(a.inc.errores.some((e) => /pensiones/i.test(e.mensaje))).toBe(true);
    // La comparativa entre fechas: el total final ya no es la suma de los grupos.
    const b = leer(cambiar(34, '2.060.258,93', '2.060.958,93'));
    expect(b.detalle.entreFechas).toBeNull();
    expect(b.detalle.rendimientos).not.toBeNull();
    expect(b.inc.errores.length).toBeGreaterThan(0);
    // La cartera gestionada: lo que vale ya no es lo aportado más lo ganado.
    const c = leer(cambiar(42, '118.347,94', '118.947,94'));
    expect(c.detalle.gestionada).toBeNull();
  });

  it('dos páginas que dicen lo mismo coinciden (no hay avisos de cruce), y el texto para buscar no lleva la cabecera del banco', async () => {
    const inf = leerInformeCartera(doc);
    const s = leerSeccionesInforme(doc, { global: inf.total!.valor, subcarteras: inf.subcarteras.map((x) => ({ nombre: x.nombre, valor: x.valor })), productos: inf.subcarteras.flatMap((x) => x.posiciones.map((p) => ({ nombre: p.producto, grupo: p.grupo, valor: p.valor }))) });
    expect(s.avisos.filter((a) => /una página del informe dice/.test(a.mensaje))).toEqual([]);
    const t = textosParaBuscar(doc);
    expect(t).toHaveLength(61);
    expect(t.join('\n')).not.toMatch(/XXXX/);
  });
});

describe('informe_del_banco: las secciones de detalle, cada cifra con su página', () => {
  it('atribución: qué producto ha puesto más en la rentabilidad del año', async () => {
    const r = ok(await llamar({ seccion: 'atribucion' }));
    expect(valor(r, 'informe.atribucion.cartera.anio')).toBe('3.9');
    expect((r.datos.productos as any[])[0]).toMatchObject({ producto: 'Seleccion Tendencias, Fi Clase Sin Retro', peso: '8.22', rentabilidadAnio: '15.98', aportaAnio: '1.15' });
    expect(pagina(r, 'informe.atribucion.cartera.anio')).toEqual([28]);
    expect((r.datos.productos as any[]).at(-1)).toMatchObject({ producto: 'Rv Capital Reservado', aportaAnio: '-0.27' });
    // Los decimales del banco se conservan: 0,30, no 0,3.
    expect((r.datos.productos as any[]).find((x) => x.producto === 'Cabk Tendencias')).toMatchObject({ aportaAnio: '0.30' });
  });

  it('lo invertido: lo puesto y lo que vale, por clase, y la suma la hace el código y lo dice', async () => {
    const r = ok(await llamar({ seccion: 'lo_invertido' }));
    expect(r.datos.enTotal).toEqual({ puesto: '870964.94', valor: '1267141.38', ganado: '396176.44' });
    expect(cifra(r, 'informe.lo_invertido.total.ganado').calculo).toBe('lo que vale − lo que se puso');
    expect(valor(r, 'informe.lo_invertido.planes_pensiones.puesto')).toBe('286181.43');
    expect(pagina(r, 'informe.lo_invertido.planes_pensiones.puesto')).toEqual([53]);
    expect(valor(r, 'informe.lo_invertido.gestionada.valor')).toBe('547236.21');
  });

  it('lo invertido de un producto: cada compra con su fecha; una subcartera solo ve lo suyo', async () => {
    const r = ok(await llamar({ seccion: 'lo_invertido', producto: 'repsol' }));
    const p = (r.datos.productos as any[])[0];
    expect(p).toMatchObject({ producto: 'Acc Repsol, S.a.', operaciones: 8, puesto: '9994.51', valor: '18141.76', ganado: '8147.25', subida: '81.52' });
    expect(p.cadaOperacion[0]).toMatchObject({ fecha: '2016-05-16', puesto: '9994.51', valor: '14923.52', subida: '49.32' });
    const na = ok(await llamar({ seccion: 'lo_invertido', cartera: 'b-no-asesorada' }));
    expect(na.datos.enTotal).toEqual({ puesto: '19990.61', valor: '43225.26', ganado: '23234.65' });
    expect(na.datos.carteraGestionada).toBeUndefined();
    expect(na.avisos.join(' ')).toMatch(/Acc Entidad Financiera.*Supuesto/);
    const no = await llamar({ seccion: 'lo_invertido', producto: 'bitcoin' });
    expect(no).toMatchObject({ ok: false, motivo: 'no_encontrada' });
  });

  it('rendimientos, entre fechas, sostenibilidad, titulares, rentabilidad de productos, tarjetas y vencimientos', async () => {
    const re = ok(await llamar({ seccion: 'rendimientos' }));
    expect(re.datos.cartera).toMatchObject({ interesesYCupones: '6327.39', dividendos: '1741.34', retenciones: '851.75', netoCobrado: '7216.98', gananciaSinVender: '396224.72' });
    const ef = ok(await llamar({ seccion: 'entre_fechas' }));
    expect(ef.datos.cartera).toMatchObject({ alEmpezar: '2024524.26', ahora: '2060258.93', sacado: '1255840.67', cobrado: '8123.52', ganado: '79354.10' });
    const so = ok(await llamar({ seccion: 'sostenibilidad' }));
    expect(valor(so, 'informe.sostenibilidad.art8.peso')).toBe('58.74');
    const ti = ok(await llamar({ seccion: 'titulares' }));
    expect(valor(ti, 'informe.titulares.grupo_1.valor')).toBe('1299888.12');
    const rp = ok(await llamar({ seccion: 'rentabilidad_productos' }));
    expect((rp.datos.productos as any[]).map((x) => x.clase)).toEqual(['fondos', 'fondos', 'acciones', 'acciones']);
    const ta = ok(await llamar({ seccion: 'tarjetas_y_seguros' }));
    expect(ta.datos).toMatchObject({ tarjetas: [{ producto: 'Visa Oro', dispuesto: '0.00', limite: '3000.00' }], seguros: ['Auto', 'Auto', 'Hogar'] });
    const ve = ok(await llamar({ seccion: 'vencimientos' }));
    expect(ve.datos.vencimientos).toEqual([]);
    expect(ve.avisos[0]).toMatch(/viene vacío/);
  });

  it('la cartera gestionada: su ficha, el comentario del gestor con su página y lo que ha cambiado', async () => {
    const r = ok(await llamar({ seccion: 'cartera_gestionada' }));
    expect(r.datos).toMatchObject({ nombre: 'Cartera Master Patrimonio', aportado: '428888.27', ganado: '118347.94', valor: '547236.21', rentabilidadAnio: '4.12', taeDesdeInicio: '4.69' });
    expect((r.datos.comentarioDelGestor as any).pagina).toBe(43);
    // El 40 % del que habla el gestor queda apuntado con su página, para poder citarlo.
    expect(r.cifras.some((c) => c.valor === '40' && c.evidencias[0]!.tipo === 'pdf' && (c.evidencias[0] as any).pagina === 43)).toBe(true);
    expect(r.avisos.join(' ')).toMatch(/decide el gestor/);
  });

  it('buscar: el trozo literal de la página, y sin consulta lo pide', async () => {
    const r = ok(await llamar({ seccion: 'buscar', consulta: 'comentario del gestor renta variable Japón' }));
    expect((r.datos.resultados as any[])[0]).toMatchObject({ pagina: 43 });
    expect((r.datos.resultados as any[])[0].extracto).toMatch(/mala evolución de los mercados de renta variable en Japón/);
    expect(await llamar({ seccion: 'buscar' })).toMatchObject({ ok: false, motivo: 'entrada_invalida' });
    const nada = ok(await llamar({ seccion: 'buscar', consulta: 'criptomonedas bitcoin' }));
    expect(nada.datos.resultados).toEqual([]);
    expect(nada.avisos[0]).toMatch(/No he encontrado nada/);
  });

  it('entradas y salidas trae además cada mes; quien no tiene informe no tiene la herramienta; la gestora, con el campo cliente', async () => {
    const r = ok(await llamar({ seccion: 'entradas_y_salidas' }));
    expect((r.datos.porMes as any[])[0]).toEqual({ hasta: '2026-01-31', entradas: '3121.78', salidas: '5927.05', rendimientos: '844.09', ganado: '20043.09' });
    expect(await llamar({ seccion: 'atribucion' }, 'lucia-m')).toMatchObject({ ok: false });
    expect(catalogoGestor().map((h) => h.nombre)).toContain('informe_del_banco');
    const g = await ejecutarHerramientaGestor('informe_del_banco', { cliente: 'cliente-b', seccion: 'lo_invertido' }, { datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b'], hoy: '2026-12-14' } as any);
    expect(g.ok && (g.datos.enTotal as any).valor).toBe('1267141.38');
  });
});

describe('las respuestas fijas del detalle del informe: sin modelo y sin una cifra bloqueada', () => {
  const fija = async (id: string, cliente = 'cliente-b') => responderPlantilla(nuevaConversacion(), id, { datos, cliente, hoy: '2026-12-14' } as any);

  it('«¿Qué producto me ha dado más este año?»', async () => {
    const r = await fija('aporta');
    expect(r.auditoria.ok).toBe(true);
    expect(r.texto).toMatch(/lleva un \+3,9 %/);
    expect(r.texto).toMatch(/Seleccion Tendencias, Fi Clase Sin Retro \| 8,22 % \| \+15,98 % \| \+1,15 %/);
    expect(r.texto).toMatch(/Rv Capital Reservado \| 9,24 % \| −2,75 % \| −0,27 %/);
  });

  it('«¿Cuánto puse en cada producto y cuánto vale hoy?»', async () => {
    const r = await fija('invertido');
    expect(r.auditoria.ok).toBe(true);
    expect(r.texto).toMatch(/pusiste 870\.964,94 € y hoy valen 1\.267\.141,38 €: el resultado es de \+396\.176,44 €/);
    expect(r.texto).toMatch(/Acc Repsol, S\.a\. \| 9\.994,51 € \| 18\.141,76 € \|/);
    expect(r.texto).toMatch(/has aportado 428\.888,27 €, vale 547\.236,21 €/);
  });

  it('«¿Qué ha hecho el gestor con mi cartera gestionada?»: sus palabras, con su fecha y su página', async () => {
    const r = await fija('gestionada');
    expect(r.auditoria.ok).toBe(true);
    expect(r.texto).toMatch(/vale 547\.236,21 € a 23\/10\/2026/);
    expect(r.texto).toMatch(/escribió tu gestor el 22\/10\/2026 \(página 43 del informe\)/);
    expect(r.texto).toMatch(/«La cartera mantiene un perfil muy equilibrado, con un peso en renta variable del entorno del 40%/);
    expect(r.texto).toMatch(/\| Renta fija \| 70,49 % \| 53,15 % \|/);
    expect(r.texto).toMatch(/decide tu gestor/);
  });

  it('«¿Cuánto de mi cartera es inversión sostenible?»', async () => {
    const r = await fija('sostenible');
    expect(r.auditoria.ok).toBe(true);
    expect(r.texto).toMatch(/891\.624,26 € \| 58,74 %/);
  });

  it('se reconocen escritas, y solo para quien tiene informe del banco', async () => {
    const b = (await datos.cliente('cliente-b'))!;
    const vale = (id: string) => ['aporta', 'invertido', 'gestionada', 'sostenible'].includes(id);
    const de = (q: string) => reconocerPregunta(q, vale, nuevaConversacion());
    expect(de('¿Qué producto me ha dado más este año?')).toBe('aporta');
    expect(de('¿Cuánto he puesto en mis planes de pensiones?')).toBe('invertido');
    expect(de('¿Qué ha hecho el gestor con mi cartera gestionada?')).toBe('gestionada');
    expect(de('¿Cuánto de mi cartera es sostenible?')).toBe('sostenible');
    expect(b.carteras.some((k) => k.conInforme)).toBe(true);
    await expect(fija('aporta', 'lucia-m')).rejects.toThrow();
  });
});
