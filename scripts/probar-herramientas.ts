import { DatosLocales, ejecutarHerramienta } from '../src/herramientas';

/** Llama a una herramienta como lo haría el agente. Uso: pnpm herramienta <cliente> <herramienta> '<json>' */
const [cliente = 'lucia-m', nombre = 'resumen_cartera', json = '{}'] = process.argv.slice(2);
const datos = await DatosLocales.crear();
const r = await ejecutarHerramienta(nombre, JSON.parse(json), { datos, cliente });
console.log(JSON.stringify(r.ok ? { ...r, cifras: r.cifras.map((c) => `${c.id} = ${c.valor} ${c.unidad}`) } : r, null, 2));
