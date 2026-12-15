/**
 * pnpm importar <ficheros...> [opciones]
 *
 * Lee Excel de movimientos y PDF, los valida, pasa los movimientos por el motor y los carga en Supabase
 * (bronze → silver → gold). Con --prueba solo lee y valida: no escribe nada ni necesita claves.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import catalogoLocal from '../datos/productos.json' with { type: 'json' };
import {
  type Catalogo, type CategoriaPdf, FormatosLocales, type Incidencia, clasePdf, leerConAyuda, leerInformeDeCartera, leerPdf, proponerConClaude, prepararExtracto, prepararPdf, type Servicio,
} from '../src/ingesta';
import { clienteSupabase, importarExtracto, importarPdf, leerCatalogo, subirOriginal } from '../src/ingesta/supabase';

const AYUDA = `Uso: pnpm importar <ficheros...> [opciones]

  --prueba                 lee y valida sin escribir nada (no necesita claves)
  --payload <carpeta>      guarda también la carga en JSON para revisarla
  --origen <texto>         quién trae el fichero (por defecto "importador")
  --sin-modelo             no consulta a ningún modelo si el formato es desconocido

Formatos: el diccionario entiende extractos en español e inglés (Excel o CSV). Si no entiende uno, y hay
credenciales de Claude, un modelo propone cómo leerlo; el código lo comprueba y lo guarda en datos/formatos/
para leerlo sin modelo la próxima vez. Cada formato nuevo cuesta una o dos llamadas.

Excel de movimientos (si la hoja Cuenta no lo dice):
  --nombre <titular>  --alias <alias>  --entidad <banco>  --gestor <nombre>
  --perfil conservador|moderado|equilibrado|dinamico|agresivo
  --servicio asesorada|no_asesorada|discrecional   (si falta, se supone asesorada)
  --cartera <nombre>       por defecto "Cartera de <nombre>"

PDF:
  --categoria informe_cliente|estrategia   (si falta, se deduce del nombre)
`;

const { values: o, positionals: ficheros } = parseArgs({
  allowPositionals: true,
  options: {
    prueba: { type: 'boolean' }, 'sin-modelo': { type: 'boolean' }, payload: { type: 'string' }, origen: { type: 'string' }, ayuda: { type: 'boolean', short: 'h' },
    nombre: { type: 'string' }, alias: { type: 'string' }, entidad: { type: 'string' }, gestor: { type: 'string' },
    perfil: { type: 'string' }, servicio: { type: 'string' }, cartera: { type: 'string' }, categoria: { type: 'string' },
  },
});
if (o.ayuda || ficheros.length === 0) {
  console.log(AYUDA);
  process.exit(ficheros.length === 0 && !o.ayuda ? 1 : 0);
}
if (o.servicio && !['asesorada', 'no_asesorada', 'discrecional'].includes(o.servicio)) {
  console.error(`--servicio no válido: ${o.servicio}`);
  process.exit(1);
}
if (o.categoria && !['informe_cliente', 'estrategia'].includes(o.categoria)) {
  console.error(`--categoria no válida: ${o.categoria}`);
  process.exit(1);
}
if (!o.prueba && existsSync('.env')) process.loadEnvFile('.env');

// 'always': en es-ES los números de cuatro cifras no llevan punto de miles por defecto.
const miles = (n: number, decimales = 0) =>
  new Intl.NumberFormat('es-ES', { minimumFractionDigits: decimales, maximumFractionDigits: decimales, useGrouping: 'always' as unknown as boolean }).format(n);
const euros = (s: string) => `${miles(Number(s), 2)} €`;
const fecha = (iso: string) => iso.split('-').reverse().join('/');
const donde = (i: Incidencia) => (i.fila ? `fila ${i.fila}: ` : '');
const listar = (marca: string, lista: Incidencia[]) => lista.forEach((i) => console.log(`  ${marca} ${donde(i)}${i.mensaje}`));
const guardar = (nombre: string, datos: unknown) => {
  if (!o.payload) return;
  mkdirSync(o.payload, { recursive: true });
  const ruta = join(o.payload, `${basename(nombre, extname(nombre))}.json`);
  writeFileSync(ruta, JSON.stringify(datos, null, 1));
  console.log(`  · carga guardada en ${ruta}`);
};

const sb = o.prueba ? null : clienteSupabase();
const catalogo: Catalogo = sb ? await leerCatalogo(sb) : (catalogoLocal.productos as Catalogo);
let conErrores = 0;

for (const ruta of ficheros) {
  const nombre = basename(ruta);
  const ext = extname(ruta).toLowerCase();
  const contenido = new Uint8Array(readFileSync(ruta));
  console.log(`\n▸ ${nombre} (${Math.round(contenido.byteLength / 1024)} KB)`);
  try {
    if (ext === '.xlsx' || ext === '.csv' || ext === '.txt') {
      const lectura = await leerConAyuda(contenido, {
        catalogo, formatos: new FormatosLocales(new URL('../datos/formatos/', import.meta.url).pathname),
        ...(o['sin-modelo'] ? {} : { proponer: proponerConClaude() }),
      });
      const ex = lectura.extracto;
      if (lectura.via !== 'diccionario') console.log(`  · Leído con ${lectura.via === 'modelo' ? 'un mapeo propuesto por un modelo y comprobado' : 'un formato ya guardado'}.`);
      if (ex.formato) {
        const f = ex.formato;
        console.log(`  · ${f.tabla.toUpperCase()}${f.tabla === 'xlsx' ? `, hoja «${f.hoja}»` : ''}, cabecera en la fila ${f.filaCabecera}; fechas ${f.fechas === 'dmy' ? 'día/mes' : 'mes/día'}, decimales con «${f.decimales}»${f.conSigno ? ', importes con signo' : ''}.`);
        for (const n of f.notas) console.log(`  · ${n}`);
        console.log(`  · Columnas: ${Object.entries(f.columnas).map(([k, v]) => `${k} ← «${v}»`).join(', ')}`);
        if (f.sinReconocer.length) console.log(`  · Sin usar: ${f.sinReconocer.join(', ')}`);
      }
      const prep = prepararExtracto(contenido, ex, catalogo, {
        nombreFichero: nombre, origen: o.origen, nombre: o.nombre, alias: o.alias, entidad: o.entidad, gestor: o.gestor,
        perfil: o.perfil, cartera: o.cartera, servicio: o.servicio as Servicio | undefined,
      });
      listar('✗', prep.errores);
      listar('!', prep.avisos);
      if (!prep.payload || !prep.resumen) {
        conErrores++;
        console.log(`  ✗ No se importa: ${prep.errores.length} errores.`);
        continue;
      }
      const r = prep.resumen;
      console.log(`  ✓ ${r.movimientos} movimientos del ${fecha(r.desde)} al ${fecha(r.hasta)} · ${r.cliente} · perfil ${r.perfil}`);
      console.log(`  ✓ ${r.cartera} · servicio ${r.servicio} · ${r.posiciones} posiciones${r.productosNuevos.length ? ` · ${r.productosNuevos.length} productos nuevos` : ''}`);
      console.log(`  ✓ Aportado neto ${euros(r.aportadoNeto)} · efectivo ${euros(r.efectivo)} · invertido ${euros(r.invertido)} · total ${euros(r.total)} · ganancia ${euros(r.ganancia)}`);
      if (sb) prep.payload.fichero.ruta_storage = await subirOriginal(sb, prep.payload.fichero.sha256, nombre, contenido, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      guardar(nombre, prep.payload);
      if (sb) console.log(`  → Supabase: ${JSON.stringify(await importarExtracto(sb, prep.payload))}`);
    } else if (ext === '.pdf') {
      const doc = await leerPdf(contenido);
      listar('✗', doc.errores);
      listar('!', doc.avisos);
      if (doc.errores.length) {
        conErrores++;
        continue;
      }
      // Si no se dice, por lo que pone dentro (no por el nombre): un informe de otro banco se llama de cualquier forma.
      const clase = o.categoria ? null : clasePdf(doc);
      const categoria = (o.categoria ?? clase!.clase) as CategoriaPdf;
      if (clase) console.log(`  · Lo trato como ${categoria === 'estrategia' ? 'informe del banco' : 'informe de una cartera'}: ${clase.motivo}. Si no lo es, usa --categoria.`);
      const payload = prepararPdf(contenido, doc.paginas, { nombreFichero: nombre, categoria, origen: o.origen });
      const caracteres = doc.paginas.reduce((s, p) => s + p.texto.length, 0);
      console.log(`  ✓ ${doc.paginas.length} páginas, ${miles(caracteres)} caracteres · ${categoria.replace('_', ' ')}`);
      if (categoria === 'informe_cliente') {
        // Las posiciones del informe se comprueban contra sus totales antes de usar ninguna cifra.
        const inf = leerInformeDeCartera(doc);
        for (const sc of inf.subcarteras) {
          console.log(`  · ${sc.nombre} (${sc.servicio?.replace('_', ' ') ?? 'servicio sin indicar'}): ${euros(sc.valor)}, ${sc.posiciones.length} posiciones, p. ${sc.paginas.join(', ')} ${sc.cuadra ? '✓ cuadra' : '✗ no cuadra'}`);
        }
        if (inf.total) console.log(`  · Total del informe a ${inf.fecha ?? '¿fecha?'}: ${euros(inf.total.valor)} (p. ${inf.total.pagina}) ${inf.cuadra ? '✓ las subcarteras suman el total' : ''}`);
        listar('✗', inf.errores.map((e) => ({ mensaje: `${e.pagina ? `p. ${e.pagina}: ` : ''}${e.mensaje}` })));
        listar('!', inf.avisos.map((e) => ({ mensaje: `${e.pagina ? `p. ${e.pagina}: ` : ''}${e.mensaje}` })));
        if (!inf.cuadra) console.log('  ! Se guardan las páginas, pero Faro no usará cifras de este informe hasta que cuadren.');
      }
      if (sb) payload.fichero.ruta_storage = await subirOriginal(sb, payload.fichero.sha256, nombre, contenido, 'application/pdf');
      guardar(nombre, payload);
      if (sb) console.log(`  → Supabase: ${JSON.stringify(await importarPdf(sb, payload))}`);
    } else {
      conErrores++;
      console.log('  ✗ Formato no soportado: usa .xlsx, .csv o .pdf');
    }
  } catch (e) {
    conErrores++;
    console.log(`  ✗ ${(e as Error).message}`);
  }
}
console.log(conErrores ? `\n${conErrores} de ${ficheros.length} ficheros con errores.` : `\nListo: ${ficheros.length} ficheros${o.prueba ? ' validados (prueba, no se ha escrito nada)' : ' importados'}.`);
process.exit(conErrores ? 1 : 0);
