import { beforeEach, describe, expect, it } from 'vitest';
import { comprobarRecibo, nuevaConversacion, plantillaValida, reconocerPregunta, rehacerFija, responderCliente, sugerenciasCliente } from '../src/agente';
import { catalogo, catalogoGestor, DatosLocales, ejecutarHerramienta, ejecutarHerramientaGestor, type ResultadoHerramienta } from '../src/herramientas';
import { prepararInforme } from '../src/informe';

/** Todas tus entidades juntas (decisión 77): Carmen V. tiene una cartera asesorada en Orvenza y una cuenta en un neobanco. */

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const HOY = '2026-12-14';
const ok = (r: ResultadoHerramienta) => {
  if (!r.ok) throw new Error(`${r.motivo}: ${r.mensaje}`);
  return r;
};
const de = (cliente: string, extra = {}) => ({ datos, cliente, hoy: HOY, ...extra });
const gestora = (nombre: string, entrada: unknown) => ejecutarHerramientaGestor(nombre, entrada, { datos, gestor: 'marta-r', clientes: ['lucia-m', 'pablo-r', 'cliente-b', 'carmen-v'], hoy: HOY });
const valor = (r: ResultadoHerramienta, id: string) => ok(r).cifras.find((c) => c.id === id)?.valor;

describe('todas_mis_entidades: lo que el cliente tiene entre todas', () => {
  it('suma las dos entidades, reparte por clase y dice lo repetido, cada cifra con las filas de los dos extractos', async () => {
    const r = ok(await ejecutarHerramienta('todas_mis_entidades', {}, de('carmen-v')));
    const d = r.datos as any;
    expect(d.total).toBe('62386.00');
    expect(d.entidades).toMatchObject([
      { entidad: 'Orvenza Banca Privada', deOtra: false, valor: '46860.00', peso: '75.1' },
      { entidad: 'Neobanco Brisa', deOtra: true, valor: '15526.00', peso: '24.9' },
    ]);
    expect(d.porClase).toEqual([
      { clase: 'liquidez', importe: '6678.00', peso: '10.7' },
      { clase: 'renta_fija', importe: '20578.00', peso: '33.0' },
      { clase: 'renta_variable', importe: '35130.00', peso: '56.3' },
    ]);
    // El mismo fondo en las dos: cuánto en cada una y cuánto suman.
    expect(d.repetidos.map((x: any) => [x.isin, x.total, x.peso])).toEqual([['IE00BYX5NX33', '25209.00', '40.4'], ['IE0032620787', '7611.00', '12.2']]);
    expect(d.repetidos[0].en).toEqual([{ entidad: 'Orvenza Banca Privada', cartera: 'carmen', valor: '18720.00' }, { entidad: 'Neobanco Brisa', cartera: 'carmen-brisa', valor: '6489.00' }]);
    // Las partes suman el total, al céntimo.
    expect(d.entidades.reduce((t: number, e: any) => t + Number(e.valor), 0)).toBeCloseTo(62386, 2);
    expect(d.porClase.reduce((t: number, c: any) => t + Number(c.importe), 0)).toBeCloseTo(62386, 2);
    // El total sale de los dos ficheros.
    const total = r.cifras.find((c) => c.id === 'entidades.total')!;
    expect(new Set(total.evidencias.map((e) => (e.tipo === 'excel' ? e.fichero : '')))).toEqual(new Set(['Movimientos Carmen V.xlsx', 'Neobanco Brisa Carmen V.csv']));
    // Todos los identificadores se pueden citar por referencia (sin espacios ni tildes).
    for (const c of r.cifras) expect(c.id).toMatch(/^[A-Za-z0-9_.#-]+$/);
    expect(r.avisos.join(' ')).toMatch(/tu gestora no lo ve/);
    expect(r.avisos.join(' ')).toMatch(/no dice dónde conviene tener el dinero/);
    expect(r.avisos.join(' ')).toMatch(/días distintos \(del 28\/10\/2026 al 29\/10\/2026\)/);
  });

  it('solo existe para quien tiene más de una entidad: los demás no la ven en su catálogo ni la pueden llamar', async () => {
    expect(catalogo((await datos.cliente('carmen-v'))!).map((h) => h.nombre).at(-1)).toBe('todas_mis_entidades');
    for (const alias of ['lucia-m', 'pablo-r', 'cliente-b', 'diego-s']) {
      expect(catalogo((await datos.cliente(alias))!).map((h) => h.nombre), alias).not.toContain('todas_mis_entidades');
      expect(await ejecutarHerramienta('todas_mis_entidades', {}, de(alias)), alias).toMatchObject({ ok: false, motivo: 'no_permitida' });
    }
    expect(catalogoGestor().map((h) => h.nombre)).not.toContain('todas_mis_entidades');
  });

  it('lo de otra entidad solo informa: se puede mirar y simular, no proponer ni comparar con el modelo', async () => {
    expect(valor(await ejecutarHerramienta('resumen_cartera', { cartera: 'carmen-brisa' }, de('carmen-v')), 'resumen.carmen-brisa.valor')).toBe('15526.00');
    expect(await ejecutarHerramienta('simular_operacion', { cartera: 'carmen-brisa', operaciones: [{ tipo: 'venta', isin: 'IE00BMC38736', todo: true }] }, de('carmen-v'))).toMatchObject({ ok: true });
    expect(await ejecutarHerramienta('comparar_con_modelo', { cartera: 'carmen-brisa' }, de('carmen-v'))).toMatchObject({ ok: false, motivo: 'no_permitida' });
    expect(await ejecutarHerramienta('plan_al_modelo', { cartera: 'carmen-brisa' }, de('carmen-v'))).toMatchObject({ ok: false, motivo: 'no_permitida' });
    expect(await ejecutarHerramienta('crear_propuesta', { cartera: 'carmen-brisa', operaciones: [{ tipo: 'venta', isin: 'IE00BMC38736', todo: true }], motivo: 'prueba' }, de('carmen-v'))).toMatchObject({ ok: false });
    expect((await datos.hilos({ cliente: 'carmen-v' }))).toHaveLength(0);
  });

  it('la Renta es de la persona: junta las ventas de las dos entidades', async () => {
    const r = ok(await ejecutarHerramienta('borrador_renta', {}, de('carmen-v')));
    expect(JSON.stringify(r.datos)).toMatch(/carmen-brisa|Neobanco Brisa/);
  });
});

describe('lo de otra entidad es del cliente: la entidad no lo ve', () => {
  it('la gestora ve solo la cartera de su entidad, por cualquiera de sus herramientas', async () => {
    const resumen = ok(await gestora('resumen_cartera', { cliente: 'carmen-v' }));
    expect((resumen.datos.carteras as any[]).map((k) => k.id)).toEqual(['carmen']);
    expect(await gestora('resumen_cartera', { cliente: 'carmen-v', cartera: 'carmen-brisa' })).toMatchObject({ ok: false });
    for (const [nombre, entrada] of [['mis_clientes', {}], ['preparar_reunion', { cliente: 'carmen-v' }], ['posiciones', { cliente: 'carmen-v' }], ['movimientos', { cliente: 'carmen-v' }], ['quien_tiene', { producto: 'VanEck Semiconductor' }], ['mi_semana', {}], ['renta', { cliente: 'carmen-v' }], ['borrador_renta', { cliente: 'carmen-v' }]] as const) {
      const r = await gestora(nombre, entrada);
      expect(JSON.stringify(r), nombre).not.toMatch(/carmen-brisa|Neobanco Brisa|15526|62386/);
    }
    // El ETF de semiconductores solo lo tiene en el neobanco: para la gestora, Carmen no lo tiene.
    const quien = await gestora('quien_tiene', { producto: 'VanEck Semiconductor' });
    expect(JSON.stringify(quien)).not.toMatch(/carmen/);
  });

  it('el acta de una reunión lleva solo lo de la entidad, y el visor de la gestora no abre el extracto de fuera', async () => {
    const r = ok(await gestora('cerrar_reunion', { cliente: 'carmen-v', resumen: 'Repasamos tu cartera en Orvenza y cómo va el fondo de deuda.', acuerdos: [] }));
    expect((r.datos.acta as any).hoja.map((h: any) => h.cartera)).toEqual(['carmen']);
    expect(await datos.deOtraEntidad('Neobanco Brisa Carmen V.csv')).toBe(true);
    expect(await datos.deOtraEntidad('Movimientos Carmen V.xlsx')).toBe(false);
  });

  it('con el contexto de la entidad, las herramientas del cliente tampoco la enseñan; y el informe de la gestora, tampoco', async () => {
    const r = ok(await ejecutarHerramienta('resumen_cartera', {}, de('carmen-v', { soloDeLaEntidad: true })));
    expect((r.datos.carteras as any[]).map((k) => k.id)).toEqual(['carmen']);
    expect(await ejecutarHerramienta('todas_mis_entidades', {}, de('carmen-v', { soloDeLaEntidad: true }))).toMatchObject({ ok: false, motivo: 'no_permitida' });
    const suyo = await prepararInforme(de('carmen-v'), { nombre: 'Carmen V.' });
    const deElla = await prepararInforme(de('carmen-v'), { nombre: 'Carmen V.', para: 'gestora' });
    expect(JSON.stringify(suyo)).toMatch(/Neobanco Brisa/);
    expect(JSON.stringify(deElla)).not.toMatch(/Neobanco Brisa|carmen-brisa/);
  });
});

describe('«¿Cuánto tengo entre todas mis entidades?», sin modelo', () => {
  it('Carmen lo recibe con tablas, lo repetido y sin consejo; se repite igual', async () => {
    const ficha = (await datos.cliente('carmen-v'))!;
    const lucia = (await datos.cliente('lucia-m'))!;
    for (const p of ['¿Cuánto tengo entre todas mis entidades?', '¿Cuánto tengo en cada banco?', '¿Qué tengo repetido?']) {
      expect(reconocerPregunta(p, (id) => plantillaValida(id, ficha)), p).toBe('entidades');
      expect(reconocerPregunta(p, (id) => plantillaValida(id, lucia)), p).toBeNull();
    }
    expect(sugerenciasCliente(ficha, HOY)[0]).toEqual({ texto: '¿Cuánto tengo entre todas mis entidades?', plantilla: 'entidades' });
    expect(sugerenciasCliente(lucia, HOY).map((s) => s.plantilla)).not.toContain('entidades');
    const r = await responderCliente(nuevaConversacion(), '¿Cuánto tengo en cada banco?', { datos, cliente: 'carmen-v', hoy: HOY, llamar: (async () => { throw new Error('no debería llamar al modelo'); }) as any });
    expect(r.traza).toMatchObject({ bloqueada: false, reescrituras: 0, uso: { entrada: 0, salida: 0 } });
    expect(r.texto).toMatch(/Entre todas tus entidades tienes 62\.386,00 €/);
    expect(r.texto).toMatch(/\| Neobanco Brisa \(otra entidad\) \| 15\.526,00 € \| 24,9 % \|/);
    expect(r.texto).toMatch(/Juntos, 25\.209,00 €, el 40,4 % de todo/);
    expect(r.texto).toMatch(/tu gestora no lo ve/);
    expect(r.texto).not.toMatch(/te recomiendo|deberías|te conviene|mejor en/i);
    const c = await comprobarRecibo(r.recibo!, datos, rehacerFija(datos));
    expect(c, c.resumen).toMatchObject({ ok: true, texto: 'igual' });
  });
});
