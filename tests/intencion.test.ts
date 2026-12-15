import { beforeEach, describe, expect, it } from 'vitest';
import { type Llamar, MODELO_PLANTILLA, nuevaConversacion, plantillaValida, reconocerPregunta, responderCliente } from '../src/agente';
import { DatosLocales } from '../src/herramientas';

let datos: DatosLocales;
beforeEach(async () => {
  datos = await DatosLocales.crear();
});
/** Si la pregunta llega al modelo, el test lo sabe: este «modelo» falla. */
const sinModelo: Llamar = async () => {
  throw new Error('ha llamado al modelo');
};
const op = (cliente: string) => ({ datos, cliente, hoy: '2026-12-12', llamar: sinModelo });
const reconoce = async (cliente: string, pregunta: string) => {
  const ficha = (await datos.cliente(cliente))!;
  return reconocerPregunta(pregunta, (id) => plantillaValida(id, ficha));
};

describe('preguntas escritas que contesta el código, sin modelo', () => {
  it('reconoce las preguntas de datos, con sus variantes', async () => {
    const casos: [string, string][] = [
      ['Cuanto de renta fija tengo?', 'clase:renta_fija'],
      ['¿Cuánto tengo en renta fija?', 'clase:renta_fija'],
      ['¿Qué peso tiene la renta variable en mi cartera?', 'clase:renta_variable'],
      ['¿cuánto efectivo tengo?', 'clase:liquidez'],
      ['¿Tengo oro?', 'clase:oro'],
      ['¿Cómo voy?', 'como_voy'],
      ['¿cuánto vale mi cartera?', 'como_voy'],
      ['¿Qué fondos tengo?', 'cada_producto'],
      ['¿Cómo va cada producto?', 'cada_producto'],
      ['¿Cuánto pagaría a Hacienda este año?', 'hacienda'],
      ['¿Me alejo de mi perfil?', 'perfil'],
      ['¿Cómo volvería a mi perfil?', 'volver'],
      ['¿Qué dice el comité de mis fondos?', 'comite'],
      ['¿Qué viene estas semanas?', 'que_viene'],
    ];
    for (const [pregunta, plantilla] of casos) expect(await reconoce('lucia-m', pregunta), pregunta).toBe(plantilla);
  });

  it('lo que pide pensar, actuar o no está claro va al modelo', async () => {
    for (const pregunta of [
      '¿Cuánto tendría en renta fija si vendo el S&P 500?',
      '¿Debería tener más renta fija?',
      '¿Por qué tengo tanta renta variable?',
      '¿Qué opina el comité de la renta fija europea?',
      '¿Cuánto rinde la renta fija?',
      'Vende el fondo de deuda',
      '¿Cuánto pagaría si vendo todo?',
      'Dile a mi gestor que me llame',
      '¿Cómo va la bolsa?',
      '¿Cuánto tengo en renta fija y cuánto pagaría a Hacienda?',
    ]) expect(await reconoce('lucia-m', pregunta), pregunta).toBeNull();
  });

  it('respeta el servicio y el tipo de cliente: si la plantilla no vale, va al modelo', async () => {
    // Pablo (no asesorada) no tiene comparación con el modelo ni plan para volver a él.
    expect(await reconoce('pablo-r', '¿Me alejo de mi perfil?')).toBeNull();
    expect(await reconoce('pablo-r', '¿Cómo volvería a mi perfil?')).toBeNull();
    // Diego (por su cuenta) no tiene calendario del banco; el petróleo, sí.
    expect(await reconoce('diego-s', '¿Qué viene estas semanas?')).toBeNull();
    expect(await reconoce('diego-s', '¿Cómo me afecta que suba el petróleo?')).toBe('afecta_petroleo');
    // Con tres carteras, «¿cómo voy?» es cuánto vale cada una.
    expect(await reconoce('cliente-b', '¿Cómo voy?')).toBe('cada_cartera');
  });

  it('«¿y en renta variable?» después de una respuesta del modelo sigue con el modelo', () => {
    const vale = () => true;
    expect(reconocerPregunta('¿Y en renta variable?', vale, { carril: 'fijo' })).toBe('clase:renta_variable');
    expect(reconocerPregunta('¿Y en renta variable?', vale, { carril: 'modelo' })).toBeNull();
  });
});

describe('la respuesta, con tabla y sin modelo', () => {
  it('Lucía: 5.157,78 € en renta fija (17,8 %), con la tabla de sus productos', async () => {
    const conv = nuevaConversacion();
    const r = await responderCliente(conv, 'Cuanto de renta fija tengo?', op('lucia-m'));
    expect(r.traza.modelo).toBe(MODELO_PLANTILLA);
    expect(r.auditoria.huerfanos).toEqual([]);
    expect(r.texto).toContain('**5.157,78 €** en renta fija, el 17,8 %');
    expect(r.texto).toMatch(/\| Producto \| Valor \| Peso \|/);
    expect(r.cifrasCitadas.map((c) => c.id)).toContain('resumen.lucia.importe.renta_fija');
    // En la historia queda lo que escribió, con sus palabras.
    expect(conv.mensajes[0]).toEqual({ role: 'user', content: 'Cuanto de renta fija tengo?' });
    expect(conv.carril).toBe('fijo');
  });

  it('Cliente B: el informe agrupa por tipo de producto; no se inventa la renta fija', async () => {
    const r = await responderCliente(nuevaConversacion(), '¿Cuánto tengo en renta fija?', op('cliente-b'));
    expect(r.auditoria.huerfanos).toEqual([]);
    expect(r.texto).toMatch(/agrupa por tipo de producto, no por clase de activo/);
    expect(r.texto).toMatch(/\| Productos de Previsión \| 404\.337,05 € \|/);
    // En la no asesorada, el grupo se llama «Renta Variable»: eso sí lo dice el banco, y la clase sale de ahí (decisión 94).
    const rv = await responderCliente(nuevaConversacion(), '¿Cuánto tengo en renta variable?', op('cliente-b'));
    expect(rv.auditoria.huerfanos).toEqual([]);
    expect(rv.texto).toMatch(/En la Cartera No Asesorada tienes \*\*43\.225,26 €\*\* en renta variable, el 100,0 %/);
    expect(rv.texto).toMatch(/\| Acc Entidad Financiera \| Renta Variable \| 25\.083,50 € \|/);
  }, 30_000);

  it('Diego: cada producto en una tabla, sin opinar', async () => {
    const r = await responderCliente(nuevaConversacion(), '¿Qué fondos tengo?', op('diego-s'));
    expect(r.traza.modelo).toBe(MODELO_PLANTILLA);
    expect(r.auditoria.huerfanos).toEqual([]);
    expect(r.texto).toMatch(/\| Producto \| Valor \| Peso \| Resultado \| Sobre lo invertido \|/);
    expect(r.texto).toContain('1.662,00 €');
  });

  it('lo que no reconoce va al modelo', async () => {
    await expect(responderCliente(nuevaConversacion(), '¿Debería tener más renta fija?', op('lucia-m'))).rejects.toThrow('ha llamado al modelo');
  });
});

describe('un «sí» hace lo que Faro acaba de ofrecer', () => {
  it('después de «¿Cómo voy?», «sí» enseña cada producto; un «gracias» suelto no es un sí', async () => {
    const conv = nuevaConversacion();
    await responderCliente(conv, '¿Cómo voy?', op('lucia-m'));
    expect(conv.oferta).toBe('cada_producto');
    const r = await responderCliente(conv, 'Sí, por favor', op('lucia-m'));
    expect(r.traza.modelo).toBe(MODELO_PLANTILLA);
    expect(r.texto).toMatch(/^Tus productos, con datos a 30\/10\/2026:/);
    // Cada producto no ofrece nada: otro «sí» ya no es una respuesta fija.
    expect(conv.oferta).toBeUndefined();
    await expect(responderCliente(conv, 'vale', op('lucia-m'))).rejects.toThrow('ha llamado al modelo');
    expect(reconocerPregunta('gracias', () => true, { oferta: 'perfil' })).toBeNull();
    expect(reconocerPregunta('vale, gracias', () => true, { oferta: 'perfil' })).toBe('perfil');
  });

  it('perfil → «sí» calcula cómo volver; en una no asesorada no se ofrece', async () => {
    const conv = nuevaConversacion();
    const p = await responderCliente(conv, '¿Me alejo de mi perfil?', op('lucia-m'));
    expect(p.texto).toMatch(/¿Quieres que calcule cómo volver a tu perfil/);
    const v = await responderCliente(conv, 'claro que sí', op('lucia-m'));
    expect(v.texto).toMatch(/Así se acercaría tu cartera al modelo moderado/);
    const pablo = nuevaConversacion();
    await responderCliente(pablo, '¿Cuánto tengo en renta fija?', op('pablo-r'));
    expect(pablo.oferta).toBeUndefined();
  });
});

describe('costes, sin modelo', () => {
  it('«¿Cuánto pago en comisiones?» y parecidas van a la plantilla de costes; Hacienda sigue siendo Hacienda', async () => {
    const vale = () => true;
    for (const q of ['¿Cuánto pago en comisiones?', '¿Cuánto me cuestan mis fondos al año?', 'costes', '¿Qué me cobran?', 'gastos de mis fondos']) expect(reconocerPregunta(q, vale), q).toBe('costes');
    expect(reconocerPregunta('¿Cuánto pago a Hacienda?', vale)).toBe('hacienda');
    expect(reconocerPregunta('¿Qué comisiones tiene el Carmignac?', vale)).toBeNull();
  });
});

describe('preguntas sobre el informe del banco', () => {
  it('se reconocen para el cliente B y, sin informe, van al modelo', async () => {
    const casos: [string, string][] = [
      ['¿Estoy dentro de mi perfil de riesgo?', 'idoneidad'],
      ['¿Cumple mi cartera el test de idoneidad?', 'idoneidad'],
      ['¿Cómo va mi año?', 'mi_anio'],
      ['¿Cómo ha ido mes a mes?', 'mi_anio'],
      ['¿Y los mercados?', 'mercado'],
      ['¿Cuánto tengo en dólares?', 'divisas'],
      ['¿Cuándo vence mi depósito?', 'depositos'],
      ['¿Qué rating tiene mi renta fija?', 'calidad_renta_fija'],
    ];
    for (const [p, id] of casos) expect(await reconoce('cliente-b', p), p).toBe(id);
    // Las divisas ya no necesitan el informe: se miran dentro de cada fondo (decisión 67).
    expect(await reconoce('lucia-m', '¿Cuánto tengo en dólares?')).toBe('divisas');
    expect(await reconoce('lucia-m', '¿Cuándo vence mi depósito?')).toBeNull();
  });
});

describe('preguntas con datos de fuera y en el tiempo (decisión 67)', () => {
  it('cada una a su respuesta fija; con otra intención, al modelo', async () => {
    const casos: [string, string][] = [
      ['¿Cuánto gano de verdad?', 'real'],
      ['¿Cuál es mi rentabilidad real?', 'real'],
      ['¿Me come la inflación?', 'real'],
      ['¿Qué dinero me llega?', 'rentas'],
      ['¿Mis fondos reparten dividendos?', 'rentas'],
      ['¿Cuánto me cuestan mis fondos en 10 años?', 'costes_tiempo'],
      ['¿Cuánto me costarán mis fondos en 10 años?', 'costes_tiempo'],
      ['¿Cuánto se llevan las comisiones a largo plazo?', 'costes_tiempo'],
      ['¿Cómo le ha ido frente a su índice?', 'frente_indice'],
      ['¿Se pisan los fondos que he subido?', 'solapamiento'],
      ['¿Qué empresas tienen en común?', 'solapamiento'],
    ];
    for (const [p, id] of casos) expect(await reconoce('lucia-m', p), p).toBe(id);
    expect(await reconoce('lucia-m', '¿Cuánto me cuestan mis fondos al año?')).toBe('costes');
    expect(await reconoce('lucia-m', '¿Subirá la inflación el año que viene?')).toBeNull();
  });
});

describe('preguntas sobre los escenarios del banco', () => {
  it('se reconocen en banca privada; con otra intención o por su cuenta, al modelo', async () => {
    for (const p of ['¿Qué podría pasar con mi cartera en 2027?', '¿Y si hay una crisis?', '¿Cuánto podría perder?', '¿Qué espera el banco para el año que viene?']) {
      expect(await reconoce('lucia-m', p), p).toBe('escenarios');
    }
    expect(await reconoce('cliente-b', '¿Qué escenarios ve el banco?')).toBe('escenarios');
    expect(await reconoce('lucia-m', '¿Cuánto podría perder si vendo el oro?')).toBeNull();
    expect(await reconoce('diego-s', '¿Y si hay una crisis?')).toBeNull();
  });
});

describe('preguntas sobre la Renta y el cierre del año', () => {
  it('se reconocen; con una palabra de más, al modelo', async () => {
    for (const p of ['¿Qué pongo en la Renta?', '¿Qué tengo que declarar?', 'Mi declaración de la renta']) expect(await reconoce('lucia-m', p), p).toBe('renta');
    for (const p of ['¿Qué puedo hacer antes de fin de año con mis impuestos?', '¿Cómo puedo pagar menos impuestos?', 'Plan de pensiones']) expect(await reconoce('pablo-r', p), p).toBe('cierre_fiscal');
    expect(await reconoce('lucia-m', '¿Cuánto tengo en renta fija?')).toBe('clase:renta_fija');
    expect(await reconoce('lucia-m', '¿Me conviene un plan de pensiones?')).toBeNull();
    expect(await reconoce('cliente-b', '¿Qué pongo en la Renta?')).toBeNull();
  });
});

