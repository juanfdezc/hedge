import { type DocumentoFondo, leerDocumentoFondo, leerPdf, leerPropuesta, MAX_BYTES_FONDO, nombresParaReconocer, type ProponerEmpresas, proponerEmpresasConClaude, reconocerConAyuda } from 'faro/ingesta';
import { type Datos, openFigi, ReconocedorEmpresas } from 'faro/herramientas';
import { COSTE_ESTIMADO, mensajeTope } from 'faro/plataforma';
import { datos, topes } from '@/lib/servidor';
import { leerSesion } from '@/lib/sesion';

export const dynamic = 'force-dynamic';


/**
 * Alguien sube la ficha de un fondo (KID, KIID o ficha comercial en PDF) desde el chat (decisión 65). El código la lee, con la
 * página de cada dato, y la guarda para quien la subió (el cliente o la gestora de la sesión, nunca otro). Devuelve la respuesta
 * fija que la analiza (`fondo:<id>`), sin modelo. Si no es la ficha de un fondo, lo dice.
 * Si lo que sube el cliente es la propuesta de inversión de su banco, se lee como tal y la respuesta es `firmar:<id>` (decisión 72).
 */
export async function POST(req: Request) {
  const s = await leerSesion();
  if (!s) return Response.json({ error: 'Entra primero.' }, { status: 401 });
  // Cumplimiento solo revisa el registro: ni pregunta, ni sube, ni descarga lo de un cliente (decisión 75).
  if (s.rol === 'cumplimiento') return Response.json({ error: 'Cumplimiento solo revisa el registro.' }, { status: 403 });
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES_FONDO + 65_536) {
    return Response.json({ error: 'Ocupa demasiado: como mucho 15 MB.' }, { status: 413 });
  }
  const form = await req.formData().catch(() => null);
  const f = form?.get('fichero');
  if (!(f instanceof File)) return Response.json({ error: 'No ha llegado ningún fichero.' }, { status: 400 });
  if (f.size > MAX_BYTES_FONDO) return Response.json({ error: 'Ocupa demasiado: como mucho 15 MB.' }, { status: 413 });
  // Leer un PDF cuesta CPU: las subidas tienen su tope por visita y por día (faro/plataforma).
  const sitio = await (await topes()).pedir('subida', s.id);
  if (!sitio.ok) return Response.json({ error: mensajeTope(sitio) }, { status: 429 });
  const bytes = new Uint8Array(await f.arrayBuffer());
  const nombre = f.name.replace(/[^\p{L}\p{N} ._()-]+/gu, '').slice(0, 120) || 'ficha.pdf';
  const d = await datos();
  // Se lee el PDF una sola vez (sin coordenadas, hasta 60 páginas) y se reutiliza para propuesta y ficha de fondo.
  const esPdf = bytes.length >= 5 && String.fromCharCode(...bytes.slice(0, 5)) === '%PDF-';
  const pdf = esPdf ? await leerPdf(bytes, { maxPaginas: 60, conTrozos: false }) : undefined;
  // ¿Es la propuesta que le da su banco a firmar? (Decisión 72.) Solo para el cliente: se guarda y se contesta «Antes de firmar».
  const prop = s.rol === 'cliente' ? await leerPropuesta(nombre, bytes, pdf) : null;
  if (prop?.ok && prop.propuesta && d.propuestasSubidas) {
    const sub = await d.propuestasSubidas.guardar(s.usuario, nombre, prop.propuesta, bytes);
    return Response.json({ id: sub.id, fichero: nombre, nombre: null, tipo: 'propuesta', plantilla: `firmar:${sub.id}` });
  }
  const r = await leerDocumentoFondo(nombre, bytes, pdf);
  if (!r.ok || !r.doc) {
    // Parecía una propuesta, pero sin operaciones que se entiendan: se dice eso, que es más útil que «no es un fondo».
    const dePropuesta = prop?.errores.find((e) => /^Parece una propuesta/.test(e));
    return Response.json({ error: dePropuesta ?? r.errores.join(' ') }, { status: 422 });
  }
  if (!d.fondosSubidos) return Response.json({ error: 'Esta instalación de Hedge no guarda documentos subidos.' }, { status: 501 });
  const sub = await d.fondosSubidos.guardar(s.usuario, nombre, r.doc, bytes);
  await reconocerEmpresas(d, r.doc, s.rol === 'cliente' ? s.usuario : null, s.id);
  return Response.json({ id: sub.id, fichero: nombre, nombre: r.doc.nombre?.valor ?? null, plantilla: `fondo:${sub.id}` });
}

/**
 * Las empresas de la ficha que el código no reconoce (decisión 68): primero OpenFIGI por el nombre (FARO_OPENFIGI=no lo
 * apaga) y, si la entidad lo enciende (FARO_EMPRESAS_MODELO=si), un modelo pequeño que propone y el código comprueba. Se guarda para que las herramientas lo lean
 * sin red ni modelo. Si algo falla, la ficha ya está guardada: se queda sin reconocer.
 */
async function reconocerEmpresas(d: Datos, doc: DocumentoFondo, cliente: string | null, quien: string): Promise<void> {
  if (!d.empresasAprendidas || !d.empresas) return;
  const tabla = (await d.empresas())?.empresas ?? [];
  const aprendidas = d.empresasAprendidas();
  // El modelo, solo si la entidad lo enciende: lo normal es que el ISIN, la tabla y OpenFIGI basten. Si hace falta, pide
  // sitio en su tope en ese momento (cuenta como un fichero que un modelo ayuda a leer); sin sitio, no propone nada.
  const encendido = process.env.FARO_EMPRESAS_MODELO === 'si' && process.env.FARO_CLAUDE !== 'simulado' && tabla.length > 0;
  const proponer: ProponerEmpresas = async (nombres, conocidas) => {
    if (!(await (await topes()).pedir('mapeo', quien)).ok) return { propuestas: [], modelo: 'sin-sitio' };
    await (await topes()).gastar(COSTE_ESTIMADO.mapeo ?? 0);
    return proponerEmpresasConClaude()(nombres, conocidas);
  };
  try {
    await reconocerConAyuda(await nombresParaReconocer(doc, d, cliente), {
      reconocedor: await ReconocedorEmpresas.con({ descripcion: '', generado: '', empresas: tabla }, aprendidas),
      aprendidas, tabla,
      fuente: process.env.FARO_OPENFIGI === 'no' ? null : openFigi({ clave: process.env.FARO_OPENFIGI_CLAVE }),
      proponer: encendido ? proponer : null,
    });
  } catch (e) {
    console.error('No se han podido reconocer las empresas de la ficha:', e);
  }
}
