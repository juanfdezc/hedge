import { appendFileSync, copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nuevaConversacion, responderApertura } from '../src/agente';
import { CarpetaEntidad, DatosLocales, ejecutarHerramienta } from '../src/herramientas';

const corpus = (f: string) => new URL(`../datos/corpus/${f}`, import.meta.url).pathname;

describe('Fuentes de la entidad: la carpeta que Faro sincroniza sola', () => {
  it('lee lo nuevo, pide a la ficha lo que falta y pone al día al cliente cuando llega otro extracto', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faro-entrada-'));
    const datos = await DatosLocales.crear();
    const carpeta = new CarpetaEntidad(dir);
    expect(await carpeta.sincronizar(datos)).toEqual([]);

    // Un extracto sin ficha: se lee, pero no se carga sin el perfil de riesgo (lo pone la entidad, no Faro ni el gestor).
    copyFileSync(corpus('banco-atlantico.csv'), join(dir, 'banco-atlantico.csv'));
    expect(await carpeta.sincronizar(datos)).toEqual([]);
    expect(carpeta.ficheros()[0]).toMatchObject({ estado: 'pendiente', motivo: expect.stringMatching(/perfil de riesgo.*fichas\.json/) });

    // La entidad completa la ficha: entra el cliente.
    writeFileSync(join(dir, 'fichas.json'), JSON.stringify({ clientes: [{ fichero: 'banco-atlantico.csv', nombre: 'Ana P.', perfil: 'moderado', servicio: 'no_asesorada' }] }));
    expect(await carpeta.sincronizar(datos)).toEqual([{ alias: 'ana-p', nombre: 'Ana P.', fichero: 'banco-atlantico.csv', nuevo: true, movimientos: [], confirmados: [], carteras: ['ana-p'] }]);
    expect(carpeta.ficheros()[0]).toMatchObject({ estado: 'cargado', motivo: null });
    const r = await ejecutarHerramienta('resumen_cartera', {}, { datos, cliente: 'ana-p' });
    expect(r.ok && r.cifras.find((c) => c.id === 'resumen.ana-p.valor')?.valor).toBe('28910.04');

    // Sin cambios no se vuelve a leer nada.
    expect(await carpeta.sincronizar(datos)).toEqual([]);

    // Llega el extracto de nuevo, con los mismos movimientos: se pone al día, con la misma cartera y nada nuevo.
    appendFileSync(join(dir, 'banco-atlantico.csv'), '\r\n');
    expect(await carpeta.sincronizar(datos)).toEqual([{ alias: 'ana-p', nombre: 'Ana P.', fichero: 'banco-atlantico.csv', nuevo: false, movimientos: [], confirmados: [], carteras: ['ana-p'] }]);
    expect((await datos.cliente('ana-p'))!.carteras.map((k) => k.id)).toEqual(['ana-p']);
  });

  it('el siguiente extracto confirma la propuesta que el cliente envió a su gestor, con sus filas', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faro-entrada-'));
    const csv = readFileSync(corpus('banco-atlantico.csv'), 'latin1');
    writeFileSync(join(dir, 'fichas.json'), JSON.stringify({ clientes: [{ fichero: 'ana.csv', nombre: 'Ana P.', perfil: 'moderado', servicio: 'asesorada' }] }));
    writeFileSync(join(dir, 'ana.csv'), csv, 'latin1');
    const datos = await DatosLocales.crear();
    const carpeta = new CarpetaEntidad(dir);
    await carpeta.sincronizar(datos);
    const traspaso = { tipo: 'traspaso', isin: 'IE00BYX5NX33', destino: 'IE0007472115', importe: 2000 };
    const r = await ejecutarHerramienta('crear_propuesta', { motivo: 'Bajar renta variable sin pagar impuestos', operaciones: [traspaso] }, { datos, cliente: 'ana-p' });
    expect(r.ok).toBe(true);
    const [hilo] = await datos.hilos({ cliente: 'ana-p' });
    // Faro ya ha calculado la cartera antes de que llegue el extracto nuevo (la caché no puede quedarse con la vieja).
    const fechaDatos = async () => ((await ejecutarHerramienta('resumen_cartera', {}, { datos, cliente: 'ana-p' })) as unknown as { datos: { carteras: { fechaDatos: string }[] } }).datos.carteras[0]!.fechaDatos;
    expect(await fechaDatos()).toBe('2026-10-30');

    // Un extracto con otra cosa nueva no la confirma.
    const conFila = (filas: string) => csv.replace(/^Saldo final/m, `${filas}Saldo final`);
    writeFileSync(join(dir, 'ana.csv'), conFila('14/12/2026;14/12/2026;TRANSFERENCIA RECIBIDA;;;;;500,00;0,00;0,00;1.427,00\r\n'), 'latin1');
    const [n1] = await carpeta.sincronizar(datos);
    expect(n1).toMatchObject({ nuevo: false, confirmados: [] });
    expect(n1!.movimientos.map((m) => m.tipo)).toEqual(['Ingreso']);

    // El que trae el traspaso, sí: queda confirmado y el cliente recibe el aviso de Faro.
    writeFileSync(join(dir, 'ana.csv'), conFila(
      '14/12/2026;14/12/2026;TRASPASO SALIDA FONDOS;IE00BYX5NX33;Fidelity MSCI World Index Fund P-ACC-EUR;100,000000;20,0000;2.000,00;0,00;0,00;927,00\r\n' +
      '16/12/2026;16/12/2026;TRASPASO ENTRADA FONDOS;IE0007472115;Vanguard Euro Government Bond Index Fund Investor EUR Acc;10,000000;200,0000;2.000,00;0,00;0,00;927,00\r\n',
    ), 'latin1');
    const [n2] = await carpeta.sincronizar(datos);
    expect(n2!.confirmados).toEqual([hilo!.id]);
    const [h] = await datos.hilos({ cliente: 'ana-p' });
    expect(h!.estado).toBe('confirmado');
    expect(h!.mensajes.at(-1)).toMatchObject({ de: 'faro', evidencia: { fichero: 'ana.csv', filas: [expect.any(Number), expect.any(Number)] } });
    expect((await datos.avisosCliente('ana-p')).map((m) => m.de)).toEqual(['faro']);
    expect(await fechaDatos()).toBe('2026-12-16');

    // Al entrar, Hedge le cuenta lo nuevo del extracto, movimiento a movimiento, sin modelo y con cifras auditadas.
    const fechas = n2!.movimientos.map((m) => m.fecha).sort();
    const a = await responderApertura(nuevaConversacion(), {
      ultimaVisita: null, dias: 7, citas: null,
      extractos: [{ fichero: 'ana.csv', cuando: '2026-12-16T09:00:00.000Z', movimientos: 2, confirmaPropuesta: true, nuevos: { carteras: n2!.carteras, desde: fechas[0]!, filas: n2!.movimientos.map((m) => m.fila) } }],
    }, { datos, cliente: 'ana-p', hoy: '2026-12-16' });
    expect(a.auditoria.huerfanos).toEqual([]);
    expect(a.texto).toContain('**Lo nuevo del extracto:**\n- 14/12: Traspaso desde Fidelity MSCI World Index Fund P-ACC-EUR, 2.000,00 €.\n- 16/12: Traspaso hacia Vanguard Euro Government Bond Index Fund Investor EUR Acc, 2.000,00 €.');
    // Cada importe cita su propia fila, aunque los dos valgan lo mismo.
    expect(a.cifrasCitadas.filter((c) => /^movimientos\.fila\./.test(c.id)).map((c) => c.etiqueta)).toEqual([
      'Traspaso salida del 14/12/2026 (Fidelity MSCI World Index Fund P-ACC-EUR)',
      'Traspaso entrada del 16/12/2026 (Vanguard Euro Government Bond Index Fund Investor EUR Acc)',
    ]);
    // Lo anterior al extracto nuevo no se cuenta como nuevo.
    expect(a.texto).not.toContain('30/10');
  });

  it('una ficha mal escrita se dice, y un fichero ilegible queda como error sin cargar nada', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faro-entrada-'));
    writeFileSync(join(dir, 'fichas.json'), '{ "clientes": [ { "nombre": "Sin fichero" } ] }');
    writeFileSync(join(dir, 'raro.csv'), 'hola;adios\n1;2\n');
    const datos = await DatosLocales.crear();
    const carpeta = new CarpetaEntidad(dir);
    expect(await carpeta.sincronizar(datos)).toEqual([]);
    expect(carpeta.errorFichas).toMatch(/fichas\.json: clientes\.0\.fichero/);
    expect(carpeta.ficheros()[0]).toMatchObject({ fichero: 'raro.csv', estado: 'error' });
  });
});
