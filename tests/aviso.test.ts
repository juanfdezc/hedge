import { beforeEach, describe, expect, it } from 'vitest';
import { DatosLocales, ejecutarHerramienta, ejecutarHerramientaGestor, enviarAviso, MAX_AVISO } from '../src/herramientas';

/** El aviso de la gestora a sus clientes (decisión 79): lo escribe y lo envía ella; Hedge solo lo lleva. */

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
const SUYOS = ['lucia-m', 'pablo-r', 'cliente-b', 'carmen-v'];
const aviso = (para: string[], texto: string) => enviarAviso(datos, { gestor: 'marta-r', clientes: SUYOS, para, texto });
const CAIDA = 'Hoy la bolsa ha caído por los datos de empleo de Estados Unidos. No cambia nada en tu cartera; si quieres, lo vemos.';

describe('un aviso de la gestora a sus clientes', () => {
  it('llega a cada cliente con sus palabras, tal cual, y queda quién lo envió', async () => {
    const r = await aviso(SUYOS, CAIDA);
    expect(r.enviados.map((e) => e.cliente)).toEqual(SUYOS);
    for (const c of SUYOS) {
      const pendientes = await datos.avisosCliente(c);
      expect(pendientes).toHaveLength(1);
      expect(pendientes[0]).toMatchObject({ de: 'gestor', quien: 'marta-r', texto: CAIDA });
      const [h] = await datos.hilos({ cliente: c });
      expect(h).toMatchObject({ tipo: 'aviso', estado: 'respondido', cartera: null });
      expect(h!.historial).toEqual([expect.objectContaining({ estado: 'respondido', quien: 'marta-r' })]);
    }
    // Quien invierte por su cuenta no tiene gestora: no le llega nada.
    expect(await datos.avisosCliente('diego-s')).toEqual([]);
    // Enseñado en su chat, no vuelve a salir.
    await datos.marcarEntregados('lucia-m', (await datos.avisosCliente('lucia-m')).map((m) => m.id));
    expect(await datos.avisosCliente('lucia-m')).toEqual([]);
  });

  it('no es algo que el cliente haya pedido: no cuenta como mensaje sin contestar en la semana', async () => {
    await aviso(['lucia-m', 'cliente-b'], CAIDA);
    const r = await ejecutarHerramientaGestor('mi_semana', {}, { datos, gestor: 'marta-r', clientes: SUYOS, hoy: '2026-12-14' });
    expect((r as any).datos.clientes.map((c: any) => c.cliente)).toEqual(['pablo-r']);
    // El cliente lo ve entre los mensajes de su gestora.
    const m = await ejecutarHerramienta('mensajes_gestor', {}, { datos, cliente: 'lucia-m', hoy: '2026-12-14' });
    expect((m as any).datos.hilos).toEqual([expect.objectContaining({ tipo: 'aviso', mensajes: [expect.objectContaining({ de: 'gestor', texto: CAIDA })] })]);
  });

  it('solo a sus clientes, con texto y sin contraseñas ni números de cuenta', async () => {
    await expect(aviso(['diego-s'], CAIDA)).rejects.toThrow(/Solo puedes escribir a tus clientes/);
    await expect(aviso([], CAIDA)).rejects.toThrow(/Elige al menos un cliente/);
    await expect(aviso(SUYOS, 'Hola')).rejects.toThrow(/Escribe el aviso/);
    await expect(aviso(SUYOS, 'a'.repeat(MAX_AVISO + 1))).rejects.toThrow(/demasiado largo/);
    await expect(aviso(SUYOS, 'Para verlo, entra con la contraseña que te di por teléfono.')).rejects.toThrow(/contraseña o un número de cuenta/);
    expect(await datos.hilos()).toEqual([]);
  });

  it('un aviso que recomienda algo no llega a quien no tiene una cartera asesorada', async () => {
    const recomienda = 'Con la caída de hoy, te recomiendo vender el fondo de renta variable y esperar.';
    // Pablo solo tiene una cartera no asesorada: no se envía a nadie y se dice por qué.
    await expect(aviso(['lucia-m', 'pablo-r'], recomienda)).rejects.toThrow(/recomienda algo \(«te recomiendo»\) y pablo-r no tiene una cartera asesorada/);
    expect(await datos.hilos()).toEqual([]);
    // A quienes sí la tienen (Carmen la tiene en la entidad; lo de fuera no cuenta), llega.
    expect((await aviso(['lucia-m', 'carmen-v', 'cliente-b'], recomienda)).enviados).toHaveLength(3);
    // Y sin recomendar, a todos.
    expect((await aviso(['pablo-r'], CAIDA)).enviados).toHaveLength(1);
  });
});
