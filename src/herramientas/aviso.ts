import { recomendacionesPersonales } from '../agente/auditor';
import { type Datos, ErrorHerramienta, soloDeLaEntidad } from './tipos';

/**
 * Un aviso de la gestora a sus clientes (decisión 79): «Hoy ha caído la bolsa por esto; no cambia nada en tu cartera». Lo
 * escribe ella y lo envía ella; Hedge solo lo lleva al chat de cada cliente, con su nombre, como lleva sus respuestas. No
 * pasa por el modelo: son sus palabras, tal cual. Queda un hilo por cliente, con quién lo envió y cuándo (MiFID II).
 *
 * El código comprueba lo que una gestora con prisa puede pasar por alto al escribir a muchos a la vez: que todos sean
 * clientes suyos, que no lleve una contraseña ni un número de cuenta y, sobre todo, que un texto que recomienda algo no
 * llegue a quien no tiene una cartera asesorada (sería una recomendación personalizada sin su evaluación de idoneidad).
 */
export const MIN_AVISO = 10;
export const MAX_AVISO = 1200;
const SECRETO = /\b(contrase[nñ]a|password|pin|cvv)\b|\bES\d{2}[\s\d]{20,}/i;

export interface AvisoEnviado {
  enviados: { cliente: string; hilo: string }[];
}

export async function enviarAviso(datos: Datos, a: { gestor: string; clientes: string[]; para: string[]; texto: string }): Promise<AvisoEnviado> {
  if (!datos.avisar) throw new ErrorHerramienta('no_permitida', 'Aquí no se pueden enviar avisos a los clientes.');
  const texto = a.texto.trim();
  if (texto.length < MIN_AVISO) throw new ErrorHerramienta('entrada_invalida', 'Escribe el aviso: una o dos frases bastan.');
  if (texto.length > MAX_AVISO) throw new ErrorHerramienta('entrada_invalida', `El aviso es demasiado largo: como mucho, ${MAX_AVISO} caracteres.`);
  if (SECRETO.test(texto)) throw new ErrorHerramienta('entrada_invalida', 'El aviso parece llevar una contraseña o un número de cuenta: no se envía por aquí.');
  const para = [...new Set(a.para)];
  if (!para.length) throw new ErrorHerramienta('entrada_invalida', 'Elige al menos un cliente.');
  const ajenos = para.filter((c) => !a.clientes.includes(c));
  if (ajenos.length) throw new ErrorHerramienta('no_permitida', 'Solo puedes escribir a tus clientes.');
  // Lo que recomienda algo solo puede llegar a quien tiene una cartera asesorada en la entidad (el tipo de servicio manda).
  const recomienda = recomendacionesPersonales(texto);
  if (recomienda.length) {
    const sinAsesorar: string[] = [];
    for (const c of para) {
      const ficha = await datos.cliente(c);
      if (!ficha || !soloDeLaEntidad(ficha).carteras.some((k) => k.servicio === 'asesorada')) sinAsesorar.push(c);
    }
    if (sinAsesorar.length) {
      throw new ErrorHerramienta(
        'no_permitida',
        `El aviso recomienda algo («${recomienda[0]}») y ${sinAsesorar.join(', ')} no ${sinAsesorar.length === 1 ? 'tiene' : 'tienen'} una cartera asesorada: sería una recomendación personalizada. Quita la recomendación o no se lo envíes a ${sinAsesorar.length === 1 ? 'ese cliente' : 'esos clientes'}.`,
      );
    }
  }
  const enviados: AvisoEnviado['enviados'] = [];
  for (const cliente of para) enviados.push({ cliente, hilo: (await datos.avisar({ gestor: a.gestor, cliente, texto })).id });
  return { enviados };
}
