import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { informeBancoPdf, informeInventado } from '../evals/informes-bancos';
import { comprobarCopia, type CopiaAsistente, copiaPdf, leerInformeDeCartera, leerPdf, nombreCopia } from '../src/ingesta';
import { ejecutarHerramienta } from '../src/herramientas';
import { FuentesCliente } from '../src/herramientas/fuente-cliente';
import { crearManejadorMcp } from '../src/mcp/http';
import { accesoMcpDe, firmarEnlace, leerEnlace, type Plataforma, subidaMcpDe, subirConEnlace, sustituirPermisos } from '../src/plataforma';
import { colaDeServicio } from '../src/plataforma/cola-postgres';
import { plataformaEnPostgres } from '../src/plataforma/hedge-postgres';
import { originalesEnMemoria } from '../src/plataforma/originales';
import { trabajosDeHedge } from '../src/plataforma/trabajos-de-hedge';
import { type BaseDePruebas, hayBase, prepararBase } from './ayuda/base';

/**
 * El MCP con tus datos (decisión 95): un cliente trae un documento nuevo sin salir de su asistente, con un enlace de un
 * solo uso o, si no puede abrirlo, con la copia que hace su asistente, comprobada contra el total del documento.
 */
const SECRETO = 'un-secreto-de-prueba-de-mas-de-32-caracteres';
const HOY = '2026-12-15';

const COPIA: CopiaAsistente = {
  documento: 'Extracto Banco Inventado.pdf',
  fecha: '2026-11-30',
  total: '45678.90',
  posiciones: [
    { producto: 'Fondo Ibérico de Acciones FI', isin: 'ES0000000010', grupo: 'Renta variable', valor: '20000.00' },
    { producto: 'iShares S&P 500 (Acc)', grupo: 'Renta variable', valor: '15000.40' },
    { producto: 'Bonos Estado 3 años', grupo: 'Renta fija', valor: '9000.00' },
    { producto: 'Cuenta corriente', grupo: 'Liquidez', valor: '1678.50' },
  ],
};

describe('el enlace de un solo uso', () => {
  it('vale para su espacio y su persona, firmado, y caduca a los 30 minutos', () => {
    const { codigo, enlace } = firmarEnlace(SECRETO, { espacio: 'e1', persona: 'tu' }, 1_000_000);
    expect(leerEnlace(SECRETO, codigo, 1_000_000)).toEqual({ ok: true, enlace });
    expect(enlace.hasta).toBe(1_000_000 + 30 * 60_000);
    expect(leerEnlace(SECRETO, codigo, enlace.hasta + 1)).toMatchObject({ ok: false, motivo: expect.stringMatching(/caducado/) });
    expect(leerEnlace('otro-secreto-de-prueba-de-mas-de-32-caracteres', codigo, 1_000_000).ok).toBe(false);
    // Cambiar la persona del enlace rompe su firma.
    const [cuerpo, sello] = codigo.split('.');
    const otro = Buffer.from(JSON.stringify(['e1', 'otra', enlace.hasta, enlace.clave])).toString('base64url');
    expect(leerEnlace(SECRETO, `${otro}.${sello}`, 1_000_000).ok).toBe(false);
    expect(leerEnlace(SECRETO, `${cuerpo}`, 1_000_000).ok).toBe(false);
    expect(firmarEnlace(SECRETO, { espacio: 'e1', persona: 'tu' }).enlace.clave).not.toBe(enlace.clave);
  });
});

describe('la copia de su asistente (plan B)', () => {
  it('suma su total al céntimo, o dice la diferencia sin arreglar nada', () => {
    expect(comprobarCopia(COPIA, HOY)).toMatchObject({ ok: true, copia: { total: '45678.90' } });
    const mal = comprobarCopia({ ...COPIA, total: '45778.90' }, HOY);
    expect(mal.ok).toBe(false);
    if (!mal.ok) expect(mal.motivos[0]).toMatch(/suman 45\.678,90 € y el total que dices es 45\.778,90 € \(100,00 € de diferencia\).*no ajustes/);
    const isin = comprobarCopia({ ...COPIA, posiciones: [{ ...COPIA.posiciones[0]!, isin: 'ES0000000011' }, ...COPIA.posiciones.slice(1)] }, HOY);
    expect(isin.ok ? '' : isin.motivos.join(' ')).toMatch(/ISIN de la posición 1 .*no es válido/);
    expect(comprobarCopia({ ...COPIA, fecha: '2027-01-01' }, HOY).ok).toBe(false);
    expect(comprobarCopia({ ...COPIA, total: '45.678,90' }, HOY).ok).toBe(false);
    expect(comprobarCopia({ ...COPIA, posiciones: [] }, HOY).ok).toBe(false);
  });

  it('el PDF que escribe lo lee el lector de cualquier banco igual que la copia', async () => {
    const sinGrupos: CopiaAsistente = { ...COPIA, posiciones: COPIA.posiciones.map(({ grupo: _, ...p }) => p) };
    for (const c of [COPIA, sinGrupos]) {
      const bytes = await copiaPdf(c);
      expect(Buffer.from(await copiaPdf(c)).equals(Buffer.from(bytes))).toBe(true);
      const inf = leerInformeDeCartera(await leerPdf(bytes));
      expect(inf.errores).toEqual([]);
      expect(inf).toMatchObject({ cuadra: true, fecha: '2026-11-30', total: { valor: '45678.90' } });
      const pos = inf.subcarteras.flatMap((k) => k.posiciones);
      expect(pos.map((p) => [p.producto, p.isin ?? null, p.valor])).toEqual(c.posiciones.map((p) => [p.producto, p.isin ?? null, p.valor]));
      if (c.posiciones[0]!.grupo) expect(pos.map((p) => p.grupo)).toEqual(c.posiciones.map((p) => p.grupo));
    }
    expect(nombreCopia('Extracto Banco Inventado.pdf')).toBe('Copia de tu asistente - Extracto Banco Inventado.pdf');
  });
});

const hay = await hayBase();
const URL_MCP = new URL('http://faro.test/mcp');
type Manejador = (req: Request) => Promise<Response>;
interface Resultado { structuredContent?: Record<string, unknown>; isError?: boolean; content: { type: string; text?: string }[] }

describe.skipIf(!hay)('el MCP con tus datos, sobre la base', () => {
  let b: BaseDePruebas;
  let p: Plataforma;
  let T: string;
  let m: Manejador;
  const originales = originalesEnMemoria();
  const trabajar = async () => {
    const cola = colaDeServicio(b.admin);
    const hacer = trabajosDeHedge({ app: b.app, servicio: b.admin, originales, gestora: 'marta-r' });
    const hechos: string[] = [];
    for (let r = await cola.unaVez(hacer); r; r = await cola.unaVez(hacer)) hechos.push(`${r.tipo}:${r.fin}${r.error ? ` ${r.error}` : ''}`);
    return hechos;
  };
  const conectar = async (token: string) => {
    const c = new Client({ name: 'prueba', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(URL_MCP, { requestInit: { headers: { authorization: `Bearer ${token}` } }, fetch: (u, i) => m(new Request(u, i)) }));
    return c;
  };
  const llamar = async (c: Client, name: string, args: Record<string, unknown> = {}) => (await c.callTool({ name, arguments: args })) as Resultado;
  // Una cifra que vuelve con otro valor en la misma sesión lleva «#2» en su referencia: no se confunde con la de antes.
  const valorTotal = async (c: Client) => {
    const r = await llamar(c, 'resumen_cartera');
    const cifras = (r.structuredContent as { cifras: { ref: string; valor: string; fuente: string }[] }).cifras;
    return cifras;
  };

  beforeAll(async () => {
    b = await prepararBase('faro_pruebas_subir_mcp', { sembrar: true, originales });
    p = plataformaEnPostgres({ app: b.app, originales, visitas: { horas: 2, maximo: 50 } });
    T = (await p.abrirEspacio({ vacio: true })).espacio;
    m = crearManejadorMcp({ accesos: (h) => accesoMcpDe(p, h, { subida: { base: 'https://hedge.test/', secreto: SECRETO, hoy: () => HOY } }), hoy: HOY });
    // Como en /empezar: sube un informe de Banco Mirlo y entra como ese cliente, con la gestora de ejemplo.
    const s = await p.para({ espacio: T, persona: null }).subirEjemplo('Banco Mirlo posicion.pdf', await informeBancoPdf(informeInventado(5, 'mirlo'), 'mirlo'), { nombre: 'Tú', perfil: 'moderado', tipo: 'asesorada' });
    if (!s.ok) throw new Error(s.motivo);
    expect(await trabajar()).toEqual(['ingerir_ejemplo:hecho']);
  }, 300_000);
  afterAll(async () => {
    await b?.cerrar();
  });

  it('el cliente tiene subir_documento y copiar_posiciones, que escriben; la gestora no', async () => {
    const tu = await p.para({ espacio: T, persona: 'tu' }).accesos.crear({ nota: 'Claude' });
    const marta = await p.para({ espacio: T, persona: 'marta-r' }).accesos.crear({ nota: 'Claude' });
    if (!tu.ok || !marta.ok) throw new Error('sin accesos');
    const c = await conectar(tu.acceso.token);
    const herramientas = (await c.listTools()).tools;
    for (const n of ['subir_documento', 'copiar_posiciones']) expect(herramientas.find((h) => h.name === n)?.annotations?.readOnlyHint, n).toBe(false);
    expect(c.getInstructions()).toMatch(/subir_documento/);
    const g = await conectar(marta.acceso.token);
    expect((await g.listTools()).tools.some((h) => h.name === 'subir_documento')).toBe(false);
    await c.close();
    await g.close();
  });

  it('con el enlace: sube una vez, el trabajador lo lee y sus datos pasan a ser los del documento', async () => {
    const tu = await p.para({ espacio: T, persona: 'tu' }).accesos.crear({ nota: 'Claude, enlace' });
    if (!tu.ok) throw new Error(tu.motivo);
    const c = await conectar(tu.acceso.token);
    const antes = await valorTotal(c);
    expect(antes.find((x) => /\.valor(#\d+)?\}$/.test(x.ref))?.valor).toBe(informeInventado(5, 'mirlo').total);

    const r = await llamar(c, 'subir_documento');
    const s = r.structuredContent as { enlace: string; caduca: string; documentos: { fichero: string; via: string; estado: string }[] };
    expect(s.enlace).toMatch(/^https:\/\/hedge\.test\/subir\/[\w-]+\.[\w-]+$/);
    expect(s.documentos).toEqual([expect.objectContaining({ fichero: 'Banco Mirlo posicion.pdf', via: 'web', estado: 'listo' })]);
    const codigo = s.enlace.split('/subir/')[1]!;

    const nuevo = informeInventado(8, 'northgate');
    const bytes = await informeBancoPdf(nuevo, 'northgate');
    expect(await subirConEnlace(p, SECRETO, codigo, 'Northgate statement.pdf', bytes)).toEqual({ ok: true });
    expect(await subirConEnlace(p, SECRETO, codigo, 'otro.pdf', bytes)).toMatchObject({ ok: false, motivo: expect.stringMatching(/ya se usó/) });
    // Un enlace de otro secreto no sube nada.
    expect((await subirConEnlace(p, 'otro-secreto-de-prueba-de-mas-de-32-caracteres', codigo, 'x.pdf', bytes)).ok).toBe(false);
    expect(await trabajar()).toEqual(['ingerir_ejemplo:hecho']);

    const estado = (await llamar(c, 'subir_documento', { ver_estado: true })).structuredContent as { enlace?: string; documentos: { fichero: string; via: string; estado: string }[] };
    expect(estado.enlace).toBeUndefined();
    expect(estado.documentos[0]).toMatchObject({ fichero: 'Northgate statement.pdf', via: 'enlace', estado: 'listo' });
    const despues = await valorTotal(c);
    const total = despues.find((x) => /\.valor(#\d+)?\}$/.test(x.ref));
    expect(total?.valor).toBe(nuevo.total);
    expect(total?.fuente).toMatch(/El informe de tu cartera/);
    // Sigue siendo el mismo cliente, con su gestora: no se ha dado de alta otro.
    const dir = await p.para({ espacio: T, persona: null }).personas.directorio();
    expect(dir.todas().filter(([, u]) => u.rol === 'cliente').map(([a]) => a)).toEqual(['tu']);
    expect(dir.clientesDe('marta-r')).toEqual(['tu']);
    await c.close();
  });

  it('con la copia de su asistente: si no suma su total no se guarda nada; si suma, entra con su origen dicho', async () => {
    const tu = await p.para({ espacio: T, persona: 'tu' }).accesos.crear({ nota: 'Claude, copia' });
    if (!tu.ok) throw new Error(tu.motivo);
    const c = await conectar(tu.acceso.token);
    const mal = await llamar(c, 'copiar_posiciones', { ...COPIA, total: '45678.00' });
    expect(mal.isError).toBe(true);
    expect(mal.content[0]!.text).toMatch(/No se ha guardado nada.*0,90 € de diferencia/);
    expect(await trabajar()).toEqual([]);

    const bien = await llamar(c, 'copiar_posiciones', { ...COPIA });
    expect(bien.isError).toBeFalsy();
    expect((bien.structuredContent as { mensaje: string }).mensaje).toMatch(/Copia de tu asistente - Extracto Banco Inventado\.pdf/);
    expect(await trabajar()).toEqual(['ingerir_ejemplo:hecho']);
    const total = (await valorTotal(c)).find((x) => /\.valor(#\d+)?\}$/.test(x.ref));
    expect(total).toMatchObject({ valor: '45678.90', fuente: expect.stringMatching(/^Lo copió tu asistente de «Extracto Banco Inventado»/) });
    // El reparto por clase sale de los grupos que copió.
    const clases = await valorTotal(c);
    expect(clases.find((x) => x.ref.includes('importe.renta_variable'))?.valor).toBe('35000.40');
    // Y el cliente, al tocar una cifra en la web, lee que la copió su asistente, no que la manda su banco.
    const datos = p.para({ espacio: T, persona: 'tu' }).datos;
    const f = await FuentesCliente.crear(datos, (await datos.cliente('tu'))!);
    const r = await ejecutarHerramienta('resumen_cartera', {}, { datos, cliente: 'tu', controles: {}, hoy: HOY });
    if (!r.ok) throw new Error(r.mensaje);
    expect(f.explicar(r.cifras[0]!)).toEqual(['Lo copió tu asistente de «Extracto Banco Inventado»: Hedge no vio el original, solo comprobó que las posiciones suman el total que dice.']);
    await c.close();
  });

  it('en la plantilla (o el espacio de una entidad) no se suben documentos desde el asistente', async () => {
    const s = subidaMcpDe(p, { espacio: b.plantilla, persona: 'lucia-m' }, { base: 'https://hedge.test', secreto: SECRETO });
    expect(await s.enlace()).toMatchObject({ ok: false, motivo: expect.stringMatching(/los pone la entidad/) });
    expect((await s.copiar(COPIA)).ok).toBe(false);
  });

  it('un permiso nuevo de OAuth del mismo asistente sustituye al anterior; los demás se quedan', async () => {
    const h = p.para({ espacio: T, persona: 'tu' });
    for (const a of await h.accesos.mios()) await h.accesos.retirar(a.id);
    const nota = 'Claude (conectado con OAuth)';
    await h.accesos.vincular('a'.repeat(64), { nota });
    await h.accesos.vincular('b'.repeat(64), { nota });
    await h.accesos.crear({ nota: 'Claude Code' });
    expect(await sustituirPermisos(h.accesos, nota)).toBe(2);
    const r = await h.accesos.vincular('c'.repeat(64), { nota });
    expect(r.ok).toBe(true);
    expect((await h.accesos.mios()).map((a) => a.nota).sort()).toEqual(['Claude (conectado con OAuth)', 'Claude Code']);
  });
});
