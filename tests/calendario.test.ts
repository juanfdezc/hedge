import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CALENDARIO_DICIEMBRE, CALENDARIO_OTRO_BANCO, calendarioBanco, FICHERO_DICIEMBRE, MAQUETA_DICIEMBRE, MAQUETA_OTRO_BANCO } from '../evals/calendarios';
import { nuevaConversacion, responderPlantilla } from '../src/agente';
import { CarpetaEntidad, DatosLocales, ejecutarHerramienta } from '../src/herramientas';
import { type BancosCentrales, fechasOficiales, leerBce, leerBoe, leerBoj, leerFed, reunionesSinComentar } from '../src/herramientas/bancos-centrales';
import type { Calendario } from '../src/herramientas/tipos';
import { fechaDeCelda, leerCalendarioPdf } from '../src/ingesta/calendario-pdf';

const raiz = (f: string) => decodeURIComponent(new URL(`../${f}`, import.meta.url).pathname);
const bytes = (f: string) => new Uint8Array(readFileSync(raiz(f)));
const INFORME_06 = '06_Orvenza_Calendario_eventos_y_riesgos.pdf';
/** Los datos de una herramienta que ha ido bien. */
const datosDe = (r: Awaited<ReturnType<typeof ejecutarHerramienta>>): any => {
  if (!r.ok) throw new Error(r.mensaje);
  return r.datos;
};

describe('«Lo que viene» se actualiza solo (decisión 80)', () => {
  it('lee el calendario del informe del banco por posiciones: las mismas 15 citas y fechas que el fichero hecho a mano', async () => {
    const r = await leerCalendarioPdf(bytes(`datos/estrategia/${INFORME_06}`), { fichero: INFORME_06 });
    const aMano = JSON.parse(readFileSync(raiz('datos/ref/calendario.json'), 'utf8')) as Calendario;
    expect(r.calendario).toMatchObject({ fichero: INFORME_06, pagina: aMano.pagina, publicado: aMano.publicado, leido: true });
    const forma = (c: Calendario) => c.eventos.map((e) => `${e.fecha}${e.aproximada ? '~' : ''} ${e.tipo}`).sort();
    expect(forma(r.calendario!)).toEqual(forma(aMano));
    // Cada celda, entera y sin mezclarse con la de al lado, aunque ocupe varias líneas.
    const fed = r.calendario!.eventos.find((e) => e.fecha === '2026-12-08')!;
    expect(fed).toMatchObject({ evento: 'Reunión de la Fed', esperamos: 'Subida de 25 pb hasta el 4,00-4,25 %', impacto: 'Ya descontada; importa el mensaje para 2027' });
    expect(r.calendario!.eventos.find((e) => e.fecha === '2027-03-15')!.esperamos).toBe('Últimas subidas del ciclo: Fed 4,25-4,50 %, BCE 3,00 %');
    // Lo que no tiene fecha no se inventa: se dice.
    expect(r.avisos.join(' ')).toMatch(/Ormuz.*Todo el periodo/);
  });

  it('un PDF sin calendario no se toma por uno', async () => {
    for (const f of ['datos/estrategia/04_Orvenza_Comite_Inversiones_18nov2026.pdf', 'datos/ejemplos/KID Northwind Global Quality.pdf']) {
      expect((await leerCalendarioPdf(bytes(f), { fichero: f })).calendario, f).toBeNull();
    }
    expect((await leerCalendarioPdf(new TextEncoder().encode('no soy un pdf'), { fichero: 'x.pdf' })).calendario).toBeNull();
  });

  it('las fechas como las escribe un banco', () => {
    const f = (t: string, anio: number | null = null) => fechaDeCelda(t, anio, '2026-11-18');
    expect(f('8-9 dic.', 2026)).toEqual({ fecha: '2026-12-08', aproximada: false });
    expect(f('17 dic.')).toEqual({ fecha: '2026-12-17', aproximada: false });
    expect(f('27 de enero de 2027')).toEqual({ fecha: '2027-01-27', aproximada: false });
    expect(f('12/01/2027')).toEqual({ fecha: '2027-01-12', aproximada: false });
    // Sin año: el del apartado; si no lo hay, el siguiente si el mes ya pasó al publicarse.
    expect(f('4 feb.')).toEqual({ fecha: '2027-02-04', aproximada: false });
    expect(f('Mediados de dic.', 2026)).toEqual({ fecha: '2026-12-15', aproximada: true });
    expect(f('Inicio de feb.', 2027)).toEqual({ fecha: '2027-02-01', aproximada: true });
    expect(f('Finales de febrero', 2027)).toEqual({ fecha: '2027-02-28', aproximada: true });
    expect(f('Antes de fin de año', 2026)).toEqual({ fecha: '2026-12-31', aproximada: true });
    expect(f('Abril y mayo', 2027)).toEqual({ fecha: '2027-04-15', aproximada: true });
    expect(f('Todo el periodo', 2027)).toBeNull();
  });

  it('otro banco, otra maqueta: otros títulos, otras columnas y fechas con barra', async () => {
    const r = await leerCalendarioPdf(await calendarioBanco(CALENDARIO_OTRO_BANCO, MAQUETA_OTRO_BANCO), { fichero: 'atalaya.pdf' });
    expect(r.calendario).toMatchObject({ pagina: 1, publicado: '2027-01-05' });
    expect(r.calendario!.eventos.map((e) => [e.fecha, e.aproximada ?? false, e.tipo, e.evento])).toEqual([
      ['2027-01-12', false, 'dato', 'IPC de diciembre en EE. UU.'],
      ['2027-01-27', false, 'banco_central', 'Reunión de la Reserva Federal'],
      ['2027-02-28', true, 'mercado', 'Resultados de las grandes tecnológicas'],
      ['2027-03-18', false, 'banco_central', 'Reunión del Banco de Inglaterra'],
    ]);
    expect(r.calendario!.eventos[3]).toMatchObject({ esperamos: 'Primera bajada del año', impacto: 'Deuda británica y libra', clases: ['renta_fija'] });
  });

  it('los calendarios oficiales: del BCE, la Fed, el Banco de Inglaterra y el Banco de Japón sale el día de la decisión', () => {
    const bce = ['28/10/2026', '29/10/2026', '16/12/2026', '17/12/2026', '03/02/2027', '04/02/2027', '17/03/2027', '18/03/2027']
      .map((d, i) => `<dt>${d}</dt><dd>Governing Council of the ECB: monetary policy meeting in Frankfurt (Day ${(i % 2) + 1})${i % 2 ? ', followed by press conference' : ''}</dd>`).join('')
      + '<dt>20/01/2027</dt><dd>Governing Council of the ECB: non-monetary policy meeting in Frankfurt</dd>';
    expect(leerBce(bce)).toEqual(['2026-10-29', '2026-12-17', '2027-02-04', '2027-03-18']);
    const reunion = (mes: string, dias: string) => `<div class="fomc-meeting__month col-xs-5"><strong>${mes}</strong></div>\n<div class="fomc-meeting__date col-xs-4">${dias}</div>`;
    const fed = `<div class="panel-heading"><h4><a id="1">2027 FOMC Meetings</a></h4></div>${reunion('January', '26-27')}${reunion('March', '16-17*')}`
      + `<div class="panel-heading"><h4><a id="2">2026 FOMC Meetings</a></h4></div>${reunion('October', '27-28')}${reunion('December', '8-9*')}${reunion('Apr/May', '30-1')}`;
    expect(leerFed(fed)).toEqual(['2026-05-01', '2026-10-28', '2026-12-09', '2027-01-27', '2027-03-17']);
    const boe = '<h2>2026 confirmed dates</h2><table><tr><td>Thursday&nbsp;5 November</td></tr><tr><td>Thursday 17 December</td></tr></table>'
      + '<h2>2027 confirmed dates</h2><table><tr><td>Thursday 4 February</td></tr><tr><td>Thursday 18 March</td></tr></table>';
    expect(leerBoe(boe)).toEqual(['2026-11-05', '2026-12-17', '2027-02-04', '2027-03-18']);
    const fila = (t: string) => `<tr><td>${t}</td><td>-</td></tr>`;
    const boj = `<table><caption class="non-caption">Table : 2026</caption><tbody>${fila('Oct. 29 (Thurs.), 30 (Fri.)')}${fila('Dec. 17 (Thurs.), 18 (Fri.)')}</tbody></table>`
      + `<table><caption class="non-caption">Table : 2027</caption><tbody>${fila('Jan. 21 (Thurs.), 22 (Fri.)')}${fila('Apr. 30 (Fri.), May 1 (Sat.)')}</tbody></table>`;
    expect(leerBoj(boj)).toEqual(['2026-10-30', '2026-12-18', '2027-01-22', '2027-05-01']);
    // Si la página cambia de forma, falla: no se guarda un calendario a medias.
    expect(() => leerBce('<p>nada</p>')).toThrow(/BCE/);
  });

  const BC: BancosCentrales = {
    descargado: '2026-12-14',
    bancos: {
      bce: { nombre: 'Banco Central Europeo', url: 'https://bce.example', reuniones: ['2026-12-17', '2027-02-04', '2027-03-18'] },
      fed: { nombre: 'Reserva Federal', url: 'https://fed.example', reuniones: ['2026-12-09', '2027-01-27', '2027-03-17'] },
      boe: { nombre: 'Banco de Inglaterra', url: 'https://boe.example', reuniones: ['2026-12-17', '2027-02-04'] },
      boj: { nombre: 'Banco de Japón', url: 'https://boj.example', reuniones: ['2026-12-18', '2027-01-22'] },
    },
  };

  it('la fecha oficial precisa lo que el banco escribe como «mediados de mes», y solo si la cita es una reunión', () => {
    const cita = (fecha: string, evento: string, aproximada = false) => ({ fecha, evento, tipo: 'banco_central', ...(aproximada ? { aproximada } : {}) });
    expect(fechasOficiales(cita('2026-12-15', 'Banco de Inglaterra y Banco de Japón', true), BC).map((o) => [o.banco, o.fecha])).toEqual([['boe', '2026-12-17'], ['boj', '2026-12-18']]);
    expect(fechasOficiales(cita('2027-03-15', 'Reuniones de la Fed y del BCE', true), BC).map((o) => [o.banco, o.fecha])).toEqual([['bce', '2027-03-18'], ['fed', '2027-03-17']]);
    // El banco pone el primer día de la reunión de la Fed (8-9 dic.); la decisión es el segundo.
    expect(fechasOficiales(cita('2026-12-08', 'Reunión de la Fed'), BC).map((o) => o.fecha)).toEqual(['2026-12-09']);
    expect(fechasOficiales(cita('2027-02-01', 'Lagarde deja la presidencia del BCE', true), BC)).toEqual([]);
    expect(fechasOficiales({ fecha: '2026-12-17', evento: 'Votación sobre el BCE', tipo: 'politica' }, BC)).toEqual([]);
    expect(reunionesSinComentar(BC, '2026-12-14', '2027-02-10', fechasOficiales(cita('2026-12-15', 'Banco de Inglaterra y Banco de Japón', true), BC)).map((o) => `${o.banco} ${o.fecha}`))
      .toEqual(['bce 2026-12-17', 'boj 2027-01-22', 'fed 2027-01-27', 'bce 2027-02-04', 'boe 2027-02-04']);
  });

  it('eventos: cada reunión con su fecha oficial y las que el banco aún no comenta, con su fuente pública', async () => {
    const datos = await DatosLocales.crear();
    const r = await ejecutarHerramienta('eventos', {}, { datos, cliente: 'lucia-m', hoy: '2026-12-14' });
    expect(r.ok).toBe(true);
    const d = datosDe(r) as { proximos: { evento: string; oficial: { banco: string; fecha: string }[] }[]; oficiales: { banco: string; fecha: string; fuente: { tipo: string; url: string } }[] };
    expect(d.proximos.find((x) => x.evento === 'Banco de Inglaterra y Banco de Japón')!.oficial.map((o) => `${o.banco} ${o.fecha}`)).toEqual(['boe 2026-12-17', 'boj 2026-12-18']);
    expect(d.oficiales.map((o) => `${o.banco} ${o.fecha}`)).toEqual(['boj 2027-01-22', 'fed 2027-01-27']);
    expect(d.oficiales[0]!.fuente).toMatchObject({ tipo: 'publico', url: 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm' });
    // El 16/12 la cita «a mediados de diciembre» ya ha pasado como aproximada, pero sus reuniones oficiales no.
    const el16 = datosDe(await ejecutarHerramienta('eventos', {}, { datos, cliente: 'lucia-m', hoy: '2026-12-16' })) as typeof d;
    expect(el16.proximos.map((x) => x.evento)).toContain('Banco de Inglaterra y Banco de Japón');
    // La respuesta fija lo dice, y el auditor no encuentra nada sin origen.
    const fija = await responderPlantilla(nuevaConversacion(), 'que_viene', { datos, cliente: 'lucia-m', hoy: '2026-12-14' });
    expect(fija.auditoria.ok, fija.texto).toBe(true);
    expect(fija.texto).toContain('Fecha oficial: Banco de Inglaterra, el 17/12 y Banco de Japón, el 18/12.');
    expect(fija.texto).toContain('En el calendario oficial de los bancos centrales hay además: Banco de Japón, el 22/01 y Reserva Federal, el 27/01. De esas, tu banco aún no ha publicado qué espera.');
  });

  it('la entidad deja un informe nuevo en su carpeta y «Lo que viene» se pone al día: lo repasado se conserva donde el banco no cambia una palabra', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faro-entrada-'));
    const datos = await DatosLocales.crear();
    const carpeta = new CarpetaEntidad(dir);
    const antes = (await datos.calendario())!;
    writeFileSync(join(dir, FICHERO_DICIEMBRE), await calendarioBanco(CALENDARIO_DICIEMBRE, MAQUETA_DICIEMBRE));
    // No es de ningún cliente: no hay novedades de clientes ni se pide una ficha.
    expect(await carpeta.sincronizar(datos)).toEqual([]);
    expect(carpeta.ficheros()[0]).toMatchObject({ estado: 'cargado', motivo: null, calendario: { citas: 8, publicado: '2026-12-14', pagina: 2, enUso: true, conservadas: 5 } });
    expect(carpeta.ficheros()[0]!.informe.avisos.join(' ')).toMatch(/Ormuz/);

    const cal = (await datos.calendario())!;
    expect(cal).toMatchObject({ fichero: FICHERO_DICIEMBRE, pagina: 2, publicado: '2026-12-14', leido: true });
    // Igual que antes, palabra por palabra: se queda el texto en claro repasado a mano.
    const comite = cal.eventos.find((e) => e.fecha === '2026-12-16')!;
    expect(comite.paraCliente).toBe(antes.eventos.find((e) => e.fecha === '2026-12-16')!.paraCliente);
    // El banco ha cambiado su previsión del BCE: van sus palabras, no el texto viejo.
    const bce = cal.eventos.find((e) => e.fecha === '2026-12-17')!;
    expect(bce.paraCliente).toBeUndefined();
    expect(bce.esperamos).toBe('Subida al 2,75 %; ya la vemos como la última del ciclo');
    // Las dos reuniones nuevas, con su día.
    expect(cal.eventos.filter((e) => !e.paraCliente).map((e) => `${e.fecha} ${e.evento}`)).toEqual(['2026-12-17 Reunión del BCE y nuevas proyecciones', '2027-01-27 Reunión de la Fed', '2027-02-04 Reunión del BCE']);

    const r = await ejecutarHerramienta('eventos', { dias: 60 }, { datos, cliente: 'lucia-m', hoy: '2026-12-14' });
    expect(r.ok && r.cifras.some((c) => c.valor === '2.75' && c.evidencias.some((e) => e.tipo === 'pdf' && e.fichero === FICHERO_DICIEMBRE && e.pagina === 2))).toBe(true);
    // La Fed de enero ya la comenta el banco: deja de salir entre las que no.
    expect((datosDe(r) as { oficiales: { banco: string; fecha: string }[] }).oficiales.map((o) => `${o.banco} ${o.fecha}`)).toEqual(['boj 2027-01-22', 'boe 2027-02-04']);
    const fija = await responderPlantilla(nuevaConversacion(), 'que_viene', { datos, cliente: 'lucia-m', hoy: '2026-12-14' });
    expect(fija.auditoria.ok, fija.texto).toBe(true);
    expect(fija.texto).toContain('El banco espera: subida al 2,75 %; ya la vemos como la última del ciclo. Positivo para la duración: preparamos el tramo 2.');
    // Se puede buscar en el informe nuevo y abrir su página.
    expect((await datos.documento(FICHERO_DICIEMBRE))?.tipo).toBe('pdf');
    const busca = await ejecutarHerramienta('buscar_informes', { consulta: 'nueva presidencia del BCE' }, { datos, cliente: 'lucia-m', hoy: '2026-12-14' });
    expect(JSON.stringify(busca.ok && busca.datos)).toContain(FICHERO_DICIEMBRE);

    // Un informe más antiguo que llega después no pisa al nuevo.
    copyFileSync(raiz(`datos/estrategia/${INFORME_06}`), join(dir, 'calendario-viejo.pdf'));
    await carpeta.sincronizar(datos);
    expect(carpeta.ficheros().find((f) => f.fichero === 'calendario-viejo.pdf')).toMatchObject({ estado: 'cargado', calendario: { enUso: false } });
    expect((await datos.calendario())!.fichero).toBe(FICHERO_DICIEMBRE);
  });
});
