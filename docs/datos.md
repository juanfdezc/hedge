# Cómo entran los datos en Faro

Todo dato recorre el mismo camino. Da igual de dónde venga: un Excel del reto, un PDF del banco o, más adelante, el fichero diario de un custodio.

```
fichero ──► bronze (tal cual + hash) ──► silver (tipado y validado) ──► motor ──► gold (cifras con fuente) ──► herramientas ──► agente / MCP
```

## Lo que nos han pasado y dónde acaba

| Fichero | Qué es | bronze | silver / ref / sec |
|---|---|---|---|
| `Movimientos de la cartera.xlsx` | 77 movimientos de Lucía y la hoja Cuenta | `ficheros` + `filas_excel` (88 filas, con los valores que guarda Excel) | `silver.movimientos` (77), `sec.clientes`, `sec.carteras` (asesorada, como supuesto) |
| `Informe de la cartera.pdf` | Informe del cliente B (2.060.258,93 €) | `ficheros` (páginas: pendiente) | `sec.carteras`: 3 subcarteras con su servicio; `silver.valoraciones` a 27/10/2026, p. 7 |
| `04_Orvenza_Comite_Inversiones_18nov2026.pdf` | Comité del 18/11/2026 | `ficheros` | `ref.comites`, `ref.cartera_modelo` (5 perfiles × 5 clases, p. 5) |
| Otros 5 PDF de estrategia | Perspectivas, Coordenadas, Renta fija, Pulso, Calendario | `ficheros` (páginas: pendiente) | pasajes para citar (pendiente) |
| Normativa | Escala del ahorro 2025+ | — | `ref.tramos_ahorro` |

## Las capas

- **bronze** guarda el fichero tal como llega: nombre, sha256, tamaño y origen, más sus filas (Excel) o sus páginas (PDF). No se modifica nunca. Si llega el mismo fichero dos veces, el hash lo detecta.
- **silver** es lo mismo, pero tipado y validado. Cada fila conserva `fichero_id` y `fila`, que es la fuente de cada cifra. Los movimientos se derivan de bronze con SQL, sin pasar por ningún script intermedio.
- **ref** guarda los datos de referencia del banco y de la ley: productos (si cotizan, de qué clase son), comités, cartera modelo y tramos.
- **sec** guarda clientes y carteras. Aquí vive el **tipo de servicio** de cada (sub)cartera, que decide qué herramientas tiene el agente.
- **gold** guarda la salida del motor (valoración, lotes, resumen fiscal) con su versión. La escribe solo el código.
- **agent** guarda las trazas de cada respuesta y las propuestas con su historial (quién, cuándo y con qué cifras).

## El importador

```bash
pnpm importar --prueba "Movimientos.xlsx" informe.pdf   # lee y valida; no escribe nada ni necesita claves
pnpm importar "Movimientos.xlsx" informe.pdf            # además sube el original a Storage y carga Supabase
pnpm importar --ayuda                                    # opciones (--nombre, --perfil, --servicio, --categoria...)
```

Para cargar de verdad hacen falta `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en `.env` (ver `.env.example`).

### Cómo trabaja

1. **Lee** (`src/ingesta/excel.ts`, `src/ingesta/pdf.ts`).
   - Busca la hoja de movimientos por sus cabeceras. Acepta sinónimos, como "Títulos" o "Valor liquidativo", y fechas y números en formato español.
   - Guarda cada fila tal cual para bronze.
   - Los PDF se parten en páginas.
2. **Valida** fila a fila. Los **errores** bloquean la carga y los **avisos** no. Siempre se indica la fila exacta.
3. **Prepara** (`src/ingesta/preparar.ts`).
   - Resuelve el cliente: titular, perfil y servicio salen de la hoja Cuenta o de la línea de comandos.
   - Resuelve los productos con el catálogo de `ref.productos`.
   - Pasa los movimientos por el motor y genera las instantáneas de gold: valoración, lotes y fiscalidad.
4. **Carga** con una sola llamada a `public.faro_importar_extracto` o `public.faro_importar_pdf`. Son funciones transaccionales que solo ejecuta `service_role`.
   - Un fichero con la misma huella no se duplica.
   - Un extracto nuevo de la misma cartera sustituye sus movimientos, y bronze conserva los dos ficheros.

### Qué comprueba

| Comprobación | Si falla |
|---|---|
| Columnas obligatorias: fecha, tipo, producto, importe | error |
| Fecha real, tipo de movimiento conocido y euros | error |
| ISIN con formato y dígito de control válidos (ISO 6166) | error |
| Importe = REDONDEAR(participaciones × precio; 2) | error, o aviso si es un céntimo de redondeo |
| Fórmula sin valor guardado (Excel generado por código) | Faro calcula el importe y avisa |
| No se vende ni se traspasa más de lo que hay | error |
| Cada traspaso de salida tiene su entrada por el mismo importe | error |
| Solo se traspasan fondos, no ETF ni ETC (LIRPF 94.1.a) | error |
| Saldo de efectivo del fichero = saldo calculado | error, o aviso si es un céntimo |
| Retención = 19 % de la ganancia FIFO en ventas de fondos | aviso |
| ISIN fuera del catálogo | se clasifica por el nombre y queda `clasificacion_supuesta` hasta que alguien lo confirme, porque decide el plazo de la regla de recompra |
| El fichero no dice el tipo de servicio | se supone asesorada y queda `servicio_supuesto` |
| PDF sin texto (escaneado) | error: necesitaría OCR |

### Ejemplo nuevo

`pnpm ejemplo` genera `datos/ejemplos/Movimientos Pablo R.xlsx`, con un cliente ficticio distinto de Lucía. Está cargado en Supabase. Trae:
- tres productos fuera del catálogo;
- un ETF, una venta de fondo con retención, un traspaso y una retirada;
- el saldo de efectivo con fórmulas;
- el servicio no asesorada en la hoja Cuenta.

Resultado: efectivo 2.575,25 € y total 14.996,42 €, que cuadran con su Excel.

## Ficheros nuevos ("probamos con ejemplos nuevos")

1. **Mismo formato**, o un Excel parecido con otras cabeceras: `pnpm importar` y listo.
2. **Otro formato**, como un CSV u otro banco: se escribe un adaptador que produzca los mismos `Movimiento` que `leerExcel`. La validación, el motor y la carga no cambian.
3. **PDF de cliente:** el texto se guarda por página. Las cifras que se extraen van a silver con su página y se cuadran con los totales del propio informe.
4. **PDF de estrategia:** se trocea por página para citarlo. Lo estructurado, como la cartera modelo o las vistas tácticas, va a `ref`, versionado por fecha de comité.

## Lo que no está en ningún extracto

Las pérdidas que le quedan al cliente de años anteriores salen de su última declaración, no de los movimientos. Las pasa la entidad en la ficha del cliente (`perdidasAnteriores`: año, bloque, importe pendiente y de dónde lo sabe) y Hedge las cita como «Lo que nos ha pasado tu banco». Sin ellas, la Renta se calcula igual y Hedge avisa de que podrían faltar (decisión 52).

## En producción

En un banco real, los datos llegarían a diario por SFTP o API del custodio: ficheros de posiciones y movimientos (CSV, o SWIFT MT535/MT536), precios de un proveedor y altas de clientes desde el CRM. Cada fuente es un adaptador más hacia bronze, y el contrato de silver no cambia.
