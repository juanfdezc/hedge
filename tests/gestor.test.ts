import { beforeAll, describe, expect, it } from 'vitest';
import { type Cifra, catalogoGestor, type ContextoGestor, DatosLocales, ejecutarHerramienta, ejecutarHerramientaGestor, type ResultadoHerramienta } from '../src/herramientas';

let datos: DatosLocales;
const CLIENTES = ['lucia-m', 'pablo-r', 'cliente-b'];
const ctx = (extra: Partial<ContextoGestor> = {}): ContextoGestor => ({ datos, gestor: 'marta-r', clientes: CLIENTES, hoy: '2026-12-12', ...extra });
const ok = (r: ResultadoHerramienta) => {
  if (!r.ok) throw new Error(`${r.herramienta}: ${r.mensaje}`);
  return r;
};
const cifra = (r: Extract<ResultadoHerramienta, { ok: true }>, id: string): Cifra => {
  const c = r.cifras.find((x) => x.id === id);
  if (!c) throw new Error(`No está la cifra ${id}: ${r.cifras.map((x) => x.id).join(', ')}`);
  return c;
};

beforeAll(async () => {
  datos = await DatosLocales.crear();
});

describe('el Faro de la gestora', () => {
  it('mis_clientes: patrimonio de todos, servicio de cada cartera y quién está fuera de perfil', async () => {
    const r = ok(await ejecutarHerramientaGestor('mis_clientes', {}, ctx()));
    // Lucía 28.910,04 + Pablo 14.996,42 + Cliente B 2.060.258,93.
    expect(cifra(r, 'gestor.patrimonio').valor).toBe('2104165.39');
    const lucia = (r.datos.clientes as any[]).find((c) => c.cliente === 'lucia-m');
    expect(lucia.carteras[0]).toMatchObject({ servicio: 'asesorada', servicioSupuesto: true, fueraDePerfil: true, rentaVariable: { cartera: '79.0', modelo: '25' } });
    const b = (r.datos.clientes as any[]).find((c) => c.cliente === 'cliente-b');
    expect(b.carteras.map((k: any) => k.servicio)).toEqual(['asesorada', 'discrecional', 'no_asesorada']);
    expect(b.carteras[0].rentaVariable).toBeNull();
    // Pablo es no asesorada: su desvío se enseña, pero no cuenta como fuera de perfil.
    const pablo = (r.datos.clientes as any[]).find((c) => c.cliente === 'pablo-r');
    expect(pablo.carteras[0]).toMatchObject({ servicio: 'no_asesorada', fueraDePerfil: false, rentaVariable: { modelo: '60' } });
    // Las cifras de cada cliente llevan su alias: no se pisan entre clientes.
    expect(r.cifras.some((c) => c.id === 'lucia-m.resumen.lucia.valor')).toBe(true);
  });

  it('solo ve a sus clientes: uno ajeno responde igual que uno que no existe', async () => {
    const r = await ejecutarHerramientaGestor('resumen_cartera', { cliente: 'pablo-r' }, ctx({ clientes: ['lucia-m'] }));
    expect(r).toMatchObject({ ok: false, motivo: 'no_encontrada' });
    expect(r.ok ? '' : r.mensaje).not.toContain('Pablo');
  });

  it('usa las herramientas del cliente con el mismo motor: mismas cifras que ve el cliente', async () => {
    const g = ok(await ejecutarHerramientaGestor('fiscalidad', { cliente: 'lucia-m', anio: 2026 }, ctx()));
    const c = ok(await ejecutarHerramienta('fiscalidad', { anio: 2026 }, { datos, cliente: 'lucia-m' }));
    expect(cifra(g, 'lucia-m.fiscalidad.cuota').valor).toBe(cifra(c, 'fiscalidad.cuota').valor);
    expect(cifra(g, 'lucia-m.fiscalidad.cuota').valor).toBe('161.61');
  });

  it('puede simular en la discrecional, donde decide ella (el cliente no)', async () => {
    const cli = await ejecutarHerramienta('simular_operacion', { cartera: 'b-discrecional', operaciones: [{ tipo: 'aportacion', importe: 1000 }] }, { datos, cliente: 'cliente-b' });
    expect(cli).toMatchObject({ ok: false, motivo: 'no_permitida' });
    const ges = await ejecutarHerramientaGestor('simular_operacion', { cliente: 'cliente-b', cartera: 'b-discrecional', operaciones: [{ tipo: 'aportacion', importe: 1000 }] }, ctx());
    // Sin movimientos no hay simulación posible, pero no es por permisos.
    expect(ges.ok || ges.motivo !== 'no_permitida').toBe(true);
  });

  it('quien_tiene: quién tiene EE. UU., con su valor y peso, diciendo cómo se ha buscado', async () => {
    const r = ok(await ejecutarHerramientaGestor('quien_tiene', { busca: 'EE.UU.' }, ctx()));
    const pos = r.datos.posiciones as any[];
    expect(pos.find((p) => p.cliente === 'lucia-m')).toMatchObject({ isin: 'IE0032620787', peso: expect.any(String) });
    expect(r.avisos.join(' ')).toMatch(/supuesto/);
    const nada = ok(await ejecutarHerramientaGestor('quien_tiene', { busca: 'bitcoin' }, ctx()));
    expect(nada.datos.posiciones).toEqual([]);
    expect(nada.avisos[0]).toMatch(/Ningún cliente/);
  });

  it('oportunidades_fiscales: Lucía tiene 850,59 € ganados en 2026 y pérdidas latentes con las que compensarlos', async () => {
    const r = ok(await ejecutarHerramientaGestor('oportunidades_fiscales', { anio: 2026 }, ctx()));
    const l = (r.datos.carteras as any[]).find((x) => x.cliente === 'lucia-m');
    expect(l.saldoRealizado).toBe('850.59');
    expect(l.conPerdidas.map((p: any) => p.isin)).toContain('IE0007472115');
    expect(Number(l.compensable)).toBeGreaterThan(0);
    expect(Number(l.compensable)).toBeLessThanOrEqual(850.59);
    expect(l.conPerdidas[0].comoRealizarla).toMatch(/reembolso/);
    expect(r.avisos.join(' ')).toMatch(/33\.5/);
    expect(r.avisos.join(' ')).toMatch(/cliente-b|Cliente B|sin movimientos/i);
  });

  it('borrador_respuesta: lo deja preparado sin enviarlo, y no acepta cifras sin origen', async () => {
    const d = await DatosLocales.crear();
    const { id } = await d.abrirHilo({ cliente: 'lucia-m', cartera: 'lucia', tipo: 'consulta', motivo: 'pide_gestor', texto: 'Quiero hablar de mi cartera.' });
    const mal = await ejecutarHerramientaGestor('borrador_respuesta', { hilo: id, texto: 'Tu cartera vale 99.999,99 €.' }, { ...ctx(), datos: d, comprobar: () => ['99.999,99 €'] });
    expect(mal).toMatchObject({ ok: false, motivo: 'entrada_invalida' });
    const bien = ok(await ejecutarHerramientaGestor('borrador_respuesta', { hilo: id, texto: 'Hola, Lucía. Te llamo mañana.' }, { ...ctx(), datos: d, comprobar: () => [] }));
    expect(bien.datos).toMatchObject({ preparado: true, enviado: false });
    const h = (await d.hilos()).find((x) => x.id === id)!;
    expect(h.borrador?.texto).toBe('Hola, Lucía. Te llamo mañana.');
    expect(h.estado).toBe('nuevo');
    expect(await d.avisosCliente('lucia-m')).toEqual([]);
    await d.responderHilo(id, { quien: 'marta-r', texto: 'Hola, Lucía. Te llamo mañana.' });
    expect((await d.hilos()).find((x) => x.id === id)!.borrador).toBeUndefined();
  });
});

describe('buscar_informes para la gestora', () => {
  it('la misma búsqueda, sin cliente, al final de su catálogo', async () => {
    const r = ok(await ejecutarHerramientaGestor('buscar_informes', { consulta: 'yen Japón' }, ctx()));
    expect((r.datos.resultados as { pagina: number }[]).length).toBeGreaterThan(0);
    expect(catalogoGestor().map((h) => h.nombre).filter((n) => !['semaforo_recompra', 'antes_de_firmar', 'vigias', 'apuntar_vigia', 'quitar_vigia', 'acta_reunion', 'cerrar_reunion', 'todas_mis_entidades'].includes(n)).slice(-27, -9)).toEqual(['buscar_informes', 'a_quien_llamar', 'preparar_reunion', 'plan_al_modelo', 'clientes_para_producto', 'ficha_producto', 'comparar_productos', 'costes_cartera', 'mis_citas', 'informe_del_banco', 'escenarios_banco', 'vigia_senales', 'borrador_renta', 'cierre_fiscal', 'memoria_cliente', 'mis_compromisos', 'apuntar_nota', 'mi_semana']);
  });
});

describe('a_quien_llamar: ante una noticia, qué clientes tienen exposición directa', () => {
  it('«El Brent sube un 3 %»: Cliente B por Repsol, qué hacer según su servicio y la opinión del comité', async () => {
    const r = await ejecutarHerramientaGestor('a_quien_llamar', { tema: 'El Brent sube un 3 %' }, ctx());
    if (!r.ok) throw new Error(r.mensaje);
    const t = (r.datos.temas as { clientes: { cliente: string; carteras: { total: string }[]; queHacer: string[] }[]; sinExposicionDirecta: string[]; banco: unknown }[])[0]!;
    expect(t.clientes.map((c) => c.cliente)).toEqual(['cliente-b']);
    expect(t.clientes[0]!.carteras[0]!.total).toBe('18141.76');
    expect(t.clientes[0]!.queHacer.join(' ')).toMatch(/sin recomendarle/);
    expect(t.sinExposicionDirecta).toEqual(['lucia-m', 'pablo-r']);
    expect(r.cifras.every((c) => c.id.startsWith('a_quien_llamar.cliente-b.'))).toBe(true);
  });

  it('«bajan los tipos»: de más a menos expuesto, también los bonos del informe PDF', async () => {
    const r = await ejecutarHerramientaGestor('a_quien_llamar', { tema: 'bajan los tipos' }, ctx());
    if (!r.ok) throw new Error(r.mensaje);
    const t = (r.datos.temas as { clientes: { cliente: string }[] }[])[0]!;
    expect(t.clientes.map((c) => c.cliente)).toEqual(['cliente-b', 'pablo-r', 'lucia-m']);
  });

  it('solo sus clientes: quien invierte por su cuenta no le sale', async () => {
    const r = await ejecutarHerramientaGestor('a_quien_llamar', { tema: 'el petróleo' }, ctx({ clientes: ['lucia-m'] }));
    if (!r.ok) throw new Error(r.mensaje);
    expect(JSON.stringify(r.datos)).not.toMatch(/diego|cliente-b/);
  });
});

describe('preparar_reunion: la hoja para ver a un cliente', () => {
  it('Lucía: cartera, TIR, fuera de perfil, fiscalidad, cambios del comité en sus productos y temas', async () => {
    const r = ok(await ejecutarHerramientaGestor('preparar_reunion', { cliente: 'lucia-m' }, ctx()));
    const d = r.datos as { carteras: Record<string, any>[]; temas: string[]; comite: { cambiosEnSusProductos: { linea: string }[] } };
    expect(d.carteras[0]).toMatchObject({ valor: '28910.04', rentabilidad: { tirAnual: '22.0' }, rentaVariable: { cartera: '79.0', modelo: '25' }, fiscalidad: { cuota: '161.61', perdidasPendientes: '8.07' } });
    expect(d.comite.cambiosEnSusProductos.map((c) => c.linea)).toContain('Renta variable EE. UU.');
    expect(d.temas.join(' ')).toMatch(/fuera de perfil.*plan para volver al modelo/);
    expect(r.cifras.every((c) => c.id.startsWith('lucia-m.'))).toBe(true);
  });

  it('en una no asesorada, los temas dicen informar y no recomendar', async () => {
    const r = ok(await ejecutarHerramientaGestor('preparar_reunion', { cliente: 'pablo-r' }, ctx()));
    expect((r.datos.temas as string[]).join(' ')).toMatch(/no recomendarle/);
    expect((r.datos.temas as string[]).join(' ')).not.toMatch(/plan para volver/);
  });

  it('un cliente que no es suyo no se prepara', async () => {
    const r = await ejecutarHerramientaGestor('preparar_reunion', { cliente: 'diego-s' }, ctx());
    expect(r.ok).toBe(false);
  });
});

describe('plan_al_modelo para la gestora', () => {
  it('en una asesorada da el plan; en una no asesorada se niega y dice qué sí puede hacer', async () => {
    const r = ok(await ejecutarHerramientaGestor('plan_al_modelo', { cliente: 'lucia-m' }, ctx()));
    expect((r.datos.operaciones as unknown[]).length).toBe(3);
    expect(r.cifras.every((c) => c.id.startsWith('lucia-m.'))).toBe(true);
    const n = await ejecutarHerramientaGestor('plan_al_modelo', { cliente: 'pablo-r' }, ctx());
    expect(n.ok === false && n.mensaje).toMatch(/no asesorada.*ofrecerle el servicio/);
    const b = await ejecutarHerramientaGestor('plan_al_modelo', { cliente: 'cliente-b', cartera: 'b-asesorada' }, ctx());
    expect(b.ok === false && b.mensaje).toMatch(/solo tiene informe de posiciones/);
  });
});

describe('clientes_para_producto: a quién le encaja un producto o una idea del comité', () => {
  const buscar = async (producto: string) => ok(await ejecutarHerramientaGestor('clientes_para_producto', { producto }, ctx())).datos as { producto: Record<string, any>; clientes: { cliente: string; cartera: string; encaja: string; motivos: string[] }[]; soloInformar: { cliente: string }[] };

  it('bonos ligados a la inflación (moderado en adelante): a Lucía le falta renta fija; Pablo, no asesorado, aparte', async () => {
    const d = await buscar('Bonos de EE. UU. ligados a la inflación');
    expect(d.producto).toMatchObject({ clase: 'renta_fija', perfilMinimo: 'moderado', idea: { entra: true, pagina: 6 } });
    expect(d.clientes[0]).toMatchObject({ cliente: 'lucia-m', encaja: 'si' });
    expect(d.soloInformar.map((c) => c.cliente)).toContain('pablo-r');
    expect(d.clientes.map((c) => c.cliente)).not.toContain('pablo-r');
  });

  it('bancos de la eurozona (desde equilibrado): no le encaja a un perfil moderado', async () => {
    const d = await buscar('bancos de la eurozona');
    expect(d.clientes.find((c) => c.cliente === 'lucia-m')).toMatchObject({ encaja: 'no' });
    expect(d.clientes.find((c) => c.cliente === 'lucia-m')!.motivos.join(' ')).toMatch(/no llega al mínimo/);
  });

  it('una idea que el comité saca no le encaja a nadie', async () => {
    const d = await buscar('semiconductores');
    expect(d.clientes.every((c) => c.encaja === 'no')).toBe(true);
  });

  it('lo que no conoce lo dice, con las ideas que entran', async () => {
    const r = await ejecutarHerramientaGestor('clientes_para_producto', { producto: 'tesla' }, ctx());
    expect(r.ok === false && r.mensaje).toMatch(/Ideas que entran/);
  });
});

describe('la gestora también ve el informe del banco de su cliente', () => {
  it('informe_del_banco con el campo cliente', async () => {
    const r = ok(await ejecutarHerramientaGestor('informe_del_banco', { cliente: 'cliente-b', seccion: 'idoneidad' }, ctx()));
    expect(cifra(r, 'cliente-b.informe.idoneidad.vol_max').valor).toBe('7.88');
  });
});

describe('el vigía de señales del comité (decisión 51)', () => {
  it('compara cada señal con el último nivel de mercado y dice a quién toca la que está cerca', async () => {
    const r = ok(await ejecutarHerramientaGestor('vigia_senales', {}, ctx()));
    const s = (r.datos as any).senales as any[];
    expect(s.map((x) => `${x.id}:${x.estado}`).slice(0, 4)).toEqual(['yen:cerca', 'ormuz:lejos', 'francia:lejos', 'sp500:lejos']);
    // El USD/JPY en 159 (p. 3 del Pulso Semanal) frente a 160 (p. 4 del calendario): le falta un 0,6 %.
    expect(cifra(r, 'vigia.yen.falta_pct').valor).toBe('0.6');
    expect(cifra(r, 'vigia.ormuz.falta_pct').valor).toBe('13.0');
    expect(cifra(r, 'vigia.sp500.umbral').evidencias).toEqual([{ tipo: 'pdf', fichero: '04_Orvenza_Comite_Inversiones_18nov2026.pdf', pagina: 7 }]);
    // El yen toca al Cliente B por lo que tiene en yenes, según el reparto por divisa de su informe.
    const yen = s.find((x) => x.id === 'yen');
    expect(yen.clientes.map((c: any) => c.cliente)).toEqual(['cliente-b']);
    expect(cifra(r, 'vigia.cliente-b.JPY.valor').valor).toBe('39245.73');
    expect(s.find((x) => x.id === 'ormuz').clientes).toBeUndefined();
  });

  it('con una hipótesis de la gestora: el Brent a 110 cruza la señal de Ormuz y toca a Repsol', async () => {
    const r = ok(await ejecutarHerramientaGestor('vigia_senales', { hipotesis: [{ variable: 'brent', valor: 110 }] }, ctx()));
    const o = (r.datos as any).senales.find((x: any) => x.id === 'ormuz');
    expect(o.estado).toBe('cruzada');
    expect(o.hipotesis).toBe(true);
    expect(cifra(r, 'vigia.ormuz.nivel').evidencias[0]!.tipo).toBe('supuesto');
    expect(o.clientes.map((c: any) => c.cliente)).toEqual(['cliente-b']);
    expect(cifra(r, 'vigia.ormuz.cliente-b.petroleo.b-no-asesorada.total').valor).toBe('18141.76');
  });

  it('los escenarios del banco, también para la gestora', async () => {
    const r = ok(await ejecutarHerramientaGestor('escenarios_banco', { cliente: 'lucia-m' }, ctx()));
    expect(cifra(r, 'lucia-m.escenarios.lucia.central.total.desde').valor).toBe('1889.45');
  });
});


describe('la Renta de un cliente, para la gestora', () => {
  it('borrador_renta y cierre_fiscal con el cliente como un campo más; solo de sus clientes', async () => {
    const r = ok(await ejecutarHerramientaGestor('borrador_renta', { cliente: 'pablo-r' }, ctx({ hoy: '2026-12-13' })));
    expect((r.datos as any).aDevolver).toBe('20.84');
    const c = ok(await ejecutarHerramientaGestor('cierre_fiscal', { cliente: 'lucia-m' }, ctx({ hoy: '2026-12-13' })));
    expect(c.cifras.find((x) => x.id.endsWith('IE0007472115.ahorro'))?.valor).toBe('23.22');
    const otro = await ejecutarHerramientaGestor('borrador_renta', { cliente: 'diego-s' }, ctx());
    expect(otro.ok).toBe(false);
  });
});
