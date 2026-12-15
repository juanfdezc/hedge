/**
 * El servicio de ingesta (decisión D3): lee lo que sube un visitante y devuelve lo leído. No tiene la base, ni Storage,
 * ni claves: el trabajador le manda la petición entera. Cada lectura, además, en su propio proceso (`leerAislado`).
 *
 *   pnpm ingesta                 en el puerto PORT (por defecto 8090): GET /vivo y POST /leer
 */
import { servirEnNode } from '../src/mcp/nodo';
import { manejadorLectura } from '../src/ingesta/servicio-lectura';

const puerto = Number(process.env.PORT ?? 8090);
const manejador = manejadorLectura();
// servirEnNode sirve una ruta: este servicio tiene dos, así que se le pasa cada una por su nombre.
const servidor = servirEnNode(manejador, { rutas: ['/vivo', '/leer'], alFallar: (e) => console.error('Ingesta:', e instanceof Error ? e.message : e) });
servidor.listen(puerto, () => console.log(`Ingesta en el puerto ${puerto}: lee cada fichero en otro proceso, sin base ni claves.`));
const parar = () => servidor.close(() => process.exit(0));
process.on('SIGTERM', parar);
process.on('SIGINT', parar);
